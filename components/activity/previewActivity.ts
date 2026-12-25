import type { ActivityCallSummary, ActivityStatus, ActivitySummary } from '@/lib/contracts';

/** Preview-only local simulation of a response; no API calls or fabricated server call states. */
export function simulateRespond(
  activity: ActivitySummary,
  response: ActivityStatus,
  snoozeMinutes?: 10 | 15 | 30,
): ActivitySummary {
  const previous = activity.call;
  let call: ActivityCallSummary = { ...previous };
  if (response === 'later' && snoozeMinutes && activity.callReminder) {
    call = {
      ...previous,
      enabled: true,
      state: 'snoozed',
      scheduledAt: new Date(Date.now() + snoozeMinutes * 60_000).toISOString(),
      isCallback: true,
      snoozeMinutes,
      callbacksUsed: previous.callbacksUsed + 1,
      reason: null,
    };
  } else {
    call = {
      ...previous,
      state: 'none',
      scheduledAt: null,
      isCallback: false,
      snoozeMinutes: null,
      reason: null,
    };
  }

  return {
    ...activity,
    myStatus: response,
    myRespondedVia: 'app',
    call,
    participants: activity.participants.map((person) =>
      person.isMe ? { ...person, response, respondedVia: 'app', respondedAt: new Date().toISOString() } : person,
    ),
  };
}

/** Preview-only local simulation of the per-activity call reminder toggle. */
export function simulateToggleCall(activity: ActivitySummary): ActivitySummary {
  const next = !activity.callReminder;
  const leadMs = Math.max(0, activity.callLeadMinutes) * 60_000;
  const scheduledAt = new Date(new Date(activity.startsAt).getTime() - leadMs).toISOString();
  return {
    ...activity,
    callReminder: next,
    call: next
      ? {
          ...activity.call,
          enabled: true,
          state: 'scheduled',
          scheduledAt,
          isCallback: false,
          snoozeMinutes: null,
          reason: null,
        }
      : {
          ...activity.call,
          enabled: false,
          state: 'none',
          scheduledAt: null,
          isCallback: false,
          snoozeMinutes: null,
          reason: null,
        },
  };
}

/** Warm, short inline error message from a failed JSON API response. */
export async function apiErrorMessage(
  res: Response,
  fallback: string,
): Promise<string> {
  const data = (await res.json().catch(() => null)) as { error?: { message?: string } | string } | null;
  const message = typeof data?.error === 'string' ? data.error : data?.error?.message;
  return message && message.trim() ? message : fallback;
}
