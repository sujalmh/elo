'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  API,
  OLLIE_LANGS,
  PAGES,
  type CrewSummary,
  type HabitPlan,
  type OllieLang,
  type Profile,
  type SkillSummary,
  type UpdatePlanRequest,
} from '@/lib/contracts';
import { Wordmark } from '@/components/brand/Wordmark';
import { LeafSprig, Rosette, Star4 } from '@/components/brand/Motifs';
import { BackButton } from '@/components/ui/BackButton';
import { Button } from '@/components/ui/Button';
import { Dock } from '@/components/ui/Dock';
import { SkillGlyph } from '@/components/skills/SkillGlyph';
import { fallbackSkillLook, skillTheme } from '@/components/skills/skillTheme';
import { adaptIfThenText } from '@/components/skills/planIfThen';
import { clearAllDrafts } from '@/components/recorder/drafts';
import { signOutGoogleClient } from '@/components/auth/googleAuth';
import { APP_LANGUAGES, normalizeAppLanguage } from '@/lib/domain/languages';
import { useAppLanguage, useProfileLanguage, useTf } from '@/lib/i18n/LanguageProvider';
import { ContactSettingsCard } from './ContactSettingsCard';
import styles from './SettingsScreen.module.css';

export interface SettingsScreenProps {
  profile: Profile;
  crew: CrewSummary;
  plan: HabitPlan;
  /** Every active shelf skill (with its own plan); lets the plan form edit one skill at a time. */
  skills?: SkillSummary[];
}

/** Monday-first display order; the stored array stays 0 = Sunday per contracts. */
const DAY_ORDER = [
  { index: 1, label: 'Mon' },
  { index: 2, label: 'Tue' },
  { index: 3, label: 'Wed' },
  { index: 4, label: 'Thu' },
  { index: 5, label: 'Fri' },
  { index: 6, label: 'Sat' },
  { index: 0, label: 'Sun' },
] as const;

const PREFERRED_TIME_RE = /^((0[6-9])|(1[0-9])|(2[0-1])):[0-5][0-9]$/;

interface ErrorBody {
  error?: { message?: string };
}

function readError(data: unknown, fallback: string): string {
  if (data && typeof data === 'object') {
    const body = data as ErrorBody;
    if (typeof body.error?.message === 'string' && body.error.message.trim()) {
      return body.error.message;
    }
  }
  return fallback;
}

