// Season League + Daily board engine: the single pure source of truth.
// Recomputed on read from stored proof rows; no mutable aggregates.

import { LEAGUE_WEIGHTS } from '@/lib/contracts';
import type { ProofMode, ProofStatus, Tier } from '@/lib/domain/types';
import { addDays, isScheduledOn, issueNoFor, resolveSeasonAnchor, seasonNoFor, seasonProofDatesFor } from './calendar';
import { deriveGrowthTiles, type GrowthProofInput } from './growth';
import { applyRescueCap, round1, type Tile } from './proofScore';

export interface LeaguePlanInput {
  /** 0 = Sunday … 6 = Saturday. */
  daysOfWeek: readonly boolean[];
  minutesTarget: number;
}

export interface LeagueProofInput {
  id: string;
  proofDate: string;
  /** Creation order within a day; lower comes first. */
  sequence?: number;
  status: ProofStatus;
  mode: ProofMode;
  /** Raw Proof Score as stored on the proof row; Rescue is capped on read. */
  score: number;
  /** Resolved final values: Evidence, Explain, Struggle (uncertain check already neutral 1). */
  checks: readonly [Tier, Tier, Tier];
  /** Logged check-in minutes for this proof's day. */
  minutes: number;
}

export interface LeagueMemberInput {
  id: string;
  plan: LeaguePlanInput;
  proofs: readonly LeagueProofInput[];
  /** Per-user Season anchor (Proof Date of the learner's Issue #1); defaults to the legacy anchor. */
  anchor?: string;
}

export interface SeasonLeagueInput {
  /** Proof Day used to pick the Season and today's Daily board (normally today or Season end). */
  asOf: string;
  /** Count `asOf` as an ended planned day for Consistency (default true). Pass false while today is open. */
  includeAsOfDay?: boolean;
  /** Top-level Season anchor (viewer/legacy); each member may carry their own `anchor`. */
  anchor?: string;
  members: readonly LeagueMemberInput[];
}

export type LeagueMemberStatus = 'unplaced' | 'baseline_set' | 'ranked';

export interface MemberLeagueResult {
  memberId: string;
  eligible: boolean;
  mostImprovedEligible: boolean;
  status: LeagueMemberStatus;
  rank: number | null;
  baselineProofId: string | null;
  baselineScore: number | null;
  anchor: number | null;
  /** 0–1 indexes. */
  growthIndex: number;
  quality: number;
  consistency: number;
  /** Weighted points that sum to leagueScore. */
  points: { growth: number; quality: number; consistency: number };
  /** Raw League Score (unrounded) and its 1-decimal display value. */
  leagueRaw: number;
  leagueScore: number;
  proofCount: number;
  rankedFullCount: number;
  /** Growth tile per scored, non-Bonus Season proof (display only). */
  growthTiles: Record<string, Tile>;
  mostImproved: boolean;
}

export interface DailyBoardEntryResult {
  proofId: string;
  memberId: string;
  proofScore: number;
  explain: Tier;
  evidence: Tier;
  /** Competition rank (1, 1, 3) after score → Explain → Evidence tie-breaks. */
  rank: number;
  isDailyChamp: boolean;
}

export interface DailyBoardResult {
  proofDate: string;
  entries: DailyBoardEntryResult[];
  /** Every member sharing rank 1 (ties after tie-breaks do not count as beaten). */
  dailyChampIds: string[];
}

export interface SeasonLeagueResult {
  asOf: string;
  seasonNo: number;
  seasonProofDates: string[];
  /** Input order; `rank` is set for eligible members. */
  members: MemberLeagueResult[];
  mostImprovedUserIds: string[];
  dailyBoard: DailyBoardResult;
}

const EPSILON = 1e-9;

function effectiveScore(proof: Pick<LeagueProofInput, 'mode' | 'score'>): number {
  return proof.mode === 'rescue' ? applyRescueCap(proof.score) : proof.score;
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function nearlyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= EPSILON;
}

function desc(a: number, b: number): number {
  return nearlyEqual(a, b) ? 0 : b - a;
}

function chronological<T extends { proofDate: string; sequence?: number }>(
  proofs: readonly T[],
): T[] {
  return proofs
    .map((proof, index) => ({ proof, index }))
    .sort(
      (a, b) =>
        a.proof.proofDate.localeCompare(b.proof.proofDate) ||
        (a.proof.sequence ?? 0) - (b.proof.sequence ?? 0) ||
        a.index - b.index,
    )
    .map(({ proof }) => proof);
}

interface MemberCore {
  result: MemberLeagueResult;
  boardEntry: DailyBoardEntryResult | null;
}

