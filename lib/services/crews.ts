// Server-only Crew service: invite codes, summaries, create/join/leave/rename/rotate RPCs.
// Atomicity and capacity (max 8, one active Crew per user, admin promotion on leave) live in the
// Postgres RPCs from supabase/migrations/0003_functions.sql; this module maps their stable
// snake_case errors to AppError codes and returns contract shapes.

import { randomInt } from 'node:crypto';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  MAX_CREW_MEMBERS,
  PAGES,
  type CreateCrewResponse,
  type CrewInvite,
  type CrewRole,
  type CrewSummary,
  type InvitePreviewResponse,
  type JoinCrewResponse,
  type LeaveCrewResponse,
  type RenameCrewResponse,
  type RotateInviteResponse,
} from '@/lib/contracts';
import { CREW_NAME_MAX, CREW_NAME_MIN } from '@/lib/domain/types';
import { AppError } from '@/lib/domain/errors';
import { getEnv } from '@/lib/env';
import { assertAdmin } from '@/lib/authz';
import { parseInput } from '@/lib/http';
import { createAdminClient } from '@/lib/supabase/admin';
import { getOnboardingStatus } from '@/lib/services/profiles';

/** Unambiguous alphabet (no 0/O, 1/I/L); matches the crews_code_format DB check. */
const CREW_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CREW_CODE_LENGTH = 6;
const CREW_CODE_PATTERN = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;
const CODE_ATTEMPTS = 6;

/* ------------------------------------------------------------------ */
/* Validation schemas (shared with routes)                              */
/* ------------------------------------------------------------------ */

const crewNameSchema = z.string().trim().min(CREW_NAME_MIN).max(CREW_NAME_MAX);

export const createCrewSchema = z.object({ name: crewNameSchema }).strict();
export const renameCrewSchema = createCrewSchema;
export const joinCrewSchema = z
  .object({ code: z.string().trim().min(1).max(12) })
  .strict();
export const rotateInviteSchema = z.object({ rotate: z.literal(true) }).strict();

/* ------------------------------------------------------------------ */
/* Invite codes + invite payload                                        */
/* ------------------------------------------------------------------ */

export function generateCrewCode(): string {
  let code = '';
  for (let i = 0; i < CREW_CODE_LENGTH; i += 1) {
    code += CREW_CODE_ALPHABET[randomInt(0, CREW_CODE_ALPHABET.length)];
  }
  return code;
}

export function buildInvite(code: string): CrewInvite {
  const path = PAGES.join(code);
  const url = `${getEnv().appUrl}${path}`;
  return {
    code,
    path,
    url,
    shareText: `Join my Crew on Elo. We each practise our own skill and share one short daily proof. Use code ${code}: ${url}`,
  };
}

/* ------------------------------------------------------------------ */
/* RPC error mapping                                                    */
/* ------------------------------------------------------------------ */

const RPC_ERROR_TOKENS = [
  'invalid_argument',
  'crew_name_invalid',
  'invalid_code',
  'already_in_crew',
  'code_taken',
  'crew_full',
  'not_in_crew',
  'forbidden',
] as const;
type RpcErrorToken = (typeof RPC_ERROR_TOKENS)[number];

/** Postgres RAISE messages arrive verbatim; tolerate prefixes/suffixes around the token. */
function rpcErrorToken(error: { message?: string }): RpcErrorToken | null {
  const message = error.message ?? '';
  for (const token of RPC_ERROR_TOKENS) {
    if (message.includes(token)) return token;
  }
  return null;
}

function logRpcFailure(scope: string, error: { code?: string; message?: string }): void {
  console.error(`[crews] ${scope} failed`, { code: error.code, message: error.message });
}

/* ------------------------------------------------------------------ */
/* Reads                                                                */
/* ------------------------------------------------------------------ */

async function nextPathFor(userId: string, admin: SupabaseClient): Promise<string> {
  const { needsOnboarding } = await getOnboardingStatus(userId, admin);
  return needsOnboarding ? PAGES.onboarding : PAGES.today;
}

