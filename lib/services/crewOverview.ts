// Crew overview read model (product-spec §5.10, §6.4–6.7; architecture §5.5, §6.7).
// Recomputed on every read from stored rows; no aggregates are persisted.

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  MAX_CREW_MEMBERS,
  type AvatarColor,
  type BoardMemberBase,
  type CrewMemberView,
  type CrewOverviewResponse,
  type CrewRole,
  type CrewStreakSummary,
  type DailyBoard,
  type DailyBoardEntry,
  type FeedItem,
  type LeagueRow,
  type PracticeFeedItem,
  type ProofGrid,
  type ShareCardData,
} from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { unionDaysOfWeek } from '@/lib/domain/skills';
import { createAdminClient } from '@/lib/supabase/admin';
import { buildInvite } from '@/lib/services/crews';
import { signPracticePhotos } from '@/lib/services/photos';
import {
  cutoffAt,
  eventForProofDate,
  isProofDateClosed,
  isScheduledOn,
  issueNoFor,
  proofDateFor,
  resolveSeasonAnchor,
  seasonDayFor,
  seasonNoFor,
  seasonProofDatesFor,
} from '@/lib/scoring/calendar';
import {
  crewStreakThreshold,
  countsForStreak,
  evaluateCrewStreak,
  evaluateUserStreakState,
  type CrewStreakMemberInput,
  type StreakDayInput,
} from '@/lib/scoring/streak';
import { computeSeasonLeague, type LeagueMemberInput, type LeagueProofInput } from '@/lib/scoring/league';
import {
  CHECKIN_COLUMNS,
  PROOF_COLUMNS,
  SUBMITTED_EXCLUDED,
  bestQuote,
  buildProofGrid,
  checksTuple,
  growthTilesForProofs,
  isRescueCapped,
  mapChecksFromRow,
  mapUncertainFromRow,
  numeric,
  proofModeOf,
  type CheckinRow,
  type ProofRow,
} from './readModel';

const EVERY_DAY: readonly boolean[] = [true, true, true, true, true, true, true];
const DEFAULT_DAYS: readonly boolean[] = [false, true, true, true, true, true, false];

const EXPLAINER = {
  formula: 'League Score = 5% Growth + 55% Proof Quality + 40% Consistency',
  weights: { growth: 5, quality: 55, consistency: 40 } as { growth: 5; quality: 55; consistency: 40 },
  anchorRule:
    'Anchor = average of your Baseline and your first two scored proofs after it, minus 0.5. Growth compares your latest three scored proofs with that Anchor.',
  eligibility:
    'Baseline plus at least one ranked full proof. Most Improved needs Baseline plus two ranked full proofs.',
};

interface ProfileLite {
  id: string;
  display_name: string;
  avatar_color: string;
  active_skill_id?: string | null;
  season_anchor_date?: string | null;
}

interface MemberRow {
  user_id: string;
  role: string;
  joined_at: string;
  active?: boolean | null;
}

interface ViewerMembershipRow {
  crew_id?: string;
  role: string;
  crews?:
    | {
        id: string;
        name: string;
        code: string;
        crew_members?: MemberRow[] | null;
      }
    | Array<{
        id: string;
        name: string;
        code: string;
        crew_members?: MemberRow[] | null;
      }>
    | null;
}

interface SkillLite {
  id: string;
  user_id: string;
  name: string;
}

interface PlanLite {
  skill_id: string;
  days_of_week: boolean[];
  minutes_target: number;
}

interface WitnessLite {
  proof_id: string;
  user_id: string;
  action: 'vouch' | 'flag';
}

interface ReactionLite {
  proof_id: string;
  user_id: string;
  kind: string;
}

const AVATAR_COLORS: readonly AvatarColor[] = ['marigold', 'leaf', 'indigo', 'vermilion', 'sky', 'rose'];

function avatarColor(value: string | undefined): AvatarColor {
  return value && (AVATAR_COLORS as readonly string[]).includes(value) ? (value as AvatarColor) : 'marigold';
}

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function dbFail(scope: string, error: { code?: string } | null): never {
  console.error(`[crewOverview] ${scope} failed`, { code: error?.code });
  throw AppError.internal('Could not load your Crew. Try again.');
}

