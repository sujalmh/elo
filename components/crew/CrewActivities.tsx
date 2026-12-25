'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  API,
  type ActivityListResponse,
  type ActivityMutationResponse,
  type ActivityStatus,
  type ActivitySummary,
  type CreateActivityRequest,
  type CrewRole,
} from '@/lib/contracts';
import { shiftProofDate } from '@/components/skill/overviewFallback';
import { Medallion } from '@/components/brand/Medallion';
import { ActivityResponseControls } from '@/components/activity/ActivityResponseControls';
import { callLabel, callLeadLabel, formatIstDateTime } from '@/components/activity/callLabels';
import { apiErrorMessage, simulateRespond, simulateToggleCall } from '@/components/activity/previewActivity';
import { ActivityCreateSheet } from './ActivityCreateSheet';
import crewStyles from './CrewScreen.module.css';
import styles from './CrewActivities.module.css';

export interface CrewActivitiesProps {
  /** Today's Asia/Kolkata Proof Day (YYYY-MM-DD). */
  proofDate: string;
  myRole: CrewRole;
  preview?: boolean;
  /** Dev preview fixtures from @/lib/fixtures; never used in real mode. */
  previewActivities?: ActivitySummary[] | null;
}

function groupStatusLabel(status: ActivityStatus | null): string {
  switch (status) {
    case 'in':
      return 'Show up';
    case 'later':
      return 'Do it later';
    case 'out':
      return 'Not coming';
    default:
      return 'Waiting';
  }
}