interface CrewSummaryRow {
  role: string;
  crews?:
    | {
        id: string;
        name: string;
        code: string;
        crew_members?: Array<{ user_id?: string; active?: boolean | null }> | null;
      }
    | Array<{
        id: string;
        name: string;
        code: string;
        crew_members?: Array<{ user_id?: string; active?: boolean | null }> | null;
      }>
    | null;
}

/** Active Crew summary for the user, or null. Invite details are included for admins only. */
export async function getCrewSummary(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<CrewSummary | null> {
  // One embedded read: viewer membership + crew + active member count.
  const { data, error } = await admin
    .from('crew_members')
    .select('role, crews!inner(id, name, code, crew_members(user_id, active))')
    .eq('user_id', userId)
    .eq('active', true)
    .maybeSingle();
  if (error) {
    logRpcFailure('summary read', error);
    throw AppError.internal('We could not load your Crew. Please try again.');
  }
  if (!data) return null;

  const row = data as CrewSummaryRow;
  if (row.role !== 'admin' && row.role !== 'member') return null;
  const crew = Array.isArray(row.crews) ? row.crews[0] : row.crews;
  if (!crew) return null;

  const members = Array.isArray(crew.crew_members) ? crew.crew_members : [];
  const memberCount = members.filter((member) => member.active === true).length;
  const role: CrewRole = row.role;
  return {
    id: crew.id,
    name: crew.name,
    memberCount,
    maxMembers: MAX_CREW_MEMBERS,
    role,
    invite: role === 'admin' ? buildInvite(crew.code) : null,
  };
}

/** Public invite landing payload by code. Unknown/malformed codes are a 404 `invalid_code`. */
export async function getInvitePreview(
  rawCode: string,
  admin?: SupabaseClient,
): Promise<InvitePreviewResponse> {
  const code = rawCode.trim().toUpperCase();
  if (!CREW_CODE_PATTERN.test(code)) {
    throw new AppError('invalid_code', "We couldn't find that Crew. Check the invite link.", { status: 404 });
  }
  const db = admin ?? createAdminClient();

  const { data: crewRow, error } = await db
    .from('crews')
    .select('id, name')
    .eq('code', code)
    .maybeSingle();
  if (error) {
    logRpcFailure('invite preview read', error);
    throw AppError.internal('We could not load that invite. Please try again.');
  }
  if (!crewRow) {
    throw new AppError('invalid_code', "We couldn't find that Crew. Check the invite link.", { status: 404 });
  }

  const crew = crewRow as { id: string; name: string };
  const { count, error: countError } = await db
    .from('crew_members')
    .select('user_id', { count: 'exact', head: true })
    .eq('crew_id', crew.id)
    .eq('active', true);
  if (countError) {
    logRpcFailure('invite preview count', countError);
    throw AppError.internal('We could not load that invite. Please try again.');
  }

  const memberCount = count ?? 0;
  return {
    code,
    crewName: crew.name,
    memberCount,
    maxMembers: MAX_CREW_MEMBERS,
    full: memberCount >= MAX_CREW_MEMBERS,
  };
}

/* ------------------------------------------------------------------ */
/* Mutations                                                            */
/* ------------------------------------------------------------------ */

export async function createCrew(
  userId: string,
  rawName: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<CreateCrewResponse> {
  const name = parseInput(crewNameSchema, rawName, 'Crew name');

  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
    const code = generateCrewCode();
    const { error } = await admin.rpc('create_crew_with_admin', {
      p_user_id: userId,
      p_name: name,
      p_code: code,
    });
    if (!error) {
      const crew = await getCrewSummary(userId, admin);
      if (!crew) throw AppError.internal('We could not load your new Crew. Please try again.');
      return { crew, nextPath: await nextPathFor(userId, admin) };
    }

    const token = rpcErrorToken(error);
    if (token === 'code_taken') continue;
    if (token === 'already_in_crew') {
      throw new AppError('already_in_crew', "You're already in a Crew. Leave it before creating another.");
    }
    if (token === 'crew_name_invalid') {
      throw AppError.validation(`Crew name must be ${CREW_NAME_MIN} to ${CREW_NAME_MAX} characters.`);
    }
    if (token === 'invalid_code' || token === 'invalid_argument') {
      // Generated code was rejected or the argument shape was off; retry a fresh code once more.
      logRpcFailure('create_crew_with_admin retry', error);
      continue;
    }
    logRpcFailure('create_crew_with_admin', error);
    throw AppError.internal('We could not create your Crew. Please try again.');
  }

  throw AppError.internal('We could not create your Crew right now. Please try again.');
}

export async function joinCrew(
  userId: string,
  rawCode: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<JoinCrewResponse> {
  const code = rawCode.trim().toUpperCase();
  if (!code) throw new AppError('invalid_code', 'Enter the 6-character invite code.');

  const { error } = await admin.rpc('join_crew_by_code', { p_user_id: userId, p_code: code });
  if (error) {
    const token = rpcErrorToken(error);
    if (token === 'invalid_code') {
      throw new AppError('invalid_code', "We couldn't find a Crew with that invite code. Check the six characters and try again.");
    }
    if (token === 'crew_full') {
      throw new AppError('crew_full', `This Crew is full (${MAX_CREW_MEMBERS} members).`);
    }
    if (token === 'already_in_crew') {
      throw new AppError('already_in_crew', "You're already in a Crew. Leave it before joining another.");
    }
    if (token === 'invalid_argument') throw AppError.validation('Enter a valid invite code.');
    logRpcFailure('join_crew_by_code', error);
    throw AppError.internal('We could not join that Crew. Please try again.');
  }

  const crew = await getCrewSummary(userId, admin);
  if (!crew) throw AppError.internal('We could not load your Crew. Please try again.');
  return { crew, nextPath: await nextPathFor(userId, admin) };
}

export async function leaveCrew(userId: string, admin: SupabaseClient = createAdminClient()): Promise<LeaveCrewResponse> {
  const { error } = await admin.rpc('leave_crew', { p_user_id: userId });
  if (error) {
    if (rpcErrorToken(error) === 'not_in_crew') {
      throw new AppError('not_in_crew', "You're not in a Crew.");
    }
    logRpcFailure('leave_crew', error);
    throw AppError.internal('We could not leave your Crew. Please try again.');
  }
  return { ok: true };
}

export async function rotateInvite(
  crewId: string,
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<RotateInviteResponse> {
  await assertAdmin(crewId, userId, admin);

  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt += 1) {
    const candidate = generateCrewCode();
    const { data, error } = await admin.rpc('rotate_crew_code', {
      p_crew_id: crewId,
      p_user_id: userId,
      p_new_code: candidate,
    });
    if (!error) {
      const code = typeof data === 'string' && CREW_CODE_PATTERN.test(data.toUpperCase()) ? data.toUpperCase() : candidate;
      return { invite: buildInvite(code) };
    }

    const token = rpcErrorToken(error);
    if (token === 'code_taken' || token === 'invalid_code') continue;
    if (token === 'forbidden') throw AppError.forbidden('Only the Crew admin can rotate the invite code.');
    if (token === 'invalid_argument') throw AppError.validation('Enter a valid Crew.');
    logRpcFailure('rotate_crew_code', error);
    throw AppError.internal('We could not create a new invite code. Please try again.');
  }

  throw AppError.internal('We could not create a new invite code right now. Please try again.');
}

export async function renameCrew(
  crewId: string,
  userId: string,
  rawName: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<RenameCrewResponse> {
  await assertAdmin(crewId, userId, admin);
  const name = parseInput(crewNameSchema, rawName, 'Crew name');

  const { data: row, error } = await admin
    .from('crews')
    .update({ name })
    .eq('id', crewId)
    .select('id')
    .maybeSingle();
  if (error) {
    logRpcFailure('rename crew', error);
    throw AppError.internal('We could not rename your Crew. Please try again.');
  }
  if (!row) throw AppError.notFound("We couldn't find that Crew.");

  const crew = await getCrewSummary(userId, admin);
  if (!crew) throw AppError.internal('We could not load your Crew. Please try again.');
  return { crew };
}