function CheckMark() {
  return (
    <svg
      className={styles.checkIcon}
      viewBox="0 0 20 20"
      width="16"
      height="16"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M4 10.5 L8.4 15 L16 5.5"
        fill="none"
        stroke="#155C3D"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function StatusLine({ text, testId }: { text: string | null; testId?: string }) {
  return (
    <span role="status" className={styles.status} data-testid={testId}>
      {text ? (
        <>
          <CheckMark />
          <span>{text}</span>
        </>
      ) : null}
    </span>
  );
}

function ErrorLine({ text, testId }: { text: string | null; testId?: string }) {
  if (!text) return null;
  return (
    <p role="alert" className={styles.error} data-testid={testId}>
      {text}
    </p>
  );
}

const ONBOARDING_DRAFT_KEYS = ['elo-onboarding-chat-draft', 'elo-onboarding-skill-plans'];

/**
 * Shared-device hygiene after sign-out or account deletion: clear local proof drafts
 * (typed + audio), onboarding drafts, and any Firebase client auth record. Keeps the
 * harmless `elo-ollie-muted` preference. Best-effort; never throws or blocks navigation.
 */
async function clearLocalAccountResidue(): Promise<void> {
  try {
    await clearAllDrafts();
  } catch {
    /* never block navigation */
  }
  try {
    if (typeof localStorage !== 'undefined') {
      for (const key of ONBOARDING_DRAFT_KEYS) localStorage.removeItem(key);
    }
  } catch {
    /* storage unavailable */
  }
  try {
    await signOutGoogleClient();
  } catch {
    /* best-effort Firebase sign-out */
  }
}

/**
 * Settings — paper field, distinct section layouts, every action wired to real routes:
 * PATCH /api/profile, PATCH /api/plan, GET /api/reminders/ics, DELETE /api/crews/me,
 * POST /api/account/delete, POST /api/auth/logout.
 */
export function SettingsScreen({ profile, crew, plan, skills }: SettingsScreenProps) {
  const router = useRouter();
  const uid = useId();
  const { setLanguage, resetLanguage } = useAppLanguage();
  const tf = useTf();
  useProfileLanguage(profile.ollieLang);

  const skillList = skills ?? [];
  const initialSkill = skillList.find((skill) => skill.isSelected) ?? skillList[0] ?? null;
  // The `plan` prop is the selected skill's plan; prefer the skill's own copy when present.
  const initialPlan: HabitPlan = (initialSkill?.plan ?? plan) || plan;

  /* ---------------- Profile (You) ---------------- */
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [ollieLang, setOllieLang] = useState<OllieLang>(profile.ollieLang);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileStatus, setProfileStatus] = useState<string | null>(null);

  /* ---------------- Plan (per skill) ---------------- */
  const [selectedSkillId, setSelectedSkillId] = useState<string | null>(
    () => initialSkill?.id ?? null,
  );
  /** Local copy of every shelf skill's plan so switching tabs shows saved edits. */
  const [skillPlans, setSkillPlans] = useState<Record<string, HabitPlan>>(() => {
    const map: Record<string, HabitPlan> = {};
    for (const skill of skillList) map[skill.id] = skill.plan;
    return map;
  });
  const [days, setDays] = useState<boolean[]>(() =>
    Array.from({ length: 7 }, (_, i) => Boolean(initialPlan.daysOfWeek?.[i])),
  );
  const [minutesTarget, setMinutesTarget] = useState(String(initialPlan.minutesTarget));
  const [preferredTime, setPreferredTime] = useState(initialPlan.preferredTime);
  const [savedTime, setSavedTime] = useState(initialPlan.preferredTime);
  const [ifThenText, setIfThenText] = useState(initialPlan.ifThenText);
  const [planSaving, setPlanSaving] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [planStatus, setPlanStatus] = useState<string | null>(null);

  /* ---------------- Crew invite copy ---------------- */
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  /* ---------------- Leave Crew ---------------- */
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);

  /* ---------------- Delete account ---------------- */
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteInput, setDeleteInput] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  /* ---------------- Sign out ---------------- */
  const [signingOut, setSigningOut] = useState(false);
  const [signoutError, setSignoutError] = useState<string | null>(null);

  const profileTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const planTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (profileTimer.current) clearTimeout(profileTimer.current);
      if (planTimer.current) clearTimeout(planTimer.current);
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  function announceProfile(text: string) {
    if (profileTimer.current) clearTimeout(profileTimer.current);
    setProfileStatus(text);
    profileTimer.current = setTimeout(() => setProfileStatus(null), 2500);
  }

  function announcePlan(text: string) {
    if (planTimer.current) clearTimeout(planTimer.current);
    setPlanStatus(text);
    planTimer.current = setTimeout(() => setPlanStatus(null), 5000);
  }

  /* ---------------- Handlers ---------------- */

  async function handleSaveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (profileSaving) return;
    setProfileError(null);
    setProfileStatus(null);

    const trimmedName = displayName.trim();
    if (trimmedName.length < 2 || trimmedName.length > 24) {
      setProfileError('Display name must be 2 to 24 characters.');
      return;
    }
    if (!OLLIE_LANGS.includes(ollieLang)) {
      setProfileError('Pick a language from the list.');
      return;
    }

    setProfileSaving(true);
    try {
      const res = await fetch(API.profile, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: trimmedName, ollieLang }),
      });
      const data = (await res.json().catch(() => null)) as
        | { profile?: Profile }
        | ErrorBody
        | null;
      if (res.ok && data && 'profile' in data && data.profile) {
        setDisplayName(data.profile.displayName);
        setOllieLang(data.profile.ollieLang);
        setLanguage(normalizeAppLanguage(data.profile.ollieLang));
        setProfileSaving(false);
        announceProfile('Saved.');
        return;
      }
      setProfileError(readError(data, 'Could not save your profile. Try again.'));
    } catch {
      setProfileError('Could not reach Elo. Check your connection and try again.');
    }
    setProfileSaving(false);
  }

  function toggleDay(index: number) {
    setPlanStatus(null);
    setPlanError(null);
    setDays((prev) => prev.map((on, i) => (i === index ? !on : on)));
  }

  function selectSkill(skill: SkillSummary) {
    if (planSaving) return;
    if (skill.id === selectedSkillId) return;
    const next = skillPlans[skill.id] ?? skill.plan;
    setSelectedSkillId(skill.id);
    setDays(Array.from({ length: 7 }, (_, i) => Boolean(next.daysOfWeek?.[i])));
    setMinutesTarget(String(next.minutesTarget));
    setPreferredTime(next.preferredTime);
    setSavedTime(next.preferredTime);
    setIfThenText(next.ifThenText);
    setPlanError(null);
    setPlanStatus(null);
    if (planTimer.current) {
      clearTimeout(planTimer.current);
      planTimer.current = null;
    }
  }

  async function handleSavePlan(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (planSaving) return;
    setPlanError(null);
    setPlanStatus(null);

    if (days.filter(Boolean).length < 2) {
      setPlanError('Pick at least 2 practice days.');
      return;
    }
    const minutesNum = Number(minutesTarget);
    if (!Number.isInteger(minutesNum) || minutesNum < 5 || minutesNum > 120) {
      setPlanError('Minutes target must be a whole number from 5 to 120.');
      return;
    }
    if (!PREFERRED_TIME_RE.test(preferredTime)) {
      setPlanError('Pick a time between 06:00 and 21:59.');
      return;
    }
    const trimmedIfThen = ifThenText.trim();
    if (trimmedIfThen.length < 1 || trimmedIfThen.length > 200) {
      setPlanError('Write a short if-then sentence (1 to 200 characters).');
      return;
    }
    const adaptedIfThen = adaptIfThenText(trimmedIfThen, {
      minutesTarget: minutesNum,
      preferredTime,
    });

    const selectedSkill = skillList.find((skill) => skill.id === selectedSkillId) ?? null;

    setPlanSaving(true);
    try {
      const payload: UpdatePlanRequest = {
        daysOfWeek: days,
        minutesTarget: minutesNum,
        preferredTime,
        ifThenText: adaptedIfThen,
      };
      if (selectedSkill) payload.skillId = selectedSkill.id;
      const res = await fetch(API.plan, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => null)) as
        | { plan?: HabitPlan; effectiveFrom?: string }
        | ErrorBody
        | null;
      if (res.ok && data && 'plan' in data && data.plan) {
        const nextPlan = data.plan;
        const nextDays = Array.from({ length: 7 }, (_, i) => Boolean(nextPlan.daysOfWeek?.[i]));
        setDays(nextDays);
        setMinutesTarget(String(nextPlan.minutesTarget));
        setPreferredTime(nextPlan.preferredTime);
        setSavedTime(nextPlan.preferredTime);
        setIfThenText(nextPlan.ifThenText);
        if (selectedSkill) {
          setSkillPlans((prev) => ({ ...prev, [selectedSkill.id]: nextPlan }));
        }
        setPlanSaving(false);
        const appliesFrom = data.effectiveFrom ?? 'the next Proof Day';
        announcePlan(
          selectedSkill
            ? `Saved for ${selectedSkill.name}. Applies from ${appliesFrom}.`
            : `Saved. Applies from ${appliesFrom}.`,
        );
        return;
      }
      setPlanError(readError(data, 'Could not save your plan. Try again.'));
    } catch {
      setPlanError('Could not reach Elo. Check your connection and try again.');
    }
    setPlanSaving(false);
  }

  async function handleCopyInvite() {
    if (!crew.invite) return;
    setCopyError(null);
    try {
      if (
        typeof navigator === 'undefined' ||
        !navigator.clipboard ||
        typeof navigator.clipboard.writeText !== 'function'
      ) {
        throw new Error('clipboard unavailable');
      }
      await navigator.clipboard.writeText(crew.invite.url);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
      setCopyError("Couldn't copy the link. Share the invite code instead.");
    }
  }

  async function handleLeaveCrew() {
    if (leaving) return;
    setLeaveError(null);
    setLeaving(true);
    try {
      const res = await fetch(API.crews.me, { method: 'DELETE' });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean }
        | ErrorBody
        | null;
      if (res.ok && data && 'ok' in data && data.ok) {
        router.replace(PAGES.onboarding);
        router.refresh();
        return;
      }
      setLeaveError(readError(data, 'Could not leave your Crew. Try again.'));
    } catch {
      setLeaveError('Could not reach Elo. Check your connection and try again.');
    }
    setLeaving(false);
  }

  async function handleDeleteAccount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (deleting || deleteInput !== 'DELETE') return;
    setDeleteError(null);
    setDeleting(true);
    try {
      const res = await fetch(API.accountDelete, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmation: 'DELETE' }),
      });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean }
        | ErrorBody
        | null;
      if (res.ok && data && 'ok' in data && data.ok) {
        await clearLocalAccountResidue();
        resetLanguage();
        router.replace(PAGES.landing);
        router.refresh();
        return;
      }
      setDeleteError(readError(data, 'Could not delete your account. Try again.'));
    } catch {
      setDeleteError('Could not reach Elo. Check your connection and try again.');
    }
    setDeleting(false);
  }

  async function handleSignOut() {
    if (signingOut) return;
    setSignoutError(null);
    setSigningOut(true);
    try {
      const res = await fetch(API.auth.logout, { method: 'POST' });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean }
        | ErrorBody
        | null;
      if (res.ok && (!data || !('error' in data))) {
        await clearLocalAccountResidue();
        resetLanguage();
        router.replace(PAGES.landing);
        router.refresh();
        return;
      }
      setSignoutError(readError(data, 'Could not sign you out. Try again.'));
    } catch {
      setSignoutError('Could not reach Elo. Check your connection and try again.');
    }
    setSigningOut(false);
  }

  const activeDays = days.filter(Boolean).length;
  const selectedSkill = skillList.find((skill) => skill.id === selectedSkillId) ?? null;
  const roleLine = crew.role === 'admin' ? "You're the Crew admin" : "You're a member";

  return (
    <div className={styles.screen}>
      <div className={styles.doodles} aria-hidden="true">
        <Star4 className={styles.doodleStarOne} />
        <Rosette className={styles.doodleRosette} />
        <LeafSprig className={styles.doodleLeaf} />
        <Star4 className={styles.doodleStarTwo} />
      </div>

      <div className={styles.column}>
        <header className={styles.topbar}>
          <BackButton href={PAGES.today} tone="ink" label="Back to Today" />
          <Wordmark tone="ink" className={styles.wordmark} />
        </header>

        <div className={styles.pageHead}>
          <p className={styles.eyebrow}>Settings</p>
          <h1 className={styles.title}>
            You
            <Star4 className={styles.titleStar} />
          </h1>
          <p className={styles.lede}>
            Your name, Ollie language, practice plan, reminders, Crew and data choices in Elo.
          </p>
        </div>

        <div className={styles.grid}>
          <div className={styles.colMain}>
        {/* 1 — You */}
        <section className={styles.section} aria-labelledby={`${uid}-you`}>
          <h2 id={`${uid}-you`} className={styles.sectionTitle}>
            Account
          </h2>
          <form className={styles.form} onSubmit={handleSaveProfile} noValidate>
            <div className={styles.field}>
              <label className={styles.label} htmlFor={`${uid}-name`}>
                Display name
              </label>
              <input
                id={`${uid}-name`}
                name="displayName"
                className={styles.input}
                type="text"
                autoComplete="nickname"
                value={displayName}
                onChange={(event) => {
                  setDisplayName(event.target.value);
                  setProfileError(null);
                  setProfileStatus(null);
                }}
                minLength={2}
                maxLength={24}
                required
                aria-describedby={`${uid}-name-help`}
              />
              <p id={`${uid}-name-help`} className={styles.helper}>
                2 to 24 characters. This is the name your Crew sees.
              </p>
            </div>

            <div className={styles.field}>
              <label className={styles.label} htmlFor={`${uid}-lang`}>
                App language
              </label>
              <select
                id={`${uid}-lang`}
                name="ollieLang"
                className={styles.select}
                value={ollieLang}
                data-no-translate
                aria-describedby={`${uid}-lang-help`}
                onChange={(event) => {
                  setOllieLang(event.target.value as OllieLang);
                  setProfileError(null);
                  setProfileStatus(null);
                }}
              >
                {APP_LANGUAGES.map((language) => (
                  <option key={language.code} value={language.code}>
                    {language.code === 'en-IN'
                      ? language.label
                      : `${language.nativeName} (${language.label})`}
                  </option>
                ))}
              </select>
              <p id={`${uid}-lang-help`} className={styles.helper}>
                Changes the language across the app. Ollie also replies in whichever language you
                write in, and switches back to this language when your message is too short to tell.
              </p>
            </div>

            <ErrorLine text={profileError} />

            <div className={styles.actions}>
              <Button type="submit" variant="primary" size="md" disabled={profileSaving}>
                {profileSaving ? 'Saving…' : 'Save profile'}
              </Button>
              <StatusLine text={profileStatus} />
            </div>
          </form>
        </section>

        {/* 2 — Your practice plan (per skill when the shelf has skills) */}
        <section className={styles.section} aria-labelledby={`${uid}-plan`}>
          <h2 id={`${uid}-plan`} className={styles.sectionTitle}>
            Your practice plan{skillList.length > 1 ? 's' : ''}
          </h2>
          <p className={styles.sectionLede}>
            {selectedSkill
              ? skillList.length > 1
                ? `You're editing ${selectedSkill.name}. Changes save to that skill only.`
                : `Changes save to ${selectedSkill.name}.`
              : 'Days, time and minutes for your practice.'}
          </p>

          {skillList.length > 0 ? (
            <div className={styles.skillPicker} role="group" aria-label="Choose a skill to edit its schedule">
              {skillList.map((skill) => {
                const look = fallbackSkillLook(skill.name);
                const visual = skillTheme(skill.themeKey ?? look.themeKey);
                const active = skill.id === selectedSkillId;
                return (
                  <button
                    key={skill.id}
                    type="button"
                    className={styles.skillPick}
                    data-testid={`settings-skill-${skill.id}`}
                    aria-pressed={active}
                    title={`Edit ${skill.name}'s practice plan`}
                    disabled={planSaving}
                    onClick={() => selectSkill(skill)}
                  >
                    <span
                      className={styles.skillPickGlyph}
                      style={{ background: visual.soft }}
                      aria-hidden="true"
                    >
                      <SkillGlyph icon={skill.icon ?? look.icon} className={styles.skillPickGlyphSvg} />
                    </span>
                    <span className={styles.skillPickName}>{skill.name}</span>
                  </button>
                );
              })}
            </div>
          ) : null}

          <form
            className={styles.form}
            data-testid="settings-plan-form"
            aria-label={selectedSkill ? `${selectedSkill.name} practice plan` : 'Practice plan'}
            onSubmit={handleSavePlan}
            noValidate
          >
            <fieldset className={styles.fieldset}>
              <legend className={styles.label}>
                {selectedSkill ? `${selectedSkill.name} practice days` : 'Practice days'}{' '}
                <span className={styles.legendNote}>{activeDays} chosen, pick at least 2</span>
              </legend>
              <div
                className={styles.days}
                role="group"
                aria-label={selectedSkill ? `${selectedSkill.name} practice days` : 'Practice days'}
              >
                {DAY_ORDER.map((day) => {
                  const pressed = days[day.index] === true;
                  return (
                    <button
                      key={day.index}
                      type="button"
                      className={styles.day}
                      data-testid={`settings-plan-days-${day.index}`}
                      aria-pressed={pressed}
                      aria-label={day.label}
                      onClick={() => toggleDay(day.index)}
                    >
                      <span>{day.label}</span>
                      {pressed ? (
                        <span className={styles.dayTick} aria-hidden="true">
                          ✓
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div className={styles.fieldRow}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor={`${uid}-minutes`}>
                  {selectedSkill ? `${selectedSkill.name} minutes target` : 'Minutes target'}
                </label>
                <input
                  id={`${uid}-minutes`}
                  name="minutesTarget"
                  className={styles.input}
                  data-testid="settings-plan-minutes"
                  type="number"
                  inputMode="numeric"
                  min={5}
                  max={120}
                  step={1}
                  value={minutesTarget}
                  onChange={(event) => {
                    setMinutesTarget(event.target.value);
                    setPlanError(null);
                    setPlanStatus(null);
                  }}
                  required
                />
                <p className={styles.helper}>5 to 120 minutes per practice day.</p>
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor={`${uid}-time`}>
                  {selectedSkill ? `${selectedSkill.name} preferred time` : 'Preferred time'}
                </label>
                <input
                  id={`${uid}-time`}
                  name="preferredTime"
                  className={styles.input}
                  data-testid="settings-plan-time"
                  type="time"
                  min="06:00"
                  max="21:59"
                  step={60}
                  value={preferredTime}
                  onChange={(event) => {
                    setPreferredTime(event.target.value);
                    setPlanError(null);
                    setPlanStatus(null);
                  }}
                  required
                />
                <p className={styles.helper}>Between 6:00 am and 9:59 pm.</p>
              </div>
            </div>

            <div className={styles.field}>
              <div className={styles.labelRow}>
                <label className={styles.label} htmlFor={`${uid}-ifthen`}>
                  {selectedSkill ? `${selectedSkill.name} if-then sentence` : 'Your if-then sentence'}
                </label>
                <span className={styles.count} aria-hidden="true">
                  {ifThenText.length}/200
                </span>
              </div>
              <input
                id={`${uid}-ifthen`}
                name="ifThenText"
                className={styles.input}
                data-testid="settings-plan-ifthen"
                type="text"
                value={ifThenText}
                maxLength={200}
                onChange={(event) => {
                  setIfThenText(event.target.value);
                  setPlanError(null);
                  setPlanStatus(null);
                }}
                aria-describedby={`${uid}-ifthen-help`}
                required
              />
              <p id={`${uid}-ifthen-help`} className={styles.helper}>
                {selectedSkill
                  ? `Changes apply to ${selectedSkill.name} from the next Proof Day.`
                  : 'Changes apply from the next Proof Day.'}
              </p>
            </div>

            <ErrorLine text={planError} testId="settings-plan-error" />

            <div className={styles.actions}>
              <Button
                type="submit"
                variant="secondary"
                size="md"
                data-testid="settings-plan-save"
                disabled={planSaving}
              >
                {planSaving
                  ? 'Saving…'
                  : selectedSkill
                    ? `Save ${selectedSkill.name} plan`
                    : 'Save plan'}
              </Button>
              <StatusLine text={planStatus} testId="settings-plan-status" />
            </div>
          </form>
        </section>

        {/* 3 — Daily reminder */}
        <section className={styles.section} aria-labelledby={`${uid}-reminder`}>
          <h2 id={`${uid}-reminder`} className={styles.sectionTitle}>
            Daily reminder
          </h2>
          <div className={styles.reminderRow}>
            <p className={styles.reminderText}>
              {tf('Reminder at {0} on your practice days.', savedTime)}
            </p>
            <a href={API.remindersIcs} download className={styles.textLink}>
              Download .ics
            </a>
          </div>
          <p className={styles.helper}>
            Adds a recurring calendar reminder that matches your plan.
          </p>
        </section>

        {/* 3b — Call reminders (phone, consent, toggle) */}
        <ContactSettingsCard />
          </div>

          <div className={styles.colSide}>
        {/* 4 — Your Crew */}
        <section className={styles.section} aria-labelledby={`${uid}-crew`}>
          <h2 id={`${uid}-crew`} className={styles.sectionTitle}>
            Your Crew
          </h2>
          <div className={styles.crewCard}>
            <p className={styles.crewName}>{crew.name}</p>
            <div className={styles.metaRow}>
              <span className={styles.metaItem}>
                {tf('{0} of {1} members', crew.memberCount, crew.maxMembers)}
              </span>
              <span className={styles.roleTag}>{roleLine}</span>
            </div>

            {crew.invite ? (
              <div className={styles.inviteBlock}>
                <p className={styles.inviteLabel}>Invite code</p>
                <p className={styles.inviteCode}>{crew.invite.code}</p>
                <div className={styles.inviteActions}>
                  <Button type="button" variant="underline" size="md" onClick={handleCopyInvite}>
                    Copy invite link
                  </Button>
                  <span role="status" className={styles.status}>
                    {copied ? (
                      <>
                        <CheckMark />
                        <span>Copied</span>
                      </>
                    ) : null}
                  </span>
                </div>
                <ErrorLine text={copyError} />
              </div>
            ) : null}

            <div className={styles.leaveBlock}>
              {leaveOpen ? (
                <div className={styles.confirm} role="group" aria-labelledby={`${uid}-leave-q`}>
                  <p id={`${uid}-leave-q`} className={styles.confirmText}>
                    Leave {crew.name}? You&apos;ll lose access to this Crew&apos;s feed and boards.
                    Your own practice data stays with you.
                  </p>
                  <div className={styles.confirmActions}>
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      onClick={() => {
                        setLeaveOpen(false);
                        setLeaveError(null);
                      }}
                      disabled={leaving}
                      autoFocus
                    >
                      Stay
                    </Button>
                    <button
                      type="button"
                      className={styles.dangerButton}
                      onClick={handleLeaveCrew}
                      disabled={leaving}
                    >
                      {leaving ? 'Leaving…' : 'Leave Crew'}
                    </button>
                  </div>
                  <ErrorLine text={leaveError} />
                </div>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    setLeaveOpen(true);
                    setLeaveError(null);
                  }}
                >
                  Leave Crew
                </Button>
              )}
            </div>
          </div>
        </section>

        {/* 5 — Data & Privacy */}
        <section className={styles.section} aria-labelledby={`${uid}-data`}>
          <h2 id={`${uid}-data`} className={styles.sectionTitle}>
            Data &amp; Privacy
          </h2>
          <p className={styles.bodyText}>
            Audio is private to your Crew, and raw clips are deleted after 30 days. Transcripts,
            scores and your account stay until you delete your account.
          </p>
          <Link href={PAGES.privacy} className={styles.textLink}>
            Read the Data &amp; Privacy notice
          </Link>

          <div className={styles.deleteBlock}>
            {deleteOpen ? (
              <form
                className={styles.confirmDanger}
                onSubmit={handleDeleteAccount}
                aria-labelledby={`${uid}-delete-title`}
                noValidate
              >
                <p id={`${uid}-delete-title`} className={styles.confirmText}>
                  Delete your account? This removes your audio, proofs, cards and profile. It
                  can&apos;t be undone.
                </p>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor={`${uid}-delete-input`}>
                    Type DELETE to confirm
                  </label>
                  <input
                    id={`${uid}-delete-input`}
                    name="deleteConfirmation"
                    className={styles.input}
                    type="text"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    value={deleteInput}
                    onChange={(event) => {
                      setDeleteInput(event.target.value);
                      setDeleteError(null);
                    }}
                    disabled={deleting}
                  />
                </div>
                <ErrorLine text={deleteError} />
                <div className={styles.confirmActions}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    onClick={() => {
                      setDeleteOpen(false);
                      setDeleteInput('');
                      setDeleteError(null);
                    }}
                    disabled={deleting}
                  >
                    Keep my account
                  </Button>
                  <button
                    type="submit"
                    className={styles.dangerButton}
                    disabled={deleting || deleteInput !== 'DELETE'}
                  >
                    {deleting ? 'Deleting…' : 'Delete my account'}
                  </button>
                </div>
              </form>
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => {
                  setDeleteOpen(true);
                  setDeleteInput('');
                  setDeleteError(null);
                }}
              >
                Delete my account
              </Button>
            )}
          </div>
        </section>

        {/* 6 — Sign out */}
        <section className={styles.section} aria-label="Sign out">
          <div className={styles.signoutRow}>
            <Button type="button" variant="underline" size="md" onClick={handleSignOut} disabled={signingOut}>
              {signingOut ? 'Signing out…' : 'Sign out'}
            </Button>
          </div>
          <ErrorLine text={signoutError} />
        </section>
          </div>
        </div>
      </div>

      <Dock active="settings" />
    </div>
  );
}
