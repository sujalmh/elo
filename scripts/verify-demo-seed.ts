/**
 * Independent live verification for the seeded "Hostel Crew" demo.
 *
 *   bun scripts/verify-demo-seed.ts            # verify the FINAL clean, unvouched seeded state
 *   bun scripts/verify-demo-seed.ts --vouch    # live Vouch as Riya on Tanvi's Needs a Crewmate proof,
 *                                              # assert the worked example, then leave state for re-seed
 *   bun scripts/verify-demo-seed.ts --help
 *
 * --vouch mutates the demo data (one Vouch as Riya). Run `bun scripts/seed-demo.ts --apply` afterwards
 * to restore the clean unvouched state, then run this script again without flags.
 *
 * Verifies the 8-member Hostel Crew showcase (MAX_CREW_MEMBERS): 7 Proof Days per member
 * (2 pre-Season history days Dec 23-24 + Season 1 Dec 25-29) = 56 check-ins, 56 proofs (55 scored
 * + 1 needs_witness for Tanvi on the Vouch day), 55 Notebook entries, 2 public Proof Cards
 * (Riya + Aisha Season Day 2 on Dec 26), 18 member practice photos in design/assets/elo/demo/
 * (Dec 24 + Dec 29 for all; Dec 26 for Riya + Aisha), and the worked-example League:
 * Aisha 85.3 (#1, Most Improved), Rohan 78.5 (#2), Tanvi 75.3 (#3), Riya 69.5 (#4),
 * Kabir 66.9 (#5), Meera 66.4 (#6), Arjun 65.0 (#7), Isha 61.9 (#8).
 *
 * Uses only the demo emails from seed-demo.ts, real services/scoring, and the public demo password.
 * Never prints Supabase/Sarvam keys.
 */

import assert from 'node:assert/strict';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  PAGES,
  type AvatarColor,
  type DeclaredLevel,
  type EventType,
  type Ladder,
  type Tier,
} from '../lib/contracts';
import { getEnv, requireSupabaseAdminEnv, requireSupabaseAuthEnv } from '../lib/env';
import { composeIfThen } from '../lib/domain/skills';
import { defaultFocusFor } from '../lib/services/profiles';
import { PRACTICE_PHOTO_BUCKET, practicePhotoPath } from '../lib/services/photos';
import { getCrewOverview } from '../lib/services/crewOverview';
import { getSkillOverview } from '../lib/services/skillOverview';
import { getBootstrap } from '../lib/services/bootstrap';
import { getPublicShareCard } from '../lib/services/publicCard';
import { buildInvite } from '../lib/services/crews';
import { vouchProof } from '../lib/services/witness';
import { proofScore, scoreForMode, showUpTile } from '../lib/scoring/proofScore';
import { deriveGrowthTiles } from '../lib/scoring/growth';
import { vouchResult } from '../lib/scoring/gates';
import { deriveNotebookStatus } from '../lib/scoring/progression';
import { computeSeasonLeague, type LeagueMemberInput, type LeagueProofInput } from '../lib/scoring/league';
import { eventForProofDate, issueNoFor, proofDateFor, seasonProofDatesFor } from '../lib/scoring/calendar';

/* ------------------------------------------------------------------ */
/* Config                                                               */
/* ------------------------------------------------------------------ */

const PRODUCTION_APP_URL = 'https://elo-lyart-ten.vercel.app';
if (!process.env.NEXT_PUBLIC_APP_URL || !process.env.NEXT_PUBLIC_APP_URL.trim()) {
  process.env.NEXT_PUBLIC_APP_URL = PRODUCTION_APP_URL;
}

const MODE: 'final' | 'vouch' = process.argv.includes('--vouch') ? 'vouch' : 'final';
const CREW_NAME = 'Hostel Crew';
const DEMO_PASSWORD = 'EloDemo!2026';
const OLLIE_LANG = 'en-IN';
const CUE_PLACE = 'my study desk';
const CUE_AFTER = 'after dinner';
const MINUTES_TARGET = 30;
const PREFERRED_TIME = '19:30';
const ALL_DAYS = [true, true, true, true, true, true, true];
const SEASON_START = '2026-12-25';
const SEASON_END = '2026-12-29';
const SEASON_DATES = [SEASON_START, '2026-12-26', '2026-12-27', '2026-12-28', SEASON_END];
const HISTORY_DATES = ['2026-12-23', '2026-12-24'] as const;
const ALL_DATES = [...HISTORY_DATES, ...SEASON_DATES];
const HISTORY_OFFSET = HISTORY_DATES.length;
const DAY5_NOW = new Date('2026-12-29T06:00:00.000Z');
const RIYA_DAY2_QUOTE = 'Clean F chord today. My pinky still drags on the C change.';
const AISHA_DAY2_QUOTE = 'I opened the file in Python and used split to get a list of words';
const CODE_PATTERN = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;
const SHARE_CARD_ID_PATTERN = /^[A-Za-z0-9_-]{12,32}$/;
const CLEANUP_BUCKETS = ['practice-photos', 'proof-audio', 'tts-audio'] as const;

/** Photo dates per member: 2026-12-24 + 2026-12-29 for all, 2026-12-26 for Riya + Aisha cards. */
function photoDatesFor(key: DemoMember['key']): string[] {
  const dates = ['2026-12-24', '2026-12-29'];
  if (key === 'riya' || key === 'aisha') dates.push('2026-12-26');
  return dates;
}

type Tier3 = [Tier, Tier, Tier];
type Combo = readonly [Tier, Tier, Tier];

const COMBO_BY_SCORE: Record<string, Combo> = {
  '0': [0, 0, 0],
  '1.7': [1, 0, 0],
  '3.3': [1, 1, 0],
  '5': [1, 1, 1],
  '6.7': [2, 1, 1],
  '8.3': [2, 2, 1],
  '10': [2, 2, 2],
};

function comboForScore(score: number): Combo {
  const combo = COMBO_BY_SCORE[String(score)];
  if (!combo) throw new Error(`No tier combination mapped for score ${score}`);
  return combo;
}

interface DemoMember {
  key: 'riya' | 'aisha' | 'rohan' | 'tanvi' | 'kabir' | 'meera' | 'arjun' | 'isha';
  displayName: string;
  email: string;
  avatarColor: AvatarColor;
  role: 'admin' | 'member';
  joinedAt: string;
  skill: string;
  declaredLevel: DeclaredLevel;
  /** 7 values in ALL_DATES order: 2 history days + 5 Season days. */
  scores: number[];
  /** 7 values in ALL_DATES order: 2 history days + 5 Season days. */
  minutes: number[];
  /** 7 notebook titles in ALL_DATES order. */
  notebookTitles: string[];
}

const DEMO: DemoMember[] = [
  {
    key: 'riya',
    displayName: 'Riya',
    email: 'riya.demo@elo.app',
    avatarColor: 'marigold',
    role: 'admin',
    joinedAt: '2026-12-24T09:55:00.000Z',
    skill: 'Guitar',
    declaredLevel: 'some',
    scores: [5.0, 5.0, 5.0, 6.7, 6.7, 5.0, 8.3],
    minutes: [30, 30, 30, 30, 30, 15, 15],
    notebookTitles: [
      'First open-chord session before the Season',
      'Keeping the thumb behind the neck on C to G',
      'Holding C and G cleanly',
      'Slow the C change with pinky first',
      'Playing the C to G change from memory',
      'Counting the chord change like a drummer',
      'Playing the whole verse in time',
    ],
  },
  {
    key: 'aisha',
    displayName: 'Aisha',
    email: 'aisha.demo@elo.app',
    avatarColor: 'leaf',
    role: 'member',
    joinedAt: '2026-12-24T10:00:00.000Z',
    skill: 'Python',
    declaredLevel: 'some',
    scores: [5.0, 5.0, 5.0, 6.7, 8.3, 8.3, 8.3],
    minutes: [30, 30, 30, 30, 30, 30, 30],
    notebookTitles: [
      'Printing lines in Python before the Season',
      'Looping over a list and counting items',
      'Reading a CSV file with a for loop',
      'Counting words with split in Python',
      'Word-count loop from memory',
      'Counting words in chat messages with a dictionary',
      'Looping through a file and counting every word',
    ],
  },
  {
    key: 'rohan',
    displayName: 'Rohan',
    email: 'rohan.demo@elo.app',
    avatarColor: 'indigo',
    role: 'member',
    joinedAt: '2026-12-24T10:05:00.000Z',
    skill: 'UPSC',
    declaredLevel: 'some',
    scores: [5.0, 5.0, 6.7, 8.3, 8.3, 8.3, 8.3],
    minutes: [30, 30, 30, 30, 30, 15, 15],
    notebookTitles: [
      'Mughal administration terms and a rough summary',
      'Comparing mansabdari and jagirdari in a table',
      'Indus river system and its five rivers',
      'Where the Indus tributaries join',
      'Drawing the Indus map from memory',
      'Explaining the Indus map to a friend',
      'Full Indus map from memory',
    ],
  },
  {
    key: 'tanvi',
    displayName: 'Tanvi',
    email: 'tanvi.demo@elo.app',
    avatarColor: 'vermilion',
    role: 'member',
    joinedAt: '2026-12-24T10:10:00.000Z',
    skill: 'Tamil',
    declaredLevel: 'some',
    scores: [5.0, 5.0, 5.0, 5.0, 5.0, 6.7, 6.7],
    minutes: [30, 30, 30, 30, 30, 30, 30],
    notebookTitles: [
      'Reading a Tamil signboard before the Season',
      'Practising a Tamil sentence about a morning train',
      'Reading a Tamil paragraph aloud',
      'Reading a Tamil headline about local trains',
      'Ten Tamil words from memory',
      'Reading a Tamil headline like a news reader',
      'Reading a full Tamil headline smoothly',
    ],
  },
  {
    key: 'kabir',
    displayName: 'Kabir',
    email: 'kabir.demo@elo.app',
    avatarColor: 'sky',
    role: 'member',
    joinedAt: '2026-12-24T10:15:00.000Z',
    skill: 'Cooking',
    declaredLevel: 'some',
    scores: [5.0, 5.0, 5.0, 5.0, 3.3, 5.0, 5.0],
    minutes: [30, 30, 30, 30, 30, 30, 30],
    notebookTitles: [
      'Cooking tomato rice and measuring salt',
      'Sauteing onions for vegetable soup',
      'Vegetable soup and golden onions',
      'Keeping garlic from browning in pasta sauce',
      'Tomato pasta sauce from memory',
      'Rice cooker soup vegetables experiment',
      'Tasting first and cooking garlic slowly',
    ],
  },
  {
    key: 'meera',
    displayName: 'Meera',
    email: 'meera.demo@elo.app',
    avatarColor: 'rose',
    role: 'member',
    joinedAt: '2026-12-24T10:20:00.000Z',
    skill: 'Workout',
    declaredLevel: 'some',
    scores: [5.0, 5.0, 5.0, 3.3, 3.3, 5.0, 5.0],
    minutes: [30, 30, 30, 30, 30, 30, 30],
    notebookTitles: [
      'Squats and a short plank before the Season',
      'Lunges, breathing and balance at home',
      'Three sets of squats and push-ups',
      'Keeping hips still during plank shoulder taps',
      'Workout moves from memory',
      'Terrace workout with music',
      'Three steady full-body rounds',
    ],
  },
  {
    key: 'arjun',
    displayName: 'Arjun',
    email: 'arjun.demo@elo.app',
    avatarColor: 'marigold',
    role: 'member',
    joinedAt: '2026-12-24T10:25:00.000Z',
    skill: 'Sketching',
    declaredLevel: 'some',
    scores: [5.0, 5.0, 5.0, 3.3, 5.0, 3.3, 5.0],
    minutes: [30, 30, 30, 30, 30, 30, 30],
    notebookTitles: [
      'Sketching a cup with a simple shadow',
      'Window plants with light construction lines',
      'Sketching shoes from simple shapes',
      'Fixing thumb and finger proportions in a hand sketch',
      'Mug sketch from memory',
      'Sketching with my left hand',
      'Measuring proportions for a cup and hand',
    ],
  },
  {
    key: 'isha',
    displayName: 'Isha',
    email: 'isha.demo@elo.app',
    avatarColor: 'indigo',
    role: 'member',
    joinedAt: '2026-12-24T10:30:00.000Z',
    skill: 'Reading',
    declaredLevel: 'new',
    scores: [5.0, 5.0, 5.0, 5.0, 3.3, 3.3, 3.3],
    minutes: [30, 30, 30, 30, 30, 30, 30],
    notebookTitles: [
      'Reading a short story before bed',
      'Reading a chapter and noting the problem',
      'First chapter: character and setting',
      'Tracking speakers in a long dialogue',
      'Retelling the opening chapters from memory',
      'Drawing a town map while reading',
      'Finishing a full chapter and keeping notes',
    ],
  },
];

