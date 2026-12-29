'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BackButton } from '@/components/ui/BackButton';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Ribbon } from '@/components/ui/Ribbon';
import {
  API,
  EVENT_LABEL,
  FULL_PROOF_MAX_SECONDS,
  FULL_PROOF_MIN_SECONDS,
  PAGES,
  RESCUE_MAX_SECONDS,
  RESCUE_MIN_SECONDS,
  TYPED_PROOF_MIN_WORDS,
  type ApiErrorBody,
  type BootstrapResponse,
  type CheckinContextResponse,
  type EventType,
  type HabitPlan,
  type ProofMode,
  type ProofSubmitResponse,
  type RecallQuestionsResponse,
} from '@/lib/contracts';
import { RecallPreStep } from './RecallPreStep';
import { TypedFallback, countWords } from './TypedFallback';
import { Waveform } from './Waveform';
import {
  extensionFromMime,
  useRecorder,
  type RecordedTake,
} from './useRecorder';
import {
  deleteDraft,
  draftKey,
  loadDraft,
  saveDraft,
  type AudioDraftRecord,
} from './drafts';
import styles from './Recorder.module.css';

export interface RecorderScreenProps {
  event?: EventType | null;
  mode?: ProofMode;
  checkinId?: string | null;
  /** Preview scaffold: never simulate upload or score. */
  preview?: boolean;
}

const CUES: Record<EventType, readonly [string, string, string]> = {
  teach_it: ['What clicked today', 'One example or analogy', 'Say it simply'],
  tricky_bit: ["What's still tricky", 'The exact mix-up', 'One small fix to try'],
  remix: ['A new way to use it', 'Apply it to your skill', 'One example'],
  before_after: ['Your Day 1 idea, redone', 'What you can do now', 'What changed'],
  from_memory: ['Question one', 'Question two', 'Answer both in one take'],
};

const NETWORK_ERROR = 'Your proof is saved. Check your connection and try again.';
const GENERIC_ERROR =
  'Something went wrong sending your proof. Your take is saved on this device. Try again.';

