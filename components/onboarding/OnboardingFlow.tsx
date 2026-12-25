'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  API,
  LEVEL_LABELS,
  OLLIE_LANGS,
  OLLIE_LANG_LABELS,
  PAGES,
  type CreateCrewRequest,
  type CreateCrewResponse,
  type CrewSummary,
  type DeclaredLevel,
  type JoinCrewRequest,
  type JoinCrewResponse,
  type Ladder,
  type LadderRequest,
  type LadderResponse,
  type OllieLang,
  type OnboardingCompleteRequest,
  type OnboardingCompleteResponse,
  type Profile,
} from '@/lib/contracts';
import { OLLIE_LANGUAGES, isOllieLang } from '@/lib/domain/types';
import { Wordmark } from '@/components/brand/Wordmark';
import { Owl } from '@/components/brand/Owl';
import { Kite, LeafSprig, Rosette, Star4 } from '@/components/brand/Motifs';
import { Button } from '@/components/ui/Button';
import { Seal } from '@/components/ui/Seal';
import backStyles from '@/components/ui/BackButton.module.css';
import { SkillIcon } from './SkillIcon';
import { STARTER_SKILLS, isSkillKey, skillNameFor, type SkillKey } from './skills';
import {
  buildTemplateLadder,
  defaultFocusLevel,
  isValidLadder,
  levelIndexForFocus,
} from './ladderTemplate';
import styles from './OnboardingFlow.module.css';

/* ------------------------------------------------------------------ */
/* Props + constants                                                    */
/* ------------------------------------------------------------------ */

export interface OnboardingFlowProps {
  initialProfile: Profile;
  initialCrew: CrewSummary | null;
  joinCode: string | null;
}

type Step = 0 | 1 | 2 | 3 | 4;
type SkillStage = 'skill' | 'level';
type GateTab = 'create' | 'join';

const DRAFT_KEY = 'elo-onboarding-draft';
const LADDER_TIMEOUT_MS = 12_000;
const IF_THEN_MAX = 200;
const MIN_DAYS = 2;
const MIN_MINUTES = 5;
const MAX_MINUTES = 120;
const MINUTE_PRESETS = [10, 15, 20, 30, 45, 60] as const;
const DEFAULT_DAYS = [false, true, true, true, true, true, false];
const TIME_RE = /^((0[6-9])|(1[0-9])|(2[0-1])):[0-5][0-9]$/;

/** Display order Mon → Sun; each entry maps to daysOfWeek[index] where 0 = Sunday. */
const DAY_TOGGLES: ReadonlyArray<{ index: number; label: string }> = [
  { index: 1, label: 'Mon' },
  { index: 2, label: 'Tue' },
  { index: 3, label: 'Wed' },
  { index: 4, label: 'Thu' },
  { index: 5, label: 'Fri' },
  { index: 6, label: 'Sat' },
  { index: 0, label: 'Sun' },
];

const LEVEL_ORDER: readonly DeclaredLevel[] = ['new', 'some', 'comfortable'];

/* ------------------------------------------------------------------ */
/* Pure helpers                                                         */
/* ------------------------------------------------------------------ */

interface PlanDraft {
  daysOfWeek: boolean[];
  minutes: string;
  preferredTime: string;
  cuePlace: string;
  cueAfter: string;
  ifThenText: string;
  ifThenEdited: boolean;
}

interface DraftShape {
  step: 1 | 2 | 3 | 4;
  skillStage: SkillStage;
  skillKey: SkillKey | 'custom';
  customSkill: string;
  declaredLevel: DeclaredLevel | null;
  ladder: Ladder | null;
  focusMilestone: string;
  plan: PlanDraft;
  ollieLang: OllieLang;
}

interface HydratedDraft extends DraftShape {
  skillName: string;
}

interface ApiErrorInfo {
  code?: string;
  message?: string;
}

function defaultPlan(): PlanDraft {
  return {
    daysOfWeek: [...DEFAULT_DAYS],
    minutes: '20',
    preferredTime: '19:30',
    cuePlace: 'my study desk',
    cueAfter: 'after dinner',
    ifThenText: composeIfThen('my study desk', 'after dinner', '20', ''),
    ifThenEdited: false,
  };
}

function composeIfThen(place: string, after: string, minutes: string, skill: string): string {
  const p = place.trim();
  const a = after.trim();
  const mins = /^\d+$/.test(minutes.trim()) && Number(minutes) > 0 ? minutes.trim() : '20';
  const where = p ? `at ${p}` : 'down';
  const when = a ? ` ${a}` : '';
  const skillText = skill.trim() || 'my skill';
  return `If I sit ${where}${when}, then I will practise ${mins} min ${skillText}.`.slice(0, IF_THEN_MAX);
}

function normalizeCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

function readApiError(body: unknown): ApiErrorInfo | null {
  if (!body || typeof body !== 'object') return null;
  const error = (body as { error?: unknown }).error;
  if (!error || typeof error !== 'object') return null;
  const code = (error as { code?: unknown }).code;
  const message = (error as { message?: unknown }).message;
  return {
    code: typeof code === 'string' ? code : undefined,
    message: typeof message === 'string' && message.trim() !== '' ? message.trim() : undefined,
  };
}

function joinErrorMessage(code?: string, serverMessage?: string): string {
  if (code === 'invalid_code') return "That code didn't match a Crew. Check the six characters.";
  if (code === 'crew_full') return 'That Crew already has 8 members.';
  if (code === 'already_in_crew') return "You're already in a Crew.";
  return serverMessage ?? "Couldn't join that Crew. Try again.";
}

function isDeclaredLevel(value: unknown): value is DeclaredLevel {
  return value === 'new' || value === 'some' || value === 'comfortable';
}

