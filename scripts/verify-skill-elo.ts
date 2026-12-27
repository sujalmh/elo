// Live smoke for global skill catalogue, Elo ratings and leaderboard service.
// Uses the real Supabase project, a throwaway user + Crew cleaned up at the end; no AI calls.
// Run: bun scripts/verify-skill-elo.ts

import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseAdminEnv } from '../lib/env';
import { buildTemplateLadder } from '../lib/ai/ladder';
import { resolveOrCreateCatalogue } from '../lib/services/skillCatalogue';
import {
  UNRATED_SKILL_ELO,
  applyProofRating,
  getGlobalLeaderboard,
  getSkillEloForSkill,
  getSkillElosForCatalogueIds,
} from '../lib/services/skillRatings';
import { buildSkillSummaries } from '../lib/services/profiles';
import { getSkillOverview } from '../lib/services/skillOverview';
import {
  ELO_BASE_RATING,
  ELO_START_RATING,
  calculateEloChange,
} from '../lib/scoring/skillElo';
import { eventForProofDate, issueNoFor } from '../lib/scoring/calendar';

const { url, serviceRoleKey } = requireSupabaseAdminEnv();
const admin: SupabaseClient = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function crewCode(): string {
  return Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
}

async function findUserByEmail(email: string): Promise<string | null> {
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    const hit = data.users.find((u) => (u.email ?? '').toLowerCase() === email);
    if (hit) return hit.id;
    if (data.users.length < 1000) return null;
    page += 1;
  }
}

function check(label: string, condition: unknown, detail?: unknown): void {
  if (!condition) {
    console.error('FAIL', label, detail ?? '');
    throw new Error(`check failed: ${label}`);
  }
  console.log('✓', label, detail === undefined ? '' : JSON.stringify(detail));
}