export async function getCrewOverview(
  viewerId: string,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<CrewOverviewResponse> {
  // One embedded read: viewer membership + crew + active members.
  const { data: viewerData, error: viewerError } = await admin
    .from('crew_members')
    .select('crew_id, role, crews!inner(id, name, code, crew_members(user_id, role, joined_at, active))')
    .eq('user_id', viewerId)
    .eq('active', true)
    .maybeSingle();
  if (viewerError) {
    console.error('[crewOverview] membership read failed', { code: viewerError.code });
    throw AppError.internal('Could not load your Crew. Try again.');
  }
  const viewerRow = viewerData as ViewerMembershipRow | null;
  if (!viewerRow || (viewerRow.role !== 'admin' && viewerRow.role !== 'member')) {
    throw new AppError('not_in_crew', 'Join or create a Crew to continue.');
  }
  const crewRow = Array.isArray(viewerRow.crews) ? viewerRow.crews[0] : viewerRow.crews;
  if (!crewRow) throw new AppError('not_in_crew', 'Join or create a Crew to continue.');
  const role: CrewRole = viewerRow.role;
  const crewId = crewRow.id;

  const proofDate = proofDateFor(now);

  const memberRows = (Array.isArray(crewRow.crew_members) ? crewRow.crew_members : [])
    .filter((row) => row.active === true && typeof row.user_id === 'string')
    .sort((a, b) => (a.joined_at < b.joined_at ? -1 : a.joined_at > b.joined_at ? 1 : 0));
  const memberIds = memberRows.map((row) => row.user_id);
  const orderIndex = new Map(memberIds.map((id, index) => [id, index]));
  if (!memberIds.includes(viewerId)) throw new AppError('not_in_crew', 'Join or create a Crew to continue.');

  const crewSummary = {
    id: crewRow.id,
    name: crewRow.name,
    memberCount: memberRows.length,
    maxMembers: MAX_CREW_MEMBERS,
    role,
    invite: role === 'admin' ? buildInvite(crewRow.code) : null,
  };

  interface SkillWithPlanRow extends SkillLite {
    habit_plans?:
      | PlanLite
      | PlanLite[]
      | null;
  }

  const [{ data: profilesData }, { data: skillsData }] = await Promise.all([
    admin
      .from('profiles')
      .select('id, display_name, avatar_color, active_skill_id, season_anchor_date')
      .in('id', memberIds),
    admin
      .from('skills')
      .select('id, user_id, name, habit_plans(skill_id, days_of_week, minutes_target)')
      .in('user_id', memberIds)
      .eq('active', true)
      .order('created_at', { ascending: true }),
  ]);
  const profileById = new Map<string, ProfileLite>();
  for (const row of (profilesData ?? []) as ProfileLite[]) profileById.set(row.id, row);

  // Per-user Season anchor: each member's own 5-day Season window; the viewer's anchor drives the
  // Crew header (issue/day/event) and the top-level League season number.
  const anchorByUser = new Map<string, string>();
  const seasonWindowsByUser = new Map<string, string[]>();
  for (const id of memberIds) {
    const anchor = resolveSeasonAnchor(profileById.get(id)?.season_anchor_date ?? null);
    anchorByUser.set(id, anchor);
    seasonWindowsByUser.set(id, seasonProofDatesFor(anchor, proofDate));
  }
  const viewerAnchor = anchorByUser.get(viewerId) ?? resolveSeasonAnchor(null);
  const issueNo = issueNoFor(viewerAnchor, proofDate);
  const seasonNo = seasonNoFor(issueNo);
  const day = seasonDayFor(issueNo);
  const event = eventForProofDate(viewerAnchor, proofDate);
  const windowDates = [...seasonWindowsByUser.values()];
  const firstDates = windowDates.map((dates) => dates[0] ?? proofDate).sort();
  const lastDates = windowDates.map((dates) => dates[dates.length - 1] ?? proofDate).sort();
  const firstDate = firstDates[0] ?? proofDate;
  const lastDate = lastDates[lastDates.length - 1] ?? proofDate;

  const skills = (skillsData ?? []) as SkillWithPlanRow[];
  const skillById = new Map<string, SkillLite>();
  const skillsByUser = new Map<string, SkillLite[]>();
  for (const skill of skills) {
    skillById.set(skill.id, skill);
    const list = skillsByUser.get(skill.user_id) ?? [];
    list.push(skill);
    skillsByUser.set(skill.user_id, list);
  }

  const planBySkill = new Map<string, { daysOfWeek: boolean[]; minutesTarget: number }>();
  const plansByUser = new Map<string, Array<{ daysOfWeek: boolean[]; minutesTarget: number }>>();
  for (const skill of skills) {
    const embedded = skill.habit_plans;
    const row = Array.isArray(embedded) ? embedded[0] : embedded;
    if (!row) continue;
    const plan = {
      daysOfWeek: Array.isArray(row.days_of_week) ? row.days_of_week.map(Boolean) : [...DEFAULT_DAYS],
      minutesTarget: Number(row.minutes_target) || 20,
    };
    planBySkill.set(skill.id, plan);
    const list = plansByUser.get(skill.user_id) ?? [];
    list.push(plan);
    plansByUser.set(skill.user_id, list);
  }
  // Multi-skill: member-level schedule is the union of their active shelf plans.
  const planByUser = new Map<string, { daysOfWeek: boolean[]; minutesTarget: number }>();
  for (const [userId, plans] of plansByUser) {
    planByUser.set(userId, {
      daysOfWeek: unionDaysOfWeek(plans),
      minutesTarget: Math.max(...plans.map((p) => p.minutesTarget)),
    });
  }
  const planFor = (userId: string) =>
    planByUser.get(userId) ?? { daysOfWeek: [...DEFAULT_DAYS], minutesTarget: 20 };
  const planForCheckin = (userId: string, checkin: CheckinRow | null) =>
    (checkin?.skill_id ? planBySkill.get(checkin.skill_id) : null) ?? planFor(userId);
  const skillNameFor = (userId: string): string | null => {
    const profile = profileById.get(userId);
    const userSkills = skillsByUser.get(userId) ?? [];
    if (userSkills.length === 0) return null;
    const selected = profile?.active_skill_id
      ? userSkills.find((s) => s.id === profile.active_skill_id) ?? userSkills[0]
      : userSkills[0];
    return selected?.name ?? null;
  };
  const skillNameForCheckin = (checkin: CheckinRow | null): string | null =>
    (checkin?.skill_id ? skillById.get(checkin.skill_id)?.name : null) ?? null;
  const profileFor = (userId: string): ProfileLite =>
    profileById.get(userId) ?? { id: userId, display_name: 'Crewmate', avatar_color: 'marigold' };

  const [{ data: proofsData, error: proofsError }, { data: checkinsData, error: checkinsError }] = await Promise.all([
    admin
      .from('proofs')
      .select(PROOF_COLUMNS)
      .eq('crew_id', crewId)
      .in('user_id', memberIds)
      .order('created_at', { ascending: true }),
    admin
      .from('checkins')
      .select(CHECKIN_COLUMNS)
      .in('user_id', memberIds)
      .gte('proof_date', firstDate)
      .lte('proof_date', lastDate),
  ]);
  if (proofsError) dbFail('proofs', proofsError);
  if (checkinsError) dbFail('checkins', checkinsError);

  const allProofs = (proofsData ?? []) as ProofRow[];
  const allCheckins = (checkinsData ?? []) as CheckinRow[];
  const checkinById = new Map<string, CheckinRow>();
  for (const row of allCheckins) checkinById.set(row.id, row);
  const proofById = new Map(allProofs.map((row) => [row.id, row]));
  const proofsByUser = new Map<string, ProofRow[]>();
  for (const row of allProofs) {
    const list = proofsByUser.get(row.user_id) ?? [];
    list.push(row);
    proofsByUser.set(row.user_id, list);
  }
  const seasonProofsByUser = new Map<string, ProofRow[]>();
  for (const id of memberIds) {
    const seasonSet = new Set(seasonWindowsByUser.get(id) ?? []);
    seasonProofsByUser.set(
      id,
      (proofsByUser.get(id) ?? []).filter((row) => seasonSet.has(row.proof_date)),
    );
  }

  // Per-member streak + League inputs.
  const streakInputDays = (userId: string): StreakDayInput[] =>
    (proofsByUser.get(userId) ?? []).map((row) => ({
      proofDate: row.proof_date,
      validProof: countsForStreak(row.status, proofModeOf(row)),
      technicalPending: row.status === 'failed' && row.error_code !== 'discarded_take',
    }));

  const currentStreakByUser = new Map<string, number>();
  const leagueMembers: LeagueMemberInput[] = memberIds.map((userId) => {
    const plan = planFor(userId);
    const streak = evaluateUserStreakState({
      now,
      plan: { daysOfWeek: plan.daysOfWeek },
      days: streakInputDays(userId),
      anchor: anchorByUser.get(userId),
    });
    currentStreakByUser.set(userId, streak.currentStreak);

    const proofs: LeagueProofInput[] = (seasonProofsByUser.get(userId) ?? []).map((row) => {
      const checkin = checkinById.get(row.checkin_id) ?? null;
      const checks = mapChecksFromRow(row);
      return {
        id: row.id,
        proofDate: row.proof_date,
        sequence: Date.parse(row.created_at) || 0,
        status: row.status,
        mode: proofModeOf(row, checkin),
        score: numeric(row.performance_score) ?? 0,
        checks: checksTuple(checks),
        minutes: Number(checkin?.logged_minutes ?? 0),
      };
    });
    return { id: userId, anchor: anchorByUser.get(userId), plan, proofs };
  });

  const includeAsOfDay = isProofDateClosed(proofDate, now);
  const seasonLeague = computeSeasonLeague({
    asOf: proofDate,
    includeAsOfDay,
    anchor: viewerAnchor,
    members: leagueMembers,
  });
  const leagueResultById = new Map(seasonLeague.members.map((m) => [m.memberId, m]));

  // Growth lookup per member (derived from ordered scored proofs in the Season).
  const growthByUser = new Map<string, ReturnType<typeof growthTilesForProofs>>();
  for (const id of memberIds) growthByUser.set(id, growthTilesForProofs(seasonProofsByUser.get(id) ?? []));

  const memberBase = (userId: string, checkin?: CheckinRow | null): BoardMemberBase => {
    const profile = profileFor(userId);
    return {
      userId,
      displayName: profile.display_name,
      avatarColor: avatarColor(profile.avatar_color),
      skillName: skillNameForCheckin(checkin ?? null) ?? skillNameFor(userId),
      isMe: userId === viewerId,
    };
  };

  const growthFor = (userId: string, proof: ProofRow) => growthByUser.get(userId)?.get(proof.id);

  /* ---------------- Today's board ---------------- */

  const ranked: DailyBoardEntry[] = seasonLeague.dailyBoard.entries.map((entry) => {
    const proof = proofById.get(entry.proofId);
    if (!proof) throw AppError.internal('Could not load today’s board.');
    const checkin = checkinById.get(proof.checkin_id) ?? null;
    const checks = mapChecksFromRow(proof);
    const plan = planForCheckin(entry.memberId, checkin);
    const growth = growthFor(entry.memberId, proof);
    const grid =
      buildProofGrid(proof, checkin, plan, checks, growth) ??
      ({ showUp: 0, evidence: entry.evidence, explain: entry.explain, struggle: 0, growth: 1 } as ProofGrid);
    return {
      ...memberBase(entry.memberId, checkin),
      proofId: entry.proofId,
      rank: entry.rank,
      proofScore: entry.proofScore,
      capped: false,
      grid,
      checks: {
        evidence: checks?.evidence.value ?? entry.evidence,
        explain: checks?.explain.value ?? entry.explain,
        struggle: checks?.struggle.value ?? 0,
      },
      isDailyChamp: entry.isDailyChamp,
      streak: currentStreakByUser.get(entry.memberId) ?? 0,
    };
  });

  const rankedUsers = new Set(ranked.map((entry) => entry.userId));
  const baselineToday: DailyBoard['baselineToday'] = [];
  const baselineTodayUsers = new Set<string>();
  for (const userId of memberIds) {
    const result = leagueResultById.get(userId);
    if (!result) continue;
    const baselineProof = result.baselineProofId ? proofById.get(result.baselineProofId) ?? null : null;
    const baselineIsToday = baselineProof !== null && baselineProof.proof_date === proofDate;
    const unplaced = result.baselineProofId === null;
    if (!unplaced && !baselineIsToday) continue;
    if (rankedUsers.has(userId) && !unplaced) continue;
    let proofScore: number | null = null;
    let grid: ProofGrid | null = null;
    let baselineCheckin: CheckinRow | null = null;
    if (baselineIsToday && baselineProof) {
      const checkin = checkinById.get(baselineProof.checkin_id) ?? null;
      baselineCheckin = checkin;
      const checks = mapChecksFromRow(baselineProof);
      const growth = growthFor(userId, baselineProof);
      grid = buildProofGrid(baselineProof, checkin, planForCheckin(userId, checkin), checks, growth);
      proofScore = numeric(baselineProof.performance_score);
    }
    baselineToday.push({
      ...memberBase(userId, baselineCheckin),
      proofScore,
      grid,
      isBaselineToday: baselineIsToday,
    });
    baselineTodayUsers.add(userId);
  }

  const todayProofs = allProofs.filter((row) => row.proof_date === proofDate);
  const rescues: DailyBoard['rescues'] = [];
  const rescueUsers = new Set<string>();
  for (const userId of memberIds) {
    if (baselineTodayUsers.has(userId) || rankedUsers.has(userId)) continue;
    const membersToday = todayProofs.filter((row) => row.user_id === userId && row.status === 'scored' && !row.is_bonus);
    const rescueProof = membersToday.find((row) => {
      const checkin = checkinById.get(row.checkin_id) ?? null;
      return proofModeOf(row, checkin) === 'rescue';
    });
    if (!rescueProof) continue;
    const checkin = checkinById.get(rescueProof.checkin_id) ?? null;
    const checks = mapChecksFromRow(rescueProof);
    const growth = growthFor(userId, rescueProof);
    const grid = buildProofGrid(rescueProof, checkin, planForCheckin(userId, checkin), checks, growth);
    rescues.push({
      ...memberBase(userId, checkin),
      proofScore: numeric(rescueProof.performance_score),
      grid,
    });
    rescueUsers.add(userId);
  }

  const submittedTodayUsers = new Set(
    todayProofs
      .filter((row) => !(SUBMITTED_EXCLUDED as readonly string[]).includes(row.status))
      .map((row) => row.user_id),
  );
  const pending: BoardMemberBase[] = [];
  const rest: BoardMemberBase[] = [];
  for (const userId of memberIds) {
    if (baselineTodayUsers.has(userId) || rankedUsers.has(userId) || rescueUsers.has(userId)) continue;
    const scheduled = isScheduledOn(proofDate, planFor(userId).daysOfWeek);
    if (!scheduled) {
      rest.push(memberBase(userId));
      continue;
    }
    if (!submittedTodayUsers.has(userId)) pending.push(memberBase(userId));
  }

  const todayBoard: DailyBoard = {
    ranked,
    dailyChampIds: seasonLeague.dailyBoard.dailyChampIds,
    baselineToday,
    pending,
    rest,
    rescues,
  };

  /* ---------------- Season League rows ---------------- */

  const rows: LeagueRow[] = memberIds
    .map((userId) => {
      const result = leagueResultById.get(userId);
      if (!result) throw AppError.internal('Could not load the Season League.');
      const eligible = result.eligible;
      return {
        ...memberBase(userId),
        rank: eligible ? result.rank : null,
        eligible,
        status: result.status,
        leagueScore: eligible ? result.leagueScore : null,
        growthIndex: eligible ? roundTo(result.growthIndex, 4) : null,
        quality: eligible ? roundTo(result.quality, 4) : null,
        consistency: eligible ? roundTo(result.consistency, 4) : null,
        anchor: eligible && result.anchor !== null ? roundTo(result.anchor, 4) : null,
        points: eligible
          ? {
              growth: roundTo(result.points.growth, 2),
              quality: roundTo(result.points.quality, 2),
              consistency: roundTo(result.points.consistency, 2),
            }
          : null,
        proofsCounted: result.proofCount,
        mostImproved: result.mostImproved,
      };
    })
    .sort((a, b) => {
      if (a.rank !== null && b.rank !== null && a.rank !== b.rank) return a.rank - b.rank;
      if (a.rank !== null && b.rank === null) return -1;
      if (a.rank === null && b.rank !== null) return 1;
      return (orderIndex.get(a.userId) ?? 0) - (orderIndex.get(b.userId) ?? 0);
    });

  const closed = isProofDateClosed(proofDate, now);
  const league: CrewOverviewResponse['league'] = {
    seasonNo,
    asOfProofDate: proofDate,
    closed,
    rows,
    mostImprovedUserIds: seasonLeague.mostImprovedUserIds,
    explainer: EXPLAINER,
  };

  /* ---------------- Crew streak ---------------- */

  const crewStreakMembers: CrewStreakMemberInput[] = memberIds.map((userId) => {
    const plan = planFor(userId);
    const dates = new Set<string>();
    for (const row of proofsByUser.get(userId) ?? []) {
      if (countsForStreak(row.status, proofModeOf(row))) dates.add(row.proof_date);
    }
    return { id: userId, daysOfWeek: plan.daysOfWeek.length === 7 ? plan.daysOfWeek : EVERY_DAY, validProofDates: [...dates] };
  });
  const crewStreakResult = evaluateCrewStreak({ now, members: crewStreakMembers });
  const todayCrewDay = crewStreakResult.days.find((d) => d.proofDate === proofDate) ?? crewStreakResult.days.at(-1);
  const todayScheduled = todayCrewDay
    ? todayCrewDay.scheduledCount
    : memberIds.filter((id) => isScheduledOn(proofDate, planFor(id).daysOfWeek)).length;
  const todaySubmitted = todayCrewDay?.submittedCount ?? 0;
  const todayRequired = todayCrewDay ? todayCrewDay.threshold : crewStreakThreshold(todayScheduled);
  const todayState: CrewStreakSummary['todayState'] =
    todayScheduled === 0 ? 'neutral' : todaySubmitted >= todayRequired ? 'met' : 'pending';
  let crewExplanation: string;
  const crewmateWord = todayScheduled === 1 ? 'Crewmate' : 'Crewmates';
  if (todayScheduled === 0) {
    crewExplanation = 'Everyone is on a planned rest day today. The Crew streak carries.';
  } else if (todayState === 'met') {
    crewExplanation = `${todaySubmitted} of ${todayScheduled} ${crewmateWord} practised today. ${todayRequired} ${
      todayRequired === 1 ? 'was' : 'were'
    } needed to keep the Crew streak.`;
  } else {
    crewExplanation = `${todaySubmitted} of ${todayScheduled} ${crewmateWord} ${
      todayScheduled === 1 ? 'has' : 'have'
    } practised today. ${todayRequired} ${todayRequired === 1 ? 'is' : 'are'} needed to keep the Crew streak.`;
  }
  const crewStreak: CrewStreakSummary = {
    current: crewStreakResult.currentStreak,
    todaySubmitted,
    todayRequired,
    todayScheduled,
    todayState,
    explanation: crewExplanation,
  };

  /* ---------------- Members ---------------- */

  const members: CrewMemberView[] = memberRows.map((row) => {
    const profile = profileFor(row.user_id);
    const role: CrewRole = row.role === 'admin' ? 'admin' : 'member';
    return {
      userId: row.user_id,
      displayName: profile.display_name,
      avatarColor: avatarColor(profile.avatar_color),
      skillName: skillNameFor(row.user_id),
      role,
      joinedAt: row.joined_at,
      currentStreak: currentStreakByUser.get(row.user_id) ?? 0,
      isMe: row.user_id === viewerId,
    };
  });

  /* ---------------- Feed (always visible) ---------------- */

  const feedProofs = todayProofs
    .filter((row) => !row.is_bonus && (row.status === 'scored' || row.status === 'needs_witness'))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  const feedProofIds = feedProofs.map((row) => row.id);
  let witnesses: WitnessLite[] = [];
  let reactions: ReactionLite[] = [];
  if (feedProofIds.length > 0) {
    const [{ data: w }, { data: r }] = await Promise.all([
      admin.from('witnesses').select('proof_id, user_id, action').in('proof_id', feedProofIds),
      admin.from('reactions').select('proof_id, user_id, kind').in('proof_id', feedProofIds).eq('kind', 'cheer'),
    ]);
    witnesses = (w ?? []) as WitnessLite[];
    reactions = (r ?? []) as ReactionLite[];
  }

  const voucherIds = [...new Set(feedProofs.map((row) => row.vouched_by).filter((v): v is string => !!v))];
  const missingVoucherIds = voucherIds.filter((id) => !profileById.has(id));
  if (missingVoucherIds.length > 0) {
    const { data: extraProfiles } = await admin
      .from('profiles')
      .select('id, display_name, avatar_color')
      .in('id', missingVoucherIds);
    for (const p of (extraProfiles ?? []) as ProfileLite[]) profileById.set(p.id, p);
  }

  const activeMemberIds = new Set(memberIds);
  const feedProofCheckinIds = new Set(feedProofs.map((row) => row.checkin_id));
  const practiceCheckins = allCheckins
    .filter(
      (row) =>
        row.proof_date === proofDate &&
        activeMemberIds.has(row.user_id) &&
        !feedProofCheckinIds.has(row.id),
    )
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));

  const feedPhotoUrls = await signPracticePhotos(admin, [
    ...feedProofs.map((row) => checkinById.get(row.checkin_id)?.photo_path ?? null),
    ...practiceCheckins.map((row) => row.photo_path ?? null),
  ]);

  const feed: FeedItem[] = feedProofs.map((row) => {
    const isMe = row.user_id === viewerId;
    const profile = profileFor(row.user_id);
    const checkin = checkinById.get(row.checkin_id) ?? null;
    const mode = proofModeOf(row, checkin);
    const checks = mapChecksFromRow(row);
    const growth = growthFor(row.user_id, row);
    const proofScore = row.status === 'scored' ? numeric(row.performance_score) : null;
    const grid =
      row.status === 'scored'
        ? buildProofGrid(row, checkin, planForCheckin(row.user_id, checkin), checks, growth)
        : null;
    const myWitness = witnesses.find((w) => w.proof_id === row.id && w.user_id === viewerId)?.action ?? null;
    const proofCheers = reactions.filter((r) => r.proof_id === row.id);
    const vouchedById = row.vouched_by;
    return {
      proofId: row.id,
      userId: row.user_id,
      displayName: profile.display_name,
      avatarColor: avatarColor(profile.avatar_color),
      skillName: skillNameForCheckin(checkin) ?? skillNameFor(row.user_id),
      isMe,
      proofDate: row.proof_date,
      issueNo: row.issue_no,
      event: row.event_type,
      mode,
      status: row.status as 'scored' | 'needs_witness',
      proofScore,
      capped: isRescueCapped(mode, checks, proofScore),
      isBaseline: row.is_baseline === true,
      isRescue: mode === 'rescue',
      grid,
      checks,
      uncertain: mapUncertainFromRow(row, checks),
      transcript: row.transcript ?? null,
      quote: bestQuote(row, checks),
      photoUrl: feedPhotoUrls.get(checkin?.photo_path ?? '') ?? null,
      audio: {
        available: Boolean(row.audio_path || row.answer_audio_path || row.question_audio_path),
        seconds: numeric(row.audio_seconds),
      },
      cheerCount: proofCheers.length,
      cheeredByMe: proofCheers.some((r) => r.user_id === viewerId),
      canVouch: !isMe && row.status === 'needs_witness' && myWitness === null,
      canFlag: !isMe && myWitness !== 'flag',
      canCheer: !isMe,
      vouchedByDisplayName:
        vouchedById !== null && profileById.get(vouchedById)
          ? profileById.get(vouchedById)!.display_name
          : null,
      myWitnessAction: myWitness,
      createdAt: row.created_at,
    } satisfies FeedItem;
  });

  const practiceFeed: PracticeFeedItem[] = practiceCheckins.map((row) => {
    const profile = profileFor(row.user_id);
    return {
      checkinId: row.id,
      userId: row.user_id,
      displayName: profile.display_name,
      avatarColor: avatarColor(profile.avatar_color),
      skillName: skillNameForCheckin(row) ?? skillNameFor(row.user_id),
      isMe: row.user_id === viewerId,
      proofDate: row.proof_date,
      minutes: numeric(row.logged_minutes) ?? 0,
      note: row.log_note ?? null,
      photoUrl: feedPhotoUrls.get(row.photo_path ?? '') ?? null,
      mode: row.mode === 'rescue' ? 'rescue' : 'full',
      isBonus: row.is_bonus === true,
      createdAt: row.created_at,
    };
  });

  return {
    crew: crewSummary,
    season: {
      seasonNo,
      proofDate,
      issueNo,
      day,
      totalDays: 5,
      event,
      closed,
    },
    myRole: role,
    members,
    todayBoard,
    league,
    crewStreak,
    feedLocked: false,
    feed,
    practiceFeed,
  };
}
