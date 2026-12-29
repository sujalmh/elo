'use client';

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type SyntheticEvent,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  API,
  type CheckinResponse,
  type ProofMode,
  type SkillSummary,
  type TodayState,
} from '@/lib/contracts';
import { Button } from '@/components/ui/Button';
import { SkillGlyph } from '@/components/skills/SkillGlyph';
import { skillTheme } from '@/components/skills/skillTheme';
import { ensureSkills } from '@/components/skill/synthesizeSkill';
import { isReadingSkillName } from '@/components/reading/readingTypes';
import { useVoiceCapture } from '@/components/ollie/useVoiceCapture';
import styles from './LogPracticeSheet.module.css';

/** Which version of the log the opener asked for. */
export type LogPracticeMode = 'normal' | 'rescue' | 'bonus';

const MIN_MINUTES = 5;
const MAX_MINUTES = 120;
const MINUTES_STEP = 5;
const PRESETS = [5, 10, 15, 20, 30, 45, 60] as const;
const MAX_NOTE = 120;
const PHOTO_MAX_BYTES = 4 * 1024 * 1024;
const PHOTO_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];

function formatNoteClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `0:${String(total).padStart(2, '0')}`;
}

/** Append a spoken note to whatever the learner typed, preserving their text. */
function appendSpokenNote(previous: string, spoken: string): string {
  if (!previous) return spoken.slice(0, MAX_NOTE);
  const separator = /\s$/.test(previous) ? '' : ' ';
  const room = MAX_NOTE - previous.length - separator.length;
  if (room <= 0) return previous;
  return `${previous}${separator}${spoken.slice(0, room)}`;
}

const TITLES: Record<LogPracticeMode, string> = {
  normal: 'Log what you did',
  rescue: 'The 2-minute version',
  bonus: 'Bonus practice',
};

const SUBMIT_LABELS: Record<LogPracticeMode, string> = {
  normal: 'Save practice',
  rescue: 'Start rescue proof',
  bonus: 'Log bonus practice',
};

function clampTargetMinutes(target: number | undefined): number {
  if (!Number.isFinite(target) || !target) return 10;
  const rounded = Math.round(Number(target) / MINUTES_STEP) * MINUTES_STEP;
  return Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, rounded));
}

function rescueMinutesOf(today: TodayState): number {
  const minutes = Number(today.twoMinPlan?.minutes);
  if (!Number.isFinite(minutes) || minutes <= 0) return 2;
  return Math.max(2, Math.round(minutes));
}

function defaultMinutesFor(mode: LogPracticeMode, planTarget: number, rescueMinutes: number): number {
  if (mode === 'rescue') return rescueMinutes;
  return clampTargetMinutes(planTarget);
}

/**
 * The server derives bonus/rest per skill, not per Today cta.
 * TodayState.isScheduled is authoritative for the skill Today is focused on;
 * any other shelf skill uses its own summary flag (only an explicit false = rest).
 */
function isScheduledToday(skill: SkillSummary, today: TodayState): boolean {
  if (today.skillId && skill.id === today.skillId) return today.isScheduled;
  return skill.scheduledToday !== false;
}

function effectiveModeFor(
  skill: SkillSummary,
  requested: LogPracticeMode,
  today: TodayState,
): LogPracticeMode {
  if (!isScheduledToday(skill, today)) return 'bonus';
  return requested === 'rescue' ? 'rescue' : 'normal';
}

export interface LogPracticeSheetProps {
  open: boolean;
  today: TodayState;
  skills: SkillSummary[];
  /** Skill pre-picked from the shelf; falls back to today's skill or the first one. */
  selectedSkillId?: string;
  defaultMode?: LogPracticeMode;
  /** Preview mode never calls the API: it simulates completion or walks the fixture recorder. */
  preview?: boolean;
  onClose: () => void;
}

