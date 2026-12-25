'use client';

import type { OnboardingProposal } from '@/lib/contracts';
import { SkillGlyph } from '@/components/skills/SkillGlyph';
import { fallbackSkillLook, skillTheme } from '@/components/skills/skillTheme';
import { Button } from '@/components/ui/Button';
import {
  LEVEL_SHORT,
  MAX_MINUTES,
  MAX_SKILLS,
  MIN_DAYS,
  MIN_MINUTES,
  sanitizePlan,
} from '@/components/ollie/onboardingFallback';
import styles from './OnboardingFlow.module.css';

const MINUTE_STEP = 5;

/** Display order Mon → Sun; each entry maps to daysOfWeek[index] where 0 = Sunday. */
const DAY_TOGGLES: ReadonlyArray<{ index: number; short: string; long: string }> = [
  { index: 1, short: 'Mon', long: 'Monday' },
  { index: 2, short: 'Tue', long: 'Tuesday' },
  { index: 3, short: 'Wed', long: 'Wednesday' },
  { index: 4, short: 'Thu', long: 'Thursday' },
  { index: 5, short: 'Fri', long: 'Friday' },
  { index: 6, short: 'Sat', long: 'Saturday' },
  { index: 0, short: 'Sun', long: 'Sunday' },
];

function buildTimeOptions(current: string): Array<{ value: string; label: string }> {
  const options: Array<{ value: string; label: string }> = [];
  for (let minutes = 6 * 60; minutes <= 21 * 60 + 30; minutes += 30) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    const value = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const h12 = h % 12 === 0 ? 12 : h % 12;
    const ampm = h < 12 ? 'am' : 'pm';
    options.push({ value, label: `${h12}:${String(m).padStart(2, '0')} ${ampm}` });
  }
  if (!options.some((option) => option.value === current)) {
    options.push({ value: current, label: current });
    options.sort((a, b) => a.value.localeCompare(b.value));
  }
  return options;
}

export interface ShelfCardProps {
  proposal: OnboardingProposal;
  onChange: (next: OnboardingProposal) => void;
  onStart: () => void;
  submitting: boolean;
  startError: string | null;
  preview: boolean;
}

/**
 * Live "Your shelf" proposal card: skill rows with painted glyphs and Remove,
 * minutes stepper, Mon–Sun day toggles (≥2 kept), preferred time select and
 * the single filled primary "Start practising".
 */