const EXPECTED_LEAGUE: Record<string, number> = {
  Aisha: 85.3,
  Rohan: 78.5,
  Tanvi: 75.3,
  Riya: 69.5,
  Kabir: 66.9,
  Meera: 66.4,
  Arjun: 65.0,
  Isha: 61.9,
};
const EXPECTED_RANK: Record<string, number> = {
  Aisha: 1,
  Rohan: 2,
  Tanvi: 3,
  Riya: 4,
  Kabir: 5,
  Meera: 6,
  Arjun: 7,
  Isha: 8,
};

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

interface AuthUserLite {
  id: string;
  email: string;
}

async function listAllAuthUsers(admin: SupabaseClient): Promise<AuthUserLite[]> {
  const out: AuthUserLite[] = [];
  const perPage = 1000;
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    const users = data.users ?? [];
    for (const user of users) out.push({ id: user.id, email: (user.email ?? '').trim().toLowerCase() });
    if (users.length < perPage) break;
  }
  return out;
}

type DbError = { code?: string; message?: string } | null;

async function must<T = unknown>(label: string, query: PromiseLike<{ data: T | null; error: DbError }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(`${label} failed: ${error.code ?? 'db_error'} ${error.message ?? ''}`.trim());
  return data as T;
}

async function listObjectsRecursive(admin: SupabaseClient, bucket: string, prefix: string): Promise<string[]> {
  const files: string[] = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 3) return;
    const { data, error } = await admin.storage.from(bucket).list(dir, { limit: 1000 });
    if (error || !data) return;
    for (const entry of data) {
      const full = `${dir}/${entry.name}`;
      if (!entry.id) await walk(full, depth + 1);
      else files.push(full);
    }
  };
  await walk(prefix, 0);
  return files;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function tierOf(value: unknown): Tier {
  return value === 0 || value === 1 || value === 2 ? value : 0;
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function line(char = '─'): void {
  console.log(char.repeat(72));
}

interface DemoUser {
  def: DemoMember;
  userId: string;
}

async function resolveDemoUsers(admin: SupabaseClient): Promise<{ users: DemoUser[]; allUsers: AuthUserLite[] }> {
  const allUsers = await listAllAuthUsers(admin);
  const byEmail = new Map(allUsers.map((u) => [u.email, u.id]));
  const users: DemoUser[] = [];
  for (const def of DEMO) {
    const userId = byEmail.get(def.email);
    assert.ok(userId, `demo auth user ${def.email} must exist`);
    users.push({ def, userId: userId! });
  }
  const demoIds = new Set(users.map((u) => u.userId));
  assert.equal(allUsers.filter((u) => DEMO.some((d) => d.email === u.email)).length, 8, 'exactly eight demo emails exist');
  assert.equal(demoIds.size, 8, 'demo users must be eight distinct auth users');
  return { users, allUsers };
}

async function verifyCredentials(users: DemoUser[]): Promise<void> {
  const { url, anonKey } = requireSupabaseAuthEnv();
  const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  for (const user of users) {
    const { data, error } = await anon.auth.signInWithPassword({ email: user.def.email, password: DEMO_PASSWORD });
    assert.ifError(error);
    assert.equal(data.user?.id, user.userId, `${user.def.email} must sign in with the public demo password`);
    await anon.auth.signOut();
  }
  console.log(`✓ Credentials: all eight demo accounts sign in with the shared demo password`);
}

async function resolveCrew(admin: SupabaseClient, users: DemoUser[]) {
  const crews = await must<Array<{ id: string; name: string; code: string; created_by: string | null }>>(
    'crews by name',
    admin.from('crews').select('id, name, code, created_by').eq('name', CREW_NAME),
  );
  assert.equal(crews.length, 1, `exactly one "${CREW_NAME}" crew must exist`);
  const crew = crews[0];
  assert.match(crew.code, CODE_PATTERN, 'crew code must match the 6-char alphabet regex');
  const members = await must<Array<{ crew_id: string; user_id: string; role: string; active: boolean; joined_at: string }>>(
    'crew members',
    admin.from('crew_members').select('crew_id, user_id, role, active, joined_at').eq('crew_id', crew.id),
  );
  assert.equal(crew.code, 'CREW26', 'recreated Hostel Crew code must be CREW26');
  const active = members.filter((m) => m.active);
  assert.equal(members.length, 8, 'Crew must have exactly 8 membership rows');
  assert.equal(active.length, 8, 'Crew must have 8 active members (8/8 = MAX_CREW_MEMBERS)');
  const demoIds = new Set(users.map((u) => u.userId));
  assert.deepEqual(new Set(active.map((m) => m.user_id)), demoIds, 'active members are exactly the eight demo users');
  const riya = users.find((u) => u.def.key === 'riya')!;
  const seenJoined = new Set<string>();
  for (const m of active) {
    const def = users.find((u) => u.userId === m.user_id)!.def;
    assert.equal(m.role, def.role, `${def.displayName} role must be ${def.role}`);
    assert.equal(Date.parse(m.joined_at), Date.parse(def.joinedAt), `${def.displayName} joinedAt`);
    const joinedKey = String(Date.parse(m.joined_at));
    assert.ok(!seenJoined.has(joinedKey), 'joinedAt must be staggered across members');
    seenJoined.add(joinedKey);
  }
  assert.equal(crew.created_by, riya.userId, 'Riya created the Crew');
  return { crew, members: active };
}

/* ------------------------------------------------------------------ */
/* Pure League from DB rows (needs_witness treated as Vouched)          */
/* ------------------------------------------------------------------ */

interface FullSeasonRow {
  userId: string;
  displayName: string;
  eligible: boolean;
  status: string;
  rank: number | null;
  leagueScore: number | null;
  growthIndex: number | null;
  quality: number | null;
  consistency: number | null;
  anchor: number | null;
  proofsCounted: number;
  mostImproved: boolean;
}

async function fullSeasonLeagueFromDb(
  admin: SupabaseClient,
  crewId: string,
  users: DemoUser[],
  pendingMode: 'treat-needs-as-vouched' | 'as-is',
): Promise<FullSeasonRow[]> {
  const userIds = users.map((u) => u.userId);
  const keyByUser = new Map(users.map((u) => [u.userId, u.def.key]));
  const profiles = await must<Array<{ id: string; display_name: string }>>(
    'profiles',
    admin.from('profiles').select('id, display_name').in('id', userIds),
  );
  const nameByUser = new Map(profiles.map((p) => [p.id, p.display_name]));
  const skills = await must<Array<{ id: string; user_id: string }>>(
    'skills',
    admin.from('skills').select('id, user_id').in('user_id', userIds).eq('active', true),
  );
  const skillUser = new Map(skills.map((s) => [s.id, s.user_id]));
  const plans = skills.length
    ? await must<Array<{ skill_id: string; days_of_week: boolean[]; minutes_target: number }>>(
        'plans',
        admin.from('habit_plans').select('skill_id, days_of_week, minutes_target').in('skill_id', skills.map((s) => s.id)),
      )
    : [];
  const plansByUser = new Map<string, { daysOfWeek: boolean[]; minutesTarget: number }>();
  for (const id of userIds) plansByUser.set(id, { daysOfWeek: Array.from({ length: 7 }, () => false), minutesTarget: 0 });
  for (const plan of plans) {
    const userId = skillUser.get(plan.skill_id);
    if (!userId) continue;
    const agg = plansByUser.get(userId)!;
    for (let i = 0; i < 7; i += 1) agg.daysOfWeek[i] = agg.daysOfWeek[i] || Boolean(plan.days_of_week?.[i]);
    agg.minutesTarget = Math.max(agg.minutesTarget, Number(plan.minutes_target) || 0);
  }
  const proofRows = await must<
    Array<{
      id: string;
      checkin_id: string;
      user_id: string;
      proof_date: string;
      is_bonus: boolean | null;
      is_rescue: boolean | null;
      status: string;
      performance_score: number | string | null;
      checks_json: unknown;
      prism_json: unknown;
      created_at: string;
    }>
  >(
    'proofs',
    admin
      .from('proofs')
      .select('id, checkin_id, user_id, proof_date, is_bonus, is_rescue, status, performance_score, checks_json, prism_json, created_at')
      .eq('crew_id', crewId)
      .in('user_id', userIds)
      .gte('proof_date', SEASON_START)
      .lte('proof_date', SEASON_END),
  );
  const checkinIds = [...new Set(proofRows.map((p) => p.checkin_id))];
  const checkins = checkinIds.length
    ? await must<Array<{ id: string; mode: string; is_bonus: boolean; logged_minutes: number }>>(
        'checkins',
        admin.from('checkins').select('id, mode, is_bonus, logged_minutes').in('id', checkinIds),
      )
    : [];
  const checkinById = new Map(checkins.map((c) => [c.id, c]));

  const proofsByUser = new Map<string, LeagueProofInput[]>();
  for (const id of userIds) proofsByUser.set(id, []);
  for (const row of proofRows) {
    const checkin = checkinById.get(row.checkin_id) ?? null;
    const mode = row.is_bonus || checkin?.is_bonus ? 'bonus' : row.is_rescue || checkin?.mode === 'rescue' ? 'rescue' : 'full';
    let status = row.status;
    let score = Number(row.performance_score) || 0;
    let checks: Tier3 = [0, 0, 0];
    if (status === 'scored') {
      const rec = asRecord(row.checks_json);
      checks = [
        tierOf(asRecord(rec?.evidence)?.value),
        tierOf(asRecord(rec?.explain)?.value),
        tierOf(asRecord(rec?.struggle)?.value),
      ];
    } else if (status === 'needs_witness' && pendingMode === 'treat-needs-as-vouched') {
      const tiers = asRecord(asRecord(row.prism_json)?.tiers);
      const resolved = tiers
        ? vouchResult({ rescue: mode === 'rescue', tiers: tiers as unknown as Parameters<typeof vouchResult>[0]['tiers'] })
        : null;
      if (!resolved) continue;
      status = 'scored';
      score = resolved.score;
      checks = resolved.values;
    } else if (status === 'needs_witness' && pendingMode === 'as-is') {
      continue;
    } else {
      continue;
    }
    proofsByUser.get(row.user_id)!.push({
      id: row.id,
      proofDate: row.proof_date,
      sequence: Date.parse(row.created_at) || 0,
      status: status as LeagueProofInput['status'],
      mode,
      score,
      checks,
      minutes: Number(checkin?.logged_minutes ?? 0),
    });
  }
  const leagueMembers: LeagueMemberInput[] = userIds.map((id) => ({
    id,
    plan: plansByUser.get(id)!,
    proofs: proofsByUser.get(id)!,
  }));
  const result = computeSeasonLeague({ asOf: SEASON_END, includeAsOfDay: true, members: leagueMembers });
  return result.members.map((m) => ({
    userId: m.memberId,
    displayName: nameByUser.get(m.memberId) ?? 'Crewmate',
    eligible: m.eligible,
    status: m.status,
    rank: m.rank,
    leagueScore: m.eligible ? m.leagueScore : null,
    growthIndex: m.eligible ? m.growthIndex : null,
    quality: m.eligible ? m.quality : null,
    consistency: m.eligible ? m.consistency : null,
    anchor: m.eligible ? m.anchor : null,
    proofsCounted: m.proofCount,
    mostImproved: m.mostImproved,
  }));
}

function printLeagueRows(rows: FullSeasonRow[], title: string): void {
  console.log(title);
  for (const row of [...rows].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))) {
    console.log(
      `  ${row.rank !== null ? `#${row.rank}` : '–'} ${row.displayName.padEnd(5)} status=${row.status.padEnd(12)} eligible=${row.eligible} ` +
        `League=${row.leagueScore === null ? '—' : row.leagueScore.toFixed(1)} growth=${row.growthIndex?.toFixed(4) ?? '—'} ` +
        `quality=${row.quality?.toFixed(4) ?? '—'} consistency=${row.consistency?.toFixed(4) ?? '—'} proofs=${row.proofsCounted}` +
        `${row.mostImproved ? ' · Most Improved' : ''}`,
    );
  }
}