function computeMember(
  member: LeagueMemberInput,
  seasonDates: readonly string[],
  seasonDateSet: ReadonlySet<string>,
  asOf: string,
  includeAsOfDay: boolean,
): MemberCore {
  const { daysOfWeek, minutesTarget } = member.plan;
  const seasonProofs = chronological(
    member.proofs.filter(
      (p) => p.status === 'scored' && p.mode !== 'bonus' && p.proofDate <= asOf && seasonDateSet.has(p.proofDate),
    ),
  );

  const baselineIndex = seasonProofs.findIndex((p) => p.mode === 'full');
  const baseline = baselineIndex >= 0 ? seasonProofs[baselineIndex] : null;
  const baselineScore = baseline ? effectiveScore(baseline) : null;
  const afterBaseline = baseline ? seasonProofs.slice(baselineIndex + 1) : [];
  const rankedFull = afterBaseline.filter((p) => p.mode === 'full');
  const rankedFullCount = rankedFull.length;

  // Proof Quality: mean effective score of every scored proof in the Season.
  // Pre-Baseline Rescues do not count (otherwise raising a Day-4 Baseline would
  // trade less Quality gain than the Growth Index it removes; spec §6.4's
  // monotonicity guarantee requires this).
  const qualityProofs = baselineIndex >= 0 ? seasonProofs.slice(baselineIndex) : seasonProofs;
  const quality =
    qualityProofs.length === 0 ? 0 : mean(qualityProofs.map(effectiveScore)) / 10;

  // Anchor and Growth Index.
  let anchor: number | null = null;
  let growthIndex = 0;
  if (baseline && baselineScore !== null) {
    if (afterBaseline.length === 0) {
      anchor = baselineScore;
    } else if (afterBaseline.length === 1) {
      anchor = mean([baselineScore, effectiveScore(afterBaseline[0])]) - 0.5;
    } else {
      anchor =
        mean([baselineScore, effectiveScore(afterBaseline[0]), effectiveScore(afterBaseline[1])]) - 0.5;
    }
    if (afterBaseline.length > 0) {
      const latest = afterBaseline.slice(-3).map(effectiveScore);
      growthIndex = clamp01((mean(latest) - anchor) / 2);
    }
  }

  // Consistency: planned days ended, from Season start through asOf (or the day before).
  const endDate = includeAsOfDay ? asOf : addDays(asOf, -1);
  const scoredByDate = new Map<string, LeagueProofInput>();
  for (const proof of seasonProofs) scoredByDate.set(proof.proofDate, proof);
  let plannedDays = 0;
  let consistencyCreditTotal = 0;
  for (const date of seasonDates) {
    if (date > endDate) continue;
    if (!isScheduledOn(date, daysOfWeek)) continue;
    plannedDays += 1;
    const proof = scoredByDate.get(date);
    if (!proof) continue;
    if (proof.mode === 'rescue') {
      consistencyCreditTotal += 0.5;
    } else if (proof.mode === 'full' && proof.minutes >= Math.max(2, Math.ceil(0.5 * minutesTarget))) {
      consistencyCreditTotal += Math.min(1, proof.minutes / minutesTarget);
    }
  }
  const consistency = plannedDays === 0 ? 0 : consistencyCreditTotal / plannedDays;

  const points = {
    growth: 100 * LEAGUE_WEIGHTS.growth * growthIndex,
    quality: 100 * LEAGUE_WEIGHTS.quality * quality,
    consistency: 100 * LEAGUE_WEIGHTS.consistency * consistency,
  };
  const leagueRaw = points.growth + points.quality + points.consistency;

  const growthInput: GrowthProofInput[] = seasonProofs.map((p) => ({
    id: p.id,
    proofDate: p.proofDate,
    sequence: p.sequence,
    status: p.status,
    mode: p.mode,
    score: p.score,
  }));
  const growthTiles: Record<string, Tile> = {};
  for (const tile of deriveGrowthTiles(growthInput)) growthTiles[tile.proofId] = tile.growthTile;

  const hasBaseline = baseline !== null;
  const eligible = hasBaseline && rankedFullCount >= 1;
  const status: LeagueMemberStatus = !hasBaseline
    ? 'unplaced'
    : rankedFullCount === 0
      ? 'baseline_set'
      : 'ranked';

  // Today's Daily board entry: today's full ranked proof (never Baseline/Rescue/Bonus).
  let boardEntry: DailyBoardEntryResult | null = null;
  const todaysRanked = rankedFull.filter((p) => p.proofDate === asOf);
  const todaysProof = todaysRanked[todaysRanked.length - 1];
  if (todaysProof) {
    boardEntry = {
      proofId: todaysProof.id,
      memberId: member.id,
      proofScore: effectiveScore(todaysProof),
      explain: todaysProof.checks[1],
      evidence: todaysProof.checks[0],
      rank: 0,
      isDailyChamp: false,
    };
  }

  return {
    result: {
      memberId: member.id,
      eligible,
      mostImprovedEligible: hasBaseline && rankedFullCount >= 2,
      status,
      rank: null,
      baselineProofId: baseline?.id ?? null,
      baselineScore,
      anchor,
      growthIndex,
      quality,
      consistency,
      points,
      leagueRaw,
      leagueScore: round1(leagueRaw),
      proofCount: seasonProofs.length,
      rankedFullCount,
      growthTiles,
      mostImproved: false,
    },
    boardEntry,
  };
}

