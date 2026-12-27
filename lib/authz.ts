// Server-only authentication and authorization helpers. Never import from client components.
//
// Architecture §5.4: every non-public route must authenticate and authorize before touching
// the service-role client. `lib/http.ts`'s `withRoute` calls these for you; use them directly
// only in Server Components or service modules that already hold a session.
//
// Table names follow architecture §5.2: `crew_members(user_id, crew_id, role, active)` and
// `proofs(user_id, crew_id, proof_date, status, ...)`.

import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { CrewRole, FlagReason, ProofStatus } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { createAdminClient } from '@/lib/supabase/admin';
import { createServerSupabase } from '@/lib/supabase/server';

export interface ActiveMembership {
  crewId: string;
  role: CrewRole;
}

export interface ActiveCrewMembership extends ActiveMembership {
  userId: string;
}

/** Minimal proof columns needed to decide who may view or witness it. */
export interface ProofAccessRow {
  id: string;
  user_id: string;
  crew_id: string;
  /** YYYY-MM-DD in IST (the Proof Day the proof belongs to). */
  proof_date: string;
  status: ProofStatus;
  is_bonus?: boolean | null;
}

const SUBMITTED_EXCLUDED_STATUSES = ['draft', 'failed', 'void', 'rejected'] as const;

/* ------------------------------------------------------------------ */
/* Session                                                              */
/* ------------------------------------------------------------------ */

/** Returns the signed-in Supabase user from the session cookie, or null. Never throws for "no session". */
export async function getSessionUser(supabase?: SupabaseClient): Promise<User | null> {
  const client = supabase ?? (await createServerSupabase());
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}

/**
 * Fast server-page session lookup: verifies the session JWT locally against the project's
 * cached JWKS (`getClaims`) instead of calling the Auth server on every navigation. Falls back
 * to `getUser` when the token is expired/invalid or the project uses symmetric signing.
 */
export async function getSessionUserId(supabase?: SupabaseClient): Promise<string | null> {
  const client = supabase ?? (await createServerSupabase());
  try {
    const { data, error } = await client.auth.getClaims();
    const sub = data?.claims?.sub;
    if (!error && typeof sub === 'string' && sub.length > 0) return sub;
  } catch {
    /* fall through to the Auth-server check below */
  }
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) return null;
  return data.user.id;
}

/** Session user or 401 `unauthorized`. */
export async function requireUser(supabase?: SupabaseClient): Promise<User> {
  const user = await getSessionUser(supabase);
  if (!user) throw AppError.unauthorized();
  return user;
}

/* ------------------------------------------------------------------ */
/* Crew membership                                                      */
/* ------------------------------------------------------------------ */