/**
 * "Log what you did" sheet — practice minutes, optional note and optional photo.
 * Native <dialog> bottom sheet on mobile, centred card from 600px. Real mode
 * saves via POST /api/checkins (+ optional photo), then opens the recorder or
 * confirms extra practice; preview mode never calls the API.
 */
export function LogPracticeSheet({
  open,
  today,
  skills,
  selectedSkillId,
  defaultMode = 'normal',
  preview = false,
  onClose,
}: LogPracticeSheetProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const previewUrlRef = useRef<string | null>(null);
  const readingEntryIdRef = useRef<string | null>(null);
  const readingLookupRef = useRef<{ skillId: string; promise: Promise<string | null> } | null>(null);
  const mountedRef = useRef(true);
  const voiceCancelRef = useRef<() => void>(() => {});
  const titleId = useId();
  const noteId = useId();
  const photoId = useId();

  const skillList = useMemo(() => ensureSkills(skills, today), [skills, today]);

  const [requestedMode, setRequestedMode] = useState<LogPracticeMode>(defaultMode);
  const [chosenId, setChosenId] = useState<string | null>(selectedSkillId ?? null);
  const [minutes, setMinutes] = useState(() =>
    defaultMinutesFor(
      effectiveModeFor(
        skillList.find((skill) => skill.id === selectedSkillId) ??
          skillList.find((skill) => skill.id === today.skillId) ??
          skillList[0],
        defaultMode,
        today,
      ),
      today.plan.minutesTarget,
      rescueMinutesOf(today),
    ),
  );
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ minutes: number; skillName: string } | null>(null);

  const latestRef = useRef({ today, skills, selectedSkillId, defaultMode });
  latestRef.current = { today, skills, selectedSkillId, defaultMode };

  const voice = useVoiceCapture({
    maxSeconds: 20,
    unavailableMessage: 'Voice input is not ready here. You can type your note instead.',
    onText: (text) => {
      if (!mountedRef.current) return;
      const spoken = text.trim();
      if (!spoken) return;
      setNote((previous) => appendSpokenNote(previous, spoken));
    },
  });
  voiceCancelRef.current = voice.cancel;
  const noteRecording = voice.status === 'recording';
  const noteRequesting = voice.status === 'requesting';
  const noteTranscribing = voice.status === 'transcribing';
  const noteListening = noteRecording || noteRequesting;
  /** Any active mic phase (requesting, recording, stopping or transcribing) blocks saving. */
  const noteVoiceBusy = voice.status !== 'idle';

  const handleNoteMic = () => {
    if (submitting || noteTranscribing) return;
    if (noteRecording) {
      voice.stop();
      return;
    }
    if (noteRequesting) return;
    voice.clearError();
    voice.start();
  };

  const rescueMinutes = rescueMinutesOf(today);
  const selectedSkill =
    skillList.find((skill) => skill.id === chosenId) ??
    skillList.find((skill) => skill.id === today.skillId) ??
    skillList.find((skill) => skill.isSelected) ??
    skillList[0];
  /* Derived from the picked skill: resting skill → bonus, scheduled skill → normal/rescue. */
  const mode: LogPracticeMode = effectiveModeFor(selectedSkill, requestedMode, today);

  function revokePreview() {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  }

  function resetForOpen() {
    const latest = latestRef.current;
    const list = ensureSkills(latest.skills, latest.today);
    const initial =
      list.find((skill) => skill.id === latest.selectedSkillId) ??
      list.find((skill) => skill.id === latest.today.skillId) ??
      list.find((skill) => skill.isSelected) ??
      list[0];
    const openMode = latest.defaultMode;
    revokePreview();
    setRequestedMode(openMode);
    setChosenId(initial.id);
    setMinutes(
      defaultMinutesFor(
        effectiveModeFor(initial, openMode, latest.today),
        initial.plan?.minutesTarget ?? latest.today.plan.minutesTarget,
        rescueMinutesOf(latest.today),
      ),
    );
    setNote('');
    setPhoto(null);
    setPhotoPreview(null);
    setPhotoError(null);
    setError(null);
    setDone(null);
    setSubmitting(false);
    readingEntryIdRef.current = null;
    voice.cancel();
    voice.clearError();
    if (photoInputRef.current) photoInputRef.current.value = '';
  }

  /* Open / close the native dialog, reset fields, lock scroll, restore focus. */
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    if (open && !dialog.open) {
      restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      resetForOpen();
      dialog.showModal();
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      headingRef.current?.focus({ preventScroll: true });
      return () => {
        document.body.style.overflow = previousOverflow;
        revokePreview();
      };
    }

    if (!open && dialog.open) {
      dialog.close();
      revokePreview();
      readingEntryIdRef.current = null;
      voice.cancel();
      voice.clearError();
      const target = restoreRef.current;
      restoreRef.current = null;
      target?.focus({ preventScroll: true });
    }

    return undefined;
    // Reset reads the latest props through latestRef; only `open` drives the lifecycle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  /* Move focus to the heading and stop any mic work when the completion state replaces the form. */
  useEffect(() => {
    if (!done) return;
    voiceCancelRef.current();
    headingRef.current?.focus({ preventScroll: true });
  }, [done]);

  /* Cancel the mic, invalidate late transcripts and revoke any staged photo preview on unmount. */
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      voiceCancelRef.current();
      revokePreview();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* On a Reading skill, quietly look up the current book to attach readingEntryId. */
  useEffect(() => {
    readingLookupRef.current = null;
    if (!open || preview) {
      readingEntryIdRef.current = null;
      return undefined;
    }
    const skill =
      skillList.find((item) => item.id === (chosenId ?? selectedSkillId)) ??
      skillList.find((item) => item.id === today.skillId) ??
      skillList.find((item) => item.isSelected) ??
      skillList[0];
    if (!skill || !isReadingSkillName(skill.name)) {
      readingEntryIdRef.current = null;
      return undefined;
    }

    const controller = new AbortController();
    let cancelled = false;
    const lookup = (async (): Promise<string | null> => {
      try {
        const res = await fetch(`${API.readingOverview}?skillId=${encodeURIComponent(skill.id)}&recommendations=0`, {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok || cancelled) return null;
        const data = (await res.json().catch(() => null)) as
          | { current?: { id?: string | null } | null }
          | null;
        if (cancelled) return null;
        const entryId = data?.current?.id;
        return typeof entryId === 'string' && entryId.length > 0 ? entryId : null;
      } catch {
        return null;
      }
    })();
    const currentLookup = { skillId: skill.id, promise: lookup };
    readingLookupRef.current = currentLookup;
    void lookup.then((entryId) => {
      if (!cancelled) readingEntryIdRef.current = entryId;
    });

    return () => {
      cancelled = true;
      controller.abort();
      readingEntryIdRef.current = null;
      if (readingLookupRef.current === currentLookup) readingLookupRef.current = null;
    };
  }, [open, preview, chosenId, selectedSkillId, skillList, today.skillId]);

  const requestClose = () => {
    if (submitting) return;
    onClose();
  };

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    /* A file picker cancel event bubbles from the photo input — that must not close the sheet. */
    if (event.target !== dialogRef.current) return;
    requestClose();
  };

  const handleDialogClick = (event: ReactMouseEvent<HTMLDialogElement>) => {
    if (event.target === dialogRef.current) requestClose();
  };

  const changeMinutes = (direction: 1 | -1) => {
    if (submitting || mode === 'rescue') return;
    setError(null);
    setMinutes((current) =>
      Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, current + direction * MINUTES_STEP)),
    );
  };

  const pickPreset = (value: number) => {
    if (submitting) return;
    setError(null);
    setMinutes(value);
  };

  const chooseSkill = (skillId: string) => {
    if (submitting) return;
    setError(null);
    setChosenId(skillId);
    const next = skillList.find((skill) => skill.id === skillId);
    if (next) {
      /* Resting skill → bonus minutes; scheduled skill → its normal (or rescue) target. */
      setMinutes(
        defaultMinutesFor(
          effectiveModeFor(next, requestedMode, today),
          next.plan?.minutesTarget ?? today.plan.minutesTarget,
          rescueMinutes,
        ),
      );
    }
  };

  const handlePhotoChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setPhotoError(null);
    if (!file) return;

    if (!PHOTO_TYPES.includes(file.type)) {
      revokePreview();
      setPhoto(null);
      setPhotoPreview(null);
      event.target.value = '';
      setPhotoError('That file type won’t work. Pick a Jpeg, PNG or WebP photo up to 4 MB.');
      return;
    }
    if (file.size > PHOTO_MAX_BYTES) {
      revokePreview();
      setPhoto(null);
      setPhotoPreview(null);
      event.target.value = '';
      setPhotoError('That photo is over 4 MB. Pick a smaller one, or save without a photo.');
      return;
    }

    revokePreview();
    const objectUrl = URL.createObjectURL(file);
    previewUrlRef.current = objectUrl;
    setPhoto(file);
    setPhotoPreview(objectUrl);
  };

  const removePhoto = () => {
    revokePreview();
    setPhoto(null);
    setPhotoPreview(null);
    setPhotoError(null);
    if (photoInputRef.current) photoInputRef.current.value = '';
  };

  let notice: { text: string; tone: 'rescue' | 'bonus' } | null = null;
  if (mode === 'bonus') {
    notice = { text: 'Bonus practice doesn’t count for the League or streak.', tone: 'bonus' };
  } else if (mode === 'rescue') {
    notice = {
      text: `${rescueMinutes} min + a short proof. Keeps your streak. Score capped at 6.0.`,
      tone: 'rescue',
    };
  } else if (minutes < today.fullThreshold) {
    notice = {
      text: `Under ${today.fullThreshold} minutes counts as a Rescue: 2 min + a short proof. Keeps your streak. Score capped at 6.0.`,
      tone: 'rescue',
    };
  }

  const canDecrease = mode !== 'rescue' && minutes > MIN_MINUTES && !submitting;
  const canIncrease = mode !== 'rescue' && minutes < MAX_MINUTES && !submitting;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || done) return;
    /* Enter can submit a form even with the Save button disabled: stop mic work and never save mid-dictation. */
    if (noteVoiceBusy) {
      voice.cancel();
      setError(null);
      return;
    }
    /* A real submit always tears down the recorder and invalidates any pending transcript. */
    voice.cancel();
    setError(null);

    const activeSkill = selectedSkill;
    const trimmedNote = note.trim();
    const computedMode: ProofMode =
      mode === 'bonus' ? 'bonus' : mode === 'rescue' || minutes < today.fullThreshold ? 'rescue' : 'full';

    if (preview) {
      if (today.proofAlreadySubmitted || today.cta === 'practice_logged') {
        voice.cancel();
        setDone({ minutes, skillName: activeSkill.name });
        return;
      }
      router.push(`/app/today/record?preview=1&mode=${computedMode}`);
      return;
    }

    setSubmitting(true);
    try {
      /* If the quiet book lookup is still in flight, wait for it so the check-in keeps its context. */
      let readingEntryId = readingEntryIdRef.current;
      if (!readingEntryId && isReadingSkillName(activeSkill.name)) {
        const pendingLookup = readingLookupRef.current;
        if (pendingLookup && pendingLookup.skillId === activeSkill.id) {
          readingEntryId = await pendingLookup.promise.catch(() => null);
          if (readingEntryId) readingEntryIdRef.current = readingEntryId;
        }
      }
      const res = await fetch(API.checkins, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          minutes,
          note: trimmedNote || undefined,
          skillId: activeSkill.id || undefined,
          readingEntryId: readingEntryId ?? undefined,
          rescue: mode === 'rescue' ? true : undefined,
          bonus: mode === 'bonus' ? true : undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | (Partial<CheckinResponse> & { error?: { message?: string } })
        | null;

      if (!res.ok || !data || typeof data.checkinId !== 'string' || data.checkinId.length === 0) {
        setError(data?.error?.message || 'Could not save your practice just now. Please try again.');
        setSubmitting(false);
        return;
      }

      if (photo) {
        try {
          const form = new FormData();
          form.append('photo', photo);
          await fetch(API.checkinPhoto(data.checkinId), { method: 'POST', body: form });
        } catch {
          // Best-effort: the practice log is already saved without the photo.
        }
      }

      const skillName = data.skillName?.trim() || activeSkill.name;

      if (data.isExtraPractice) {
        voice.cancel();
        setDone({ minutes, skillName });
        setSubmitting(false);
        return;
      }

      const nextMode: ProofMode = data.isBonus ? 'bonus' : data.mode === 'rescue' ? 'rescue' : 'full';
      router.push(`/app/today/record?checkinId=${encodeURIComponent(data.checkinId)}&mode=${nextMode}`);
    } catch {
      setError('Could not reach Elo. Check your connection and try again.');
      setSubmitting(false);
    }
  };

  const handleDone = () => {
    onClose();
    if (!preview) router.refresh();
  };

  const title = done ? 'Practice logged' : TITLES[mode];

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-modal="true"
      data-testid="log-sheet"
      onCancel={handleCancel}
      onClick={handleDialogClick}
    >
      <div className={styles.sheet}>
        <span className={styles.tape} aria-hidden="true" />
        <h2 ref={headingRef} id={titleId} className={styles.title} tabIndex={-1}>
          {title}
        </h2>

        {done ? (
          <div className={styles.doneWrap}>
            <span className={styles.doneSeal} aria-hidden="true">
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" focusable="false">
                <path
                  d="M5 12.5l4.5 4.5L19 7.5"
                  stroke="currentColor"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <p className={styles.doneLine} role="status">
              {done.minutes} min of {done.skillName} added to your week.
            </p>
            <Button
              type="button"
              variant="primary"
              size="lg"
              full
              data-testid="log-done"
              onClick={handleDone}
            >
              Done
            </Button>
          </div>
        ) : (
          <form className={styles.form} onSubmit={handleSubmit} noValidate>
            {skillList.length > 1 ? (
              <fieldset className={styles.fieldGroup}>
                <legend className={styles.label}>Which skill?</legend>
                <div className={styles.skillRow}>
                  {skillList.map((skill) => {
                    const visual = skillTheme(skill.themeKey);
                    const active = skill.id === selectedSkill.id;
                    return (
                      <button
                        key={skill.id}
                        type="button"
                        className={`${styles.skillTile} ${active ? styles.skillTileActive : ''}`}
                        style={active ? { background: visual.bg, color: visual.ink } : undefined}
                        aria-pressed={active}
                        data-testid={`log-skill-${skill.id}`}
                        onClick={() => chooseSkill(skill.id)}
                        disabled={submitting}
                      >
                        <span
                          className={styles.skillTileGlyph}
                          style={{ background: active ? 'var(--cream)' : visual.soft }}
                          aria-hidden="true"
                        >
                          <SkillGlyph icon={skill.icon} />
                        </span>
                        <span className={styles.skillTileName}>{skill.name}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ) : null}

            <div className={styles.minutesBlock}>
              {mode === 'rescue' ? (
                <div className={styles.fixedMinutes}>
                  <span className={styles.number}>{rescueMinutes}</span>
                  <span className={styles.unit}>minutes</span>
                </div>
              ) : (
                <>
                  <div className={styles.stepper}>
                    <button
                      type="button"
                      className={styles.stepBtn}
                      onClick={() => changeMinutes(-1)}
                      disabled={!canDecrease}
                      aria-label="Fewer minutes"
                      data-testid="log-minutes-minus"
                    >
                      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
                        <path d="M4 10h12" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
                      </svg>
                    </button>

                    <div className={styles.numberBlock}>
                      <span className={styles.number}>{minutes}</span>
                      <span className={styles.unit}>minutes</span>
                    </div>

                    <button
                      type="button"
                      className={styles.stepBtn}
                      onClick={() => changeMinutes(1)}
                      disabled={!canIncrease}
                      aria-label="More minutes"
                      data-testid="log-minutes-plus"
                    >
                      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
                        <path d="M4 10h12M10 4v12" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
                      </svg>
                    </button>
                  </div>

                  <div className={styles.presets} role="group" aria-label="Quick minute picks">
                    {PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={styles.preset}
                        aria-pressed={minutes === preset}
                        onClick={() => pickPreset(preset)}
                        disabled={submitting}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <p className={styles.srOnly} aria-live="polite" aria-atomic="true">
                {minutes} minutes
              </p>
            </div>

            <div className={styles.noticeWrap} aria-live="polite">
              {notice ? (
                <p className={`${styles.notice} ${notice.tone === 'bonus' ? styles.noticeBonus : ''}`}>
                  {notice.text}
                </p>
              ) : null}
            </div>

            <div className={styles.noteField}>
              <div className={styles.noteHead}>
                <label htmlFor={noteId} className={styles.label}>
                  What did you work on?
                </label>
                <button
                  type="button"
                  className={`${styles.noteMic} ${noteListening ? styles.noteMicLive : ''}`}
                  onClick={handleNoteMic}
                  disabled={submitting || noteTranscribing || noteRequesting}
                  aria-label={
                    noteTranscribing
                      ? 'Writing your note'
                      : noteListening
                        ? 'Stop dictating note'
                        : 'Dictate note'
                  }
                  data-testid={noteListening ? 'log-note-listening' : 'log-note-mic'}
                >
                  {noteTranscribing ? 'Writing…' : noteRecording ? 'Stop' : 'Dictate note'}
                </button>
              </div>
              {noteRecording ? (
                <p className={styles.noteVoiceStatus} role="status" aria-live="polite">
                  Listening… tap to stop · {formatNoteClock(voice.elapsedMs)}
                </p>
              ) : null}
              <input
                id={noteId}
                className={styles.textInput}
                type="text"
                value={note}
                onChange={(event) => {
                  setNote(event.target.value);
                  if (voice.error) voice.clearError();
                }}
                maxLength={MAX_NOTE}
                placeholder={`e.g. ${today.focusMilestone}`}
                autoComplete="off"
                disabled={submitting}
                data-testid="log-note"
              />
              {voice.error ? (
                <p className={styles.fieldError} role="alert">
                  {voice.error}
                </p>
              ) : null}
            </div>

            <div className={styles.photoField}>
              <label htmlFor={photoId} className={styles.label}>
                Add a practice photo (optional)
              </label>
              <input
                ref={photoInputRef}
                id={photoId}
                className={styles.fileInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handlePhotoChange}
                disabled={submitting}
                data-testid="log-photo-input"
              />
              <p className={styles.helper}>Jpeg, PNG or WebP up to 4 MB. Only you and your Crew see it.</p>
              {photoError ? (
                <p className={styles.fieldError} role="alert">
                  {photoError}
                </p>
              ) : null}
              {photoPreview ? (
                <div className={styles.photoPreviewWrap}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className={styles.photoPreview} src={photoPreview} alt="Practice photo preview" />
                  <button
                    type="button"
                    className={styles.photoRemove}
                    onClick={removePhoto}
                    disabled={submitting}
                    data-testid="log-photo-remove"
                  >
                    Remove photo
                  </button>
                </div>
              ) : null}
            </div>

            {error ? (
              <p className={styles.error} role="alert" data-testid="log-error">
                {error}
              </p>
            ) : null}

            <div className={styles.actions}>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                full
                disabled={submitting || noteVoiceBusy}
                data-testid="log-submit"
              >
                {submitting ? 'Saving…' : SUBMIT_LABELS[mode]}
              </Button>
              <Button type="button" variant="underline" onClick={requestClose} disabled={submitting}>
                Not now
              </Button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
