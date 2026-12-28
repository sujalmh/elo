// Live smoke for read/social services against the configured Supabase project.
// Creates throwaway users/crew/rows, asserts behavior, then deletes everything it created.
// Run: bun scripts/verify-social.ts   (never prints keys)

import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { requireSupabaseAdminEnv } from '../lib/env';
import { getCrewOverview } from '../lib/services/crewOverview';
import { getSkillOverview } from '../lib/services/skillOverview';
import { createShareCard, getShareCardForProof } from '../lib/services/shareCards';
import { getPublicShareCard } from '../lib/services/publicCard';
import { cheerProof, flagProof, vouchProof } from '../lib/services/witness';
import { buildReceipt } from '../lib/services/receipt';
import { eventForProofDate, issueNoFor } from '../lib/scoring/calendar';

const { url, serviceRoleKey } = requireSupabaseAdminEnv();
const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });

const NOW = new Date('2026-12-29T06:00:00.000Z'); // fake clock for the Day-5 Crew overview
const DATES = ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29'];
const PASSWORD = 'SmokeTest!2026';
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const createdUserIds: string[] = [];
const createdCrewIds: string[] = [];

function crewCode(): string {
  return Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
}

async function createUser(name: string, color: string): Promise<string> {
  const email = `smoke-${randomUUID().slice(0, 8)}@example.test`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { display_name: name, avatar_color: color, consent_at: new Date().toISOString() },
  });
  if (error || !data.user) throw new Error(`createUser failed: ${error?.message ?? 'missing user'}`);
  createdUserIds.push(data.user.id);
  const { error: profileError } = await admin
    .from('profiles')
    .upsert({ id: data.user.id, display_name: name, avatar_color: color, onboarded_at: new Date().toISOString() });
  if (profileError) throw new Error(`profile upsert failed: ${profileError.code}`);
  return data.user.id;
}

interface SeedMember {
  id: string;
  name: string;
  color: string;
  skill: string;
  scores: number[];
  minutes: number[];
}

const CHECKS_FOR_SCORE: Record<number, [0 | 1 | 2, 0 | 1 | 2, 0 | 1 | 2]> = {
  0: [0, 0, 0],
  1.7: [1, 0, 0],
  3.3: [1, 1, 0],
  5.0: [1, 1, 1],
  6.7: [2, 1, 1],
  8.3: [2, 2, 1],
  10.0: [2, 2, 2],
};

function checksJson(values: [0 | 1 | 2, 0 | 1 | 2, 0 | 1 | 2], evidenceQuote: string) {
  return {
    evidence: { value: values[0], uncertain: false, quote: evidenceQuote },
    explain: { value: values[1], uncertain: false, quote: null },
    struggle: { value: values[1] === 0 ? 0 : 1, uncertain: false, quote: null },
  };
}

async function seedCrew(users: SeedMember[], crewName: string, allDays = true): Promise<{ crewId: string; skillByUser: Map<string, string> }> {
  const crewId = randomUUID();
  const { error: crewError } = await admin.from('crews').insert({
    id: crewId,
    name: crewName,
    code: crewCode(),
    created_by: users[0].id,
  });
  if (crewError) throw new Error(`crew insert failed: ${crewError.code}`);
  createdCrewIds.push(crewId);

  const { error: membersError } = await admin.from('crew_members').insert(
    users.map((u, i) => ({ crew_id: crewId, user_id: u.id, role: i === 0 ? 'admin' : 'member', active: true })),
  );
  if (membersError) throw new Error(`members insert failed: ${membersError.code}`);

  const skillByUser = new Map<string, string>();
  for (const u of users) {
    const skillId = randomUUID();
    skillByUser.set(u.id, skillId);
    const { error: skillError } = await admin.from('skills').insert({
      id: skillId,
      user_id: u.id,
      name: u.skill,
      declared_level: 'some',
      ladder_json: {
        levels: [1, 2, 3, 4, 5].map((n) => ({
          n,
          title: `Level ${n}`,
          canDo: [`Do ${n}a`, `Do ${n}b`, `Do ${n}c`],
          exampleProof: `A small proof for level ${n}.`,
        })),
        starterTask: 'Practise slowly.',
        firstWeekPlan: 'Five short sessions.',
        cheatSheet: ['Slow down', 'Count aloud', 'Record one line'],
        source: 'template',
      },
      focus_milestone: `Focus for ${u.skill}`,
      active: true,
    });
    if (skillError) throw new Error(`skill insert failed: ${skillError.code}`);
    const { error: planError } = await admin.from('habit_plans').insert({
      skill_id: skillId,
      user_id: u.id,
      days_of_week: allDays ? [true, true, true, true, true, true, true] : [false, true, true, true, true, true, false],
      minutes_target: 30,
      preferred_time: '19:00',
      if_then_text: 'If it is 7pm, then I will practise for 30 minutes.',
    });
    if (planError) throw new Error(`plan insert failed: ${planError.code}`);
  }
  return { crewId, skillByUser };
}

