// GET /api/leaderboard?skill=<name>&limit=50 — global Elo-style skill leaderboard (auth required).
// Returns no user ids or emails; unknown skills return an empty board (never creates catalogue rows).

import { NextResponse } from 'next/server';
import { AppError } from '@/lib/domain/errors';
import { normalizeSkillName } from '@/lib/domain/skillCatalogue';
import { json, withRoute } from '@/lib/http';
import { getGlobalLeaderboard } from '@/lib/services/skillRatings';

export const runtime = 'nodejs';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export const GET = withRoute({ auth: 'user' }, async ({ request, user, getAdmin }) => {
  const params = request.nextUrl.searchParams;
  const skill = normalizeSkillName(params.get('skill') ?? '');
  if (!skill || skill.length > 60) {
    throw AppError.validation('Choose a skill to view its leaderboard.');
  }

  let limit = DEFAULT_LIMIT;
  const rawLimit = params.get('limit');
  if (rawLimit !== null && rawLimit.trim() !== '') {
    const parsed = Number(rawLimit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_LIMIT) {
      throw AppError.validation(`Limit must be between 1 and ${MAX_LIMIT}.`);
    }
    limit = parsed;
  }

  const board = await getGlobalLeaderboard(getAdmin(), user.id, skill, limit);
  return json(board) as NextResponse;
});
