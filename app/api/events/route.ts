// POST /api/events — whitelisted client analytics (no PII, no free text).
// Accepts only `AnalyticsEventName` values and ≤10 flat props (string ≤120 chars, number,
// boolean, null). Attributes the signed-in user when a valid session exists; otherwise
// stores an anonymous row. Rate-limited per IP.

import { z } from 'zod';
import type {
  AnalyticsEventName,
  AnalyticsEventRequest,
  AnalyticsEventResponse,
} from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { getSessionUser } from '@/lib/authz';
import { json, withRoute } from '@/lib/http';
import { checkRateLimit, clientIp } from '@/lib/rateLimit';

export const runtime = 'nodejs';

/** Mirrors `AnalyticsEventName` in lib/contracts.ts; the `satisfies` keeps both in lockstep. */
const ANALYTICS_EVENT_NAMES = [
  'auth_completed',
  'crew_created',
  'crew_joined',
  'onboarding_step_completed',
  'ladder_generated',
  'if_then_saved',
  'reminder_banner_shown',
  'reminder_ics_downloaded',
  'checkin_started',
  'rescue_offered',
  'rescue_started',
  'recording_submitted',
  'proof_uploaded',
  'transcript_ready',
  'phase_a_completed',
  'followup_asked',
  'followup_answered',
  'prism_gate',
  'proof_scored',
  'needs_witness',
  'vouched',
  'flag_raised',
  'proof_void',
  'card_generated',
  'card_shared',
  'share_link_opened',
  'feed_opened',
  'cheer_sent',
  'u_turn_used',
  'comeback_badge',
  'season_closed',
  'account_deleted',
] as const satisfies readonly AnalyticsEventName[];

const MAX_PROPS = 10;
const MAX_PROP_STRING = 120;
const MAX_PROP_KEY = 60;

const propValueSchema = z.union([z.string().max(MAX_PROP_STRING), z.number(), z.boolean(), z.null()]);

const eventsSchema = z
  .object({
    name: z.enum(ANALYTICS_EVENT_NAMES),
    props: z
      .record(z.string().min(1).max(MAX_PROP_KEY), propValueSchema)
      .refine((props) => Object.keys(props).length <= MAX_PROPS, {
        message: `Send at most ${MAX_PROPS} properties.`,
      })
      .optional(),
  })
  .strict() satisfies z.ZodType<AnalyticsEventRequest>;

export const POST = withRoute({ auth: 'public', schema: eventsSchema }, async ({ body, request, getSupabase, getAdmin }) => {
  const ipLimit = checkRateLimit(`events:ip:${clientIp(request)}`, 60, 60_000);
  if (!ipLimit.allowed) {
    throw AppError.rateLimited(`Slow down a moment. Please try again in ${ipLimit.retryAfterSec} seconds.`);
  }

  // Attribution is optional: an absent/expired session or unset auth config must not fail the event.
  let userId: string | null = null;
  try {
    const user = await getSessionUser(await getSupabase());
    userId = user?.id ?? null;
  } catch {
    userId = null;
  }

  const { error } = await getAdmin().from('analytics_events').insert({
    user_id: userId,
    name: body.name,
    props_json: body.props ?? {},
  });
  if (error) {
    console.error('[events] insert failed', { code: error.code });
    throw AppError.internal('We could not record that event. Please try again.');
  }

  return json<AnalyticsEventResponse>({ ok: true });
});
