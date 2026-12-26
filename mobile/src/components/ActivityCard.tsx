import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { respondActivity, updateActivity } from '@/api/endpoints';
import type { ActivityStatus, ActivitySummary } from '@/api/contracts';
import { errorMessage } from '@/api/client';
import { formatIstDateTime } from '@/lib/format';
import { colors, radii, shadows } from '@/theme/tokens';
import { CheckIcon } from './icons';
import { Avatar, Card, Ribbon, Txt } from './ui';

const NO_PHONE_LINE = 'Add a phone number + consent in You to get call reminders.';

/** Plain confirmation shown under the response buttons once a status is saved. */
function responseConfirmation(kind: ActivitySummary['kind'], value: ActivityStatus): string {
  if (kind === 'group') {
    if (value === 'in') return 'Saved — you’re in. See you there.';
    if (value === 'later') return 'Saved — we’ll nudge you when it’s time.';
    return 'Saved — you’re not coming. You can change this anytime.';
  }
  if (value === 'in') return 'Saved — you’re doing it now.';
  if (value === 'later') return 'Saved — we’ll remind you later.';
  return 'Saved — not today. Taken off today’s list.';
}

function callStateLabel(activity: ActivitySummary): string | null {
  const c = activity.call;
  if (c.reason === 'no_contact_consent') return 'Add a phone number + consent in You to get call reminders.';
  if (c.reason === 'outside_window') return 'Calls only happen between 8:00 am and 9:30 pm IST.';
  if (c.reason === 'max_callbacks') return 'No more callbacks for this activity.';
  switch (c.state) {
    case 'scheduled': {
      if (!c.scheduledAt) return 'Call reminder scheduled.';
      const at = formatIstDateTime(c.scheduledAt);
      return `Call at ${at.time}${at.isToday ? '' : ` (${at.date})`}.`;
    }
    case 'dialing':
      return 'Calling you now…';
    case 'connected':
      return 'On the call now.';
    case 'no_answer':
      return 'Call was not answered.';
    case 'busy':
      return 'Your line was busy.';
    case 'failed':
      return "The call couldn't connect.";
    case 'snoozed':
      return c.snoozeMinutes ? `Callback in ${c.snoozeMinutes} min.` : 'Callback snoozed.';
    default:
      return null;
  }
}

function statusOptions(kind: ActivitySummary['kind']): { value: ActivityStatus; label: string }[] {
  if (kind === 'group') {
    return [
      { value: 'in', label: 'Show up' },
      { value: 'later', label: 'Do it later' },
      { value: 'out', label: 'Not coming' },
    ];
  }
  return [
    { value: 'in', label: 'Do it now' },
    { value: 'later', label: 'Do it later' },
    { value: 'out', label: 'Not today' },
  ];
}

function activeBg(value: ActivityStatus): string {
  if (value === 'in') return colors.leaf;
  if (value === 'later') return colors.marigold;
  return colors.paperDeep;
}

function activeFg(value: ActivityStatus): string {
  return value === 'in' ? colors.cream : colors.ink;
}

const STATUS_MARK: Record<ActivityStatus | 'none', string> = {
  in: '✓',
  later: '⏳',
  out: '✕',
  none: '·',
};