async function seedProof(args: {
  crewId: string;
  userId: string;
  skillId: string;
  proofDate: string;
  score: number;
  minutes: number;
  isBaseline?: boolean;
  mode?: 'full' | 'rescue';
  status?: 'scored' | 'needs_witness';
  isBonus?: boolean;
  checks?: [0 | 1 | 2, 0 | 1 | 2, 0 | 1 | 2];
  prismJson?: unknown;
  shareQuotes?: string[];
  storedGrowth?: number;
}): Promise<{ proofId: string; checkinId: string }> {
  const checkinId = randomUUID();
  const proofId = randomUUID();
  const mode = args.mode ?? 'full';
  const { error: checkinError } = await admin.from('checkins').insert({
    id: checkinId,
    user_id: args.userId,
    skill_id: args.skillId,
    proof_date: args.proofDate,
    mode,
    is_bonus: args.isBonus === true,
    logged_minutes: args.minutes,
  });
  if (checkinError) throw new Error(`checkin insert failed: ${checkinError.code} ${checkinError.message}`);
  const values = args.checks ?? CHECKS_FOR_SCORE[args.score] ?? [2, 1, 1];
  const quote = `I practised slowly and named one detail on ${args.proofDate}.`;
  const status = args.status ?? 'scored';
  const fields: Record<string, unknown> = {
    id: proofId,
    checkin_id: checkinId,
    user_id: args.userId,
    crew_id: args.crewId,
    issue_no: issueNoFor(args.proofDate),
    proof_date: args.proofDate,
    event_type: eventForProofDate(args.proofDate),
    is_baseline: args.isBaseline === true,
    is_bonus: args.isBonus === true,
    is_rescue: mode === 'rescue' && !args.isBonus,
    attempt_no: 1,
    status,
    transcript: `Today I practised and noticed something specific. ${quote}`,
    transcript_lang: 'en-IN',
    performance_score: status === 'scored' ? args.score : null,
    checks_json: status === 'scored' ? checksJson(values, quote) : null,
    grid_json:
      status === 'scored'
        ? { showUp: mode === 'rescue' ? 1 : 2, evidence: values[0], explain: values[1], struggle: values[2], growth: args.storedGrowth ?? 0 }
        : null,
    uncertain_json: status === 'scored' ? { evidence: false, explain: false, struggle: false } : null,
    feedback_json:
      status === 'scored'
        ? {
            ollieLine: 'Strong proof. Prove it again tomorrow!',
            perCheck: { evidence: 'Concrete detail.', explain: 'Clear answer.', struggle: 'Named one gap.' },
            beforeAfterNote: null,
          }
        : null,
    share_quotes_json: args.shareQuotes ?? [quote],
    quotes_json: { evidence: quote, struggle: quote },
    phase_a_json: {
      notebook_title: `Notebook note ${args.proofDate}`,
      followup: { text_en: 'What if it happens faster?', text_native: 'What if it happens faster?', target_gap: 'edge case' },
      comparison_note: null,
      prompt_version: 'v1',
    },
    prism_json: args.prismJson ?? { safety: { on_task: 0.95, injection: 0.01, nsfw: 0.01 }, tiers: null, generation: 'prism' },
    source_proof_ids: [],
    audio_seconds: 22,
    scored_at: status === 'scored' ? new Date(`${args.proofDate}T10:00:00.000Z`).toISOString() : null,
    created_at: new Date(`${args.proofDate}T09:00:00.000Z`).toISOString(),
  };
  const { error } = await admin.from('proofs').insert(fields);
  if (error) throw new Error(`proof insert failed: ${error.code} ${error.message}`);
  return { proofId, checkinId };
}