function assertWorkedExample(rows: FullSeasonRow[], label: string): void {
  assert.equal(rows.length, 8, `${label}: eight rows`);
  const byName = new Map(rows.map((r) => [r.displayName, r]));
  for (const def of DEMO) {
    const row = byName.get(def.displayName);
    assert.ok(row, `${label}: missing ${def.displayName}`);
    assert.equal(row!.eligible, true, `${label}: ${def.displayName} eligible`);
    assert.equal(row!.leagueScore, EXPECTED_LEAGUE[def.displayName], `${label}: ${def.displayName} League Score`);
    assert.equal(row!.rank, EXPECTED_RANK[def.displayName], `${label}: ${def.displayName} rank`);
  }
  const newMembers = DEMO.filter((d) => ['kabir', 'meera', 'arjun', 'isha'].includes(d.key));
  const newRows = rows.filter((r) => newMembers.some((d) => d.displayName === r.displayName));
  assert.deepEqual(
    newRows.map((r) => r.rank).sort((a, b) => Number(a) - Number(b)),
    [5, 6, 7, 8],
    `${label}: new members occupy ranks 5-8`,
  );
  for (const row of newRows) assert.ok(Number(row.leagueScore) < 69.5, `${label}: ${row.displayName} below Riya 69.5`);
  assert.deepEqual(rows.filter((r) => r.mostImproved).map((r) => r.displayName), ['Aisha'], `${label}: Most Improved`);
}

/* ------------------------------------------------------------------ */
/* VOUCH MODE                                                           */
/* ------------------------------------------------------------------ */

async function runVouch(admin: SupabaseClient): Promise<void> {
  const now = new Date();
  const nowIso = now.toISOString();
  const { users } = await resolveDemoUsers(admin);
  const riya = users.find((u) => u.def.key === 'riya')!;
  const tanvi = users.find((u) => u.def.key === 'tanvi')!;
  const appUrl = getEnv().appUrl;
  const { crew } = await resolveCrew(admin, users);
  await verifyCredentials(users);

  const pending = await must<
    Array<{
      id: string;
      proof_date: string;
      status: string;
      performance_score: number | string | null;
      vouched_by: string | null;
      is_baseline: boolean;
      phase_a_json: unknown;
    }>
  >(
    'Tanvi pending proofs',
    admin
      .from('proofs')
      .select('id, proof_date, status, performance_score, vouched_by, is_baseline, phase_a_json')
      .eq('user_id', tanvi.userId)
      .eq('status', 'needs_witness'),
  );
  assert.equal(pending.length, 1, 'Tanvi must have exactly one needs_witness proof before the live Vouch');
  const proof = pending[0];
  const dayIndex = SEASON_DATES.indexOf(proof.proof_date);
  assert.ok(dayIndex >= 0, `pending proof date ${proof.proof_date} must be inside Season 1`);
  assert.ok(
    proofDateFor(now) === proof.proof_date || proofDateFor(now) < SEASON_START || proofDateFor(now) > SEASON_END,
    'pending proof should be on the current Proof Day (or on 2026-12-29 when today is outside Season 1)',
  );
  const expectedScore = tanvi.def.scores[HISTORY_OFFSET + dayIndex];
  const expectedCombo = comboForScore(expectedScore);
  assert.equal(expectedScore, tanvi.def.scores[HISTORY_OFFSET + dayIndex]);
  console.log(`\nVouch demo proof: Tanvi · ${proof.proof_date} (${eventForProofDate(proof.proof_date)}, Issue #${issueNoFor(proof.proof_date)}) · id ${proof.id}`);
  console.log(`  expected after Vouch: score ${expectedScore} from Prism top tiers [${expectedCombo.join(', ')}]`);

  const beforeWitnesses = await must<Array<{ proof_id: string }>>(
    'witnesses before',
    admin.from('witnesses').select('proof_id').eq('proof_id', proof.id),
  );
  assert.equal(beforeWitnesses.length, 0, 'no witness rows before the live Vouch');
  const beforeNotebook = await must<Array<{ id: string }>>(
    'notebook before',
    admin.from('notebook_entries').select('id').eq('proof_id', proof.id),
  );
  assert.equal(beforeNotebook.length, 0, 'no Notebook entry for the needs_witness proof before Vouch');

  // Before Vouch: Tanvi is credited 0 for the unvouched proof in the full-season League.
  const beforeRows = await fullSeasonLeagueFromDb(admin, crew.id, users, 'as-is');
  const tanviBefore = beforeRows.find((r) => r.displayName === 'Tanvi')!;
  assert.ok(tanviBefore.leagueScore !== 75.3, 'unvouched Tanvi must not already have the Vouched 75.3');
  printLeagueRows(beforeRows, 'Full-season League BEFORE Vouch (unvouched proof excluded; asOf 2026-12-29, includeAsOfDay=true):');

  // Live Vouch as Riya (the real service; Riya can Vouch because she is not the author).
  const response = await vouchProof(riya.userId, proof.id, admin);
  assert.equal(response.ok, true);
  assert.equal(response.proofId, proof.id);
  assert.equal(response.action, 'vouch');
  assert.equal(response.proofStatus, 'scored');
  assert.equal(response.resolved, true);
  assert.equal(response.flagCount, 0);
  assert.equal(response.voidThreshold, 2);
  console.log(`✓ vouchProof(Riya, ${proof.id}) → status=${response.proofStatus}, resolved=${response.resolved}, voidThreshold=${response.voidThreshold}`);

  const scored = await must<{
    status: string;
    performance_score: number | string | null;
    checks_json: unknown;
    grid_json: unknown;
    uncertain_json: unknown;
    feedback_json: unknown;
    is_baseline: boolean;
    vouched_by: string | null;
    scored_at: string | null;
    prism_json: unknown;
  }>(
    'vouched proof',
    admin
      .from('proofs')
      .select('status, performance_score, checks_json, grid_json, uncertain_json, feedback_json, is_baseline, vouched_by, scored_at, prism_json')
      .eq('id', proof.id)
      .single(),
  );
  assert.equal(scored.status, 'scored');
  assert.equal(Number(scored.performance_score), expectedScore, 'vouched proof score equals the worked-example score for that day');
  assert.equal(scoreForMode(expectedCombo, 'full'), expectedScore);
  const checksRec = asRecord(scored.checks_json)!;
  assert.deepEqual(
    [tierOf(asRecord(checksRec.evidence)?.value), tierOf(asRecord(checksRec.explain)?.value), tierOf(asRecord(checksRec.struggle)?.value)],
    [...expectedCombo],
    'vouched checks come from the stored Prism top tiers',
  );
  assert.equal(scored.vouched_by, riya.userId, 'vouched_by is Riya');
  assert.ok(scored.scored_at, 'scored_at is set');
  // First scored full proof of Tanvi's Season becomes the Baseline; later days stay non-baseline.
  assert.equal(scored.is_baseline, dayIndex === 0, `is_baseline must be ${dayIndex === 0}`);
  const grid = asRecord(scored.grid_json)!;
  assert.equal(grid.showUp, 2);
  assert.deepEqual([grid.evidence, grid.explain, grid.struggle], [...expectedCombo]);
  assert.ok(grid.growth === 0 || grid.growth === 1 || grid.growth === 2);
  assert.deepEqual(scored.uncertain_json, { evidence: false, explain: false, struggle: false });
  const feedback = asRecord(scored.feedback_json)!;
  assert.ok(typeof feedback.ollieLine === 'string' && feedback.ollieLine.length > 0, 'Vouch builds deterministic feedback');
  assert.ok(typeof asRecord(feedback.perCheck)?.evidence === 'string');

  const witnessRows = await must<Array<{ user_id: string; action: string; reason: string | null }>>(
    'witnesses after',
    admin.from('witnesses').select('user_id, action, reason').eq('proof_id', proof.id),
  );
  assert.equal(witnessRows.length, 1, 'exactly one witness row after Vouch');
  assert.deepEqual(witnessRows[0], { user_id: riya.userId, action: 'vouch', reason: null });

  const notebook = await must<Array<{ title: string; status: string; proof_id: string }>>(
    'notebook after',
    admin.from('notebook_entries').select('title, status, proof_id').eq('proof_id', proof.id),
  );
  assert.equal(notebook.length, 1, 'Vouch creates one Notebook entry for the proof');
  const expectedTitle = String(asRecord(proof.phase_a_json)?.notebook_title ?? '');
  assert.equal(notebook[0].title, expectedTitle, 'Notebook title comes from phase_a_json.notebook_title');
  const allNb = await must<Array<{ proof_id: string; title: string; status: string }>>(
    'all notebook',
    admin.from('notebook_entries').select('proof_id, title, status').eq('user_id', tanvi.userId),
  );
  const tanviProofs = await must<
    Array<{ id: string; proof_date: string; event_type: EventType; created_at: string; status: string; checks_json: unknown; source_proof_ids: string[] | null }>
  >(
    'tanvi proofs',
    admin
      .from('proofs')
      .select('id, proof_date, event_type, created_at, status, checks_json, source_proof_ids')
      .eq('user_id', tanvi.userId)
      .eq('status', 'scored'),
  );
  const entryInputs = allNb.map((e) => {
    const p = tanviProofs.find((row) => row.id === e.proof_id)!;
    return { proofId: e.proof_id, proofDate: p.proof_date, sequence: Date.parse(p.created_at), event: p.event_type, title: e.title };
  });
  const transitions = tanviProofs.map((p) => ({
    id: p.id,
    proofDate: p.proof_date,
    sequence: Date.parse(p.created_at),
    event: p.event_type,
    explain: tierOf(asRecord(asRecord(p.checks_json)?.explain)?.value),
    sourceProofIds: p.source_proof_ids ?? [],
  }));
  const derivedForNew = deriveNotebookStatus(proof.id, entryInputs, transitions);
  // Vouch recomputes Notebook statuses from all scored proofs, so the newly created entry
  // already reflects any later From Memory / Before & After transition that references it.
  assert.equal(
    notebook[0].status,
    derivedForNew,
    'Vouched Notebook status must equal deriveNotebookStatus (later transitions replayed)',
  );
  assert.equal(allNb.length, 7, 'Tanvi has 7 Notebook entries after Vouch (one per scored proof)');
  console.log(`✓ Notebook entry created: "${notebook[0].title}" [${notebook[0].status}] · Tanvi entries=${allNb.length}`);

  // Full-season worked example AFTER Vouch: all 56 proofs are scored (including history days).
  const afterRows = await fullSeasonLeagueFromDb(admin, crew.id, users, 'treat-needs-as-vouched');
  printLeagueRows(afterRows, 'Full-season League AFTER Vouch (all 56 proofs scored; asOf 2026-12-29, includeAsOfDay=true):');
  assertWorkedExample(afterRows, 'post-Vouch worked example');
  console.log('✓ Worked example: Aisha 85.3 (#1, Most Improved) · Rohan 78.5 (#2) · Tanvi 75.3 (#3) · Riya 69.5 (#4) · Kabir 66.9 (#5) · Meera 66.4 (#6) · Arjun 65.0 (#7) · Isha 61.9 (#8)');

  // Live reads after Vouch.
  const overview = await getCrewOverview(riya.userId, admin, now);
  const overviewProofDay = proofDateFor(now);
  console.log(
    `\nLive getCrewOverview(Riya, now=${nowIso}; Proof Day ${overview.season.proofDate}, day ${overview.season.day}): ` +
      `League shown = ${overview.league.rows.map((r) => `${r.displayName}:${r.leagueScore === null ? r.status : r.leagueScore}`).join(', ')}`,
  );
  if (overviewProofDay === proof.proof_date && overview.feed) {
    const tanviFeed = overview.feed.find((item) => item.userId === tanvi.userId);
    assert.ok(tanviFeed, 'Tanvi feed item present today');
    assert.equal(tanviFeed!.status, 'scored', 'feed shows Tanvi proof as scored after Vouch');
    assert.equal(tanviFeed!.proofScore, expectedScore, 'feed shows the Vouched score');
    assert.equal(tanviFeed!.vouchedByDisplayName, 'Riya', 'feed shows Riya as the voucher');
    assert.equal(tanviFeed!.canVouch, false, 'Vouch is no longer offered');
    console.log(`✓ Live feed (today = vouch day): Tanvi status=scored score=${tanviFeed!.proofScore} vouchedBy=${tanviFeed!.vouchedByDisplayName} canVouch=${tanviFeed!.canVouch}`);
  } else {
    console.log(`  note: actual Proof Day ${overviewProofDay} differs from the seeded Vouch day ${proof.proof_date}; live feed check skipped (clamped seed).`);
  }

  const tanviSkill = await getSkillOverview(tanvi.userId, admin, DAY5_NOW);
  assert.equal(tanviSkill.practiceLog.length, 5);
  assert.equal(tanviSkill.practiceLog.filter((e) => e.dayStatus === 'scored').length, 5, 'Tanvi practice log shows 5 scored Season days after Vouch');
  assert.equal(tanviSkill.notebook.length, 7, 'Tanvi notebook includes 2 history + 5 Season entries after Vouch');
  console.log(
    `✓ getSkillOverview(Tanvi, as of 2026-12-29): quality ${tanviSkill.stats.proofQuality} · growth ${tanviSkill.stats.growthIndex} · consistency ${tanviSkill.stats.consistency} · ` +
      `logs=${tanviSkill.practiceLog.length} (scored ${tanviSkill.practiceLog.filter((e) => e.dayStatus === 'scored').length}) · notebook=${tanviSkill.notebook.length}`,
  );

  console.log('');
  line('═');
  console.log('LIVE VOUCH VERIFICATION PASSED');
  console.log(`  proof ${proof.id} · Tanvi ${proof.proof_date}: scored ${expectedScore} by Riya · Notebook "${notebook[0].title}" created`);
  console.log('  full-season League: Aisha 85.3 · Rohan 78.5 · Tanvi 75.3 · Riya 69.5 · Kabir 66.9 · Meera 66.4 · Arjun 65.0 · Isha 61.9');
  line('═');
  console.log('This Vouch mutated the demo data. Restore the clean unvouched state with:');
  console.log('  bun scripts/seed-demo.ts --apply');
  console.log('Then verify the final state with:');
  console.log('  bun scripts/verify-demo-seed.ts');
}

