// Backfill the global skill catalogue + Elo ratings from existing shelf skills and proofs.
// Idempotent: maps any skills missing catalogue_id, then replays every rated proof
// (status='scored' AND is_bonus=false) in chronological order through the same ledger RPC
// used by live scoring/Vouch. Prints summary counts only (no user ids/emails/keys).
//
// Run: bun scripts/backfill-skill-elo.ts

import { createAdminClient } from '../lib/supabase/admin';
import { resolveOrCreateCatalogue } from '../lib/services/skillCatalogue';
import { applyProofRating } from '../lib/services/skillRatings';
import { isRatedProof } from '../lib/scoring/skillElo';

interface SkillRow {
  id: string;
  name: string;
  catalogue_id: string | null;
}

interface ProofRow {
  id: string;
  status: string;
  is_bonus: boolean | null;
  performance_score: number | string | null;
  scored_at: string | null;
  created_at: string;
  proof_date: string;
}

interface ChangeRow {
  proof_id: string;
}

const PAGE = 1000;

async function loadAllSkills(admin: ReturnType<typeof createAdminClient>): Promise<SkillRow[]> {
  const rows: SkillRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from('skills')
      .select('id, name, catalogue_id')
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`skills read failed: ${error.code}`);
    const batch = (data ?? []) as SkillRow[];
    rows.push(...batch);
    if (batch.length < PAGE) break;
  }
  return rows;
}

async function main(): Promise<void> {
  const admin = createAdminClient();

  // 1. Map every shelf skill to a global catalogue row (alias-aware, race-safe).
  const skills = await loadAllSkills(admin);
  let skillsLinked = 0;
  let skillErrors = 0;
  const seenCatalogue = new Set<string>();
  for (const skill of skills) {
    try {
      const catalogue = await resolveOrCreateCatalogue(admin, skill.name, null);
      seenCatalogue.add(catalogue.id);
      if (skill.catalogue_id !== catalogue.id) {
        const { error } = await admin
          .from('skills')
          .update({ catalogue_id: catalogue.id })
          .eq('id', skill.id);
        if (error) throw new Error(`skill link failed: ${error.code}`);
        skillsLinked += 1;
      }
    } catch (error) {
      skillErrors += 1;
      const message = error instanceof Error ? error.message : 'unknown';
      console.error('[backfill-skill-elo] skill map failed', { skillId: skill.id, message });
    }
  }

  // 2. Existing rated proofs → ledger + ratings in chronological order.
  const { data: existingData, error: existingError } = await admin
    .from('skill_rating_changes')
    .select('proof_id');
  if (existingError) throw new Error(`ledger read failed: ${existingError.code}`);
  const alreadyRated = new Set(((existingData ?? []) as ChangeRow[]).map((row) => row.proof_id));

  const proofs: ProofRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from('proofs')
      .select('id, status, is_bonus, performance_score, scored_at, created_at, proof_date')
      .eq('status', 'scored')
      .eq('is_bonus', false)
      .not('performance_score', 'is', null)
      .order('scored_at', { ascending: true, nullsFirst: true })
      .order('proof_date', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`proofs read failed: ${error.code}`);
    const batch = (data ?? []) as ProofRow[];
    // PostgREST nullsFirst ordering can vary across pages; re-sort deterministically below.
    proofs.push(...batch);
    if (batch.length < PAGE) break;
  }
  proofs.sort((a, b) => {
    const keyA = a.scored_at ?? a.created_at;
    const keyB = b.scored_at ?? b.created_at;
    if (keyA !== keyB) return keyA < keyB ? -1 : 1;
    if (a.proof_date !== b.proof_date) return a.proof_date < b.proof_date ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  let rated = 0;
  let skippedAlready = 0;
  let skippedIneligible = 0;
  let proofErrors = 0;
  for (const proof of proofs) {
    if (alreadyRated.has(proof.id)) {
      skippedAlready += 1;
      continue;
    }
    if (!isRatedProof(proof) || proof.performance_score === null) {
      skippedIneligible += 1;
      continue;
    }
    try {
      const result = await applyProofRating(admin, proof.id);
      if (result.applied) rated += 1;
      else if (result.reason === 'already_rated') skippedAlready += 1;
      else skippedIneligible += 1;
    } catch (error) {
      proofErrors += 1;
      const code = error instanceof Error && 'code' in error ? String((error as { code?: unknown }).code) : 'error';
      console.error('[backfill-skill-elo] proof rating failed', { proofId: proof.id, code });
    }
  }

  // 3. Summary counts only (no PII).
  const [{ count: catalogueCount }, { count: ratingsCount }, { count: changesCount }] = await Promise.all([
    admin.from('skill_catalogue').select('id', { count: 'exact', head: true }),
    admin.from('skill_ratings').select('catalogue_id', { count: 'exact', head: true }),
    admin.from('skill_rating_changes').select('id', { count: 'exact', head: true }),
  ]);

  console.log(
    JSON.stringify(
      {
        skillsScanned: skills.length,
        skillsLinked,
        skillMapErrors: skillErrors,
        ratedProofsEligible: proofs.length,
        ratingsApplied: rated,
        skippedAlreadyRated: skippedAlready,
        skippedIneligible,
        proofErrors,
        catalogueRows: catalogueCount ?? 0,
        ratingRows: ratingsCount ?? 0,
        ledgerRows: changesCount ?? 0,
        cataloguesTouched: seenCatalogue.size,
      },
      null,
      2,
    ),
  );
  if (skillErrors > 0 || proofErrors > 0) process.exitCode = 1;
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : 'unknown error';
  console.error(`[backfill-skill-elo] failed: ${message}`);
  process.exit(1);
});