function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function makeIdempotencyKey(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function friendlySubmitError(code: string | undefined, serverMessage?: string): string {
  switch (code) {
    case 'upload_cap_reached':
      return "You've used all 3 takes for today. Come back tomorrow.";
    case 'duplicate_audio':
      return 'That sounds like a take you already sent. Record something new.';
    case 'asr_unclear':
      return "Ollie couldn't hear enough words. Record again a little closer to the mic.";
    case 'audio_too_long':
    case 'audio_too_short':
      return 'Record again within the time limit.';
    case 'credits_exhausted':
      return 'Service credits are exhausted right now. Your take is saved on this device.';
    case 'proof_state_invalid':
      /* Surface the server's specific reason (expired recall questions, ranked slot taken,
         re-record used, …). Only fall back when the server sent no message at all. */
      return serverMessage && serverMessage.trim().length > 0
        ? serverMessage
        : "This proof can't be sent right now. Head back to Today and check what's still needed.";
    default:
      return serverMessage && serverMessage.trim().length > 0 ? serverMessage : GENERIC_ERROR;
  }
}

async function readApiError(res: Response): Promise<{ code?: string; message?: string }> {
  try {
    const body = (await res.json()) as Partial<ApiErrorBody> | null;
    const error = body?.error;
    return {
      code: typeof error?.code === 'string' ? error.code : undefined,
      message: typeof error?.message === 'string' ? error.message : undefined,
    };
  } catch {
    return {};
  }
}

/* ------------------------------------------------------------------ */
/* Inline art (ported from design/sketch-board.html)                   */
/* ------------------------------------------------------------------ */

function OlliePeek() {
  return (
    <svg
      viewBox="0 0 148 106"
      width="66"
      height="48"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
    >
      <g transform="translate(68, 72) rotate(6)">
        <path
          d="M-40 -14 C-42 -58 42 -58 40 -14"
          fill="none"
          stroke="#1B1A2F"
          strokeWidth="10"
          strokeLinecap="round"
        />
        <path
          d="M-40 -14 C-42 -58 42 -58 40 -14"
          fill="none"
          stroke="#1E2A78"
          strokeWidth="5.5"
          strokeLinecap="round"
        />
        <path
          d="M-24 -30 L-36 -48 L-12 -38 Z"
          fill="#1E2A78"
          stroke="#1B1A2F"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <path
          d="M24 -30 L36 -48 L12 -38 Z"
          fill="#1E2A78"
          stroke="#1B1A2F"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <path
          d="M0 -38 C-34 -38 -46 -12 -46 34 L46 34 C46 -12 34 -38 0 -38 Z"
          fill="#1E2A78"
          stroke="#1B1A2F"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path
          d="M0 -14 C-8 -24 -28 -24 -34 -10 C-40 2 -32 22 -14 25 C-6 26 -2 24 0 21 C2 24 6 26 14 25 C32 22 40 2 34 -10 C28 -24 8 -24 0 -14 Z"
          fill="#FBF1DE"
          stroke="#1B1A2F"
          strokeWidth="2.4"
        />
        <circle cx="-15" cy="1" r="11" fill="#FFFFFF" stroke="#1B1A2F" strokeWidth="2.5" />
        <circle cx="-14" cy="2" r="6" fill="#1B1A2F" />
        <circle cx="-16" cy="-1" r="2.2" fill="#FFFFFF" />
        <circle cx="15" cy="1" r="11" fill="#FFFFFF" stroke="#1B1A2F" strokeWidth="2.5" />
        <circle cx="14" cy="2" r="6" fill="#1B1A2F" />
        <circle cx="12" cy="-1" r="2.2" fill="#FFFFFF" />
        <path
          d="M0 7 L6 14 L0 22 L-6 14 Z"
          fill="#E4472B"
          stroke="#1B1A2F"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <rect
          x="-49"
          y="-12"
          width="14"
          height="26"
          rx="7"
          fill="#F6A723"
          stroke="#1B1A2F"
          strokeWidth="2.6"
        />
        <rect
          x="35"
          y="-12"
          width="14"
          height="26"
          rx="7"
          fill="#F6A723"
          stroke="#1B1A2F"
          strokeWidth="2.6"
        />
      </g>
    </svg>
  );
}

function VintageMic() {
  return (
    <svg
      className={styles.micArt}
      viewBox="0 0 120 156"
      width="106"
      height="138"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M36 144 Q60 134 84 144 L80 150 Q60 144 40 150 Z" fill="#1B1A2F" />
      <rect x="55" y="114" width="10" height="26" fill="#FBF1DE" stroke="#1B1A2F" strokeWidth="3" />
      <path
        d="M22 66 C22 112 98 112 98 66"
        fill="none"
        stroke="#1B1A2F"
        strokeWidth="11"
        strokeLinecap="round"
      />
      <path
        d="M22 66 C22 112 98 112 98 66"
        fill="none"
        stroke="#F6A723"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
      <circle cx="22" cy="68" r="7" fill="#FBF1DE" stroke="#1B1A2F" strokeWidth="2.6" />
      <circle cx="98" cy="68" r="7" fill="#FBF1DE" stroke="#1B1A2F" strokeWidth="2.6" />
      <rect
        x="33"
        y="12"
        width="54"
        height="84"
        rx="27"
        fill="#FBF1DE"
        stroke="#1B1A2F"
        strokeWidth="3.4"
      />
      <path
        d="M35 64 L85 64 C85 84 74 96 60 96 C46 96 35 84 35 64 Z"
        fill="#1E2A78"
        stroke="#1B1A2F"
        strokeWidth="2.8"
      />
      <circle cx="60" cy="79" r="6" fill="#F6A723" stroke="#1B1A2F" strokeWidth="2" />
      <line x1="42" y1="26" x2="78" y2="26" stroke="#1B1A2F" strokeWidth="3.2" strokeLinecap="round" />
      <line x1="39" y1="36" x2="81" y2="36" stroke="#1B1A2F" strokeWidth="3.2" strokeLinecap="round" />
      <line x1="39" y1="46" x2="81" y2="46" stroke="#1B1A2F" strokeWidth="3.2" strokeLinecap="round" />
      <line x1="41" y1="56" x2="79" y2="56" stroke="#1B1A2F" strokeWidth="3.2" strokeLinecap="round" />
      <line
        x1="60"
        y1="16"
        x2="60"
        y2="62"
        stroke="#C7361C"
        strokeWidth="2"
        opacity="0.5"
      />
      <path
        d="M44 21 Q47 18 52 17"
        fill="none"
        stroke="#F6A723"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface MicRingProps {
  tickCount: number;
  litTicks: number;
}

/** Painted vintage microphone inside a cream ring with a marigold tick arc. */
function MicRing({ tickCount, litTicks }: MicRingProps) {
  // Round to 2 dp so server and client render identical SVG attribute strings
  // (Math.cos/Math.sin differ in the last bits between Node and the browser).
  const round2 = (value: number) => Math.round(value * 100) / 100;
  const ticks = Array.from({ length: tickCount }, (_, index) => {
    const angle = (index / tickCount) * Math.PI * 2 - Math.PI / 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const lit = index < litTicks;
    return (
      <line
        key={index}
        x1={round2(120 + cos * 101)}
        y1={round2(120 + sin * 101)}
        x2={round2(120 + cos * 111)}
        y2={round2(120 + sin * 111)}
        stroke={lit ? '#F6A723' : '#1B1A2F'}
        strokeOpacity={lit ? 1 : 0.22}
        strokeWidth={lit ? 4 : 2.4}
        strokeLinecap="round"
      />
    );
  });

  return (
    <div className={styles.micStage}>
      <svg className={styles.ringSvg} viewBox="0 0 240 240" aria-hidden="true" focusable="false">
        <circle cx="120" cy="120" r="116" fill="#FBF1DE" stroke="#1B1A2F" strokeWidth="3" />
        <circle cx="120" cy="120" r="96" fill="#1E2A78" stroke="#1B1A2F" strokeWidth="2.5" />
        {ticks}
      </svg>
      <VintageMic />
      <svg className={styles.arcLeft} viewBox="0 0 28 84" width="24" height="72" aria-hidden="true">
        <path
          d="M22 14 Q6 42 22 70"
          fill="none"
          stroke="#FBF1DE"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <path
          d="M12 24 Q2 42 12 60"
          fill="none"
          stroke="#FFC64B"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
      <svg className={styles.arcRight} viewBox="0 0 28 84" width="24" height="72" aria-hidden="true">
        <path
          d="M6 14 Q22 42 6 70"
          fill="none"
          stroke="#FBF1DE"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <path
          d="M16 24 Q26 42 16 60"
          fill="none"
          stroke="#FFC64B"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export function RecorderScreen({
  event: eventProp = null,
  mode = 'full',
  checkinId = null,
  preview = false,
}: RecorderScreenProps) {
  const router = useRouter();
  const [event, setEvent] = useState<EventType | null>(eventProp);
  const [plan, setPlan] = useState<HabitPlan | null>(null);
  const [skillName, setSkillName] = useState<string | null>(null);
  const [bootStatus, setBootStatus] = useState<'loading' | 'ready' | 'error'>(
    eventProp ? 'ready' : 'loading',
  );

  const [typedMode, setTypedMode] = useState(false);
  const [typedText, setTypedText] = useState('');
  const [recovery, setRecovery] = useState<AudioDraftRecord | null>(null);
  const [takesUsed, setTakesUsed] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [checkinIsBonus, setCheckinIsBonus] = useState(false);
  const [checkinMode, setCheckinMode] = useState<ProofMode | null>(null);
  const [recallState, setRecallState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [recall, setRecall] = useState<RecallQuestionsResponse | null>(null);
  const [recallError, setRecallError] = useState<string | null>(null);
  const [recallNotice, setRecallNotice] = useState<string | null>(null);
  const [recallAcked, setRecallAcked] = useState(false);
  const idempotencyRef = useRef<string | null>(null);
  const submittedRef = useRef(false);
  const takeBoxRef = useRef<HTMLDivElement | null>(null);

  const storageKey = draftKey(checkinId);
  const isRescue = mode === 'rescue';
  /* Cold Recall (From Memory) pre-step: only full, non-bonus check-ins on a From Memory day. */
  const effectiveMode: ProofMode = checkinMode ?? mode;
  const recallRequired =
    !preview &&
    Boolean(checkinId) &&
    event === 'from_memory' &&
    effectiveMode === 'full' &&
    !checkinIsBonus;
  const minMs = (isRescue ? RESCUE_MIN_SECONDS : FULL_PROOF_MIN_SECONDS) * 1000;
  const maxMs = (isRescue ? RESCUE_MAX_SECONDS : FULL_PROOF_MAX_SECONDS) * 1000;
  const tickCount = isRescue ? RESCUE_MAX_SECONDS : FULL_PROOF_MAX_SECONDS;

  /* Load context: check-in context first (skill + event for this log), bootstrap as fallback. */
  const loadContext = useCallback(async () => {
    setBootStatus('loading');
    if (checkinId) {
      try {
        const res = await fetch(API.checkin(checkinId), {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        if (res.status === 401) {
          router.replace(PAGES.landing);
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as CheckinContextResponse;
          if (data && data.event && data.plan) {
            setEvent(data.event);
            setPlan(data.plan);
            setSkillName(data.skill?.name ?? null);
            setCheckinIsBonus(Boolean(data.checkin?.isBonus) || data.mode === 'bonus');
            setCheckinMode(data.mode ?? null);
            setBootStatus('ready');
            return;
          }
        }
      } catch {
        /* fall through to bootstrap */
      }
    }
    try {
      const res = await fetch(API.bootstrap, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (res.status === 401) {
        router.replace(PAGES.landing);
        return;
      }
      if (!res.ok) throw new Error('bootstrap failed');
      const data = (await res.json()) as BootstrapResponse;
      if (!data || !data.today) {
        setBootStatus('error');
        return;
      }
      setEvent(data.today.event);
      setPlan(data.today.plan);
      setSkillName(data.today.skillName ?? null);
      setBootStatus('ready');
    } catch {
      setBootStatus('error');
    }
  }, [checkinId, router]);

  useEffect(() => {
    if (!eventProp) void loadContext();
  }, [eventProp, loadContext]);

  /* Cold Recall pre-step: fetch the two questions from earlier proofs before the recorder opens. */
  const loadRecall = useCallback(async () => {
    if (!checkinId) return;
    setRecallState('loading');
    setRecallError(null);
    try {
      const res = await fetch(API.proofs.recallQuestions, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({ checkinId }),
      });
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      if (!res.ok) {
        const info = (body as Partial<ApiErrorBody> | null)?.error;
        setRecallError(
          (typeof info?.message === 'string' && info.message.trim()) ||
            "Ollie couldn't pick your From Memory questions just now. Try again.",
        );
        setRecallState('error');
        return;
      }
      const data = body as Partial<RecallQuestionsResponse> | null;
      if (
        !data ||
        typeof data.promptId !== 'string' ||
        !Array.isArray(data.questions) ||
        data.questions.length < 2
      ) {
        setRecallError("Ollie couldn't pick your From Memory questions just now. Try again.");
        setRecallState('error');
        return;
      }
      setRecall(data as RecallQuestionsResponse);
      setRecallState('ready');
    } catch {
      setRecallError('Could not reach Elo. Check your connection and try again.');
      setRecallState('error');
    }
  }, [checkinId]);

  useEffect(() => {
    if (bootStatus !== 'ready' || !recallRequired) return;
    if (recallState !== 'idle') return;
    void loadRecall();
  }, [bootStatus, recallRequired, recallState, loadRecall]);

  /* Prompt expired / was consumed: grab two fresh questions and return to the pre-step,
     keeping the typed draft or recorded take so nothing the learner wrote is lost. */
  const restartRecall = (message: string) => {
    idempotencyRef.current = null;
    setSubmitError(null);
    setRecall(null);
    setRecallAcked(false);
    setRecallNotice(message);
    setRecallState('idle');
  };

  /* Recorder hook — draft saving happens when a take is finalized */
  const handleTake = useCallback(
    (next: RecordedTake) => {
      setTakesUsed((count) => count + 1);
      setRecovery(null);
      setSubmitError(null);
      idempotencyRef.current = null;
      if (event) {
        void saveDraft(storageKey, {
          kind: 'audio',
          blob: next.blob,
          mime: next.mime,
          durationMs: next.durationMs,
          mode,
          event,
          savedAt: Date.now(),
        });
      }
    },
    [event, mode, storageKey],
  );

  const {
    status,
    elapsedMs,
    levels,
    take,
    canStop,
    start,
    stop,
    reset,
    resumeTake,
  } = useRecorder({ minMs, maxMs, onTake: handleTake });

  /* Load a saved draft once on mount / key change */
  useEffect(() => {
    let cancelled = false;
    void loadDraft(storageKey).then((draft) => {
      if (cancelled || !draft) return;
      if (draft.kind === 'audio') {
        setRecovery(draft);
      } else {
        setTypedMode(true);
        setTypedText(draft.text);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [storageKey]);

  /* Debounced typed draft save (localStorage mirror keeps it safe) */
  useEffect(() => {
    if (!typedMode) return undefined;
    const handle = window.setTimeout(() => {
      if (submittedRef.current) return;
      if (typedText.trim().length > 0) {
        void saveDraft(storageKey, {
          kind: 'typed',
          text: typedText,
          mode,
          event: event ?? 'tricky_bit',
          savedAt: Date.now(),
        });
      } else if (!take) {
        void deleteDraft(storageKey);
      }
    }, 400);
    return () => window.clearTimeout(handle);
  }, [typedMode, typedText, storageKey, mode, event, take]);

  /* iOS Safari toolbar can cover bottom actions: bring the take review + Send button into view. */
  useEffect(() => {
    if (status !== 'take' || !take) return undefined;
    const handle = window.setTimeout(() => {
      const node = takeBoxRef.current;
      if (!node) return;
      const reduced =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      node.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
    }, 140);
    return () => window.clearTimeout(handle);
  }, [status, take]);

  const handleResume = () => {
    if (!recovery) return;
    resumeTake(recovery.blob, recovery.mime, recovery.durationMs);
    setTakesUsed(1);
    setRecovery(null);
    setSubmitError(null);
    idempotencyRef.current = null;
  };

  const handleStartFresh = () => {
    setRecovery(null);
    setTakesUsed(0);
    setSubmitError(null);
    idempotencyRef.current = null;
    void deleteDraft(storageKey);
  };

  const handleReRecord = () => {
    if (takesUsed >= 2) return;
    reset();
    setSubmitError(null);
    idempotencyRef.current = null;
    void deleteDraft(storageKey);
  };

  const enterTyped = () => {
    setSubmitError(null);
    idempotencyRef.current = null;
    setTypedMode(true);
  };

  const exitTyped = () => {
    setSubmitError(null);
    setTypedMode(false);
  };

  const handleTypedChange = (text: string) => {
    setTypedText(text);
    setSubmitError(null);
    idempotencyRef.current = null;
  };

  const handleSubmitResponse = async (res: Response): Promise<boolean> => {
    if (!res.ok) {
      const { code, message } = await readApiError(res);
      if (
        recallRequired &&
        code === 'proof_state_invalid' &&
        /from memory|expired|start again|recall/i.test(message ?? '')
      ) {
        restartRecall('Those questions expired. Here are two fresh ones — start again.');
        return false;
      }
      setSubmitError(friendlySubmitError(code, message));
      return false;
    }
    let data: ProofSubmitResponse;
    try {
      data = (await res.json()) as ProofSubmitResponse;
    } catch {
      setSubmitError(NETWORK_ERROR);
      return false;
    }
    submittedRef.current = true;
    await deleteDraft(storageKey);
    /* Clear the take/player and typed draft state before navigating so a pending debounce
       cannot re-save the submitted draft and the audio element stops playback. */
    reset();
    setTypedText('');
    setTypedMode(false);
    setRecovery(null);
    idempotencyRef.current = null;
    if (data.outcome === 'awaiting_answer') {
      const answerPath = data.next?.answerPath;
      const target =
        typeof answerPath === 'string' && answerPath.startsWith('/app/')
          ? answerPath
          : PAGES.ollie(data.proof.id);
      router.push(target);
    } else {
      router.push(PAGES.receipt(data.receipt.proof.id));
    }
    return true;
  };

  const submitTake = async () => {
    if (preview || !checkinId || !take || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const form = new FormData();
      form.append('proofCheckinId', checkinId);
      form.append('durationMs', String(Math.round(take.durationMs)));
      const ext = extensionFromMime(take.mime);
      form.append('audio', new File([take.blob], `take${ext}`, { type: take.mime || 'audio/webm' }));
      if (recallRequired && recall?.promptId) form.append('recallPromptId', recall.promptId);
      if (!idempotencyRef.current) idempotencyRef.current = makeIdempotencyKey();
      const res = await fetch(API.proofs.submit, {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyRef.current },
        body: form,
      });
      const navigated = await handleSubmitResponse(res);
      if (!navigated) setSubmitting(false);
    } catch {
      setSubmitError(NETWORK_ERROR);
      setSubmitting(false);
    }
  };

  const submitTyped = async () => {
    if (preview || !checkinId || submitting) return;
    if (countWords(typedText) < TYPED_PROOF_MIN_WORDS) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const form = new FormData();
      form.append('proofCheckinId', checkinId);
      form.append('typedText', typedText.trim());
      if (recallRequired && recall?.promptId) form.append('recallPromptId', recall.promptId);
      if (!idempotencyRef.current) idempotencyRef.current = makeIdempotencyKey();
      const res = await fetch(API.proofs.submit, {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyRef.current },
        body: form,
      });
      const navigated = await handleSubmitResponse(res);
      if (!navigated) setSubmitting(false);
    } catch {
      setSubmitError(NETWORK_ERROR);
      setSubmitting(false);
    }
  };

  /* ---- Bootstrap loading / error (only when event prop was missing) ---- */
  if (bootStatus === 'loading' || bootStatus === 'error' || !event) {
    return (
      <main className={styles.recorderPage} data-mode={mode}>
        <div className={styles.column}>
          <header className={styles.topBar}>
            <BackButton href={PAGES.today} label="Back to Today" tone="cream" />
            <span className={styles.owlPeek}>
              <OlliePeek />
            </span>
          </header>
          <div className={styles.bootBox}>
            {bootStatus === 'loading' ? (
              <p className={styles.bootText} role="status" aria-live="polite">
                Loading today&apos;s practice…
              </p>
            ) : (
              <div className={styles.panelCard} role="alert">
                <p className={styles.panelTitle}>We couldn&apos;t load today&apos;s practice.</p>
                <p className={styles.panelText}>Check your connection and try again.</p>
                <div className={styles.panelActions}>
                  <Button
                    variant="primary"
                    size="lg"
                    full
                    onClick={() => void loadContext()}
                  >
                    Try again
                  </Button>
                  <ButtonLink href={PAGES.today} variant="underline" className={styles.panelLink}>
                    Back to Today
                  </ButtonLink>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    );
  }

  /* ---- Derived view state ---- */
  const eventLabel = EVENT_LABEL[event];
  const cues = CUES[event];
  const progress = maxMs > 0 ? Math.min(1, elapsedMs / maxMs) : 0;
  const showCueProgress = status === 'recording' || status === 'stopping' || status === 'take';
  const activeCue = showCueProgress ? Math.min(2, Math.floor(progress * 3)) : 0;
  const litTicks =
    elapsedMs <= 0
      ? 0
      : Math.min(tickCount, Math.max(1, Math.floor((elapsedMs / maxMs) * tickCount)));
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const remainingToMin = Math.max(1, Math.ceil((minMs - elapsedMs) / 1000));
  const totalSeconds = Math.floor(maxMs / 1000);
  const recording = status === 'recording';
  const stopping = status === 'stopping';
  const requesting = status === 'requesting';
  const showKeepGoing = recording && elapsedMs < minMs;
  const isPermissionDenied = status === 'permission-denied';
  const isUnavailable = status === 'unavailable';
  const isFailed = status === 'failed';

  let liveStatus = '';
  if (requesting) {
    liveStatus = 'Opening microphone.';
  } else if (recording) {
    liveStatus = showKeepGoing
      ? `Recording. ${elapsedSeconds} seconds. Keep going ${remainingToMin} more seconds.`
      : `Recording. ${elapsedSeconds} seconds of ${totalSeconds}.`;
  } else if (status === 'take') {
    liveStatus = `Recording stopped. ${formatClock(take?.durationMs ?? elapsedMs)} saved.`;
  } else if (isPermissionDenied) {
    liveStatus = 'Microphone blocked. You can type your proof instead.';
  } else if (isUnavailable) {
    liveStatus = 'No microphone available. You can type your proof instead.';
  } else if (isFailed) {
    liveStatus = 'That take did not record. Try again, or type your proof instead.';
  }

  const linksDisabled = submitting;

  return (
    <main
      className={styles.recorderPage}
      data-mode={mode}
      data-plan-minutes={plan?.minutesTarget}
    >
      <svg
        className={styles.scatter}
        viewBox="0 0 390 844"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <circle
          cx="195"
          cy="240"
          r="146"
          fill="none"
          stroke="#FFC64B"
          strokeWidth="2"
          strokeDasharray="5 9"
          opacity="0.4"
        />
        <circle
          cx="195"
          cy="240"
          r="184"
          fill="none"
          stroke="#FBF1DE"
          strokeWidth="1.6"
          strokeDasharray="3 11"
          opacity="0.25"
        />
        <path
          d="M38 148 L41 157 L50 160 L41 163 L38 172 L35 163 L26 160 L35 157 Z"
          fill="#FFC64B"
          stroke="#1B1A2F"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M348 332 L351 340 L359 343 L351 346 L348 354 L345 346 L337 343 L345 340 Z"
          fill="#FBF1DE"
          opacity="0.85"
        />
        <circle cx="34" cy="356" r="4" fill="#FFC64B" />
        <circle cx="356" cy="136" r="3.5" fill="#FBF1DE" opacity="0.7" />
        <g transform="translate(30, 774)">
          <circle cx="0" cy="-12" r="7" fill="#F6A723" stroke="#1B1A2F" strokeWidth="1.8" />
          <circle cx="11" cy="-4" r="7" fill="#F6A723" stroke="#1B1A2F" strokeWidth="1.8" />
          <circle cx="7" cy="10" r="7" fill="#F6A723" stroke="#1B1A2F" strokeWidth="1.8" />
          <circle cx="-7" cy="10" r="7" fill="#F6A723" stroke="#1B1A2F" strokeWidth="1.8" />
          <circle cx="-11" cy="-4" r="7" fill="#F6A723" stroke="#1B1A2F" strokeWidth="1.8" />
          <circle cx="0" cy="0" r="6" fill="#1E2A78" stroke="#1B1A2F" strokeWidth="1.8" />
        </g>
        <g transform="translate(362, 738) scale(0.75)">
          <circle cx="0" cy="-12" r="7" fill="#FFC64B" stroke="#1B1A2F" strokeWidth="2" />
          <circle cx="11" cy="-4" r="7" fill="#FFC64B" stroke="#1B1A2F" strokeWidth="2" />
          <circle cx="7" cy="10" r="7" fill="#FFC64B" stroke="#1B1A2F" strokeWidth="2" />
          <circle cx="-7" cy="10" r="7" fill="#FFC64B" stroke="#1B1A2F" strokeWidth="2" />
          <circle cx="-11" cy="-4" r="7" fill="#FFC64B" stroke="#1B1A2F" strokeWidth="2" />
          <circle cx="0" cy="0" r="6" fill="#1E7A52" stroke="#1B1A2F" strokeWidth="2" />
        </g>
      </svg>

      <div className={styles.column}>
        <header className={styles.topBar}>
          <BackButton href={PAGES.today} label="Back to Today" tone="cream" />
          <Ribbon className={styles.eventRibbon}>{eventLabel}</Ribbon>
          <span className={styles.owlPeek}>
            <OlliePeek />
          </span>
        </header>

        {skillName ? (
          <p className={styles.contextLine}>
            Practising <strong>{skillName}</strong>
          </p>
        ) : null}

        {recallRequired && !recallAcked ? (
          <RecallPreStep
            state={recallState === 'ready' && recall ? 'ready' : recallState === 'error' ? 'error' : 'loading'}
            recall={recall}
            error={recallError}
            notice={recallNotice}
            eventLabel={eventLabel}
            onRetry={() => {
              setRecallNotice(null);
              void loadRecall();
            }}
            onStart={() => {
              setRecallNotice(null);
              setRecallAcked(true);
            }}
          />
        ) : typedMode ? (
          <TypedFallback
            value={typedText}
            onChange={handleTypedChange}
            onSubmit={() => void submitTyped()}
            onBack={exitTyped}
            preview={preview}
            submitting={submitting}
            error={submitError}
          />
        ) : (
          <>
            <MicRing tickCount={tickCount} litTicks={litTicks} />

            <div className={styles.timer} aria-hidden="true">
              <span className={styles.timerNow}>{formatClock(elapsedMs)}</span>
              <span className={styles.timerTotal}>/ {formatClock(maxMs)}</span>
            </div>

            <p className={styles.srOnly} role="status" aria-live="polite">
              {liveStatus}
            </p>

            {isPermissionDenied ? (
              <div className={styles.panelCard} role="alert">
                <p className={styles.panelTitle}>The microphone is blocked.</p>
                <p className={styles.panelText}>You can type your proof instead.</p>
                <div className={styles.panelActions}>
                  <Button variant="primary" size="lg" full onClick={enterTyped}>
                    Type instead
                  </Button>
                  <Button variant="secondary" full onClick={start}>
                    Try microphone again
                  </Button>
                </div>
              </div>
            ) : isUnavailable ? (
              <div className={styles.panelCard} role="alert">
                <p className={styles.panelTitle}>
                  No microphone available here. Type your proof instead.
                </p>
                <div className={styles.panelActions}>
                  <Button variant="primary" size="lg" full onClick={enterTyped}>
                    Type instead
                  </Button>
                </div>
              </div>
            ) : isFailed ? (
              <div className={styles.panelCard} role="alert" data-testid="recorder-failed">
                <p className={styles.panelTitle}>That take didn&apos;t record.</p>
                <p className={styles.panelText}>
                  Your microphone didn&apos;t capture any audio. Try again, or type your proof instead.
                </p>
                <div className={styles.panelActions}>
                  <Button variant="primary" size="lg" full onClick={start}>
                    Try recording again
                  </Button>
                  <Button variant="secondary" full onClick={enterTyped}>
                    Type instead
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <div className={styles.cues} role="group" aria-label="What to say">
                  {cues.map((cue, index) => {
                    const done = index < activeCue;
                    const active = index === activeCue;
                    return (
                      <div
                        key={cue}
                        className={[
                          styles.cue,
                          done ? styles.cueDone : '',
                          active ? styles.cueActive : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        <span className={styles.cueMark} aria-hidden="true" />
                        <span>{cue}</span>
                      </div>
                    );
                  })}
                </div>

                <Waveform levels={levels} active={recording} className={styles.wave} />

                <div className={styles.controls}>
                  {recovery && status === 'idle' ? (
                    <div className={styles.recoveryCard}>
                      <p className={styles.recoveryTitle}>Pick up where you left off</p>
                      <p className={styles.recoveryText}>
                        Take of {formatClock(recovery.durationMs)} saved on this device.
                      </p>
                      <Button variant="primary" size="lg" full onClick={handleResume}>
                        Resume take
                      </Button>
                      <Button variant="underline" className={styles.panelLink} onClick={handleStartFresh}>
                        Start fresh
                      </Button>
                    </div>
                  ) : take && status === 'take' ? (
                    <div className={styles.takeBox} ref={takeBoxRef}>
                      <audio
                        className={styles.audioPlayer}
                        controls
                        playsInline
                        src={take.url}
                        preload="metadata"
                        aria-label="Your recorded take"
                      />

                      {preview ? (
                        <p className={styles.previewNote}>
                          Preview mode. Sending to Ollie turns on when sign-in is connected.
                        </p>
                      ) : (
                        <Button
                          variant="primary"
                          size="lg"
                          full
                          onClick={() => void submitTake()}
                          disabled={submitting || !checkinId}
                        >
                          {submitting ? 'Sending to Ollie…' : 'Send to Ollie'}
                        </Button>
                      )}

                      {submitError ? (
                        <p className={styles.errorStrip} role="alert">
                          {submitError}
                        </p>
                      ) : null}

                      <div className={styles.linkRow}>
                        <Button
                          variant="underline"
                          className={styles.linkOnField}
                          onClick={handleReRecord}
                          disabled={linksDisabled || takesUsed >= 2}
                          title={takesUsed >= 2 ? 'One re-record used' : undefined}
                        >
                          Start over
                        </Button>
                        <Button
                          variant="underline"
                          className={styles.linkOnField}
                          onClick={enterTyped}
                          disabled={linksDisabled}
                        >
                          Type instead
                        </Button>
                      </div>
                    </div>
                  ) : requesting ? (
                    <div className={styles.controlBox}>
                      <button
                        type="button"
                        className={styles.micButton}
                        disabled
                        aria-label="Opening microphone"
                      >
                        <MicIcon />
                      </button>
                      <p className={styles.controlLabel}>Opening microphone…</p>
                    </div>
                  ) : recording || stopping ? (
                    <div className={styles.controlBox}>
                      <button
                        type="button"
                        className={styles.stopButton}
                        onClick={stop}
                        disabled={!canStop || stopping}
                        aria-label="Stop recording"
                      >
                        <span className={styles.stopSquare} aria-hidden="true" />
                      </button>
                      {showKeepGoing ? (
                        <p className={styles.keepGoing}>Keep going… {remainingToMin}s</p>
                      ) : null}
                      <div className={styles.linkRow}>
                        <Button
                          variant="underline"
                          className={styles.linkOnField}
                          onClick={handleReRecord}
                        >
                          Start over
                        </Button>
                        <Button
                          variant="underline"
                          className={styles.linkOnField}
                          onClick={enterTyped}
                        >
                          Type instead
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className={styles.controlBox}>
                      <button
                        type="button"
                        className={styles.micButton}
                        onClick={start}
                        aria-label="Start recording"
                      >
                        <MicIcon />
                      </button>
                      <p className={styles.controlLabel} aria-hidden="true">
                        Start recording
                      </p>
                      <div className={styles.linkRow}>
                        <Button
                          variant="underline"
                          className={styles.linkOnField}
                          onClick={enterTyped}
                        >
                          Type instead
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}

function MicIcon() {
  return (
    <svg
      width="34"
      height="34"
      viewBox="0 0 32 32"
      fill="none"
      stroke="#1B1A2F"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="11.5" y="4" width="9" height="15" rx="4.5" fill="#FBF1DE" />
      <path d="M6.5 14.5 C6.5 21 25.5 21 25.5 14.5" />
      <path d="M16 21.5 V27" />
      <path d="M10.5 27 H21.5" />
    </svg>
  );
}

export default RecorderScreen;