export function ActivityCard({
  activity,
  onChanged,
  onDoNow,
  callReady,
}: {
  activity: ActivitySummary;
  onChanged: (next: ActivitySummary) => void;
  onDoNow?: (activity: ActivitySummary) => void;
  /** False when the learner has no callable phone + consent yet (unknown = undefined). */
  callReady?: boolean;
}) {
  const [pending, setPending] = useState<ActivityStatus | null>(null);
  const [callPending, setCallPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const at = formatIstDateTime(activity.startsAt);
  const options = statusOptions(activity.kind);
  const callLine = activity.callReminder || activity.call.state !== 'none' ? callStateLabel(activity) : null;
  const isPast = at.isPast;
  const canTurnCallOn = callReady !== false;
  const needsPhone = !canTurnCallOn && !activity.callReminder;
  const callToggleBlocked = callPending || pending !== null || needsPhone;
  const confirmation = activity.myStatus ? responseConfirmation(activity.kind, activity.myStatus) : null;

  const respond = async (value: ActivityStatus) => {
    if (pending || callPending) return;
    setError(null);
    if (activity.myStatus === value) {
      if (value === 'in' && activity.kind === 'skill' && onDoNow) onDoNow(activity);
      return;
    }
    // Skill "Do it now" goes straight into logging; show pending state accordingly.
    setPending(value);
    try {
      const res = await respondActivity(activity.id, { response: value });
      onChanged(res.activity);
      if (value === 'in' && activity.kind === 'skill' && onDoNow) onDoNow(res.activity);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(null);
    }
  };

  const toggleCall = async () => {
    if (callPending || pending) return;
    if (needsPhone) {
      setError('Add a phone number and call consent in You first.');
      return;
    }
    setError(null);
    setCallPending(true);
    try {
      const res = await updateActivity(activity.id, { callReminder: !activity.callReminder });
      onChanged(res.activity);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setCallPending(false);
    }
  };

  return (
    <Card tone="cream" style={[styles.card, isPast && activity.myStatus !== 'in' && { opacity: 0.88 }]}>
      <View style={styles.topRow}>
        <View style={styles.ribbonRow}>
          <Ribbon tone={activity.kind === 'group' ? 'indigo' : 'marigold'}>
            {activity.kind === 'group' ? 'Crew activity' : activity.skillName ?? 'Skill'}
          </Ribbon>
          {activity.durationMinutes ? (
            <Txt variant="tiny">
              {activity.durationMinutes} min
            </Txt>
          ) : null}
        </View>
        <Txt variant="label" color={at.isPast ? colors.inkSoft : colors.indigo}>
          {at.isToday ? `Today · ${at.time}` : `${at.date} · ${at.time}`}
        </Txt>
      </View>

      <Txt variant="subhead" style={{ marginTop: 8 }}>
        {activity.title}
      </Txt>
      {activity.note ? (
        <Txt variant="small" style={{ marginTop: 3 }}>
          {activity.note}
        </Txt>
      ) : null}

      {callLine || activity.createdByMe || needsPhone ? (
        <View style={styles.callRow}>
          <Txt variant="tiny" style={styles.flex}>
            {needsPhone
              ? `📞 ${NO_PHONE_LINE}`
              : activity.callReminder || activity.call.state !== 'none'
                ? `📞 ${callLine ?? 'Call reminder on.'}`
                : '📞 Call reminder off.'}
          </Txt>
          {activity.createdByMe ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                needsPhone
                  ? 'Call reminders need a phone number in You'
                  : activity.callReminder
                    ? 'Turn call reminder off'
                    : 'Turn call reminder on'
              }
              accessibilityState={{ disabled: callToggleBlocked }}
              onPress={() => void toggleCall()}
              disabled={callToggleBlocked}
              style={[
                styles.callToggle,
                activity.callReminder && styles.callToggleOn,
                needsPhone && styles.callToggleDisabled,
              ]}
              hitSlop={6}
            >
              {callPending ? (
                <ActivityIndicator size="small" color={colors.ink} />
              ) : (
                <Txt variant="tiny" color={colors.ink} style={{ fontFamily: 'InstrumentSans_700Bold' }}>
                  {activity.callReminder ? 'Call on' : 'Call off'}
                </Txt>
              )}
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {activity.kind === 'group' && activity.participants.length > 0 ? (
        <View style={styles.participants}>
          {activity.participants.map((p, index) => (
            <View key={`${p.displayName}-${index}`} style={styles.participant}>
              <Avatar name={p.displayName} color={p.avatarColor} size={24} />
              <Txt variant="tiny" color={colors.ink}>
                {p.displayName} {STATUS_MARK[p.response ?? 'none']}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}

      {error ? (
        <Txt variant="small" color={colors.vermilionDeep} style={{ marginTop: 8 }}>
          {error}
        </Txt>
      ) : null}

      <View style={styles.actions}>
        {options.map((opt) => {
          const selected = activity.myStatus === opt.value;
          const isPending = pending === opt.value;
          return (
            <Pressable
              key={opt.value}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled: pending !== null }}
              disabled={pending !== null || callPending}
              onPress={() => void respond(opt.value)}
              style={({ pressed }) => [
                styles.actionBtn,
                selected && { backgroundColor: activeBg(opt.value), borderColor: colors.ink },
                pressed && styles.actionPressed,
              ]}
            >
              {isPending ? (
                <ActivityIndicator size="small" color={selected ? activeFg(opt.value) : colors.ink} />
              ) : (
                <Txt
                  variant="label"
                  style={[styles.actionLabel, { color: selected ? activeFg(opt.value) : colors.ink }]}
                  numberOfLines={1}
                >
                  {selected ? `${STATUS_MARK[opt.value]} ` : ''}
                  {opt.label}
                </Txt>
              )}
            </Pressable>
          );
        })}
      </View>

      {confirmation ? (
        <View style={styles.confirmRow} testID="activity-confirm">
          <CheckIcon size={14} color={colors.leaf} />
          <Txt variant="small" color={colors.leaf} style={styles.flex}>
            {confirmation}
          </Txt>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { marginBottom: 12, padding: 14 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  ribbonRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  callRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  callToggle: {
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
    minWidth: 64,
    alignItems: 'center',
    backgroundColor: colors.cream,
  },
  callToggleOn: { backgroundColor: colors.marigoldSoft },
  callToggleDisabled: { opacity: 0.45 },
  confirmRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  participants: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  participant: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  actions: { flexDirection: 'row', gap: 6, marginTop: 12 },
  actionBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: radii.md,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    ...shadows.cardSmall,
  },
  actionPressed: { transform: [{ translateX: 1 }, { translateY: 1 }], boxShadow: '1px 1px 0px #1b1a2f' },
  actionLabel: { fontSize: 12, textAlign: 'center' },
});