async function cleanup(): Promise<void> {
  for (const id of createdUserIds) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) console.error('cleanup deleteUser failed', { code: (error as { status?: number }).status });
  }
  for (const id of createdCrewIds) {
    await admin.from('crews').delete().eq('id', id);
  }
}

async function main(): Promise<void> {
  try {
    const riyaId = await createUser('Riya', 'marigold');
    const aishaId = await createUser('Aisha', 'leaf');
    const rohanId = await createUser('Rohan', 'indigo');
    const tanviId = await createUser('Tanvi', 'vermilion');
    const newbieId = await createUser('Newbie', 'sky');
    const lurkerId = await createUser('Lurker', 'rose');

    const crew = ['Riya', 'Aisha', 'Rohan', 'Tanvi', 'Newbie'];
    void crew;
    const { crewId, skillByUser } = await seedCrew(
      [
        { id: riyaId, name: 'Riya', color: 'marigold', skill: 'Guitar', scores: [], minutes: [] },
        { id: aishaId, name: 'Aisha', color: 'leaf', skill: 'Python', scores: [], minutes: [] },
        { id: rohanId, name: 'Rohan', color: 'indigo', skill: 'UPSC', scores: [], minutes: [] },
        { id: tanviId, name: 'Tanvi', color: 'vermilion', skill: 'Tamil', scores: [], minutes: [] },
        { id: newbieId, name: 'Newbie', color: 'sky', skill: 'Chess', scores: [], minutes: [] },
        { id: lurkerId, name: 'Lurker', color: 'rose', skill: 'Sketching', scores: [], minutes: [] },
      ],
      'Smoke Crew',
    );

    const plans: Record<string, { scores: number[]; minutes: number[] }> = {
      [aishaId]: { scores: [5.0, 6.7, 8.3, 8.3, 8.3], minutes: [30, 30, 30, 30, 30] },
      [rohanId]: { scores: [6.7, 8.3, 8.3, 8.3, 8.3], minutes: [30, 30, 30, 15, 15] },
      [tanviId]: { scores: [5.0, 5.0, 5.0, 6.7, 6.7], minutes: [30, 30, 30, 30, 30] },
      [riyaId]: { scores: [5.0, 6.7, 6.7, 5.0, 8.3], minutes: [30, 30, 30, 15, 15] },
    };
    const proofsByUser = new Map<string, string[]>();
    for (const [userId, plan] of Object.entries(plans)) {
      const ids: string[] = [];
      for (let i = 0; i < DATES.length; i += 1) {
        const { proofId } = await seedProof({
          crewId,
          userId,
          skillId: skillByUser.get(userId)!,
          proofDate: DATES[i],
          score: plan.scores[i],
          minutes: plan.minutes[i],
          isBaseline: i === 0,
          shareQuotes: [
            `I practised slowly and named one detail on ${DATES[i]}.`,
            `A second verified line from ${DATES[i]}.`,
          ],
          storedGrowth: 0,
        });
        ids.push(proofId);
      }
      proofsByUser.set(userId, ids);
    }
    // Seed one Notebook entry for Riya's Baseline.
    await admin.from('notebook_entries').insert({
      user_id: riyaId,
      proof_id: proofsByUser.get(riyaId)![0],
      title: 'Opening note',
      status: 'learned',
    });

    // Lurker has a Baseline from Day 1 but has not submitted today: pending, feed still visible.
    await seedProof({
      crewId,
      userId: lurkerId,
      skillId: skillByUser.get(lurkerId)!,
      proofDate: DATES[0],
      score: 5.0,
      minutes: 30,
      isBaseline: true,
    });

    /* ---------- Crew overview: feed without viewer proof + worked-example components ---------- */
    const locked = await getCrewOverview(lurkerId, admin, NOW);
    assert.equal(locked.feedLocked, false);
    assert.ok(Array.isArray(locked.feed) && locked.feed.length === 4, 'viewer without a proof still sees crew updates');
    assert.equal(locked.feed.some((f) => f.isMe), false);
    assert.equal(locked.crew.memberCount, 6);
    assert.deepEqual(locked.members.map((m) => m.displayName), ['Riya', 'Aisha', 'Rohan', 'Tanvi', 'Newbie', 'Lurker']);
    assert.ok(locked.todayBoard.baselineToday.some((b) => b.userId === newbieId), 'unplaced member is Baseline pending');
    assert.ok(locked.todayBoard.pending.some((m) => m.userId === lurkerId), 'baseline member with no proof today is pending');
    assert.equal(locked.crewStreak.todaySubmitted, 4);
    assert.equal(locked.crewStreak.todayScheduled, 6);
    assert.equal(locked.crewStreak.todayRequired, 4);
    assert.equal(locked.crewStreak.todayState, 'met');
    assert.equal(locked.crewStreak.current, 5);
    console.log('crewStreak', locked.crewStreak);

    const overview = await getCrewOverview(riyaId, admin, NOW);
    assert.equal(overview.feedLocked, false);
    assert.ok(Array.isArray(overview.feed) && overview.feed.length === 4, 'feed has 4 non-bonus proofs today');
    const feedRohan = overview.feed!.find((f) => f.userId === rohanId)!;
    assert.equal(feedRohan.proofScore, 8.3);
    assert.equal(feedRohan.canVouch, false);
    assert.equal(feedRohan.canCheer, true);
    assert.equal(feedRohan.canFlag, true);
    const feedRiya = overview.feed!.find((f) => f.userId === riyaId)!;
    assert.equal(feedRiya.isMe, true);
    assert.equal(feedRiya.canCheer, false);
    assert.equal(feedRiya.canFlag, false);
    assert.equal(feedRiya.transcript !== null, true);

    const rowsByUser = new Map(overview.league.rows.map((r) => [r.userId, r]));
    assert.equal(rowsByUser.get(aishaId)?.rank, 1);
    assert.equal(rowsByUser.get(rohanId)?.rank, 2);
    assert.equal(rowsByUser.get(tanviId)?.rank, 3);
    assert.equal(rowsByUser.get(riyaId)?.rank, 4);
    assert.equal(rowsByUser.get(newbieId)?.rank, null);
    assert.equal(rowsByUser.get(newbieId)?.status, 'unplaced');
    assert.equal(rowsByUser.get(aishaId)?.quality, 0.732);
    assert.equal(rowsByUser.get(aishaId)?.growthIndex, 1);
    assert.equal(rowsByUser.get(rohanId)?.quality, 0.798);
    assert.equal(rowsByUser.get(rohanId)?.anchor, 7.2667);
    assert.deepEqual(overview.league.mostImprovedUserIds, [aishaId]);
    assert.equal(overview.league.rows[0].mostImproved, true);
    assert.equal(overview.todayBoard.ranked.length, 4);
    assert.equal(overview.todayBoard.ranked.every((e) => e.proofScore >= 6.7), true);
    assert.equal(overview.todayBoard.ranked.find((e) => e.userId === aishaId)?.rank, 1);
    assert.equal(overview.todayBoard.ranked.find((e) => e.userId === aishaId)?.grid.growth, 1);
    assert.equal(overview.todayBoard.ranked.find((e) => e.userId === rohanId)?.rank, 1);
    const riyaToday = overview.todayBoard.ranked.find((e) => e.userId === riyaId)!;
    assert.equal(riyaToday.rank, 1);
    assert.equal(riyaToday.grid.growth, 2, 'derived Growth tile overlays stale stored growth=0');
    assert.equal(overview.todayBoard.ranked.find((e) => e.userId === tanviId)?.rank, 4);
    assert.deepEqual([...overview.todayBoard.dailyChampIds].sort(), [aishaId, riyaId, rohanId].sort());
    console.log('league rows', overview.league.rows.map((r) => [r.displayName, r.rank, r.leagueScore, r.quality, r.consistency]));

    /* ---------- Vouch: needs_witness -> scored using stored Prism tiers, baseline + notebook ---------- */
    const tiers = {
      evidence: { top: 2, pTop: 0.91, probs: { '0': 0.02, '1': 0.07, '2': 0.91 } },
      explain: { top: 2, pTop: 0.88, probs: { '0': 0.04, '1': 0.08, '2': 0.88 } },
      struggle: { top: 1, pTop: 0.85, probs: { '0': 0.05, '1': 0.1, '2': 0.85 } },
    };
    const pendingProof = await seedProof({
      crewId,
      userId: newbieId,
      skillId: skillByUser.get(newbieId)!,
      proofDate: DATES[4],
      score: 8.3,
      minutes: 30,
      status: 'needs_witness',
      prismJson: { safety: { on_task: 0.95, injection: 0.01, nsfw: 0.01 }, tiers, generation: 'prism' },
      shareQuotes: ['My first Newbie proof line for the Crew.'],
    });
    const unlockedAfterSubmit = await getCrewOverview(newbieId, admin, NOW);
    assert.equal(unlockedAfterSubmit.feedLocked, false);
    assert.ok(unlockedAfterSubmit.feed!.some((f) => f.isMe && f.status === 'needs_witness'));
    const beforeVouch = await getCrewOverview(riyaId, admin, NOW);
    assert.equal(beforeVouch.league.rows.find((r) => r.userId === newbieId)?.eligible, false);
    assert.ok(beforeVouch.todayBoard.baselineToday.some((b) => b.userId === newbieId && b.isBaselineToday === false));

    await assert.rejects(() => vouchProof(newbieId, pendingProof.proofId, admin), /can't review your own/i);
    const vouch = await vouchProof(riyaId, pendingProof.proofId, admin);
    assert.equal(vouch.proofStatus, 'scored');
    assert.equal(vouch.resolved, true);
    assert.equal(vouch.flagCount, 0);
    assert.equal(vouch.voidThreshold, 2);
    const vouchAgain = await vouchProof(riyaId, pendingProof.proofId, admin);
    assert.equal(vouchAgain.proofStatus, 'scored');
    const { data: scoredProof } = await admin
      .from('proofs')
      .select('status, performance_score, is_baseline, grid_json, checks_json, uncertain_json, vouched_by, feedback_json')
      .eq('id', pendingProof.proofId)
      .single();
    assert.equal(scoredProof?.status, 'scored');
    assert.equal(Number(scoredProof?.performance_score), 8.3);
    assert.equal(scoredProof?.is_baseline, true);
    assert.deepEqual(scoredProof?.uncertain_json, { evidence: false, explain: false, struggle: false });
    assert.equal((scoredProof?.grid_json as { growth: number }).growth, 1);
    assert.equal((scoredProof?.checks_json as { evidence: { value: number } }).evidence.value, 2);
    const { data: nbEntry } = await admin
      .from('notebook_entries')
      .select('title, status')
      .eq('proof_id', pendingProof.proofId)
      .maybeSingle();
    assert.ok(nbEntry && nbEntry.title.length >= 1);
    const afterVouch = await getCrewOverview(riyaId, admin, NOW);
    assert.ok(afterVouch.todayBoard.baselineToday.some((b) => b.userId === newbieId && b.isBaselineToday === true));
    assert.equal(afterVouch.todayBoard.baselineToday.find((b) => b.userId === newbieId)?.proofScore, 8.3);
    assert.equal(afterVouch.league.rows.find((r) => r.userId === newbieId)?.status, 'baseline_set');
    assert.equal(afterVouch.league.rows.find((r) => r.userId === newbieId)?.eligible, false);
    console.log('vouched', { score: Number(scoredProof?.performance_score), baseline: scoredProof?.is_baseline, entry: nbEntry?.title });

    /* ---------- Share cards + public snapshot ---------- */
    const riyaTodayProofId = proofsByUser.get(riyaId)![4];
    const created = await createShareCard(
      riyaId,
      riyaTodayProofId,
      { quote: 'Slow is smooth, smooth is fast.', custom: true, skillVisible: true },
      admin,
    );
    assert.match(created.cardId, /^[A-Za-z0-9_-]{12,32}$/);
    assert.ok(created.text.includes('🎯 ELO #05'));
    assert.ok(created.text.includes('Before & After'));
    assert.ok(created.text.includes('Guitar'));
    assert.ok(created.text.includes('8.3/10'));
    assert.ok(created.text.includes('"Slow is smooth, smooth is fast."'));
    assert.ok(created.text.includes('Beat '));
    assert.ok(created.text.startsWith(`🎯 ELO #05\nBefore & After\nGuitar\n8.3/10\nStreak `));
    const publicCard = await getPublicShareCard(created.cardId, admin);
    assert.ok(publicCard);
    assert.equal(publicCard!.skillName, 'Guitar');
    assert.equal(publicCard!.quote, 'Slow is smooth, smooth is fast.');
    assert.equal(publicCard!.beat?.of, 5);
    assert.equal(publicCard!.practicePhotoUrl, null);

    // Snapshot isolation: changing the profile name must not change an existing card.
    await admin.from('profiles').update({ display_name: 'Riya Renamed' }).eq('id', riyaId);
    const snapshotAgain = await getPublicShareCard(created.cardId, admin);
    assert.equal(snapshotAgain?.sharerName, 'Riya');
    await admin.from('profiles').update({ display_name: 'Riya' }).eq('id', riyaId);

    // Hidden skill + upsert keeps the same card id.
    const hidden = await createShareCard(
      riyaId,
      riyaTodayProofId,
      { quote: 'Slow is smooth, smooth is fast.', custom: true, skillVisible: false },
      admin,
    );
    assert.equal(hidden.cardId, created.cardId);
    assert.equal(hidden.preview.skillName, null);
    assert.ok(!hidden.text.includes('Guitar'));
    assert.equal((await getPublicShareCard(created.cardId, admin))?.skillName, null);

    // Quote validation paths.
    await assert.rejects(
      () => createShareCard(riyaId, riyaTodayProofId, { quote: 'This is definitely not a stored quote', skillVisible: true }, admin),
      /verified quote/i,
    );
    await assert.rejects(
      () => createShareCard(riyaId, riyaTodayProofId, { quote: 'fuck this shit', custom: true, skillVisible: true }, admin),
      /different line/i,
    );
    await assert.rejects(
      () => createShareCard(aishaId, riyaTodayProofId, { quote: 'Slow is smooth, smooth is fast.', custom: true, skillVisible: true }, admin),
      /find that proof/i,
    );

    // Bonus proof rejected.
    const bonus = await seedProof({
      crewId,
      userId: newbieId,
      skillId: skillByUser.get(newbieId)!,
      proofDate: DATES[3],
      score: 8.3,
      minutes: 30,
      isBonus: true,
    });
    await assert.rejects(
      () => createShareCard(newbieId, bonus.proofId, { quote: 'Bonus line', custom: true, skillVisible: true }, admin),
      /Bonus practice/i,
    );

    /* ---------- Receipt ---------- */
    const receipt = await buildReceipt(riyaId, riyaTodayProofId, admin, NOW);
    assert.equal(receipt.proof.id, riyaTodayProofId);
    assert.equal(receipt.proof.status, 'scored');
    assert.equal(receipt.proof.proofScore, 8.3);
    assert.equal(receipt.proof.isRescue, false);
    assert.equal(receipt.proof.grid?.growth, 2);
    assert.ok(receipt.feedback && receipt.feedback.perCheck.evidence.length > 0);
    assert.ok((receipt.quote ?? '').length > 0);
    assert.equal(receipt.tracker.streak.current, 5);
    assert.equal(receipt.tracker.seasonDay, 5);
    assert.equal(receipt.tracker.seasonTotal, 5);
    assert.equal(receipt.tracker.notebook, null);
    assert.equal(receipt.share.card?.cardId, created.cardId);
    assert.ok(receipt.share.candidates.length >= 1);
    assert.equal(receipt.next.shareCardPath, `/share/${created.cardId}`);
    await assert.rejects(() => buildReceipt(aishaId, riyaTodayProofId, admin, NOW), /find that proof/i);

    /* ---------- Skill overview ---------- */
    const skill = await getSkillOverview(riyaId, admin, NOW);
    assert.equal(skill.skill.name, 'Guitar');
    assert.equal(skill.stats.proofQuality, 6.34);
    assert.equal(skill.stats.proofsFull, 5);
    assert.equal(skill.stats.proofsRescue, 0);
    assert.equal(skill.stats.totalMinutes, 120);
    assert.equal(skill.stats.currentStreak, 5);
    assert.equal(skill.stats.growthIndex, 0.5167);
    assert.equal(skill.stats.consistency, 0.875); // 4 ended planned days: 1,1,1,0.5
    assert.equal(skill.practiceLog.length, 5);
    const logDay5 = skill.practiceLog[0];
    assert.equal(logDay5.proofId, riyaTodayProofId);
    assert.equal(logDay5.grid?.growth, 2);
    assert.equal(logDay5.shareCard?.cardId, created.cardId);
    assert.equal(skill.practiceLog.filter((e) => e.proofId !== null).length, 5);
    assert.equal(skill.notebook[0].title, 'Opening note');
    assert.equal(skill.notebook[0].status, 'learned');
    assert.equal(skill.twoMinPlan.minutes, 2);
    console.log('skill stats', skill.stats, 'twoMinPlan', skill.twoMinPlan.action.slice(0, 80));

    /* ---------- Cheer ---------- */
    const cheer1 = await cheerProof(aishaId, riyaTodayProofId, admin);
    assert.equal(cheer1.cheerCount, 1);
    assert.equal(cheer1.cheeredByMe, true);
    const cheer2 = await cheerProof(aishaId, riyaTodayProofId, admin);
    assert.equal(cheer2.cheerCount, 1, 'cheer is idempotent');
    await assert.rejects(() => cheerProof(riyaId, riyaTodayProofId, admin), /can't cheer your own/i);
    await assert.rejects(() => cheerProof(lurkerId, riyaTodayProofId, admin), /Submit today's proof/i);

    /* ---------- Flag threshold + card invalidation ---------- */
    const flag1 = await flagProof(aishaId, riyaTodayProofId, 'fake', admin);
    assert.equal(flag1.resolved, false);
    assert.equal(flag1.flagCount, 1);
    assert.equal(flag1.proofStatus, 'scored');
    const flag1again = await flagProof(aishaId, riyaTodayProofId, 'fake', admin);
    assert.equal(flag1again.flagCount, 1, 'same member flag is idempotent');
    const flag2 = await flagProof(rohanId, riyaTodayProofId, 'irrelevant', admin);
    assert.equal(flag2.resolved, true);
    assert.equal(flag2.flagCount, 2);
    assert.equal(flag2.proofStatus, 'void');
    const cardAfterVoid = await getPublicShareCard(created.cardId, admin);
    assert.equal(cardAfterVoid, null, 'voiding the proof deletes its share card');
    const { data: cardRow } = await admin.from('share_cards').select('id').eq('proof_id', riyaTodayProofId).maybeSingle();
    assert.equal(cardRow, null);
    const overviewAfterVoid = await getCrewOverview(aishaId, admin, NOW);
    assert.ok(!overviewAfterVoid.todayBoard.ranked.some((e) => e.userId === riyaId));
    await assert.rejects(() => flagProof(riyaId, riyaTodayProofId, 'other', admin), /can't review your own/i);

    /* ---------- Two-person Crew: one flag voids ---------- */
    const p1 = await createUser('Solo One', 'leaf');
    const p2 = await createUser('Solo Two', 'sky');
    const small = await seedCrew(
      [
        { id: p1, name: 'Solo One', color: 'leaf', skill: 'Chess', scores: [], minutes: [] },
        { id: p2, name: 'Solo Two', color: 'sky', skill: 'Chess', scores: [], minutes: [] },
      ],
      'Duo Crew',
    );
    const duoProof = await seedProof({
      crewId: small.crewId,
      userId: p1,
      skillId: small.skillByUser.get(p1)!,
      proofDate: DATES[4],
      score: 5.0,
      minutes: 30,
    });
    await admin.from('proofs').update({ crew_id: small.crewId }).eq('id', duoProof.proofId);
    const duoFlag = await flagProof(p2, duoProof.proofId, 'fake', admin);
    assert.equal(duoFlag.voidThreshold, 1);
    assert.equal(duoFlag.resolved, true);
    assert.equal(duoFlag.proofStatus, 'void');

    console.log('LIVE SOCIAL SMOKE PASSED');
  } finally {
    await cleanup();
    // Verify no throwaway rows survive (users cascade their profiles/proofs/crew_members).
    const { data: leftoverCrews } = await admin.from('crews').select('id, name').in('name', ['Smoke Crew', 'Duo Crew']);
    console.log('cleanup check: leftover crews =', leftoverCrews?.length ?? 0);
    if (leftoverCrews && leftoverCrews.length > 0) {
      await admin.from('crews').delete().in('id', leftoverCrews.map((c) => c.id));
    }
  }
}

main().catch((error) => {
  console.error('LIVE SOCIAL SMOKE FAILED:', error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