/* ------------------------------------------------------------------ */
/* FINAL STATE MODE                                                     */
/* ------------------------------------------------------------------ */

async function runFinal(admin: SupabaseClient): Promise<void> {
  const now = new Date();
  const nowIso = now.toISOString();
  const { users, allUsers } = await resolveDemoUsers(admin);
  const userByKey = new Map(users.map((u) => [u.def.key, u]));
  const riya = userByKey.get('riya')!;
  const aisha = userByKey.get('aisha')!;
  const tanvi = userByKey.get('tanvi')!;
  const appUrl = getEnv().appUrl;

  console.log(`Elo - Hostel Crew demo - FINAL STATE VERIFICATION (now ${nowIso})\n`);
  await verifyCredentials(users);
  const { crew, members } = await resolveCrew(admin, users);
  const invite = buildInvite(crew.code);
  console.log(
    `✓ Crew "${CREW_NAME}" id=${crew.id} code=${crew.code} · ${members.length} active members (8/8 MAX; Riya admin, 7 members) · ${invite.url}`,
  );

  /* ---------- Vouch day ---------- */
  const currentProofDay = proofDateFor(now);
  const vouchDate = SEASON_DATES.includes(currentProofDay) ? currentProofDay : SEASON_END;
  const vouchIndex = SEASON_DATES.indexOf(vouchDate);
  const inSeasonNow = currentProofDay === vouchDate;
  if (!inSeasonNow) {
    console.log(`  note: actual Proof Day ${currentProofDay} is outside Season 1; expected Vouch date clamped to ${vouchDate}.`);
  }

  /* ---------- Profiles, skills, plans ---------- */
  const profiles = await must<Array<{ id: string; display_name: string; ollie_lang: string; avatar_color: string; active_skill_id: string | null; onboarded_at: string | null; season_anchor_date?: string | null }>>(
    'profiles',
    admin.from('profiles').select('id, display_name, ollie_lang, avatar_color, active_skill_id, onboarded_at, season_anchor_date').in('id', users.map((u) => u.userId)),
  );
  assert.equal(profiles.length, 8);
  const skills = await must<Array<{ id: string; user_id: string; name: string; declared_level: string; ladder_json: unknown; focus_milestone: string | null; active: boolean }>>(
    'skills',
    admin.from('skills').select('id, user_id, name, declared_level, ladder_json, focus_milestone, active').in('user_id', users.map((u) => u.userId)),
  );
  assert.equal(skills.length, 8, '8 skills total for demo users');
  const plans = await must<Array<{ id: string; skill_id: string; user_id: string; days_of_week: boolean[]; minutes_target: number; preferred_time: string; if_then_text: string; cue_after: string | null; cue_place: string | null }>>(
    'plans',
    admin.from('habit_plans').select('id, skill_id, user_id, days_of_week, minutes_target, preferred_time, if_then_text, cue_after, cue_place').in('user_id', users.map((u) => u.userId)),
  );
  assert.equal(plans.length, 8, '8 habit plans total for demo users');

  const skillByUser = new Map<string, (typeof skills)[number]>();
  for (const user of users) {
    const def = user.def;
    const profile = profiles.find((p) => p.id === user.userId)!;
    assert.equal(profile.display_name, def.displayName);
    assert.equal(profile.avatar_color, def.avatarColor);
    assert.equal(profile.ollie_lang, OLLIE_LANG);
    assert.ok(profile.onboarded_at, 'onboarded_at must be set');
    assert.equal(profile.season_anchor_date, SEASON_START, 'demo Season anchor is 2026-12-25');
    const userSkills = skills.filter((s) => s.user_id === user.userId);
    assert.equal(userSkills.length, 1, `${def.displayName} has exactly 1 skill`);
    const skill = userSkills[0];
    assert.equal(skill.active, true);
    assert.equal(skill.name, def.skill);
    assert.equal(skill.declared_level, def.declaredLevel);
    assert.equal(profile.active_skill_id, skill.id, 'active_skill_id points at the skill');
    const ladder = skill.ladder_json as Ladder;
    assert.equal(ladder.source, 'template', 'ladder is a truthful template ladder');
    assert.equal(ladder.levels.length, 5);
    const expectedFocus = defaultFocusFor(ladder, def.declaredLevel);
    assert.equal(skill.focus_milestone, expectedFocus, 'focus_milestone = defaultFocusFor(ladder, declaredLevel)');
    assert.ok(ladder.levels.flatMap((l) => l.canDo).includes(skill.focus_milestone ?? ''), 'focus is a can-do statement on the ladder');
    const userPlans = plans.filter((p) => p.skill_id === skill.id);
    assert.equal(userPlans.length, 1, 'one plan per skill');
    const plan = userPlans[0];
    assert.equal(plan.user_id, user.userId);
    assert.deepEqual(plan.days_of_week, ALL_DAYS, 'plan runs all 7 days');
    assert.equal(plan.minutes_target, MINUTES_TARGET);
    assert.equal(plan.preferred_time, PREFERRED_TIME);
    assert.equal(plan.if_then_text, composeIfThen(CUE_PLACE, CUE_AFTER, MINUTES_TARGET, def.skill));
    assert.equal(plan.cue_after, CUE_AFTER);
    assert.equal(plan.cue_place, CUE_PLACE);
    skillByUser.set(user.userId, skill);
  }
  const newMemberExpectations: Array<[DemoMember['key'], string, string, DeclaredLevel]> = [
    ['kabir', 'kabir.demo@elo.app', 'Cooking', 'some'],
    ['meera', 'meera.demo@elo.app', 'Workout', 'some'],
    ['arjun', 'arjun.demo@elo.app', 'Sketching', 'some'],
    ['isha', 'isha.demo@elo.app', 'Reading', 'new'],
  ];
  for (const [key, email, skillName, level] of newMemberExpectations) {
    const def = userByKey.get(key)!.def;
    assert.equal(def.email, email, `${key} email`);
    assert.equal(def.skill, skillName, `${key} skill`);
    assert.equal(def.declaredLevel, level, `${key} declared level`);
    assert.equal(def.role, 'member', `${key} role`);
    assert.equal(skillByUser.get(userByKey.get(key)!.userId)?.name, skillName, `${key} skill row`);
    assert.equal(skillByUser.get(userByKey.get(key)!.userId)?.declared_level, level, `${key} skill level row`);
  }
  console.log('✓ Profiles/skills/plans: 8 onboarded profiles (8 skills incl. new Kabir/Cooking, Meera/Workout, Arjun/Sketching, Isha/Reading; Rohan declared some), 8 template ladders, 8 plans (7 days, 30 min, 19:30)');

  /* ---------- Check-ins ---------- */
  const checkins = await must<Array<{ id: string; user_id: string; skill_id: string; proof_date: string; mode: string; is_bonus: boolean; logged_minutes: number; log_note: string | null; photo_path: string | null; re_record_used: boolean }>>(
    'checkins',
    admin.from('checkins').select('id, user_id, skill_id, proof_date, mode, is_bonus, logged_minutes, log_note, photo_path, re_record_used').in('user_id', users.map((u) => u.userId)),
  );
  assert.equal(checkins.length, 56, '56 check-ins total (8 members x 7 days)');
  const checkinById = new Map(checkins.map((c) => [c.id, c]));
  const checkinByUserDate = new Map(checkins.map((c) => [`${c.user_id}|${c.proof_date}`, c]));
  for (const user of users) {
    const expectedPhotoDates = photoDatesFor(user.def.key);
    for (let d = 0; d < ALL_DATES.length; d += 1) {
      const date = ALL_DATES[d];
      const c = checkinByUserDate.get(`${user.userId}|${date}`);
      assert.ok(c, `check-in for ${user.def.displayName} ${date}`);
      assert.equal(c!.skill_id, skillByUser.get(user.userId)!.id);
      assert.equal(c!.mode, 'full');
      assert.equal(c!.is_bonus, false);
      assert.equal(c!.logged_minutes, user.def.minutes[d], `${user.def.displayName} ${date} minutes`);
      assert.equal(c!.re_record_used, false);
      assert.ok(c!.log_note && c!.log_note.trim().length > 3, 'realistic log note');
      if (expectedPhotoDates.includes(date)) {
        assert.equal(c!.photo_path, practicePhotoPath(user.userId, date, c!.id, 'jpg'), 'photo path convention');
      } else {
        assert.equal(c!.photo_path, null, `${user.def.displayName} ${date} has no photo`);
      }
    }
  }
  console.log('✓ Check-ins: 56 (8 members x 7 days Dec 23-29, full, non-bonus, minutes per schedule; photos on Dec 24 + Dec 29 for all, Dec 26 for Riya + Aisha)');

  /* ---------- Proofs ---------- */
  const proofs = await must<
    Array<{
      id: string;
      checkin_id: string;
      user_id: string;
      crew_id: string;
      issue_no: number;
      proof_date: string;
      event_type: EventType;
      is_baseline: boolean;
      is_bonus: boolean;
      is_rescue: boolean;
      status: string;
      error_code: string | null;
      audio_path: string | null;
      audio_seconds: number | string | null;
      answer_audio_path: string | null;
      question_audio_path: string | null;
      transcript: string | null;
      transcript_lang: string | null;
      source_proof_ids: string[] | null;
      phase_a_json: unknown;
      quotes_json: unknown;
      prism_json: unknown;
      performance_score: number | string | null;
      checks_json: unknown;
      grid_json: unknown;
      uncertain_json: unknown;
      feedback_json: unknown;
      share_quotes_json: unknown;
      vouched_by: string | null;
      flag_count: number;
      model_ids: unknown;
      request_ids: unknown;
      created_at: string;
      scored_at: string | null;
    }>
  >(
    'proofs',
    admin
      .from('proofs')
      .select(
        'id, checkin_id, user_id, crew_id, issue_no, proof_date, event_type, is_baseline, is_bonus, is_rescue, status, error_code, audio_path, audio_seconds, answer_audio_path, question_audio_path, transcript, transcript_lang, source_proof_ids, phase_a_json, quotes_json, prism_json, performance_score, checks_json, grid_json, uncertain_json, feedback_json, share_quotes_json, vouched_by, flag_count, model_ids, request_ids, created_at, scored_at',
      )
      .in('user_id', users.map((u) => u.userId)),
  );
  assert.equal(proofs.length, 56, '56 proofs total (8 members x 7 days)');
  assert.equal(proofs.filter((p) => p.status === 'scored').length, 55, '55 scored proofs');
  const needsProofs = proofs.filter((p) => p.status === 'needs_witness');
  assert.equal(needsProofs.length, 1, 'exactly 1 needs_witness proof');
  const needsProof = needsProofs[0];
  assert.equal(needsProof.user_id, tanvi.userId, 'needs_witness proof belongs to Tanvi');
  assert.equal(needsProof.proof_date, vouchDate, `needs_witness proof is on the current Proof Day (${vouchDate})`);

  const proofByUserDate = new Map(proofs.map((p) => [`${p.user_id}|${p.proof_date}`, p]));
  const scoredByUser = new Map<string, typeof proofs>();
  for (const user of users) scoredByUser.set(user.userId, []);
  for (const p of proofs) {
    assert.equal(p.crew_id, crew.id, 'every proof belongs to Hostel Crew');
    if (p.status === 'scored') {
      scoredByUser.get(p.user_id)!.push(p);
      assert.equal(p.vouched_by, null, 'clean state has no Vouch');
      assert.equal(p.error_code, null);
    }
  }
  for (const list of scoredByUser.values()) list.sort((a, b) => a.proof_date.localeCompare(b.proof_date));

  for (const user of users) {
    const def = user.def;
    const skillId = skillByUser.get(user.userId)!.id;
    const userScored = scoredByUser.get(user.userId)!;
    const expectedScoredDays = ALL_DATES.length - (def.key === 'tanvi' ? 1 : 0);
    assert.equal(userScored.length, expectedScoredDays, `${def.displayName} scored proof count`);
    const seasonProofDates = new Set(SEASON_DATES);
    const userScoredSeason = userScored.filter((p) => seasonProofDates.has(p.proof_date));
    assert.ok(userScoredSeason.length >= 4, `${def.displayName} Season scored proof count`);

    const growthAll = deriveGrowthTiles(
      userScored.map((p) => ({
        id: p.id,
        proofDate: p.proof_date,
        sequence: Date.parse(p.created_at),
        status: 'scored' as const,
        mode: 'full' as const,
        score: Number(p.performance_score),
      })),
    );
    const growthAllById = new Map(growthAll.map((g) => [g.proofId, g.growthTile]));
    const growthSeason = deriveGrowthTiles(
      userScoredSeason.map((p) => ({
        id: p.id,
        proofDate: p.proof_date,
        sequence: Date.parse(p.created_at),
        status: 'scored' as const,
        mode: 'full' as const,
        score: Number(p.performance_score),
      })),
    );
    const growthSeasonById = new Map(growthSeason.map((g) => [g.proofId, g.growthTile]));
    const firstSeasonScoredDate = userScoredSeason[0].proof_date;

    for (let d = 0; d < ALL_DATES.length; d += 1) {
      const date = ALL_DATES[d];
      const isHistory = d < HISTORY_OFFSET;
      const seasonIndex = d - HISTORY_OFFSET;
      const seasonDay = seasonIndex + 1;
      const event = eventForProofDate(date);
      const proof = proofByUserDate.get(`${user.userId}|${date}`);
      assert.ok(proof, `proof for ${def.displayName} ${date}`);
      const p = proof!;
      const target = def.scores[d];
      const combo = comboForScore(target);
      const isNeeds = def.key === 'tanvi' && date === vouchDate;
      assert.equal(p.issue_no, issueNoFor(date), `${def.displayName} ${date} issue_no`);
      assert.equal(p.issue_no, isHistory ? 1 : seasonDay);
      assert.equal(p.event_type, event);
      if (isHistory) assert.equal(p.event_type, 'teach_it', 'history days use teach_it');
      assert.equal(p.is_bonus, false);
      assert.equal(p.is_rescue, false);
      assert.equal(p.flag_count, 0);
      assert.equal(p.transcript_lang, OLLIE_LANG);
      assert.equal(p.audio_path, null);
      assert.equal(p.answer_audio_path, null);
      assert.equal(p.question_audio_path, null);
      assert.equal(p.audio_seconds, null);
      assert.deepEqual(p.model_ids, ['demo-seed']);
      assert.deepEqual(p.request_ids, []);
      assert.equal(p.checkin_id, checkinByUserDate.get(`${user.userId}|${date}`)!.id);
      assert.equal(checkinById.get(p.checkin_id)!.skill_id, skillId);
      assert.equal(Date.parse(p.created_at), Date.parse(`${date}T13:30:00.000Z`), 'created_at = 19:00 IST');
      assert.ok(p.transcript, 'transcript present');
      const words = wordCount(p.transcript!);
      assert.ok(words >= 20 && words <= 40, `${def.displayName} ${date} transcript words = ${words}`);

      const quotes = asRecord(p.quotes_json)!;
      const evidenceQuote = String(quotes.evidence ?? '');
      const struggleQuote = String(quotes.struggle ?? '');
      assert.ok(evidenceQuote.length > 0 && p.transcript!.includes(evidenceQuote), 'evidence quote is a verbatim substring');
      assert.ok(struggleQuote.length > 0 && p.transcript!.includes(struggleQuote), 'struggle quote is a verbatim substring');
      assert.ok(evidenceQuote.length <= 105 && struggleQuote.length <= 105, 'quotes <= 105 chars');
      const shareQuotes = (p.share_quotes_json as string[]) ?? [];
      assert.ok(Array.isArray(shareQuotes) && shareQuotes.length >= 2 && shareQuotes.length <= 3, '2-3 share quotes');
      assert.equal(new Set(shareQuotes).size, shareQuotes.length, 'share quotes unique');
      for (const q of shareQuotes) assert.ok(typeof q === 'string' && q.length > 0 && p.transcript!.includes(q), `share quote verbatim: ${q}`);

      const phaseA = asRecord(p.phase_a_json)!;
      assert.equal(phaseA.prompt_version, 'demo-seed');
      const followup = asRecord(phaseA.followup)!;
      assert.ok(typeof followup.text_en === 'string' && followup.text_en.length > 0);
      assert.ok(typeof followup.text_native === 'string' && followup.text_native.length > 0);
      assert.ok(typeof followup.target_gap === 'string' && followup.target_gap.length > 0);
      const notebookTitle = String(phaseA.notebook_title ?? '');
      assert.ok(notebookTitle.length >= 1 && notebookTitle.length <= 60);
      assert.equal(notebookTitle, def.notebookTitles[d], `${def.displayName} ${date} notebook title`);

      const expectedSources: string[] = [];
      if (!isHistory && event === 'from_memory') {
        for (let j = HISTORY_OFFSET; j < d; j += 1) {
          const candidate = proofByUserDate.get(`${user.userId}|${ALL_DATES[j]}`)!;
          if (candidate.status === 'scored') expectedSources.push(candidate.id);
        }
      } else if (!isHistory && event === 'before_after') {
        expectedSources.push(proofByUserDate.get(`${user.userId}|${SEASON_START}`)!.id);
      }
      assert.deepEqual(p.source_proof_ids ?? [], expectedSources, `${def.displayName} ${date} source_proof_ids`);
      if (event === 'before_after') {
        const note = String(phaseA.comparison_note ?? '');
        assert.ok(note.length > 0 && wordCount(note) <= 20, 'Before & After has a <=20-word comparison note');
      } else {
        assert.equal(phaseA.comparison_note, null, `${def.displayName} ${date} must not have a comparison note`);
      }

      if (isNeeds) {
        assert.equal(p.status, 'needs_witness');
        assert.equal(p.performance_score, null);
        assert.equal(p.checks_json, null);
        assert.equal(p.grid_json, null);
        assert.equal(p.uncertain_json, null);
        assert.equal(p.feedback_json, null);
        assert.equal(p.scored_at, null);
        assert.equal(p.is_baseline, false);
        assert.equal(p.vouched_by, null);
        const prism = asRecord(p.prism_json)!;
        assert.equal(prism.generation, 'prism');
        assert.equal(prism.prompt_version, 'demo-seed');
        assert.deepEqual(prism.safety, { on_task: 0.94, prompt_injection: 0.01, harassment_nsfw: 0.01 });
        const tiers = asRecord(prism.tiers)!;
        const tiersTop = [tierOf(asRecord(tiers.evidence)?.top), tierOf(asRecord(tiers.explain)?.top), tierOf(asRecord(tiers.struggle)?.top)];
        assert.deepEqual(tiersTop, [...combo], 'Prism top tiers equal the worked-example combo for that day');
        for (const key of ['evidence', 'explain', 'struggle'] as const) {
          const t = asRecord(tiers[key])!;
          assert.equal(t.pTop, 0.9);
          assert.equal(tierOf(t.top), combo[['evidence', 'explain', 'struggle'].indexOf(key)]);
          const probs = asRecord(t.probs)!;
          const sum = ['0', '1', '2'].reduce((acc, k) => acc + Number(probs[k] ?? 0), 0);
          assert.ok(Math.abs(sum - 1) < 1e-9, 'tier probabilities sum to 1');
          assert.ok(Math.abs(Number(probs[String(t.top)]) - 0.9) < 1e-9, '~0.9 on the top tier');
        }
        const vouched = vouchResult({ rescue: false, tiers: tiers as unknown as Parameters<typeof vouchResult>[0]['tiers'] });
        assert.ok(vouched);
        assert.equal(vouched!.score, target, 'Vouch would yield the worked-example score for that day');
        assert.deepEqual(vouched!.values, [...combo]);
        continue;
      }

      // Scored proof.
      assert.equal(p.status, 'scored');
      assert.equal(Date.parse(p.scored_at ?? ''), Date.parse(`${date}T13:30:00.000Z`), 'scored_at = created_at = 19:00 IST');
      assert.equal(Number(p.performance_score), target, `${def.displayName} ${date} performance_score`);
      if (isHistory) {
        assert.equal(p.is_baseline, false, `${def.displayName} history day must not be baseline`);
        assert.equal(target, 5.0, 'history day score 5.0');
      } else {
        assert.equal(p.is_baseline, date === firstSeasonScoredDate, `${def.displayName} ${date} baseline flag`);
      }
      const checks = asRecord(p.checks_json)!;
      const values: Tier3 = [
        tierOf(asRecord(checks.evidence)?.value),
        tierOf(asRecord(checks.explain)?.value),
        tierOf(asRecord(checks.struggle)?.value),
      ];
      assert.deepEqual(values, [...combo], 'checks match the worked-example combo');
      assert.equal(proofScore(values[0], values[1], values[2]), target);
      assert.equal(asRecord(checks.evidence)?.uncertain, false);
      assert.equal(asRecord(checks.explain)?.uncertain, false);
      assert.equal(asRecord(checks.struggle)?.uncertain, false);
      assert.equal(asRecord(checks.evidence)?.quote, evidenceQuote);
      assert.equal(asRecord(checks.explain)?.quote, null);
      assert.equal(asRecord(checks.struggle)?.quote, struggleQuote);
      assert.deepEqual(p.uncertain_json, { evidence: false, explain: false, struggle: false });

      const grid = asRecord(p.grid_json)!;
      assert.deepEqual(
        grid,
        {
          showUp: showUpTile('full', def.minutes[d], MINUTES_TARGET),
          evidence: combo[0],
          explain: combo[1],
          struggle: combo[2],
          growth: isHistory ? growthAllById.get(p.id) : growthSeasonById.get(p.id),
        },
        `${def.displayName} ${date} stored grid incl. derived growth`,
      );

      const feedback = asRecord(p.feedback_json)!;
      assert.ok(typeof feedback.ollieLine === 'string' && feedback.ollieLine.length > 10, 'ollieLine');
      const perCheck = asRecord(feedback.perCheck)!;
      assert.ok(typeof perCheck.evidence === 'string' && typeof perCheck.explain === 'string' && typeof perCheck.struggle === 'string');
      if (event === 'before_after') assert.equal(feedback.beforeAfterNote, phaseA.comparison_note);
      else assert.equal(feedback.beforeAfterNote, null);
    }
  }
  console.log(
    '✓ Proofs: 56 (55 scored + 1 needs_witness for Tanvi on the current Proof Day). History (Dec 23-24, teach_it, issue 1, non-baseline, 5.0/30) + Season (Dec 25-29) transcripts, quotes, grids/growth, baseline flags, source ids, Prism tiers all verified',
  );
  console.log(`  Vouch demo proof id: ${needsProof.id} · ${needsProof.proof_date} (${eventForProofDate(needsProof.proof_date)}) · ${appUrl}${PAGES.vouch(needsProof.id)}`);

  /* ---------- Notebook ---------- */
  const notebook = await must<Array<{ id: string; user_id: string; proof_id: string; title: string; status: string; created_at: string }>>(
    'notebook',
    admin.from('notebook_entries').select('id, user_id, proof_id, title, status, created_at').in('user_id', users.map((u) => u.userId)),
  );
  const scoredProofs = proofs.filter((p) => p.status === 'scored');
  assert.equal(notebook.length, 55, '55 Notebook entries = scored proofs (56 - 1 needs_witness)');
  assert.equal(notebook.length, scoredProofs.length, 'Notebook entries = scored proofs (55)');
  assert.deepEqual(new Set(notebook.map((n) => n.proof_id)), new Set(scoredProofs.map((p) => p.id)), 'one Notebook entry per scored proof, none for needs_witness');
  for (const user of users) {
    const userEntries = notebook.filter((n) => n.user_id === user.userId);
    const userScored = scoredProofs.filter((p) => p.user_id === user.userId);
    const expectedEntries = ALL_DATES.length - (user.def.key === 'tanvi' ? 1 : 0);
    assert.equal(userEntries.length, expectedEntries, `${user.def.displayName} Notebook entries`);
    const entryInputs = userEntries.map((e) => {
      const p = proofs.find((row) => row.id === e.proof_id)!;
      return { proofId: e.proof_id, proofDate: p.proof_date, sequence: Date.parse(p.created_at), event: p.event_type, title: e.title };
    });
    const transitions = userScored.map((p) => ({
      id: p.id,
      proofDate: p.proof_date,
      sequence: Date.parse(p.created_at),
      event: p.event_type,
      explain: tierOf(asRecord(asRecord(p.checks_json)?.explain)?.value),
      sourceProofIds: p.source_proof_ids ?? [],
    }));
    const statuses: string[] = [];
    for (const e of userEntries.sort((a, b) => a.created_at.localeCompare(b.created_at))) {
      const p = proofs.find((row) => row.id === e.proof_id)!;
      const expected = deriveNotebookStatus(e.proof_id, entryInputs, transitions);
      assert.equal(e.status, expected, `${user.def.displayName} Notebook status for "${e.title}" must equal deriveNotebookStatus`);
      const dateIndex = ALL_DATES.indexOf(p.proof_date);
      assert.ok(dateIndex >= 0, 'notebook proof date inside Dec 23-29');
      assert.equal(e.title, user.def.notebookTitles[dateIndex], `${user.def.displayName} ${p.proof_date} notebook title`);
      assert.equal(e.title, String(asRecord(p.phase_a_json)?.notebook_title ?? ''));
      statuses.push(`${e.title} [${e.status}]`);
    }
    console.log(`✓ Notebook ${user.def.displayName} (${userEntries.length}): ${statuses.join(' · ')}`);
  }

  /* ---------- Share cards + public landing (2) ---------- */
  const cards = await must<
    Array<{
      id: string;
      proof_id: string;
      user_id: string;
      issue_no: number;
      proof_date: string;
      event_type: string;
      proof_score: number | string;
      card_quote: string;
      sharer_name: string;
      skill_name: string | null;
      streak: number;
      beat_k: number | null;
      beat_of: number | null;
    }>
  >(
    'share cards',
    admin
      .from('share_cards')
      .select('id, proof_id, user_id, issue_no, proof_date, event_type, proof_score, card_quote, sharer_name, skill_name, streak, beat_k, beat_of')
      .in('user_id', users.map((u) => u.userId)),
  );
  assert.equal(cards.length, 2, 'exactly 2 share cards for demo users');
  const riyaDay2Proof = proofByUserDate.get(`${riya.userId}|2026-12-26`)!;
  const aishaDay2Proof = proofByUserDate.get(`${aisha.userId}|2026-12-26`)!;
  const aishaDay2Quote = AISHA_DAY2_QUOTE;
  const riyaCardRow = cards.find((c) => c.user_id === riya.userId);
  const aishaCardRow = cards.find((c) => c.user_id === aisha.userId);
  assert.ok(riyaCardRow, 'Riya share card exists');
  assert.ok(aishaCardRow, 'Aisha share card exists');
  assert.notEqual(riyaCardRow!.id, aishaCardRow!.id, 'two distinct card ids');
  for (const row of [riyaCardRow!, aishaCardRow!]) {
    assert.match(row.id, SHARE_CARD_ID_PATTERN);
    assert.equal(row.proof_date, '2026-12-26');
    assert.equal(row.issue_no, 2);
    assert.equal(row.event_type, 'tricky_bit');
    assert.equal(Number(row.proof_score), 6.7);
    assert.equal(row.streak, 4, 'streak on Dec 26 includes Dec 23-26');
    assert.equal(row.beat_k, 5, 'Riya/Aisha beat 5 of 7 crewmates on Dec 26');
    assert.equal(row.beat_of, 7, 'crew size 8 => beat of 7');
  }
  assert.equal(riyaCardRow!.proof_id, riyaDay2Proof.id, 'Riya card belongs to Season Day 2 (tricky_bit, 6.7)');
  assert.equal(riyaCardRow!.user_id, riya.userId);
  assert.equal(riyaCardRow!.card_quote, RIYA_DAY2_QUOTE);
  assert.equal(riyaCardRow!.sharer_name, 'Riya');
  assert.equal(riyaCardRow!.skill_name, 'Guitar');
  assert.equal(aishaCardRow!.proof_id, aishaDay2Proof.id, 'Aisha card belongs to Season Day 2 (tricky_bit, 6.7)');
  assert.equal(aishaCardRow!.user_id, aisha.userId);
  assert.equal(aishaCardRow!.card_quote, aishaDay2Quote);
  assert.equal(aishaCardRow!.sharer_name, 'Aisha');
  assert.equal(aishaCardRow!.skill_name, 'Python');

  const riyaPublicCard = await getPublicShareCard(riyaCardRow!.id, admin);
  assert.ok(riyaPublicCard, 'Riya public share card must resolve');
  assert.equal(riyaPublicCard!.cardId, riyaCardRow!.id);
  assert.equal(riyaPublicCard!.quote, RIYA_DAY2_QUOTE);
  assert.equal(riyaPublicCard!.sharerName, 'Riya');
  assert.equal(riyaPublicCard!.skillName, 'Guitar');
  assert.equal(riyaPublicCard!.proofScore, 6.7);
  assert.equal(riyaPublicCard!.issueNo, 2);
  assert.equal(riyaPublicCard!.event, 'tricky_bit');
  assert.equal(riyaPublicCard!.capped, false);
  assert.equal(riyaPublicCard!.isRescue, false);
  assert.ok(riyaPublicCard!.practicePhotoUrl, 'Riya public card must carry a signed practice photo URL');
  assert.ok(riyaPublicCard!.practicePhotoUrl!.includes(PRACTICE_PHOTO_BUCKET) || riyaPublicCard!.practicePhotoUrl!.startsWith('http'), 'Riya signed URL present');

  const aishaPublicCard = await getPublicShareCard(aishaCardRow!.id, admin);
  assert.ok(aishaPublicCard, 'Aisha public share card must resolve');
  assert.equal(aishaPublicCard!.cardId, aishaCardRow!.id);
  assert.equal(aishaPublicCard!.quote, aishaDay2Quote);
  assert.equal(aishaPublicCard!.sharerName, 'Aisha');
  assert.equal(aishaPublicCard!.skillName, 'Python');
  assert.equal(aishaPublicCard!.proofScore, 6.7);
  assert.equal(aishaPublicCard!.issueNo, 2);
  assert.equal(aishaPublicCard!.event, 'tricky_bit');
  assert.equal(aishaPublicCard!.capped, false);
  assert.equal(aishaPublicCard!.isRescue, false);
  assert.ok(aishaPublicCard!.practicePhotoUrl, 'Aisha public card must carry a signed practice photo URL');
  assert.ok(aishaPublicCard!.practicePhotoUrl!.includes(PRACTICE_PHOTO_BUCKET) || aishaPublicCard!.practicePhotoUrl!.startsWith('http'), 'Aisha signed URL present');

  const riyaCardUrl = `${appUrl}${PAGES.share(riyaCardRow!.id)}`;
  const aishaCardUrl = `${appUrl}${PAGES.share(aishaCardRow!.id)}`;
  console.log(`✓ Share card 1 (Riya): ${riyaCardUrl} · cardId=${riyaCardRow!.id} · "${RIYA_DAY2_QUOTE}" · skill Guitar · streak 4 · beat ${riyaCardRow!.beat_k}/${riyaCardRow!.beat_of} · signed photo yes`);
  console.log(`✓ Share card 2 (Aisha): ${aishaCardUrl} · cardId=${aishaCardRow!.id} · "${aishaDay2Quote}" · skill Python · streak 4 · beat ${aishaCardRow!.beat_k}/${aishaCardRow!.beat_of} · signed photo yes`);

  /* ---------- Witnesses / reactions / audio / storage ---------- */
  const proofIds = proofs.map((p) => p.id);
  const witnessCount = (await must<Array<{ proof_id: string }>>('witnesses', admin.from('witnesses').select('proof_id').in('proof_id', proofIds))).length;
  assert.equal(witnessCount, 0, 'no witness rows in the clean state');
  const reactionCount = (await must<Array<{ proof_id: string }>>('reactions', admin.from('reactions').select('proof_id').in('proof_id', proofIds))).length;
  assert.equal(reactionCount, 0, 'no reactions in the clean state');
  const counterCount = (await must<Array<{ user_id: string }>>('upload counters', admin.from('upload_counters').select('user_id').in('user_id', users.map((u) => u.userId)))).length;
  assert.equal(counterCount, 0, 'no audio upload counters');

  let totalPhotoObjects = 0;
  for (const user of users) {
    const expectedPaths = photoDatesFor(user.def.key).map((date) => {
      const c = checkinByUserDate.get(`${user.userId}|${date}`)!;
      return practicePhotoPath(user.userId, date, c.id, 'jpg');
    });
    const objects = await listObjectsRecursive(admin, PRACTICE_PHOTO_BUCKET, user.userId);
    assert.equal(objects.length, expectedPaths.length, `${user.def.displayName} must have exactly ${expectedPaths.length} practice photo object(s)`);
    for (const expectedPath of expectedPaths) assert.ok(objects.includes(expectedPath), `photo object exists: ${expectedPath}`);
    totalPhotoObjects += objects.length;
  }
  assert.equal(totalPhotoObjects, 18, 'exactly 18 practice photo objects across all 8 members');
  for (const bucket of CLEANUP_BUCKETS.filter((b) => b !== PRACTICE_PHOTO_BUCKET)) {
    for (const user of users) {
      assert.equal((await listObjectsRecursive(admin, bucket, user.userId)).length, 0, `${bucket} has no objects for ${user.def.displayName}`);
    }
  }
  console.log('✓ Storage: practice-photos has exactly 18 objects across 8 members (Dec 24 + Dec 29 all; Dec 26 Riya + Aisha); no audio/TTS objects; no witnesses/reactions/upload counters');

  /* ---------- Live reads ---------- */
  const overview = await getCrewOverview(riya.userId, admin, now);
  assert.equal(overview.crew.name, CREW_NAME);
  assert.equal(overview.crew.id, crew.id);
  assert.equal(crew.code, 'CREW26', 'Crew code is CREW26');
  assert.equal(overview.crew.memberCount, 8);
  assert.equal(overview.crew.role, 'admin');
  assert.ok(overview.crew.invite && overview.crew.invite.url === `${appUrl}/join/${crew.code}`);
  assert.equal(overview.members.length, 8);
  assert.equal(overview.members.find((m) => m.isMe)?.displayName, 'Riya');
  assert.deepEqual(
    overview.members.map((m) => m.displayName).sort(),
    ['Aisha', 'Arjun', 'Isha', 'Kabir', 'Meera', 'Riya', 'Rohan', 'Tanvi'].sort(),
  );
  assert.deepEqual(overview.members.filter((m) => m.role === 'admin').map((m) => m.displayName), ['Riya']);
  if (inSeasonNow) {
    assert.equal(overview.feedLocked, false, 'Riya has submitted today -> feed unlocked');
    assert.equal(overview.feed?.length, 8, 'feed shows 8 current-day proofs');
    const tanviFeed = overview.feed?.find((item) => item.userId === tanvi.userId);
    assert.ok(tanviFeed, 'Tanvi needs_witness proof is visible in today feed');
    assert.equal(tanviFeed!.status, 'needs_witness');
    assert.equal(tanviFeed!.proofScore, null);
    assert.equal(tanviFeed!.canVouch, true, 'Riya can Vouch for Tanvi');
    assert.equal(tanviFeed!.canFlag, true);
    assert.equal(tanviFeed!.canCheer, true);
    assert.equal(tanviFeed!.vouchedByDisplayName, null);
    const riyaFeed = overview.feed?.find((item) => item.userId === riya.userId);
    assert.equal(riyaFeed?.isMe, true);
    assert.equal(riyaFeed?.status, 'scored');
    const kabirFeed = overview.feed?.find((item) => item.userId === userByKey.get('kabir')!.userId);
    assert.ok(kabirFeed, 'new member Kabir is visible in today feed');
    assert.equal(kabirFeed!.skillName, 'Cooking');
    for (const item of overview.feed ?? []) {
      const user = users.find((u) => u.userId === item.userId)!;
      if (photoDatesFor(user.def.key).includes(currentProofDay)) {
        assert.ok(item.photoUrl, `${user.def.displayName} feed photo signed on ${currentProofDay}`);
      }
    }
    assert.equal(overview.practiceFeed?.length ?? 0, 0, 'all today check-ins are represented by feed proofs (no duplicate practiceFeed rows)');
  } else {
    console.log(`  note: actual Proof Day ${currentProofDay} is not the seeded Vouch day ${vouchDate}; live feed/today board checks are limited.`);
  }
  console.log(
    `\nLive getCrewOverview(Riya, now=${nowIso}; Proof Day ${overview.season.proofDate} · day ${overview.season.day} · ${overview.season.event} · Issue #${overview.season.issueNo}):`,
  );
  console.log(`  League shown today: ${overview.league.rows.map((r) => `${r.displayName}=${r.leagueScore === null ? `${r.status}${r.eligible ? '' : ' (not eligible)'}` : r.leagueScore}`).join(' · ')}`);
  console.log(`  League Most Improved today: ${overview.league.mostImprovedUserIds.length ? overview.league.mostImprovedUserIds.map((id) => overview.members.find((m) => m.userId === id)?.displayName).join(', ') : '(none yet)'}`);
  console.log(
    `  Today board: ranked=[${overview.todayBoard.ranked.map((e) => `#${e.rank} ${e.displayName} ${e.proofScore}`).join(', ')}] · ` +
      `baseline=[${overview.todayBoard.baselineToday.map((b) => `${b.displayName}${b.proofScore === null ? ' pending' : ` ${b.proofScore}`}`).join(', ')}] · ` +
      `pending=[${overview.todayBoard.pending.map((p) => p.displayName).join(', ')}] · rest=[${overview.todayBoard.rest.map((p) => p.displayName).join(', ')}]`,
  );
  console.log(`  Crew streak: ${overview.crewStreak.current} · today ${overview.crewStreak.todayState} (${overview.crewStreak.todaySubmitted}/${overview.crewStreak.todayScheduled}, need ${overview.crewStreak.todayRequired})`);
  console.log(`  Feed: ${overview.feedLocked ? 'locked' : `${overview.feed?.length ?? 0} item(s), Tanvi needs_witness canVouch=${overview.feed?.find((f) => f.userId === tanvi.userId)?.canVouch ?? false}`}`);

  const skillDay5 = await getSkillOverview(riya.userId, admin, DAY5_NOW);
  assert.equal(skillDay5.skill.name, 'Guitar');
  assert.equal(skillDay5.stats.proofQuality, 6.34);
  assert.equal(skillDay5.stats.proofsFull, 5);
  assert.equal(skillDay5.stats.proofsRescue, 0);
  assert.equal(skillDay5.stats.totalMinutes, 120);
  assert.equal(skillDay5.stats.currentStreak, 7);
  assert.equal(skillDay5.stats.growthIndex, 0.5167);
  assert.equal(skillDay5.stats.consistency, 0.875);
  assert.equal(skillDay5.practiceLog.length, 5, 'Season practice log stays 5 days (history excluded)');
  assert.equal(skillDay5.notebook.length, 7, 'Notebook includes 2 history + 5 Season entries');
  assert.ok(skillDay5.notebook.some((n) => n.title === 'First open-chord session before the Season'), 'history notebook entry visible');
  const photoLogs = skillDay5.practiceLog.filter((e) => e.photoUrl);
  assert.equal(photoLogs.length, 2, 'Season Day-2 and Day-5 logs carry signed photos');
  const day2Log = skillDay5.practiceLog.find((e) => e.proofDate === '2026-12-26')!;
  assert.ok(day2Log.photoUrl, 'Day-2 practice log photo URL is signed');
  assert.equal(day2Log.shareCard?.cardId, riyaCardRow!.id, 'Day-2 log shows the Riya share card');
  const aishaSkillDay5 = await getSkillOverview(aisha.userId, admin, DAY5_NOW);
  const aishaDay2Log = aishaSkillDay5.practiceLog.find((e) => e.proofDate === '2026-12-26')!;
  assert.equal(aishaDay2Log.shareCard?.cardId, aishaCardRow!.id, 'Aisha Day-2 log shows the Aisha share card');
  assert.ok(aishaDay2Log.photoUrl, 'Aisha Day-2 photo URL is signed');
  console.log(
    `\nLive getSkillOverview(Riya, as of 2026-12-29): quality ${skillDay5.stats.proofQuality} · growth ${skillDay5.stats.growthIndex} · consistency ${skillDay5.stats.consistency} · ` +
      `minutes ${skillDay5.stats.totalMinutes} · logs ${skillDay5.practiceLog.length} · notebook ${skillDay5.notebook.length} · signed photos ${photoLogs.length} (Day 2 & Day 5) · Day-2 card ${day2Log.shareCard?.cardId}`,
  );
  const skillNow = await getSkillOverview(riya.userId, admin, now);
  console.log(`Live getSkillOverview(Riya, now): proofs so far ${skillNow.stats.proofsFull} · minutes ${skillNow.stats.totalMinutes} · notebook ${skillNow.notebook.length} · photos signed today ${skillNow.practiceLog.filter((e) => e.photoUrl).length}`);

  const boot = await getBootstrap(riya.userId, now, admin);
  assert.equal(boot.profile.displayName, 'Riya');
  assert.equal(boot.profile.ollieLang, OLLIE_LANG);
  assert.equal(boot.needsOnboarding, false);
  assert.equal(boot.crew?.name, CREW_NAME);
  assert.equal(boot.crew?.memberCount, 8);
  assert.ok(boot.today, 'Today state present');
  assert.equal(boot.today?.skillName, 'Guitar');
  assert.equal(boot.skills?.length, 1);
  assert.equal(boot.today?.proofDate, currentProofDay);
  if (inSeasonNow) {
    assert.equal(boot.today?.proof?.status, 'scored');
    assert.equal(boot.today?.dayProofId, proofByUserDate.get(`${riya.userId}|${currentProofDay}`)!.id);
  }
  for (const user of users) {
    const b = await getBootstrap(user.userId, now, admin);
    assert.equal(b.needsOnboarding, false, `${user.def.displayName} onboarded`);
    assert.equal(b.crew?.name, CREW_NAME);
    assert.equal(b.crew?.memberCount, 8);
    assert.ok(b.today, `${user.def.displayName} Today state`);
    assert.equal(b.today?.skillName, user.def.skill);
    if (user.def.key === 'tanvi' && currentProofDay === vouchDate) {
      assert.equal(b.today?.proof?.status, 'needs_witness', 'Tanvi sees Needs a Crewmate today');
      assert.equal(b.today?.cta, 'waiting_for_crewmate');
    }
  }
  console.log(`Live getBootstrap(Riya, now): crew=${boot.crew?.name} (${boot.crew?.memberCount}) · needsOnboarding=${boot.needsOnboarding} · today.cta=${boot.today?.cta} · proof=${boot.today?.proof?.status} (${boot.today?.proof?.id}) · skills=${boot.skills?.length}`);
  if (inSeasonNow) console.log("  All eight accounts return a live Today state; Tanvi's today.proof.status = needs_witness, cta = waiting_for_crewmate");

  /* ---------- Full-season worked example ---------- */
  const rows = await fullSeasonLeagueFromDb(admin, crew.id, users, 'treat-needs-as-vouched');
  console.log('');
  printLeagueRows(rows, 'Full-season worked example (DB rows, Tanvi needs_witness treated as Vouched; asOf 2026-12-29, includeAsOfDay=true):');
  assertWorkedExample(rows, 'final-state full-season worked example');
  console.log('✓ Worked example exact: Aisha 85.3 (#1, Most Improved) · Rohan 78.5 (#2) · Tanvi 75.3 (#3) · Riya 69.5 (#4) · Kabir 66.9 (#5) · Meera 66.4 (#6) · Arjun 65.0 (#7) · Isha 61.9 (#8)');
  const asIs = await fullSeasonLeagueFromDb(admin, crew.id, users, 'as-is');
  const tanviAsIs = asIs.find((r) => r.displayName === 'Tanvi')!;
  console.log(`  Clean unvouched state: Tanvi is NOT yet credited for the pending proof (full-season League ${tanviAsIs.leagueScore ?? '-'}, proofs ${tanviAsIs.proofsCounted}) until a Crewmate Vouches`);
  console.log('  History days (Dec 23-24) stay outside the League; all Season League values above match the worked example.');

  /* ---------- Other data untouched ---------- */
  const demoEmails = new Set(DEMO.map((d) => d.email));
  const demoIds = new Set(users.map((u) => u.userId));
  const otherUsers = allUsers.filter((u) => !demoEmails.has(u.email));
  const allCrews = await must<Array<{ id: string; name: string; code: string }>>('all crews', admin.from('crews').select('id, name, code'));
  const otherCrews = allCrews.filter((c) => c.id !== crew.id);
  assert.equal(allCrews.filter((c) => c.name === CREW_NAME).length, 1, 'exactly one Hostel Crew');
  assert.ok(allUsers.every((u) => demoIds.has(u.id) || !DEMO.some((d) => d.email === u.email)));
  console.log(`\nOther data (not created by the seed): auth users=${otherUsers.length} · crews=${otherCrews.length} · demo rows are isolated to the eight @elo.app emails and Crew ${crew.code}`);

  /* ---------- Summary ---------- */
  console.log('');
  line('=');
  console.log('FINAL DEMO STATE VERIFIED (clean, unvouched)');
  line('=');
  console.log(`Crew:        ${CREW_NAME} · code ${crew.code} · invite ${invite.url}`);
  console.log(`Primary login: riya.demo@elo.app / ${DEMO_PASSWORD}  (admin)`);
  console.log('Also:        aisha.demo@elo.app · rohan.demo@elo.app · tanvi.demo@elo.app · kabir.demo@elo.app · meera.demo@elo.app · arjun.demo@elo.app · isha.demo@elo.app (same password)');
  console.log(`Share card 1 (Riya):  ${riyaCardUrl}`);
  console.log(`  cardId ${riyaCardRow!.id} · "${RIYA_DAY2_QUOTE}" · Guitar · 6.7/10 · streak 4 · beat ${riyaCardRow!.beat_k}/${riyaCardRow!.beat_of} · signed practice photo attached`);
  console.log(`Share card 2 (Aisha): ${aishaCardUrl}`);
  console.log(`  cardId ${aishaCardRow!.id} · "${aishaDay2Quote}" · Python · 6.7/10 · streak 4 · beat ${aishaCardRow!.beat_k}/${aishaCardRow!.beat_of} · signed practice photo attached`);
  console.log(`Vouch demo:  Tanvi ${needsProof.proof_date} (${eventForProofDate(needsProof.proof_date)}) · proof ${needsProof.id}`);
  console.log(`  ${appUrl}${PAGES.vouch(needsProof.id)}`);
  console.log(`Riya Day-2 receipt: ${appUrl}${PAGES.receipt(riyaDay2Proof.id)}`);
  console.log('Counts: 8 users · 1 crew (8 active = 8/8) · 8 skills · 8 plans · 56 check-ins · 56 proofs (55 scored + 1 needs_witness) · 55 Notebook entries · 2 share cards · 0 witnesses · 18 practice photos · 0 audio objects');
  console.log('Proof dates per member: 7 (2026-12-23, 24 history + 2026-12-25..29 Season 1); history excluded from League');
  console.log('Next: bun scripts/verify-demo-seed.ts --vouch   -> live Vouch as Riya, asserts Tanvi 75.3 and all eight League rows');
  console.log('      bun scripts/seed-demo.ts --apply          -> restore this clean unvouched state afterwards');
}

/* ------------------------------------------------------------------ */
/* Main                                                                 */
/* ------------------------------------------------------------------ */

async function main(): Promise<void> {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('Usage: bun scripts/verify-demo-seed.ts [--vouch]');
    console.log('  (no flag)  verify the final clean unvouched demo state (read-only)');
    console.log('  --vouch    live Vouch as Riya on Tanvi’s needs_witness proof and assert the worked example (mutates demo data)');
    return;
  }
  const { url, serviceRoleKey } = requireSupabaseAdminEnv();
  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  if (MODE === 'vouch') await runVouch(admin);
  else await runFinal(admin);
}

main().catch((error) => {
  console.error('DEMO VERIFY FAILED:', error instanceof Error ? error.message : String(error));
  if (error instanceof Error && error.stack && process.env.DEBUG_VERIFY === '1') console.error(error.stack);
  process.exitCode = 1;
});