/** Active Crew membership for a user, or null. One active Crew per user (DB partial unique index). */
export async function getActiveMembership(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<ActiveMembership | null> {
  const { data, error } = await admin
    .from('crew_members')
    .select('crew_id, role')
    .eq('user_id', userId)
    .eq('active', true)
    .maybeSingle();

  if (error) {
    console.error('[authz] membership lookup failed', { code: error.code });
    throw AppError.internal('We could not load your Crew. Please try again.');
  }
  if (!data) return null;

  const row = data as { crew_id: string; role: string };
  if (row.role !== 'admin' && row.role !== 'member') return null;
  return { crewId: row.crew_id, role: row.role };
}

/** Active Crew membership or 403 `not_in_crew` (send the user to the Crew gate). */
export async function requireActiveCrew(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<ActiveCrewMembership> {
  const membership = await getActiveMembership(userId, admin);
  if (!membership) throw new AppError('not_in_crew', 'Join or create a Crew to continue.');
  return { userId, ...membership };
}

/** Active Crew membership with the `admin` role, or throws (`not_in_crew` / `forbidden`). */
export async function requireCrewAdmin(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<ActiveCrewMembership> {
  const membership = await requireActiveCrew(userId, admin);
  if (membership.role !== 'admin') throw AppError.forbidden('Only the Crew admin can do that.');
  return membership;
}

/**
 * Assert the user is an active member of `crewId` (cross-Crew isolation). Returns the membership.
 * Throws 403 for both non-members and members of a different Crew so Crew ids don't leak.
 */
export async function assertCrewMember(
  userId: string,
  crewId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<ActiveMembership> {
  const membership = await getActiveMembership(userId, admin);
  if (!membership || membership.crewId !== crewId) {
    throw AppError.forbidden("You're not a member of this Crew.");
  }
  return membership;
}

/** Assert the user is the admin of `crewId`. Note the arg order: `(crewId, userId)`. */
export async function assertAdmin(
  crewId: string,
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<ActiveMembership> {
  const membership = await getActiveMembership(userId, admin);
  if (!membership || membership.crewId !== crewId) {
    throw AppError.forbidden("You're not a member of this Crew.");
  }
  if (membership.role !== 'admin') throw AppError.forbidden('Only the Crew admin can do that.');
  return membership;
}

/* ------------------------------------------------------------------ */
/* Proof gates                                                          */
/* ------------------------------------------------------------------ */

/** True when the user has submitted a proof for `proofDate` (feed-unlock condition). */
export async function hasSubmittedProofOn(
  userId: string,
  proofDate: string,
  admin: SupabaseClient = createAdminClient(),
  options: { includeBonus?: boolean } = {},
): Promise<boolean> {
  let query = admin
    .from('proofs')
    .select('id')
    .eq('user_id', userId)
    .eq('proof_date', proofDate)
    .not('status', 'in', `(${SUBMITTED_EXCLUDED_STATUSES.join(',')})`);
  if (options.includeBonus === false) query = query.eq('is_bonus', false);

  const { data, error } = await query.limit(1);
  if (error) {
    console.error('[authz] feed-unlock lookup failed', { code: error.code });
    throw AppError.internal('We could not check your Crew feed. Please try again.');
  }
  return Array.isArray(data) && data.length > 0;
}

/**
 * Author can always view their own proof. A Crew-mate can view a submitted proof only after
 * they have submitted their own proof for that Proof Day (spoiler feed lock, no rest-day
 * exception). Throws 403/404 otherwise. Route owners can extend this for special cases.
 */
export async function assertCanViewProof(
  viewerId: string,
  proof: ProofAccessRow,
  admin: SupabaseClient = createAdminClient(),
): Promise<void> {
  if (proof.user_id === viewerId) return;

  await assertCrewMember(viewerId, proof.crew_id, admin);

  if ((SUBMITTED_EXCLUDED_STATUSES as readonly string[]).includes(proof.status)) {
    throw AppError.notFound("We couldn't find that proof.");
  }

  const unlocked = await hasSubmittedProofOn(viewerId, proof.proof_date, admin);
  if (!unlocked) {
    throw AppError.forbidden("Submit today's proof to see your Crewmate's proof.");
  }
}

/**
 * Witness rules (architecture §5.4 / product-spec §5.9): Crew-mate, never the author, one action
 * per member per proof. Vouch only on `needs_witness`; flag only on submitted proofs.
 * Idempotency / thresholds / voiding belong to the witness route.
 */
export async function assertCanWitness(
  viewerId: string,
  proof: ProofAccessRow,
  action: 'vouch' | 'flag',
  admin: SupabaseClient = createAdminClient(),
): Promise<void> {
  if (proof.user_id === viewerId) {
    throw AppError.forbidden("You can't review your own proof.");
  }
  await assertCrewMember(viewerId, proof.crew_id, admin);

  if (action === 'vouch') {
    if (proof.status !== 'needs_witness') {
      throw new AppError('vouch_unavailable', 'This proof does not need a Vouch.');
    }
    return;
  }

  if ((SUBMITTED_EXCLUDED_STATUSES as readonly string[]).includes(proof.status)) {
    throw new AppError('conflict', "This proof can't be flagged.");
  }
}

/** Whitelist check for the flag reason supplied to a witness route. */
export function isFlagReason(value: unknown): value is FlagReason {
  return value === 'fake' || value === 'irrelevant' || value === 'unsafe' || value === 'other';
}
