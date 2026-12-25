'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { API, type ActivityListResponse, type ActivityMutationResponse, type ActivityStatus, type ActivitySummary } from '@/lib/contracts';
import { ActivityResponseControls } from './ActivityResponseControls';
import { callLabel, formatIstTime } from './callLabels';
import { apiErrorMessage, simulateRespond, simulateToggleCall } from './previewActivity';
import styles from './TodayActivities.module.css';

export interface TodayActivitiesProps {
  /** Today's Asia/Kolkata Proof Day (YYYY-MM-DD). */
  proofDate: string;
  preview?: boolean;
  /** Dev preview fixtures from @/lib/fixtures; never used in real mode. */
  previewActivities?: ActivitySummary[] | null;
}

function sortedActivities(list: ActivitySummary[]): ActivitySummary[] {
  return [...list].sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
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

/**
 * Quiet Today's activities list — one cream row per activity directly after
 * the action card. Real mode hides the whole section on 404/network failure;
 * preview mode simulates mutations locally on the fixture list.
 */
export function TodayActivities({
  proofDate,
  preview = false,
  previewActivities = null,
}: TodayActivitiesProps) {
  const headingId = useId();
  const [activities, setActivities] = useState<ActivitySummary[] | null>(
    preview ? (previewActivities && previewActivities.length > 0 ? previewActivities : null) : null,
  );
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const query = `${API.activities}?from=${encodeURIComponent(proofDate)}&to=${encodeURIComponent(proofDate)}`;
  const fetchOptions = { credentials: 'same-origin' as const, cache: 'no-store' as const };

  useEffect(() => {
    if (preview) {
      setActivities(previewActivities && previewActivities.length > 0 ? previewActivities : null);
      return;
    }
    let alive = true;
    setActivities(null);
    (async () => {
      try {
        const res = await fetch(query, fetchOptions);
        if (!alive || !res.ok) return;
        const data = (await res.json().catch(() => null)) as ActivityListResponse | null;
        if (!alive) return;
        const list = Array.isArray(data?.activities) ? data.activities : [];
        setActivities(list.length > 0 ? sortedActivities(list) : null);
      } catch {
        /* Backend not live yet — stay quietly hidden, no error UI or fake rows. */
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proofDate, preview]);

  /** Background refresh after a successful mutation; never hides local rows on a refresh failure. */
  const refresh = useCallback(async () => {
    if (preview) return;
    try {
      const res = await fetch(query, fetchOptions);
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as ActivityListResponse | null;
      const list = Array.isArray(data?.activities) ? data.activities : null;
      if (list && list.length > 0) setActivities(sortedActivities(list));
    } catch {
      /* Keep the activity returned by the mutation. */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proofDate, preview]);

  const replaceActivity = (updated: ActivitySummary) => {
    setActivities((current) =>
      current ? sortedActivities(current.map((item) => (item.id === updated.id ? updated : item))) : current,
    );
  };

  const respond = async (activity: ActivitySummary, response: ActivityStatus, snoozeMinutes?: 10 | 15 | 30) => {
    if (busy[activity.id]) return;
    setErrors((current) => {
      const next = { ...current };
      delete next[activity.id];
      return next;
    });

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
        body: JSON.stringify(
          snoozeMinutes ? { response, snoozeMinutes } : { response },
        ),
      });
      if (!res.ok) {
        const message = await apiErrorMessage(res, "We couldn't save that answer. Please try again.");
        setErrors((current) => ({ ...current, [activity.id]: message }));
        return;
      }
      const data = (await res.json().catch(() => null)) as ActivityMutationResponse | null;
      if (data?.activity) replaceActivity(data.activity);
      void refresh();
    } catch {
      setErrors((current) => ({
        ...current,
        [activity.id]: 'Could not reach Elo. Check your connection and try again.',
      }));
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
    setErrors((current) => {
      const next = { ...current };
      delete next[activity.id];
      return next;
    });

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
        const message = await apiErrorMessage(res, "We couldn't change call reminders just now.");
        setErrors((current) => ({ ...current, [activity.id]: message }));
        return;
      }
      const data = (await res.json().catch(() => null)) as ActivityMutationResponse | null;
      if (data?.activity) replaceActivity(data.activity);
      void refresh();
    } catch {
      setErrors((current) => ({
        ...current,
        [activity.id]: 'Could not reach Elo. Check your connection and try again.',
      }));
    } finally {
      setBusy((current) => {
        const next = { ...current };
        delete next[activity.id];
        return next;
      });
    }
  };

  if (!activities || activities.length === 0) return null;

  return (
    <section className={styles.section} aria-labelledby={headingId} data-testid="today-activities">
      <div className={styles.head}>
        <h2 id={headingId} className={styles.title}>
          Today&apos;s activities
        </h2>
      </div>
      <ul className={styles.list}>
        {activities.map((activity) => {
          const isGroup = activity.kind === 'group';
          const title = isGroup ? activity.title : activity.skillName || activity.title;
          const time = formatIstTime(activity.startsAt);
          const label = callLabel(activity.call);
          const showToggle = !isGroup || activity.createdByMe;
          const rowBusy = Boolean(busy[activity.id]);

          return (
            <li
              key={activity.id}
              className={styles.row}
              data-testid={`today-activity-${activity.id}`}
            >
              <div className={styles.rowTop}>
                <div className={styles.titleWrap}>
                  <span className={styles.activityTitle}>{title}</span>
                  <span className={styles.kind}>{isGroup ? 'Crew' : 'Skill'}</span>
                </div>
                {time ? <span className={styles.time}>{time}</span> : null}
              </div>

              {label ? (
                <p className={styles.callLine} data-testid={`activity-call-${activity.id}`}>
                  <PhoneGlyph />
                  <span>{label}</span>
                </p>
              ) : null}

              {showToggle ? (
                <button
                  type="button"
                  className={styles.callToggle}
                  aria-pressed={activity.callReminder}
                  disabled={rowBusy}
                  data-testid={`activity-call-toggle-${activity.id}`}
                  onClick={() => void toggleCall(activity)}
                >
                  {activity.callReminder ? 'Call me' : 'Calls off'}
                </button>
              ) : null}

              <div className={styles.responses}>
                <ActivityResponseControls
                  activity={activity}
                  group={isGroup}
                  busy={rowBusy}
                  error={errors[activity.id] ?? null}
                  testPrefix="activity"
                  onRespond={(response, snoozeMinutes) => void respond(activity, response, snoozeMinutes)}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
