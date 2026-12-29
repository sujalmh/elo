'use client';

import { useState } from 'react';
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
import {
  DAY_TOGGLES,
  MINUTE_STEP,
  buildTimeOptions,
  cleanSkillPlan,
  formatScheduleSummary,
  planKey,
  skillSlug,
  type SkillPlan,
} from './schedule';
import styles from './OnboardingFlow.module.css';

export interface ShelfCardProps {
  proposal: OnboardingProposal;
  /** Resolve the schedule for a skill (defaults for new skills, overrides otherwise). */
  planFor: (skillName: string) => SkillPlan;
  /** Persist one skill's schedule change. */
  onSkillPlanChange: (skillName: string, plan: SkillPlan) => void;
  onChange: (next: OnboardingProposal) => void;
  onStart: () => void;
  submitting: boolean;
  startError: string | null;
  preview: boolean;
}

/**
 * Live "Your shelf" proposal card: each skill row carries its own schedule line
 * (`Mon–Fri · 7:30 pm · 20 min`) and an inline "Change schedule" panel with
 * minutes stepper, Mon–Sun day toggles (≥2 kept) and preferred time select,
 * plus the single filled primary "Start practising".
 */
export function ShelfCard({
  proposal,
  planFor,
  onSkillPlanChange,
  onChange,
  onStart,
  submitting,
  startError,
  preview,
}: ShelfCardProps) {
  const skills = proposal.skills.slice(0, MAX_SKILLS);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const canStart = skills.length >= 1 && !submitting;

  const removeSkill = (index: number) => {
    const removed = skills[index];
    if (removed && planKey(removed.name) === expandedKey) setExpandedKey(null);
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
          Name a skill above (or tap a quick reply) and it will appear here with its own painted tile and
          practice schedule.
        </p>
      ) : (
        <ul className={styles.skillList} aria-label="Skills on your shelf">
          {skills.map((skill, index) => {
            const key = planKey(skill.name);
            const slug = skillSlug(skill.name);
            const look = fallbackSkillLook(skill.name);
            const visual = skillTheme(look.themeKey);
            const plan = cleanSkillPlan(planFor(skill.name));
            const daysCount = plan.daysOfWeek.filter(Boolean).length;
            const timeOptions = buildTimeOptions(plan.preferredTime);
            const open = expandedKey === key;
            const panelId = `onboarding-schedule-panel-${slug}`;
            const timeId = `onboarding-time-${slug}`;

            const setPlan = (patch: Partial<SkillPlan>) => {
              const next = sanitizePlan({ ...plan, ...patch }, plan);
              onSkillPlanChange(skill.name, next);
            };

            const changeMinutes = (direction: 1 | -1) => {
              const next = Math.min(
                MAX_MINUTES,
                Math.max(MIN_MINUTES, plan.minutesTarget + direction * MINUTE_STEP),
              );
              if (next === plan.minutesTarget) return;
              setPlan({ minutesTarget: next });
            };

            const toggleDay = (dayIndex: number) => {
              const selected = plan.daysOfWeek[dayIndex] === true;
              if (selected && daysCount <= MIN_DAYS) return;
              const daysOfWeek = [...plan.daysOfWeek];
              daysOfWeek[dayIndex] = !selected;
              setPlan({ daysOfWeek });
            };

            return (
              <li key={`${skill.name}-${index}`} className={styles.skillItem} data-testid={`onboarding-skill-${slug}`}>
                <div className={styles.skillRow}>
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
                    data-testid={`onboarding-remove-${slug}`}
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
                </div>

                <div className={styles.skillScheduleRow}>
                  <span
                    key={formatScheduleSummary(plan)}
                    className={styles.skillScheduleLine}
                    data-testid={`onboarding-schedule-summary-${slug}`}
                  >
                    {formatScheduleSummary(plan)}
                  </span>
                  <button
                    type="button"
                    className={styles.scheduleToggle}
                    data-testid={`onboarding-schedule-toggle-${slug}`}
                    aria-expanded={open}
                    aria-controls={panelId}
                    aria-label={`${open ? 'Hide' : 'Change'} schedule for ${skill.name}`}
                    disabled={submitting}
                    onClick={() => setExpandedKey(open ? null : key)}
                  >
                    {open ? 'Done' : 'Change schedule'}
                  </button>
                </div>

                {open ? (
                  <div
                    id={panelId}
                    className={styles.schedulePanel}
                    role="group"
                    aria-label={`${skill.name} schedule`}
                  >
                    <div className={styles.scheduleField}>
                      <span className={styles.controlLabel}>
                        {skill.name} minutes per session
                      </span>
                      <div
                        className={styles.stepperRow}
                        role="group"
                        aria-label={`${skill.name} minutes per session`}
                      >
                        <button
                          type="button"
                          className={styles.stepBtn}
                          data-testid={`onboarding-minutes-minus-${slug}`}
                          aria-label={`Fewer minutes for ${skill.name}`}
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
                          data-testid={`onboarding-minutes-plus-${slug}`}
                          aria-label={`More minutes for ${skill.name}`}
                          disabled={plan.minutesTarget >= MAX_MINUTES || submitting}
                          onClick={() => changeMinutes(1)}
                        >
                          <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                            <path d="M4 10h12M10 4v12" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
                          </svg>
                        </button>
                      </div>
                    </div>

                    <div className={styles.scheduleField}>
                      <span className={styles.controlLabel}>
                        {skill.name} practice days
                      </span>
                      <div
                        className={styles.dayGrid}
                        role="group"
                        aria-label={`${skill.name} practice days`}
                      >
                        {DAY_TOGGLES.map((day) => {
                          const selected = plan.daysOfWeek[day.index] === true;
                          const locked = selected && daysCount <= MIN_DAYS;
                          return (
                            <button
                              key={day.index}
                              type="button"
                              className={styles.dayBtn}
                              data-testid={`onboarding-day-${slug}-${day.index}`}
                              aria-pressed={selected}
                              aria-label={`${skill.name} ${day.long}`}
                              disabled={locked || submitting}
                              title={
                                locked
                                  ? `Keep at least 2 practice days for ${skill.name}`
                                  : `${skill.name} ${day.long}`
                              }
                              onClick={() => toggleDay(day.index)}
                            >
                              {day.short}
                            </button>
                          );
                        })}
                      </div>
                      <span className={styles.dayHint}>
                        {daysCount < MIN_DAYS
                          ? `Pick at least 2 practice days for ${skill.name}.`
                          : `${daysCount} days chosen · keep at least 2`}
                      </span>
                      <span className="sr-only" aria-live="polite">
                        {skill.name}: {daysCount} practice {daysCount === 1 ? 'day' : 'days'} selected. Pick at
                        least 2 days.
                      </span>
                    </div>

                    <div className={styles.scheduleField}>
                      <label htmlFor={timeId} className={styles.controlLabel}>
                        {skill.name} preferred time
                      </label>
                      <select
                        id={timeId}
                        className={styles.timeSelect}
                        data-testid={`onboarding-time-${slug}`}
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
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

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
          <p className={styles.startHint}>
            Each skill keeps its own days, time and minutes. You can change this later in Settings.
          </p>
        )}
      </div>
    </section>
  );
}