export function ShelfCard({ proposal, onChange, onStart, submitting, startError, preview }: ShelfCardProps) {
  const plan = sanitizePlan(proposal.plan);
  const skills = proposal.skills.slice(0, MAX_SKILLS);
  const daysCount = plan.daysOfWeek.filter(Boolean).length;
  const timeOptions = buildTimeOptions(plan.preferredTime);
  const canStart = skills.length >= 1 && !submitting;

  const setPlan = (patch: Partial<OnboardingProposal['plan']>) => {
    onChange({ ...proposal, plan: sanitizePlan({ ...plan, ...patch }, plan) });
  };

  const changeMinutes = (direction: 1 | -1) => {
    const next = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, plan.minutesTarget + direction * MINUTE_STEP));
    if (next === plan.minutesTarget) return;
    setPlan({ minutesTarget: next });
  };

  const toggleDay = (index: number) => {
    const selected = plan.daysOfWeek[index] === true;
    if (selected && daysCount <= MIN_DAYS) return;
    const daysOfWeek = [...plan.daysOfWeek];
    daysOfWeek[index] = !selected;
    setPlan({ daysOfWeek });
  };

  const removeSkill = (index: number) => {
    onChange({ ...proposal, skills: skills.filter((_, i) => i !== index) });
  };

  return (
    <section className={styles.shelfCard} data-testid="onboarding-proposal" aria-labelledby="onboarding-shelf-title">
      <div className={styles.shelfHead}>
        <h2 id="onboarding-shelf-title" className={styles.shelfTitle}>
          Your shelf
        </h2>
        <span className={styles.shelfCount}>
          {skills.length === 0
            ? 'No skills yet'
            : skills.length === 1
              ? '1 skill'
              : `${skills.length} skills`}
        </span>
      </div>

      {skills.length === 0 ? (
        <p className={styles.shelfEmpty}>
          Name a skill above (or tap a quick reply) and it will appear here with its own painted tile.
        </p>
      ) : (
        <ul className={styles.skillList} aria-label="Skills on your shelf">
          {skills.map((skill, index) => {
            const look = fallbackSkillLook(skill.name);
            const visual = skillTheme(look.themeKey);
            return (
              <li key={`${skill.name}-${index}`} className={styles.skillRow}>
                <span
                  className={styles.skillGlyphWrap}
                  style={{ background: visual.soft }}
                  aria-hidden="true"
                >
                  <SkillGlyph icon={look.icon} className={styles.skillGlyph} />
                </span>
                <span className={styles.skillInfo}>
                  <span className={styles.skillName}>{skill.name}</span>
                  <span className={styles.skillLevel}>{LEVEL_SHORT[skill.declaredLevel]}</span>
                </span>
                <button
                  type="button"
                  className={styles.removeBtn}
                  aria-label={`Remove ${skill.name} from your shelf`}
                  title={`Remove ${skill.name}`}
                  disabled={submitting}
                  onClick={() => removeSkill(index)}
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    aria-hidden="true"
                    focusable="false"
                  >
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className={styles.planBlock}>
        <div>
          <span className={styles.controlLabel} id="onboarding-minutes-label">
            Minutes per session
          </span>
          <div className={styles.stepperRow} role="group" aria-labelledby="onboarding-minutes-label">
            <button
              type="button"
              className={styles.stepBtn}
              aria-label="Fewer minutes"
              disabled={plan.minutesTarget <= MIN_MINUTES || submitting}
              onClick={() => changeMinutes(-1)}
            >
              <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                <path d="M4 10h12" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
              </svg>
            </button>
            <span className={styles.minutesValue} aria-live="polite">
              {plan.minutesTarget}
              <span className={styles.minutesUnit}>min</span>
            </span>
            <button
              type="button"
              className={styles.stepBtn}
              data-testid="onboarding-minutes-plus"
              aria-label="More minutes"
              disabled={plan.minutesTarget >= MAX_MINUTES || submitting}
              onClick={() => changeMinutes(1)}
            >
              <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                <path d="M4 10h12M10 4v12" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        </div>

        <div>
          <span className={styles.controlLabel} id="onboarding-days-label">
            Practice days
          </span>
          <div className={styles.dayGrid} role="group" aria-labelledby="onboarding-days-label">
            {DAY_TOGGLES.map((day) => {
              const selected = plan.daysOfWeek[day.index] === true;
              const locked = selected && daysCount <= MIN_DAYS;
              return (
                <button
                  key={day.index}
                  type="button"
                  className={styles.dayBtn}
                  data-testid={`onboarding-day-${day.index}`}
                  aria-pressed={selected}
                  aria-label={day.long}
                  disabled={locked || submitting}
                  title={locked ? 'Keep at least 2 practice days' : day.long}
                  onClick={() => toggleDay(day.index)}
                >
                  {day.short}
                </button>
              );
            })}
          </div>
          <span className="sr-only" aria-live="polite">
            {daysCount} practice {daysCount === 1 ? 'day' : 'days'} selected. Pick at least 2 days.
          </span>
        </div>

        <div>
          <label htmlFor="onboarding-time" className={styles.controlLabel}>
            Preferred time
          </label>
          <select
            id="onboarding-time"
            className={styles.timeSelect}
            value={plan.preferredTime}
            disabled={submitting}
            onChange={(event) => setPlan({ preferredTime: event.target.value })}
          >
            {timeOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {startError ? (
        <p className={styles.startError} role="alert">
          {startError}
        </p>
      ) : null}

      <div className={styles.startActions}>
        <Button
          variant="primary"
          size="lg"
          full
          data-testid="onboarding-start"
          disabled={!canStart}
          onClick={onStart}
        >
          {submitting ? 'Saving your shelf…' : preview ? 'Start practising (preview)' : 'Start practising'}
        </Button>
        {skills.length === 0 ? (
          <p className={styles.startHint}>Add at least one skill to start.</p>
        ) : startError ? (
          <Button variant="underline" size="md" disabled={submitting} onClick={onStart}>
            Retry
          </Button>
        ) : (
          <p className={styles.startHint}>You can change all of this later in Settings.</p>
        )}
      </div>
    </section>
  );
}