function sanitizePlan(raw: unknown, skillName: string): PlanDraft {
  const data = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const daysOfWeek =
    Array.isArray(data.daysOfWeek) && data.daysOfWeek.length === 7
      ? data.daysOfWeek.map(Boolean)
      : [...DEFAULT_DAYS];

  const rawMinutes =
    typeof data.minutes === 'number'
      ? data.minutes
      : typeof data.minutes === 'string' && /^\d+$/.test(data.minutes.trim())
        ? Number(data.minutes.trim())
        : NaN;
  const minutes =
    Number.isInteger(rawMinutes) && rawMinutes >= MIN_MINUTES && rawMinutes <= MAX_MINUTES
      ? String(rawMinutes)
      : '20';

  const preferredTime =
    typeof data.preferredTime === 'string' && TIME_RE.test(data.preferredTime) ? data.preferredTime : '19:30';
  const cuePlace = typeof data.cuePlace === 'string' ? data.cuePlace.slice(0, 80) : 'my study desk';
  const cueAfter = typeof data.cueAfter === 'string' ? data.cueAfter.slice(0, 80) : 'after dinner';
  const storedText = typeof data.ifThenText === 'string' ? data.ifThenText.slice(0, IF_THEN_MAX) : '';
  const ifThenText = storedText.trim().length > 0 ? storedText : composeIfThen(cuePlace, cueAfter, minutes, skillName);

  return {
    daysOfWeek,
    minutes,
    preferredTime,
    cuePlace,
    cueAfter,
    ifThenText,
    ifThenEdited: data.ifThenEdited === true,
  };
}

/** Validate a stored draft and clamp its step to something the saved data supports. */
function sanitizeDraft(raw: unknown): HydratedDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;

  const skillKey: SkillKey | 'custom' | null =
    data.skillKey === 'custom' ? 'custom' : isSkillKey(data.skillKey) ? data.skillKey : null;
  if (!skillKey) return null;

  const customSkill = typeof data.customSkill === 'string' ? data.customSkill.slice(0, 40) : '';
  const skillName = skillKey === 'custom' ? customSkill.trim() : skillNameFor(skillKey);
  if (skillKey === 'custom' && (skillName.length < 2 || skillName.length > 40)) return null;

  const declaredLevel = isDeclaredLevel(data.declaredLevel) ? data.declaredLevel : null;
  const ladder = isValidLadder(data.ladder) ? data.ladder : null;
  const storedFocus = typeof data.focusMilestone === 'string' ? data.focusMilestone : '';
  const focusOk = ladder !== null && ladder.levels.some((level) => level.canDo.includes(storedFocus));

  const rawStep = typeof data.step === 'number' && data.step >= 1 && data.step <= 4 ? Math.floor(data.step) : 1;
  let step = rawStep as 1 | 2 | 3 | 4;
  let skillStage: SkillStage = data.skillStage === 'level' ? 'level' : 'skill';

  if (!declaredLevel) {
    step = 1;
    skillStage = 'skill';
  }
  if (step >= 2 && !ladder) {
    // No saved ladder to restore — reopen the level sub-step so "Build my ladder" fetches a fresh one.
    step = 1;
    skillStage = 'level';
  }
  if (step >= 3 && !focusOk) step = 2;

  const ollieLang = isOllieLang(data.ollieLang) ? data.ollieLang : 'en-IN';
  const plan = sanitizePlan(data.plan, skillName);

  return {
    step,
    skillStage,
    skillKey,
    customSkill,
    skillName,
    declaredLevel,
    ladder,
    focusMilestone: focusOk ? storedFocus : '',
    plan,
    ollieLang,
  };
}

/* ------------------------------------------------------------------ */
/* Small local pieces                                                   */
/* ------------------------------------------------------------------ */

function StepBack({ onClick, label = 'Back' }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      className={`${backStyles.back} ${backStyles.ink}`}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M15 6l-6 6 6 6" />
      </svg>
    </button>
  );
}

function CheckMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path
        d="M5 12.5l4.5 4.5L19 7"
        stroke="#1B1A2F"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function LadderSkeleton() {
  return (
    <div className={styles.skeleton} aria-hidden="true">
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} className={styles.skeletonRow}>
          <span className={styles.skelBadge} />
          <span className={styles.skelLines}>
            <span className={styles.skelBarWide} />
            <span className={styles.skelBar} />
          </span>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Screen                                                               */
/* ------------------------------------------------------------------ */

/**
 * Onboarding state machine: Crew gate (step 0) + four steps
 * (skill + level → ladder focus → practice plan + if-then → language + baseline preview).
 * Every result comes from the real API; the ladder falls back to a deterministic starter
 * ladder when the ladder route fails, and says so.
 */
export function OnboardingFlow({ initialProfile, initialCrew, joinCode }: OnboardingFlowProps) {
  const router = useRouter();

  /* ---------- shared state ---------- */
  const [crew, setCrew] = useState<CrewSummary | null>(initialCrew);
  const [step, setStep] = useState<Step>(initialCrew ? 1 : 0);
  const [hydrated, setHydrated] = useState(false);
  const restoredRef = useRef(false);
  const completedRef = useRef(false);

  /* ---------- step 0: Crew gate ---------- */
  const normalizedJoinCode = joinCode ? normalizeCode(joinCode) : '';
  const [tab, setTab] = useState<GateTab>(joinCode ? 'join' : 'create');
  const [crewNameInput, setCrewNameInput] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdCrew, setCreatedCrew] = useState<CrewSummary | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [joinCodeInput, setJoinCodeInput] = useState(normalizedJoinCode);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joinErrorCode, setJoinErrorCode] = useState<string | null>(null);
  const autoJoinRef = useRef(false);

  /* ---------- step 1: skill + level ---------- */
  const [skillStage, setSkillStage] = useState<SkillStage>('skill');
  const [skillKey, setSkillKey] = useState<SkillKey | 'custom' | null>(null);
  const [customSkill, setCustomSkill] = useState('');
  const [customOpen, setCustomOpen] = useState(false);
  const [declaredLevel, setDeclaredLevel] = useState<DeclaredLevel | null>(null);

  /* ---------- step 2: ladder ---------- */
  const [ladder, setLadder] = useState<Ladder | null>(null);
  const [ladderLoading, setLadderLoading] = useState(false);
  const [ladderFallback, setLadderFallback] = useState(false);
  const [focusMilestone, setFocusMilestone] = useState('');
  const [expandedLevels, setExpandedLevels] = useState<number[]>([]);
  const ladderReqRef = useRef(0);
  const activeCtrlRef = useRef<AbortController | null>(null);

  /* ---------- step 3: plan ---------- */
  const [plan, setPlan] = useState<PlanDraft>(() => defaultPlan());

  /* ---------- step 4: language + baseline ---------- */
  const [ollieLang, setOllieLang] = useState<OllieLang>(initialProfile.ollieLang ?? 'en-IN');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const submitLockRef = useRef(false);
  const sentenceSkillRef = useRef('');

  /* ---------- derived ---------- */
  const skillName =
    skillKey === 'custom' ? customSkill.trim() : skillKey ? skillNameFor(skillKey) : '';
  const skillValid =
    skillKey === 'custom' ? skillName.length >= 2 && skillName.length <= 40 : skillKey !== null;

  const minutesNumber = /^\d+$/.test(plan.minutes.trim()) ? Number(plan.minutes.trim()) : NaN;
  const minutesValid =
    Number.isInteger(minutesNumber) && minutesNumber >= MIN_MINUTES && minutesNumber <= MAX_MINUTES;
  const daysCount = plan.daysOfWeek.filter(Boolean).length;
  const daysValid = daysCount >= MIN_DAYS;
  const timeValid = TIME_RE.test(plan.preferredTime);
  const sentenceValid = plan.ifThenText.trim().length >= 1 && plan.ifThenText.trim().length <= IF_THEN_MAX;
  const planValid = daysValid && minutesValid && timeValid && sentenceValid;
  const focusValid = ladder !== null && ladder.levels.some((level) => level.canDo.includes(focusMilestone));

  /* ---------- draft persistence ---------- */
  function applyDraft(draft: HydratedDraft) {
    let focus = draft.focusMilestone;
    if (draft.ladder && !focus && draft.declaredLevel) {
      const lvl = defaultFocusLevel(draft.declaredLevel);
      focus = draft.ladder.levels[lvl - 1].canDo[0];
    }

    sentenceSkillRef.current = draft.skillName;
    setSkillKey(draft.skillKey);
    setCustomSkill(draft.customSkill);
    setCustomOpen(draft.skillKey === 'custom');
    setDeclaredLevel(draft.declaredLevel);
    setLadder(draft.ladder);
    setLadderFallback(false);
    setFocusMilestone(focus);
    setPlan(draft.plan);
    setOllieLang(draft.ollieLang);
    setSkillStage(draft.skillStage);
    setStep(draft.step);

    if (draft.ladder) {
      const index = levelIndexForFocus(draft.ladder, focus);
      const fallbackLevel = draft.declaredLevel ? defaultFocusLevel(draft.declaredLevel) : 1;
      setExpandedLevels([index >= 0 ? draft.ladder.levels[index].n : fallbackLevel]);
    } else {
      setExpandedLevels([]);
    }
  }

  function restoreDraftFromStorage(): boolean {
    try {
      const raw = window.localStorage.getItem(DRAFT_KEY);
      if (!raw) return false;
      const draft = sanitizeDraft(JSON.parse(raw) as unknown);
      if (!draft) {
        window.localStorage.removeItem(DRAFT_KEY);
        return false;
      }
      applyDraft(draft);
      return true;
    } catch {
      return false;
    }
  }

  // Once the user has a Crew, restore any saved draft (or start at step 1).
  useEffect(() => {
    if (!crew) {
      restoredRef.current = false;
      setHydrated(false);
      return;
    }
    if (restoredRef.current) return;
    restoredRef.current = true;
    const applied = restoreDraftFromStorage();
    if (!applied) {
      setStep(1);
      setSkillStage('skill');
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crew]);

  useEffect(() => {
    if (!crew || step === 0 || !hydrated || completedRef.current || ladderLoading || !skillKey) return;
    const draft: DraftShape = {
      step,
      skillStage,
      skillKey,
      customSkill,
      declaredLevel,
      ladder,
      focusMilestone,
      plan,
      ollieLang,
    };
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // Storage unavailable (private mode / quota) — the flow still works in memory.
    }
  }, [crew, step, skillStage, skillKey, customSkill, declaredLevel, ladder, focusMilestone, plan, ollieLang, hydrated, ladderLoading]);

  useEffect(() => {
    return () => {
      ladderReqRef.current += 1;
      activeCtrlRef.current?.abort();
    };
  }, []);

  // Keep the if-then sentence in step with the chosen skill. A manual edit is kept
  // until the skill changes or the person edits a builder field in step 3.
  useEffect(() => {
    if (!skillName) return;
    const skillChanged = sentenceSkillRef.current !== skillName;
    if (!skillChanged && step < 3) return;
    sentenceSkillRef.current = skillName;
    setPlan((prev) => {
      if (prev.ifThenEdited && !skillChanged) return prev;
      const next = composeIfThen(prev.cuePlace, prev.cueAfter, prev.minutes, skillName);
      if (next === prev.ifThenText) return prev;
      return { ...prev, ifThenText: next, ifThenEdited: false };
    });
  }, [skillName, step]);

  /* ---------- ladder loading ---------- */
  async function loadLadder(name: string, level: DeclaredLevel, language: OllieLang) {
    const reqId = ladderReqRef.current + 1;
    ladderReqRef.current = reqId;
    activeCtrlRef.current?.abort();
    const ctrl = new AbortController();
    activeCtrlRef.current = ctrl;

    setLadderLoading(true);
    setLadderFallback(false);
    setLadder(null);
    setFocusMilestone('');

    const timer = window.setTimeout(() => ctrl.abort(), LADDER_TIMEOUT_MS);
    let loaded: Ladder | null = null;
    try {
      const payload: LadderRequest = { skill: name, declaredLevel: level, minutes: 20, language };
      const res = await fetch(API.onboarding.ladder, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      if (res.ok) {
        let body: unknown = null;
        try {
          body = await res.json();
        } catch {
          body = null;
        }
        const candidate = body ? (body as Partial<LadderResponse>).ladder : null;
        if (isValidLadder(candidate)) loaded = candidate;
      }
    } catch {
      loaded = null;
    } finally {
      window.clearTimeout(timer);
    }

    if (ladderReqRef.current !== reqId) return;

    const usedFallback = loaded === null;
    const nextLadder = loaded ?? buildTemplateLadder(name, level);
    const focusLevel = defaultFocusLevel(level);

    setLadder(nextLadder);
    setLadderFallback(usedFallback);
    setLadderLoading(false);
    setExpandedLevels([focusLevel]);
    setFocusMilestone(nextLadder.levels[focusLevel - 1].canDo[0]);
  }

  /* ---------- step 0 handlers ---------- */
  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    const name = crewNameInput.trim();
    if (name.length < 2 || name.length > 24) {
      setCreateError('Crew name must be 2 to 24 characters.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const payload: CreateCrewRequest = { name };
      const res = await fetch(API.crews.create, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      if (!res.ok) {
        const info = readApiError(body);
        setCreateError(info?.message ?? "Couldn't create your Crew. Try again.");
        setCreating(false);
        return;
      }
      const data = body as CreateCrewResponse | null;
      if (!data || !data.crew) {
        setCreateError("Couldn't create your Crew. Try again.");
        setCreating(false);
        return;
      }
      setCreating(false);
      setCopyState('idle');
      setCreatedCrew(data.crew);
    } catch {
      setCreateError("Couldn't reach Elo. Check your connection and try again.");
      setCreating(false);
    }
  }

  async function copyInviteLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopyState('copied');
      window.setTimeout(() => setCopyState((current) => (current === 'copied' ? 'idle' : current)), 2200);
    } catch {
      setCopyState('failed');
    }
  }

  function continueAfterCreate() {
    if (!createdCrew) return;
    const next = createdCrew;
    setCreatedCrew(null);
    setCreateError(null);
    setCrew(next);
  }

  async function joinWithCode(rawCode: string) {
    const code = normalizeCode(rawCode);
    if (code.length !== 6) {
      setJoinError('Enter the 6-character code.');
      setJoinErrorCode(null);
      return;
    }
    setJoining(true);
    setJoinError(null);
    setJoinErrorCode(null);
    try {
      const payload: JoinCrewRequest = { code };
      const res = await fetch(API.crews.join, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      if (!res.ok) {
        const info = readApiError(body);
        setJoinErrorCode(info?.code ?? null);
        setJoinError(joinErrorMessage(info?.code, info?.message));
        setJoining(false);
        return;
      }
      const data = body as JoinCrewResponse | null;
      if (!data || !data.crew) {
        setJoinError("Couldn't join that Crew. Try again.");
        setJoining(false);
        return;
      }
      setJoining(false);
      setCrew(data.crew);
    } catch {
      setJoining(false);
      setJoinError("Couldn't reach Elo. Check your connection and try again.");
    }
  }

  function handleJoinSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (joining) return;
    void joinWithCode(joinCodeInput);
  }

  // Auto-attempt the invite code from ?join= on mount (manual tabs stay usable).
  useEffect(() => {
    if (!joinCode || crew || autoJoinRef.current || step !== 0) return;
    autoJoinRef.current = true;
    const code = normalizeCode(joinCode);
    setTab('join');
    setJoinCodeInput(code);
    if (code.length !== 6) {
      setJoinError('Enter the 6-character code from your invite link.');
      setJoinErrorCode(null);
      return;
    }
    void joinWithCode(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joinCode, crew, step]);

  /* ---------- step 1 handlers ---------- */
  function choosePreset(key: SkillKey) {
    if (skillKey !== key) {
      setSkillKey(key);
      setDeclaredLevel(null);
      setLadder(null);
      setFocusMilestone('');
      setLadderFallback(false);
    }
    setCustomOpen(false);
  }

  function toggleCustom() {
    if (customOpen) {
      setCustomOpen(false);
      if (skillKey === 'custom') {
        setSkillKey(null);
        setDeclaredLevel(null);
      }
      return;
    }
    setCustomOpen(true);
    if (skillKey !== 'custom') {
      setSkillKey('custom');
      setDeclaredLevel(null);
      setLadder(null);
      setFocusMilestone('');
    }
  }

  function handleBuildLadder() {
    if (!skillValid || !declaredLevel) return;
    setStep(2);
    void loadLadder(skillName, declaredLevel, ollieLang);
  }

  /* ---------- step 2 handlers ---------- */
  function toggleLevel(n: number) {
    setExpandedLevels((prev) => (prev.includes(n) ? prev.filter((value) => value !== n) : [...prev, n]));
  }

  /* ---------- step 3 handlers ---------- */
  function regenerateIfThen(next: { cuePlace?: string; cueAfter?: string; minutes?: string }) {
    setPlan((prev) => {
      const cuePlace = next.cuePlace ?? prev.cuePlace;
      const cueAfter = next.cueAfter ?? prev.cueAfter;
      const minutes = next.minutes ?? prev.minutes;
      return {
        ...prev,
        cuePlace,
        cueAfter,
        minutes,
        ifThenText: composeIfThen(cuePlace, cueAfter, minutes, skillName),
        ifThenEdited: false,
      };
    });
  }

  function toggleDay(index: number) {
    setPlan((prev) => {
      const daysOfWeek = [...prev.daysOfWeek];
      daysOfWeek[index] = !daysOfWeek[index];
      return { ...prev, daysOfWeek };
    });
  }

  function handlePlanSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!planValid) return;
    setStep(4);
  }

  /* ---------- step 4 handlers ---------- */
  async function submitOnboarding() {
    if (submitting || submitLockRef.current || completedRef.current) return;
    if (!crew || !skillValid || !declaredLevel || !ladder || !focusValid || !planValid) {
      setSubmitError('Something is missing. Go back and check your ladder and plan.');
      return;
    }
    submitLockRef.current = true;
    setSubmitError(null);
    setSubmitting(true);

    const payload: OnboardingCompleteRequest = {
      skill: {
        name: skillName,
        declaredLevel,
        ladder,
        focusMilestone,
      },
      plan: {
        daysOfWeek: plan.daysOfWeek.map(Boolean),
        minutesTarget: Number(plan.minutes),
        preferredTime: plan.preferredTime,
        ifThenText: plan.ifThenText.trim(),
        cueAfter: plan.cueAfter.trim(),
        cuePlace: plan.cuePlace.trim(),
      },
      ollieLang,
    };

    try {
      const res = await fetch(API.onboarding.complete, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      if (!res.ok) {
        const info = readApiError(body);
        submitLockRef.current = false;
        setSubmitError(info?.message ?? "Couldn't save your plan. Try again.");
        setSubmitting(false);
        return;
      }
      const data = body as OnboardingCompleteResponse | null;
      const nextPath =
        data && typeof data.nextPath === 'string' && data.nextPath.startsWith('/')
          ? data.nextPath
          : PAGES.today;
      completedRef.current = true;
      try {
        window.localStorage.removeItem(DRAFT_KEY);
      } catch {
        // Ignore storage errors on the way out.
      }
      router.replace(nextPath);
      router.refresh();
    } catch {
      submitLockRef.current = false;
      setSubmitError("Couldn't save your plan. Try again.");
      setSubmitting(false);
    }
  }

  /* ---------- back navigation ---------- */
  const canGoBack = step === 1 ? skillStage === 'level' : step >= 2;
  function handleBack() {
    if (step === 1 && skillStage === 'level') {
      setSkillStage('skill');
      return;
    }
    if (step === 2) {
      // Stop any in-flight ladder request so a late response cannot overwrite state.
      ladderReqRef.current += 1;
      activeCtrlRef.current?.abort();
      setLadderLoading(false);
      setStep(1);
      setSkillStage('level');
      return;
    }
    if (step === 3) {
      setStep(2);
      return;
    }
    if (step === 4) {
      setStep(3);
    }
  }

  /* ================================================================ */
  /* STEP 0 — Crew gate                                                */
  /* ================================================================ */
  if (step === 0) {
    return (
      <div className={styles.gateScreen}>
        <div className={styles.gateDecor} aria-hidden="true">
          <svg className={styles.gateTrail} viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice" focusable="false">
            <path
              d="M-20 150 Q90 90 200 160 T420 120"
              fill="none"
              stroke="#FBF1DE"
              strokeWidth="2.4"
              strokeDasharray="5 11"
              strokeLinecap="round"
              opacity="0.22"
            />
            <path
              d="M-30 690 Q120 610 260 668 T440 620"
              fill="none"
              stroke="#FBF1DE"
              strokeWidth="2"
              strokeDasharray="4 10"
              strokeLinecap="round"
              opacity="0.16"
            />
          </svg>
          <Kite className={styles.gateKite} />
          <Rosette className={styles.gateRosette} />
          <Star4 className={styles.gateStarA} />
          <Star4 className={styles.gateStarB} />
        </div>

        <div className={styles.gateColumn}>
          <header className={styles.gateTop}>
            <Wordmark tone="cream" />
            <Owl variant="hero" className={styles.gateOwl} title="" />
          </header>

          <h1 className={styles.gateTitle}>Find your Crew</h1>
          <p className={styles.gateLede}>Elo works best with 2 to 8 friends learning different things.</p>

          <div className={styles.gateCard}>
            {createdCrew ? (
              <div className={styles.createdPanel}>
                <div className={styles.createdHead}>
                  <Rosette className={styles.createdRosette} />
                  <div>
                    <h2 className={styles.createdTitle}>{createdCrew.name} is ready</h2>
                    {createdCrew.invite ? (
                      <>
                        <p className={styles.codeLabel}>Invite code</p>
                        <p className={styles.codeBig}>{createdCrew.invite.code}</p>
                      </>
                    ) : null}
                  </div>
                </div>

                {createdCrew.invite ? (
                  <div className={styles.copyRow}>
                    <Button
                      variant="underline"
                      size="md"
                      onClick={() => {
                        if (createdCrew.invite) void copyInviteLink(createdCrew.invite.url);
                      }}
                    >
                      {copyState === 'copied' ? 'Copied' : 'Copy invite link'}
                    </Button>
                    <span className="sr-only" role="status">
                      {copyState === 'copied' ? 'Invite link copied.' : ''}
                    </span>
                    {copyState === 'failed' ? (
                      <span className={styles.copyFailed} role="alert">
                        Couldn&apos;t copy. Try again.
                      </span>
                    ) : null}
                  </div>
                ) : null}

                <p className={styles.createdNote}>
                  Share the code or invite link with your friends. You can also invite them later from
                  your Crew.
                </p>

                <Button variant="primary" size="lg" full onClick={continueAfterCreate}>
                  Continue
                </Button>
              </div>
            ) : (
              <>
                <div className={styles.tabs} role="tablist" aria-label="Crew">
                  <button
                    type="button"
                    role="tab"
                    id="gate-tab-create"
                    aria-selected={tab === 'create'}
                    aria-controls="gate-panel"
                    className={styles.tab}
                    onClick={() => setTab('create')}
                  >
                    Create a Crew
                  </button>
                  <button
                    type="button"
                    role="tab"
                    id="gate-tab-join"
                    aria-selected={tab === 'join'}
                    aria-controls="gate-panel"
                    className={styles.tab}
                    onClick={() => setTab('join')}
                  >
                    Join with a code
                  </button>
                </div>

                <div
                  id="gate-panel"
                  role="tabpanel"
                  aria-labelledby={tab === 'create' ? 'gate-tab-create' : 'gate-tab-join'}
                >
                  {tab === 'create' ? (
                    <form className={styles.gateForm} onSubmit={handleCreate} noValidate>
                      {createError ? (
                        <p className={styles.formError} role="alert">
                          {createError}
                        </p>
                      ) : null}

                      <div className={styles.field}>
                        <label htmlFor="crew-name" className={styles.label}>
                          Crew name
                        </label>
                        <input
                          id="crew-name"
                          name="crewName"
                          className={styles.input}
                          type="text"
                          value={crewNameInput}
                          onChange={(event) => setCrewNameInput(event.target.value.slice(0, 24))}
                          maxLength={24}
                          placeholder="Hostel Crew"
                          autoComplete="off"
                          disabled={creating}
                        />
                        <p className={styles.hint}>2 to 24 characters. Something your friends will recognise.</p>
                      </div>

                      <Button type="submit" variant="primary" size="lg" full disabled={creating}>
                        {creating ? 'Creating your Crew…' : 'Create my Crew'}
                      </Button>
                    </form>
                  ) : (
                    <form className={styles.gateForm} onSubmit={handleJoinSubmit} noValidate>
                      {joining ? (
                        <p className={styles.joiningNote} role="status">
                          Joining your Crew…
                        </p>
                      ) : null}
                      {joinError ? (
                        <p className={styles.formError} role="alert">
                          {joinError}
                          {joinErrorCode === 'already_in_crew' ? (
                            <>
                              {' '}
                              <Link href={PAGES.today} className={styles.inlineLink}>
                                Go to Today
                              </Link>
                            </>
                          ) : null}
                        </p>
                      ) : null}

                      <div className={styles.field}>
                        <label htmlFor="join-code" className={styles.label}>
                          6-character code
                        </label>
                        <input
                          id="join-code"
                          name="joinCode"
                          className={`${styles.input} ${styles.codeInput}`}
                          type="text"
                          value={joinCodeInput}
                          onChange={(event) => {
                            setJoinCodeInput(normalizeCode(event.target.value));
                            setJoinError(null);
                            setJoinErrorCode(null);
                          }}
                          maxLength={6}
                          placeholder="ABCDEF"
                          autoCapitalize="characters"
                          autoComplete="off"
                          autoCorrect="off"
                          spellCheck={false}
                          aria-describedby="join-code-hint"
                          disabled={joining}
                        />
                        <p id="join-code-hint" className={styles.hint}>
                          Ask a Crewmate for their code, or open their invite link.
                        </p>
                      </div>

                      <Button type="submit" variant="primary" size="lg" full disabled={joining}>
                        {joining ? 'Joining…' : 'Join this Crew'}
                      </Button>
                    </form>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  /* ================================================================ */
  /* STEPS 1–4 — paper screen                                          */
  /* ================================================================ */
  return (
    <div className={styles.screen}>
      <div className={styles.decor} aria-hidden="true">
        <Star4 className={styles.decorStarA} />
        <Star4 className={styles.decorStarB} />
        <Rosette className={styles.decorRosette} />
        <Kite className={styles.decorKite} />
        <LeafSprig className={styles.decorLeaf} />
      </div>

      <main className={styles.column}>
        <header className={styles.topbar}>
          <Wordmark tone="ink" />
          <span className={styles.stepCount}>Step {step} of 4</span>
        </header>

        {canGoBack ? (
          <div className={styles.navRow}>
            <StepBack onClick={handleBack} label="Back to the previous step" />
          </div>
        ) : null}

        {/* ---------------- STEP 1 — Skill + level ---------------- */}
        {step === 1 && skillStage === 'skill' ? (
          <section>
            <h1 className={styles.title}>What are you learning?</h1>
            <p className={styles.lede}>Pick one. Ollie builds your ladder.</p>

            <div className={styles.skillGrid} role="group" aria-label="Choose a skill">
              {STARTER_SKILLS.map((skill) => {
                const selected = skillKey === skill.key;
                return (
                  <button
                    key={skill.key}
                    type="button"
                    className={styles.skillTile}
                    data-skill={skill.key}
                    aria-pressed={selected}
                    onClick={() => choosePreset(skill.key)}
                  >
                    <span className={styles.skillIcon}>
                      <SkillIcon name={skill.key} />
                    </span>
                    <span className={styles.skillLabel}>{skill.name}</span>
                    {selected ? (
                      <span className={styles.checkSticker} aria-hidden="true">
                        <CheckMark />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className={styles.revealBtn}
              aria-expanded={customOpen}
              aria-controls="custom-skill-field"
              onClick={toggleCustom}
            >
              Something else
            </button>

            {customOpen ? (
              <div className={styles.field} id="custom-skill-field">
                <label htmlFor="custom-skill" className={styles.label}>
                  Your skill
                </label>
                <input
                  id="custom-skill"
                  className={styles.input}
                  type="text"
                  value={customSkill}
                  onChange={(event) => setCustomSkill(event.target.value.slice(0, 40))}
                  maxLength={40}
                  placeholder="Spoken English"
                  autoComplete="off"
                />
                <p className={styles.hint}>
                  {customSkill.trim().length > 0 && customSkill.trim().length < 2
                    ? 'Add a little more, 2 characters at least.'
                    : '2 to 40 characters.'}
                </p>
              </div>
            ) : null}

            <div className={styles.actions}>
              <Button
                variant="primary"
                size="lg"
                full
                disabled={!skillValid}
                onClick={() => setSkillStage('level')}
              >
                Continue
              </Button>
            </div>
          </section>
        ) : null}

        {step === 1 && skillStage === 'level' ? (
          <section>
            <h1 className={styles.title}>How much have you done with {skillName}?</h1>

            <div className={styles.levelList} role="radiogroup" aria-label={`Your level in ${skillName}`}>
              {LEVEL_ORDER.map((level) => {
                const selected = declaredLevel === level;
                return (
                  <button
                    key={level}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={styles.levelRow}
                    onClick={() => setDeclaredLevel(level)}
                  >
                    <span className={styles.radioMark} aria-hidden="true">
                      {selected ? <span className={styles.radioDot} /> : null}
                    </span>
                    <span className={styles.levelLabel}>{LEVEL_LABELS[level]}</span>
                  </button>
                );
              })}
            </div>

            <div className={styles.actions}>
              <Button
                variant="primary"
                size="lg"
                full
                disabled={!declaredLevel}
                onClick={handleBuildLadder}
              >
                Build my ladder
              </Button>
            </div>
          </section>
        ) : null}

        {/* ---------------- STEP 2 — Ladder preview ---------------- */}
        {step === 2 ? (
          ladderLoading || !ladder ? (
            <section aria-busy="true">
              <h1 className={styles.title}>Ollie is building your ladder…</h1>
              <LadderSkeleton />
            </section>
          ) : (
            <section>
              <h1 className={styles.title}>Your {skillName} ladder</h1>
              <p className={styles.lede}>Tap one can-do statement to make it this week&apos;s focus.</p>

              {ladderFallback ? (
                <p className={styles.fallbackNote} role="status">
                  Ollie&apos;s custom ladder is busy, so here is a starter ladder you can use.
                </p>
              ) : null}

              <div className={styles.ladderList}>
                {ladder.levels.map((level) => {
                  const open = expandedLevels.includes(level.n);
                  const hasFocus = level.canDo.includes(focusMilestone);
                  return (
                    <div key={level.n} className={styles.levelCard} data-open={open ? 'true' : 'false'}>
                      <button
                        type="button"
                        className={styles.levelHead}
                        aria-expanded={open}
                        aria-controls={`ladder-level-${level.n}`}
                        onClick={() => toggleLevel(level.n)}
                      >
                        <span className={styles.levelBadge} aria-hidden="true">
                          {level.n}
                        </span>
                        <span className={styles.levelTitle}>
                          <span className="sr-only">Level {level.n}. </span>
                          {level.title}
                        </span>
                        <span className={styles.levelChevron} aria-hidden="true">
                          <svg
                            width="20"
                            height="20"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            focusable="false"
                          >
                            <path d="M6 9l6 6 6-6" />
                          </svg>
                        </span>
                      </button>

                      {!open ? (
                        <>
                          {hasFocus ? (
                            <p className={styles.focusHere}>Your focus is in this level</p>
                          ) : null}
                          <p className={styles.peek}>{level.canDo[0]}</p>
                        </>
                      ) : (
                        <div className={styles.levelBody} id={`ladder-level-${level.n}`}>
                          <div
                            className={styles.canDoList}
                            role="radiogroup"
                            aria-label={`Level ${level.n} can-do statements`}
                          >
                            {level.canDo.map((item) => {
                              const selected = focusMilestone === item;
                              return (
                                <button
                                  key={item}
                                  type="button"
                                  role="radio"
                                  aria-checked={selected}
                                  className={styles.canDoRow}
                                  onClick={() => setFocusMilestone(item)}
                                >
                                  <span className={styles.focusDot} aria-hidden="true" />
                                  <span className={styles.canDoBody}>
                                    <span>{item}</span>
                                    {selected ? <span className={styles.focusLabel}>This week&apos;s focus</span> : null}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                          <p className={styles.exampleProof}>
                            <span className={styles.exampleLabel}>Example proof: </span>
                            {level.exampleProof}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className={styles.actions}>
                <Button
                  variant="primary"
                  size="lg"
                  full
                  disabled={!focusValid}
                  onClick={() => setStep(3)}
                >
                  Continue
                </Button>
              </div>
            </section>
          )
        ) : null}

        {/* ---------------- STEP 3 — Plan + if-then ---------------- */}
        {step === 3 ? (
          <section>
            <h1 className={styles.title}>Build your practice plan</h1>

            <form className={styles.planForm} onSubmit={handlePlanSubmit} noValidate>
              <fieldset className={styles.fieldset}>
                <legend className={styles.label}>Practice days</legend>
                <div className={styles.dayGrid}>
                  {DAY_TOGGLES.map((day) => (
                    <button
                      key={day.index}
                      type="button"
                      className={styles.dayToggle}
                      aria-pressed={plan.daysOfWeek[day.index] === true}
                      aria-label={day.label}
                      onClick={() => toggleDay(day.index)}
                    >
                      {day.label}
                    </button>
                  ))}
                </div>
                {!daysValid ? (
                  <p className={styles.inlineNote} role="status">
                    Pick at least 2 days.
                  </p>
                ) : null}
              </fieldset>

              <div className={styles.fieldset}>
                <label htmlFor="onb-minutes" className={styles.label}>
                  Minutes per session
                </label>
                <div className={styles.minutesRow}>
                  <input
                    id="onb-minutes"
                    className={`${styles.input} ${styles.minutesInput}`}
                    type="number"
                    inputMode="numeric"
                    min={MIN_MINUTES}
                    max={MAX_MINUTES}
                    step={1}
                    value={plan.minutes}
                    onChange={(event) => regenerateIfThen({ minutes: event.target.value })}
                  />
                  <span className={styles.minutesUnit}>min</span>
                </div>
                <div className={styles.minutePresets} role="group" aria-label="Quick minute choices">
                  {MINUTE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={styles.minuteBtn}
                      aria-pressed={minutesValid && minutesNumber === preset}
                      onClick={() => regenerateIfThen({ minutes: String(preset) })}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                {!minutesValid ? <p className={styles.inlineNote}>Pick 5 to 120 minutes.</p> : null}
              </div>

              <div className={styles.fieldset}>
                <label htmlFor="onb-time" className={styles.label}>
                  Reminder time
                </label>
                <input
                  id="onb-time"
                  className={`${styles.input} ${styles.timeInput}`}
                  type="time"
                  min="06:00"
                  max="21:59"
                  value={plan.preferredTime}
                  onChange={(event) => setPlan((prev) => ({ ...prev, preferredTime: event.target.value }))}
                />
                {!timeValid ? <p className={styles.inlineNote}>Pick a time between 06:00 and 21:59.</p> : null}
              </div>

              <div className={styles.fieldset}>
                <p className={styles.label}>Your if-then cue</p>
                <div className={styles.cueGrid}>
                  <div>
                    <label htmlFor="cue-place" className={styles.sublabel}>
                      Where?
                    </label>
                    <input
                      id="cue-place"
                      className={styles.input}
                      type="text"
                      value={plan.cuePlace}
                      maxLength={80}
                      onChange={(event) => regenerateIfThen({ cuePlace: event.target.value.slice(0, 80) })}
                    />
                  </div>
                  <div>
                    <label htmlFor="cue-after" className={styles.sublabel}>
                      After what?
                    </label>
                    <input
                      id="cue-after"
                      className={styles.input}
                      type="text"
                      value={plan.cueAfter}
                      maxLength={80}
                      onChange={(event) => regenerateIfThen({ cueAfter: event.target.value.slice(0, 80) })}
                    />
                  </div>
                </div>

                <p className={styles.sentenceStrip}>{plan.ifThenText}</p>

                <label htmlFor="if-then" className={styles.sublabel}>
                  Your if-then sentence
                </label>
                <input
                  id="if-then"
                  className={styles.input}
                  type="text"
                  value={plan.ifThenText}
                  maxLength={IF_THEN_MAX}
                  onChange={(event) =>
                    setPlan((prev) => ({
                      ...prev,
                      ifThenText: event.target.value.slice(0, IF_THEN_MAX),
                      ifThenEdited: true,
                    }))
                  }
                />
                <p className={styles.charCount}>{plan.ifThenText.length}/200</p>
                {!sentenceValid ? <p className={styles.inlineNote}>Write your if-then sentence.</p> : null}
              </div>

              <div className={styles.actions}>
                <Button type="submit" variant="primary" size="lg" full disabled={!planValid}>
                  Continue
                </Button>
              </div>
            </form>
          </section>
        ) : null}

        {/* ---------------- STEP 4 — Language + baseline preview ---------------- */}
        {step === 4 ? (
          <section>
            <h1 className={styles.title}>How Ollie talks to you</h1>

            <div className={styles.fieldset}>
              <label htmlFor="ollie-lang" className={styles.label}>
                Ollie&apos;s language
              </label>
              <select
                id="ollie-lang"
                className={`${styles.input} ${styles.select}`}
                value={ollieLang}
                onChange={(event) => setOllieLang(event.target.value as OllieLang)}
              >
                {OLLIE_LANGS.map((code) => {
                  const meta = OLLIE_LANGUAGES.find((entry) => entry.code === code);
                  const label = OLLIE_LANG_LABELS[code];
                  const native = meta?.nativeName;
                  const optionLabel = native && native !== label ? `${native} (${label})` : label;
                  return (
                    <option key={code} value={code}>
                      {optionLabel}
                    </option>
                  );
                })}
              </select>
              <p className={styles.hint}>
                Ollie asks follow-up questions in this language. You can give your proof in any language.
              </p>
              <p className={styles.hint}>
                Your browser will ask for the microphone when you record. You can always type your proof
                instead.
              </p>
            </div>

            <div className={styles.baselineCard}>
              <div className={styles.baselineHead}>
                <h2 className={styles.baselineTitle}>Today&apos;s Proof: Teach It</h2>
                <Seal kind="baseline" className={styles.seal} />
              </div>
              <ol className={styles.baselineSteps}>
                <li>Record 10 to 28 seconds about what you learned today.</li>
                <li>Ollie asks one follow-up question.</li>
                <li>Get your Proof Score and Proof 5 grid.</li>
              </ol>
              <p className={styles.baselineNote}>
                Your first full proof sets your Season baseline. Ranking starts with your next full proof.
              </p>
            </div>

            {submitError ? (
              <p className={styles.formError} role="alert">
                {submitError}
              </p>
            ) : null}

            <div className={styles.actions}>
              <Button
                variant="primary"
                size="lg"
                full
                disabled={submitting}
                onClick={() => void submitOnboarding()}
              >
                {submitting ? 'Saving…' : 'Record baseline proof'}
              </Button>
              <Button variant="underline" size="md" disabled={submitting} onClick={() => void submitOnboarding()}>
                Later
              </Button>
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
}