function compareLeague(a: MemberLeagueResult, b: MemberLeagueResult): number {
  return (
    desc(a.leagueRaw, b.leagueRaw) ||
    desc(a.growthIndex, b.growthIndex) ||
    desc(a.quality, b.quality) ||
    desc(a.consistency, b.consistency)
  );
}

/**
 * Season League + Daily board for `asOf`.
 * Ranking: eligible members only, sorted League → Growth → Quality → Consistency
 * (raw, unrounded), competition ranking 1, 1, 3 with shared rank on exact ties.
 * Most Improved: highest Growth Index among members with a Baseline and ≥2
 * ranked full proofs; ties break on League then Quality, then the ribbon is
 * shared on exact ties. Daily board ties after score → Explain → Evidence are
 * shared rank (and shared Daily Champ) and do not count as beaten.
 */
export function computeSeasonLeague(input: SeasonLeagueInput): SeasonLeagueResult {
  const { asOf, members } = input;
  const includeAsOfDay = input.includeAsOfDay ?? true;
  const topAnchor = resolveSeasonAnchor(input.anchor);
  const seasonDates = seasonProofDatesFor(topAnchor, asOf);

  // Each member's Season window follows their own anchor; the Daily board still ranks today's
  // (asOf) full ranked proofs by proofDate.
  const cores = members.map((member) => {
    const anchor = resolveSeasonAnchor(member.anchor ?? topAnchor);
    const memberDates = seasonProofDatesFor(anchor, asOf);
    return computeMember(member, memberDates, new Set(memberDates), asOf, includeAsOfDay);
  });
  const results = cores.map((core) => core.result);

  // League ranking (competition ranking, eligible only).
  const eligible = results.filter((m) => m.eligible).sort(compareLeague);
  let previous: MemberLeagueResult | null = null;
  for (let i = 0; i < eligible.length; i += 1) {
    const current = eligible[i];
    if (previous === null || compareLeague(previous, current) !== 0) current.rank = i + 1;
    else current.rank = previous.rank;
    previous = current;
  }

  // Most Improved.
  const pool = results.filter((m) => m.mostImprovedEligible);
  let mostImproved: MemberLeagueResult[] = [];
  if (pool.length > 0) {
    const topGrowth = Math.max(...pool.map((m) => m.growthIndex));
    const growthTied = pool.filter((m) => nearlyEqual(m.growthIndex, topGrowth));
    const topLeague = Math.max(...growthTied.map((m) => m.leagueRaw));
    const leagueTied = growthTied.filter((m) => nearlyEqual(m.leagueRaw, topLeague));
    const topQuality = Math.max(...leagueTied.map((m) => m.quality));
    mostImproved = leagueTied.filter((m) => nearlyEqual(m.quality, topQuality));
    for (const member of mostImproved) member.mostImproved = true;
  }

  // Daily board: today's full ranked proofs only.
  const entries = cores
    .map((core) => core.boardEntry)
    .filter((entry): entry is DailyBoardEntryResult => entry !== null)
    .sort(
      (a, b) =>
        desc(a.proofScore, b.proofScore) || desc(a.explain, b.explain) || desc(a.evidence, b.evidence),
    );
  let previousEntry: DailyBoardEntryResult | null = null;
  for (let i = 0; i < entries.length; i += 1) {
    const current = entries[i];
    const prev = previousEntry;
    const tied =
      prev !== null &&
      nearlyEqual(prev.proofScore, current.proofScore) &&
      prev.explain === current.explain &&
      prev.evidence === current.evidence;
    current.rank = tied && prev !== null ? prev.rank : i + 1;
    current.isDailyChamp = current.rank === 1;
    previousEntry = current;
  }

  return {
    asOf,
    seasonNo: seasonNoFor(issueNoFor(topAnchor, asOf)),
    seasonProofDates: seasonDates,
    members: results,
    mostImprovedUserIds: mostImproved.map((m) => m.memberId),
    dailyBoard: {
      proofDate: asOf,
      entries,
      dailyChampIds: entries.filter((e) => e.isDailyChamp).map((e) => e.memberId),
    },
  };
}

/**
 * Proof Card footer variables for a member ranked on today's Daily board:
 * `k` = other Crewmates strictly below them after tie-breaks (ties never
 * count as beaten); `of` = Crew size − 1. Returns null when the member is not
 * on the board (Baseline, Rescue, Bonus, Needs Witness, missed or rest day).
 */
export function beatForMember(
  board: DailyBoardResult,
  memberId: string,
  crewSize: number,
): { k: number; of: number } | null {
  const self = board.entries.find((entry) => entry.memberId === memberId);
  if (!self) return null;
  return {
    k: board.entries.filter((entry) => entry.memberId !== memberId && entry.rank > self.rank).length,
    of: crewSize - 1,
  };
}
