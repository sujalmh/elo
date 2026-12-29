// POST /api/onboarding/ladder — generate a 5-level practice ladder for a skill.
// AI ladder (DeepSeek structured JSON, strict schema) with deterministic template fallback.

import { z } from 'zod';
import { API, type DeclaredLevel, type LadderRequest, type LadderResponse } from '@/lib/contracts';
import { OLLIE_LANG_CODES, type OllieLang } from '@/lib/domain/types';
import { json, withRoute } from '@/lib/http';
import { enforceRateLimit } from '@/lib/rateLimit';
import { generateLadder } from '@/lib/ai/ladder';

export const runtime = 'nodejs';
export const maxDuration = 45;

export const ladderRequestSchema = z
  .object({
    skill: z.string().trim().min(2).max(60),
    declaredLevel: z.enum(['new', 'some', 'comfortable']),
    minutes: z.number().int().min(5).max(120),
    language: z.enum(OLLIE_LANG_CODES as unknown as [OllieLang, ...OllieLang[]]),
  })
  .strict() satisfies z.ZodType<LadderRequest>;

export const POST = withRoute(
  { auth: 'user', schema: ladderRequestSchema },
  async ({ user, body, getAdmin }) => {
    await enforceRateLimit(getAdmin(), `onboarding:ladder:${user.id}`, 10, 60_000);
    const input = body as LadderRequest;
    const ladder = await generateLadder({
      skill: input.skill,
      declaredLevel: input.declaredLevel as DeclaredLevel,
      minutes: input.minutes,
      language: input.language,
      admin: getAdmin(),
      userId: user.id,
      route: API.onboarding.ladder,
    });
    return json<LadderResponse>({ ladder });
  },
);