function PhoneGlyph() {
  return (
    <svg className={styles.callIcon} viewBox="0 0 18 18" aria-hidden="true" focusable="false">
      <path
        d="M4.2 2.5 L6.8 2.5 L8 6 L6.2 7.4 C6.9 9 8 10.1 9.6 10.8 L11 9 L14.5 10.2 L14.5 12.8 C14.5 14 13.5 14.9 12.3 14.8 C7 14.4 3.6 11 3.2 5.7 C3.1 4.5 4 3.5 4.2 2.5 Z"
        fill="#F6A723"
        stroke="#1B1A2F"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Calm Crew Activities section: upcoming/past group activities, plan sheet, statuses. */
export function CrewActivities({
  proofDate,
  myRole,
  preview = false,
  previewActivities = null,
}: CrewActivitiesProps) {
  const headingId = useId();
  const upcomingId = useId();
  const pastId = useId();
  const localSeq = useRef(0);

  const initialPreview = preview && previewActivities ? previewActivities.filter((a) => a.kind === 'group') : null;
  const [activities, setActivities] = useState<ActivitySummary[] | null>(initialPreview);
  const [loaded, setLoaded] = useState<boolean>(Boolean(initialPreview));
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sheetOpen, setSheetOpen] = useState(false);

  const query = `${API.activities}?from=${encodeURIComponent(shiftProofDate(proofDate, -7))}&to=${encodeURIComponent(shiftProofDate(proofDate, 14))}`;
  const fetchOptions = { credentials: 'same-origin' as const, cache: 'no-store' as const };

  useEffect(() => {
    if (preview) {
      const list = previewActivities ? previewActivities.filter((a) => a.kind === 'group') : null;
      setActivities(list);
      setLoaded(Boolean(list));
      return;
    }
    let alive = true;
    setLoaded(false);
    (async () => {
      try {
        const res = await fetch(query, fetchOptions);
        if (!alive || !res.ok) return;
        const data = (await res.json().catch(() => null)) as ActivityListResponse | null;
        if (!alive) return;
        const list = Array.isArray(data?.activities) ? data.activities : [];
        setActivities(list.filter((a) => a.kind === 'group'));
        setLoaded(true);
      } catch {
        /* Routes not live yet — hide the whole section quietly. */
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proofDate, preview]);

  const refresh = useCallback(async () => {
    if (preview) return;
    try {
      const res = await fetch(query, fetchOptions);
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as ActivityListResponse | null;
      if (Array.isArray(data?.activities)) {
        setActivities(data.activities.filter((a) => a.kind === 'group'));
        setLoaded(true);
      }
    } catch {
      /* Keep local state from the mutation response. */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proofDate, preview]);

  const replaceActivity = (updated: ActivitySummary) => {
    setActivities((current) =>
      current ? current.map((item) => (item.id === updated.id ? updated : item)) : current,
    );
  };

  const clearError = (id: string) => {
    setErrors((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  };

  const setRowError = (id: string, message: string) => {
    setErrors((current) => ({ ...current, [id]: message }));
  };

  const respond = async (activity: ActivitySummary, response: ActivityStatus, snoozeMinutes?: 10 | 15 | 30) => {
    if (busy[activity.id]) return;
    clearError(activity.id);

    if (preview) {
      replaceActivity(simulateRespond(activity, response, snoozeMinutes));
      return;
    }

    setBusy((current) => ({ ...current, [activity.id]: true }));
    try {
      const res = await fetch(`${API.activity(activity.id)}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(snoozeMinutes ? { response, snoozeMinutes } : { response }),
      });
      if (!res.ok) {
        setRowError(activity.id, await apiErrorMessage(res, "We couldn't save that answer. Please try again."));
        return;
      }
      const data = (await res.json().catch(() => null)) as ActivityMutationResponse | null;
      if (data?.activity) replaceActivity(data.activity);
      void refresh();
    } catch {
      setRowError(activity.id, 'Could not reach Elo. Check your connection and try again.');
    } finally {
      setBusy((current) => {
        const next = { ...current };
        delete next[activity.id];
        return next;
      });
    }
  };

  const toggleCall = async (activity: ActivitySummary) => {
    if (busy[activity.id]) return;
    clearError(activity.id);

    if (preview) {
      replaceActivity(simulateToggleCall(activity));
      return;
    }

    setBusy((current) => ({ ...current, [activity.id]: true }));
    try {
      const res = await fetch(API.activity(activity.id), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ callReminder: !activity.callReminder }),
      });
      if (!res.ok) {
        setRowError(activity.id, await apiErrorMessage(res, "We couldn't change call reminders just now."));
        return;
      }
      const data = (await res.json().catch(() => null)) as ActivityMutationResponse | null;
      if (data?.activity) replaceActivity(data.activity);
      void refresh();
    } catch {
      setRowError(activity.id, 'Could not reach Elo. Check your connection and try again.');
    } finally {
      setBusy((current) => {
        const next = { ...current };
        delete next[activity.id];
        return next;
      });
    }
  };

  const cancelActivity = async (activity: ActivitySummary) => {
    if (busy[activity.id]) return;
    clearError(activity.id);

    if (preview) {
      setActivities((current) => current ? current.filter((item) => item.id !== activity.id) : current);
      return;
    }

    setBusy((current) => ({ ...current, [activity.id]: true }));
    try {
      const res = await fetch(API.activity(activity.id), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ cancel: true }),
      });
      if (!res.ok) {
        setRowError(activity.id, await apiErrorMessage(res, "We couldn't cancel that activity. Please try again."));
        return;
      }
      setActivities((current) => current ? current.filter((item) => item.id !== activity.id) : current);
      void refresh();
    } catch {
      setRowError(activity.id, 'Could not reach Elo. Check your connection and try again.');
    } finally {
      setBusy((current) => {
        const next = { ...current };
        delete next[activity.id];
        return next;
      });
    }
  };

  const createActivity = async (input: CreateActivityRequest) => {
    if (preview) {
      localSeq.current += 1;
      const id = `fx-activity-local-${localSeq.current}`;
      const template = (activities ?? previewActivities ?? []).find((a) => a.participants.length > 0);
      const startsAt = input.startsAt;
      const leadMs = (input.callLeadMinutes ?? 30) * 60_000;
      const enabled = input.callReminder !== false;
      const created: ActivitySummary = {
        id,
        kind: 'group',
        title: input.title ?? 'Crew activity',
        note: input.note ?? null,
        skillId: null,
        skillName: null,
        startsAt,
        durationMinutes: input.durationMinutes ?? null,
        callReminder: enabled,
        callLeadMinutes: input.callLeadMinutes ?? 30,
        myStatus: null,
        myRespondedVia: null,
        call: {
          enabled,
          state: enabled ? 'scheduled' : 'none',
          scheduledAt: enabled ? new Date(new Date(startsAt).getTime() - leadMs).toISOString() : null,
          isCallback: false,
          snoozeMinutes: null,
          callbacksUsed: 0,
          reason: null,
        },
        participants: (template?.participants ?? []).map((person) => ({
          ...person,
          response: null,
          respondedAt: null,
          respondedVia: null,
        })),
        createdByMe: true,
      };
      setActivities((current) => [...(current ?? []), created]);
      setLoaded(true);
      return;
    }

    const res = await fetch(API.activities, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      throw new Error(await apiErrorMessage(res, "We couldn't plan that activity. Please try again."));
    }
    const data = (await res.json().catch(() => null)) as ActivityMutationResponse | null;
    if (!data?.activity) {
      throw new Error("We couldn't read the saved activity. Please try again.");
    }
    setActivities((current) => [...(current ?? []), data.activity]);
    setLoaded(true);
    void refresh();
  };

  /* Preview ignores the real clock so fixture split stays deterministic. */
  const nowMs = Date.now();
  const groups = activities ?? [];
  const upcoming = groups
    .filter((a) => (preview ? a.id !== 'fx-act-group-review' : new Date(a.startsAt).getTime() >= nowMs))
    .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  const past = groups
    .filter((a) => (preview ? a.id === 'fx-act-group-review' : new Date(a.startsAt).getTime() < nowMs))
    .sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime());

  if (!loaded) return null;

  const renderCard = (activity: ActivitySummary) => {
    const when = formatIstDateTime(activity.startsAt);
    const callSummary = callLeadLabel(activity) ?? callLabel(activity.call);
    const showCreator = activity.createdByMe || myRole === 'admin';
    const rowBusy = Boolean(busy[activity.id]);
    const duration =
      typeof activity.durationMinutes === 'number' && activity.durationMinutes > 0
        ? `${activity.durationMinutes} min`
        : null;

    return (
      <li
        key={activity.id}
        className={`${crewStyles.creamCard} ${styles.card}`}
        data-testid={`crew-activity-${activity.id}`}
      >
        <h3 className={styles.cardTitle}>{activity.title}</h3>
        {when ? (
          <p className={styles.when}>
            {when}
            {duration ? `, ${duration}` : ''}
          </p>
        ) : null}
        {activity.note ? <p className={styles.note}>{activity.note}</p> : null}

        {callSummary ? (
          <p className={styles.callLine} data-testid={`crew-activity-call-${activity.id}`}>
            <PhoneGlyph />
            <span>{callSummary}</span>
          </p>
        ) : null}

        {activity.participants.length > 0 ? (
          <ul className={styles.participants} aria-label={`Responses for ${activity.title}`}>
            {activity.participants.map((person, index) => {
              const status = groupStatusLabel(person.response);
              return (
                <li key={`${person.displayName}-${index}`} className={styles.person}>
                  <span aria-hidden="true">
                    <MedallionSmall initial={person.displayName} color={person.avatarColor} />
                  </span>
                  <span>{person.displayName}{person.isMe ? ' (you)' : ''}</span>
                  <span
                    className={`${styles.personStatus} ${person.response === 'in' ? styles.personStatusYes : ''}`}
                  >
                    {status}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}

        <div className={styles.responses}>
          <ActivityResponseControls
            activity={activity}
            group
            busy={rowBusy}
            error={errors[activity.id] ?? null}
            testPrefix="crew-activity"
            onRespond={(response, snoozeMinutes) => void respond(activity, response, snoozeMinutes)}
          />
        </div>

        {showCreator ? (
          <div className={styles.creatorActions}>
            <button
              type="button"
              className={styles.toggleCall}
              aria-pressed={activity.callReminder}
              disabled={rowBusy}
              data-testid={`crew-activity-toggle-call-${activity.id}`}
              onClick={() => void toggleCall(activity)}
            >
              {activity.callReminder ? 'Call me' : 'Calls off'}
            </button>
            <button
              type="button"
              className={styles.cancelBtn}
              disabled={rowBusy}
              data-testid={`crew-activity-cancel-btn-${activity.id}`}
              onClick={() => void cancelActivity(activity)}
            >
              Cancel activity
            </button>
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <section
      className={crewStyles.section}
      aria-labelledby={headingId}
      data-testid="crew-activities"
    >
      <div className={styles.headRow}>
        <div>
          <h2 id={headingId} className={crewStyles.sectionTitle}>
            Activities
          </h2>
          <p className={crewStyles.sectionSub}>Things your Crew planned together.</p>
        </div>
        <button
          type="button"
          className={styles.createBtn}
          data-testid="crew-activity-create-toggle"
          onClick={() => setSheetOpen(true)}
        >
          Plan an activity
        </button>
      </div>

      {upcoming.length > 0 ? (
        <div className={styles.groupBlock} data-testid="crew-activities-upcoming">
          <h3 id={upcomingId} className={styles.groupHeading}>
            Upcoming
          </h3>
          <ul className={styles.list} aria-labelledby={upcomingId}>
            {upcoming.map(renderCard)}
          </ul>
        </div>
      ) : null}

      {past.length > 0 ? (
        <div className={styles.groupBlock} data-testid="crew-activities-past">
          <h3 id={pastId} className={styles.groupHeading}>
            Past
          </h3>
          <ul className={styles.list} aria-labelledby={pastId}>
            {past.map(renderCard)}
          </ul>
        </div>
      ) : null}

      {upcoming.length === 0 && past.length === 0 ? (
        <p className={styles.emptyNote}>No activities planned yet. Plan one when you&apos;re ready.</p>
      ) : null}

      <ActivityCreateSheet
        open={sheetOpen}
        onCreate={createActivity}
        onClose={() => setSheetOpen(false)}
      />
    </section>
  );
}

/** Tiny Medallion wrapper keeps the status line compact on mobile. */
function MedallionSmall({ initial, color }: { initial: string; color: ActivitySummary['participants'][number]['avatarColor'] }) {
  return <Medallion initial={initial} color={color} size="sm" title="" />;
}