async function main(): Promise<void> {
  console.log('Skill Elo + leaderboard live smoke');

  // 1. Catalogue + ratings exist from migration/backfill.
  const { data: catalogue, error: catalogueError } = await admin
    .from('skill_catalogue')
    .select('id, slug, name, theme_key, icon_key')
    .order('name', { ascending: true });
  assert.equal(catalogueError, null);
  const catRows = (catalogue ?? []) as Array<{ id: string; slug: string; name: string; theme_key: string; icon_key: string }>;
  check('catalogue has canonical rows', catRows.length >= 4, catRows.map((c) => `${c.name}[${c.slug}]`));
  const unslugged = catRows.filter((c) => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(c.slug));
  check('all catalogue slugs valid', unslugged.length === 0);

  // 2. Demo user (Riya) has linked skills, Elo on shelf/overview.
  const riyaId = await findUserByEmail('riya.demo@elo.app');
  assert.ok(riyaId, 'demo user riya.demo@elo.app must exist (run seed-demo)');
  const summaries = await buildSkillSummaries(riyaId, admin);
  check('shelf SkillSummary carries elo', summaries.length > 0 && summaries.every((s) => s.elo !== undefined && s.elo !== null), summaries.map((s) => ({ skill: s.name, elo: s.elo })));
  const overview = await getSkillOverview(riyaId, admin, new Date(), null);
  check('SkillOverview carries elo', Boolean(overview.elo), overview.elo);
  const riyaElo = overview.elo;
  check(
    'Riya Guitar elo is rated with rank (existing rating untouched)',
    riyaElo != null &&
      (riyaElo.proofsRated ?? 0) > 0 &&
      typeof riyaElo.rank === 'number' &&
      typeof riyaElo.rating === 'number' &&
      Number.isFinite(riyaElo.rating),
    riyaElo,
  );
  check(
    'unrated sentinel exposes the 400 starting rating',
    UNRATED_SKILL_ELO.rating === ELO_START_RATING &&
      ELO_START_RATING === 400 &&
      ELO_BASE_RATING === 1000 &&
      UNRATED_SKILL_ELO.rank === null &&
      UNRATED_SKILL_ELO.delta === null &&
      UNRATED_SKILL_ELO.proofsRated === 0,
    { unrated: UNRATED_SKILL_ELO, start: ELO_START_RATING, anchor: ELO_BASE_RATING },
  );

  // 3. Leaderboard reads (known canonical/alias, unknown, limit + viewer append).
  const guitarBoard = await getGlobalLeaderboard(admin, riyaId, '  guitar  ', 50);
  check('Guitar leaderboard canonicalizes name + ranks', guitarBoard.skillName === 'Guitar' && guitarBoard.totalPlayers >= 1, {
    skillName: guitarBoard.skillName,
    totalPlayers: guitarBoard.totalPlayers,
    myRank: guitarBoard.myRank,
    myRating: guitarBoard.myRating,
    myDelta: guitarBoard.myDelta,
    entries: guitarBoard.entries.map((e) => ({ rank: e.rank, name: e.displayName, rating: e.rating, delta: e.delta, isMe: e.isMe })),
  });
  check('leaderboard entries sorted desc and ranked sequentially', guitarBoard.entries.every((e, i) => e.rank === i + 1 && (i === 0 || guitarBoard.entries[i - 1].rating >= e.rating)));
  check('leaderboard entries never expose user ids/emails', guitarBoard.entries.every((e) => !('userId' in e) && !('email' in e)));

  const aliasBoard = await getGlobalLeaderboard(admin, riyaId, 'py', 50);
  check('alias "py" resolves to Python board', aliasBoard.skillName === 'Python' && aliasBoard.totalPlayers >= 1, {
    skillName: aliasBoard.skillName,
    totalPlayers: aliasBoard.totalPlayers,
  });

  const unknown = await getGlobalLeaderboard(admin, riyaId, 'Underwater   Basket Weaving', 50);
  check('unknown skill → empty board, unrated caller', unknown.totalPlayers === 0 && unknown.entries.length === 0 && unknown.skillName === 'Underwater Basket Weaving' && unknown.myRank === null && unknown.myRating === null && unknown.myDelta === null, unknown);

  // 4. Throwaway user/Crew/skill/proofs → live rating + idempotency + leaderboard append.
  const email = `smoke-elo-${randomUUID().slice(0, 8)}@example.test`;
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password: 'SmokeElo!2026',
    email_confirm: true,
    user_metadata: { display_name: 'Elo Smoke', avatar_color: 'sky', consent_at: new Date().toISOString() },
  });
  assert.equal(createError, null);
  const userId = created.user!.id;
  const crewId = randomUUID();
  const skillId = randomUUID();
  const planId = randomUUID();
  let proof1 = '';
  let proof2 = '';
  try {
    const catalogueRow = await resolveOrCreateCatalogue(admin, 'Guitar', userId);
    const ladder = buildTemplateLadder({ skill: 'Guitar', declaredLevel: 'some', minutes: 20, language: 'en-IN' });
    const { error: crewErr } = await admin.from('crews').insert({ id: crewId, name: 'Elo Smoke Crew', code: crewCode(), created_by: userId });
    assert.equal(crewErr, null, crewErr?.code);
    assert.equal((await admin.from('crew_members').insert({ crew_id: crewId, user_id: userId, role: 'admin', active: true })).error, null);
    assert.equal((await admin.from('skills').insert({ id: skillId, user_id: userId, name: 'Guitar', declared_level: 'some', ladder_json: ladder, focus_milestone: ladder.levels[1].canDo[0], active: true, catalogue_id: catalogueRow.id })).error, null);
    assert.equal((await admin.from('profiles').update({ display_name: 'Elo Smoke', onboarded_at: new Date().toISOString(), active_skill_id: skillId }).eq('id', userId)).error, null);
    assert.equal((await admin.from('habit_plans').insert({ id: planId, skill_id: skillId, user_id: userId, days_of_week: [true, true, true, true, true, true, true], minutes_target: 20, preferred_time: '19:30', if_then_text: 'If I sit down, then I will practise 20 min Guitar.' })).error, null);

    const insertProof = async (proofDate: string, score: number): Promise<string> => {
      const checkinId = randomUUID();
      const proofId = randomUUID();
      assert.equal((await admin.from('checkins').insert({ id: checkinId, user_id: userId, skill_id: skillId, proof_date: proofDate, mode: 'full', is_bonus: false, logged_minutes: 20 })).error, null);
      const { error } = await admin.from('proofs').insert({
        id: proofId,
        checkin_id: checkinId,
        user_id: userId,
        crew_id: crewId,
        issue_no: issueNoFor(proofDate),
        proof_date: proofDate,
        event_type: eventForProofDate(proofDate),
        is_bonus: false,
        is_rescue: false,
        status: 'scored',
        performance_score: score,
        scored_at: `${proofDate}T13:30:00.000Z`,
        created_at: `${proofDate}T13:30:00.000Z`,
      });
      assert.equal(error, null, error?.code);
      return proofId;
    };

    const unratedElo = await getSkillElosForCatalogueIds(admin, userId, [catalogueRow.id]);
    const beforeAnyProof = unratedElo.get(catalogueRow.id);
    const unratedBoard = await getGlobalLeaderboard(admin, userId, 'Guitar', 50);
    check(
      'unrated skill + leaderboard expose 400 with no rank/delta',
      beforeAnyProof != null &&
        beforeAnyProof.rating === 400 &&
        beforeAnyProof.proofsRated === 0 &&
        beforeAnyProof.rank === null &&
        beforeAnyProof.delta === null &&
        unratedBoard.myRating === 400 &&
        unratedBoard.myRank === null &&
        unratedBoard.myDelta === null &&
        unratedBoard.entries.every((e) => e.isMe !== true),
      { elo: beforeAnyProof, myRating: unratedBoard.myRating, myRank: unratedBoard.myRank, myDelta: unratedBoard.myDelta },
    );

    proof1 = await insertProof('2026-12-25', 10);
    const first = await applyProofRating(admin, proof1);
    const expected1 = calculateEloChange(ELO_START_RATING, 10);
    check(
      'first rated proof 10/10 moves 400 → 431.02',
      first.applied &&
        first.ratingBefore === 400 &&
        first.ratingAfter === 431.02 &&
        first.delta === 31.02,
      first,
    );
    check('matches pure formula', first.ratingAfter === expected1.ratingAfter && first.delta === expected1.delta, {
      expected: expected1,
    });

    const replay = await applyProofRating(admin, proof1);
    check('replay of same proof is idempotent (no double rating)', replay.applied === false && replay.reason === 'already_rated', replay);

    proof2 = await insertProof('2026-12-26', 0);
    const expected2 = calculateEloChange(expected1.ratingAfter, 0);
    const second = await applyProofRating(admin, proof2);
    check(
      'second proof 0/10 applies expected formula from 431.02',
      second.applied && second.ratingBefore === expected1.ratingAfter && second.ratingAfter === expected2.ratingAfter,
      second,
    );

    const { data: ratingRow } = await admin.from('skill_ratings').select('rating, proofs_count, last_delta').eq('user_id', userId).eq('catalogue_id', catalogueRow.id).single();
    check('skill_ratings row matches ledger', Number(ratingRow?.rating) === expected2.ratingAfter && ratingRow?.proofs_count === 2 && Number(ratingRow?.last_delta) === expected2.delta, ratingRow);

    const eloByCat = await getSkillElosForCatalogueIds(admin, userId, [catalogueRow.id]);
    const myElo = eloByCat.get(catalogueRow.id);
    check('user elo includes rank + delta', myElo?.rating === expected2.ratingAfter && myElo.proofsRated === 2 && typeof myElo.rank === 'number' && myElo.delta === expected2.delta, myElo);

    const boardOne = await getGlobalLeaderboard(admin, userId, 'Guitar', 1);
    check('limit=1 keeps one top entry and appends caller when outside top', boardOne.entries.length <= 2 && boardOne.totalPlayers >= 2 && boardOne.myRank !== null && boardOne.myRating === expected2.ratingAfter, {
      totalPlayers: boardOne.totalPlayers,
      myRank: boardOne.myRank,
      myRating: boardOne.myRating,
      myDelta: boardOne.myDelta,
      entries: boardOne.entries.map((e) => ({ rank: e.rank, rating: e.rating, isMe: e.isMe })),
    });
    const mine = boardOne.entries.find((e) => e.isMe);
    check('caller row appended with actual global rank + isMe', Boolean(mine) && mine!.rank === boardOne.myRank, mine);
  } finally {
    // Cleanup: auth delete cascades profile/skills/plans/checkins/proofs/ledger/skill_ratings.
    await admin.auth.admin.deleteUser(userId).catch(() => undefined);
    await admin.from('crews').delete().eq('id', crewId);
  }

  const { count: leftoverLedger } = await admin.from('skill_rating_changes').select('id', { count: 'exact', head: true }).eq('user_id', userId);
  const { count: leftoverRatings } = await admin.from('skill_ratings').select('user_id', { count: 'exact', head: true }).eq('user_id', userId);
  const { count: leftoverSkills } = await admin.from('skills').select('id', { count: 'exact', head: true }).eq('user_id', userId);
  check('cleanup: throwaway user rows/ratings/ledger gone', !leftoverLedger && !leftoverRatings && !leftoverSkills, { leftoverLedger, leftoverRatings, leftoverSkills });

  console.log('SKILL ELO LIVE SMOKE PASSED');
}

main().catch((error) => {
  console.error('SKILL ELO LIVE SMOKE FAILED:', error instanceof Error ? error.message : error);
  process.exit(1);
});
