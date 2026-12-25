import type { ProofMode, ProofStatus, Tier } from '@/lib/domain/types';
import {
  computeSeasonLeague,
  type LeagueMemberInput,
  type LeagueProofInput,
  type MemberLeagueResult,
  type SeasonLeagueResult,
} from '@/lib/scoring/league';

/** Season 1 Proof Dates: Fri 25 Dec … Tue 29 Dec 2026. */
export const S1 = ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29'] as const;
/** Season 2 Proof Dates: Wed 30 Dec 2026 … Sun 3 Jan 2027. */
export const S2 = ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'] as const;

/** 0 = Sunday … 6 = Saturday. */
export const EVERY_DAY: readonly boolean[] = [true, true, true, true, true, true, true];
/** Mon–Fri plan (default plan). */
export const MON_FRI: readonly boolean[] = [false, true, true, true, true, true, false];
/** Mon–Sat plan. */
export const MON_SAT: readonly boolean[] = [false, true, true, true, true, true, true];

export const DEFAULT_CHECKS: readonly [Tier, Tier, Tier] = [2, 2, 1]; // 8.3

export function makeProof(input: {
  id: string;
  proofDate: string;
  score: number;
  status?: ProofStatus;
  mode?: ProofMode;
  minutes?: number;
  checks?: readonly [Tier, Tier, Tier];
  sequence?: number;
}): LeagueProofInput {
  return {
    id: input.id,
    proofDate: input.proofDate,
    sequence: input.sequence,
    status: input.status ?? 'scored',
    mode: input.mode ?? 'full',
    score: input.score,
    checks: input.checks ?? DEFAULT_CHECKS,
    minutes: input.minutes ?? 30,
  };
}

export function makeMember(
  id: string,
  proofs: readonly LeagueProofInput[],
  options: { daysOfWeek?: readonly boolean[]; minutesTarget?: number } = {},
): LeagueMemberInput {
  return {
    id,
    plan: {
      daysOfWeek: options.daysOfWeek ?? EVERY_DAY,
      minutesTarget: options.minutesTarget ?? 30,
    },
    proofs,
  };
}

/** A member with one full proof per Proof Date at the given scores/minutes. */
export function memberFromScores(
  id: string,
  scores: readonly number[],
  options: {
    dates?: readonly string[];
    minutes?: readonly number[];
    daysOfWeek?: readonly boolean[];
    minutesTarget?: number;
    modes?: readonly ProofMode[];
    checks?: readonly (readonly [Tier, Tier, Tier])[];
  } = {},
): LeagueMemberInput {
  const dates = options.dates ?? S1;
  const proofs = scores.map((score, index) =>
    makeProof({
      id: `${id}-p${index + 1}`,
      proofDate: dates[index],
      score,
      minutes: options.minutes?.[index],
      mode: options.modes?.[index] ?? 'full',
      checks: options.checks?.[index],
    }),
  );
  return makeMember(id, proofs, {
    daysOfWeek: options.daysOfWeek,
    minutesTarget: options.minutesTarget,
  });
}

export function runSeason(
  members: readonly LeagueMemberInput[],
  asOf: string = S1[4],
  includeAsOfDay = true,
): SeasonLeagueResult {
  return computeSeasonLeague({ asOf, includeAsOfDay, members });
}

export function memberResult(result: SeasonLeagueResult, id: string): MemberLeagueResult {
  const found = result.members.find((member) => member.memberId === id);
  if (!found) throw new Error(`Missing member ${id}`);
  return found;
}

export function expectClose(actual: number | null | undefined, expected: number, digits = 9): void {
  if (actual === null || actual === undefined) throw new Error(`Expected ${expected}, got ${actual}`);
  const tolerance = 0.5 * 10 ** -digits;
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`Expected ${actual} ≈ ${expected} (${digits} digits)`);
  }
}
