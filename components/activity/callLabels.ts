import type { ActivityCallSummary } from '@/lib/contracts';

const IST = 'Asia/Kolkata';

/** "7:30 pm" in Asia/Kolkata from an ISO timestamp; null when unparseable. */
export function formatIstTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: IST,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(at);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  const hour = get('hour');
  const minute = get('minute');
  const period = get('dayPeriod').toLowerCase();
  if (!hour || !minute || !period) return null;
  return `${hour}:${minute} ${period}`;
}

/** "Sat 26 Dec, 8:15 pm" in Asia/Kolkata from an ISO timestamp. */
export function formatIstDateTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: IST,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(at);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  const weekday = get('weekday');
  const day = get('day');
  const month = get('month');
  const hour = get('hour');
  const minute = get('minute');
  const period = get('dayPeriod').toLowerCase();
  if (!day || !month || !hour || !minute || !period) return null;
  const dateLabel = weekday ? `${weekday} ${day} ${month}` : `${day} ${month}`;
  return `${dateLabel}, ${hour}:${minute} ${period}`;
}

/** Today's YYYY-MM-DD in Asia/Kolkata (the Proof Day). */
export function istProofDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Current HH:MM in Asia/Kolkata for the activity creation form. */
export function istClock(now: Date = new Date()): { date: string; hhmm: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    hhmm: `${get('hour')}:${get('minute')}`,
  };
}

/** Human call status from server data only — never fabricates a call or connected state. */
export function callLabel(call: ActivityCallSummary | null | undefined): string | null {
  if (!call) return null;
  switch (call.state) {
    case 'scheduled': {
      const time = formatIstTime(call.scheduledAt);
      return time ? `Call at ${time}` : 'Call scheduled';
    }
    case 'snoozed': {
      const time = formatIstTime(call.scheduledAt);
      return time ? `Snoozed — callback at ${time}` : 'Snoozed — callback queued';
    }
    case 'dialing':
      return 'Calling…';
    case 'connected':
      return 'Call connected';
    case 'no_answer':
    case 'busy':
    case 'failed':
      return 'Call missed';
    case 'none':
    default:
      if (!call.enabled) return null;
      switch (call.reason) {
        case 'no_contact_consent':
          return 'Add a phone in Settings to get call reminders';
        case 'outside_window':
          return 'Call reminder paused outside call hours';
        case 'max_callbacks':
          return 'No more callbacks left';
        default:
          return null;
      }
  }
}

/** Short lead-time hint for group activities with a scheduled call. */
export function callLeadLabel(activity: {
  callReminder: boolean;
  callLeadMinutes: number;
  call: ActivityCallSummary;
}): string | null {
  if (!activity.callReminder) return null;
  if (activity.call.state === 'scheduled' && activity.callLeadMinutes > 0) {
    return `Call ${activity.callLeadMinutes} min before`;
  }
  return callLabel(activity.call);
}
