import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { ollieChat, transcribeVoice, type RecordedAudio } from '@/api/endpoints';
import { errorMessage, isApiError } from '@/api/client';
import type { OllieActionSummary, OllieChatMessage, OllieSurface } from '@/api/contracts';
import {
  OLLIE_ERROR_LINE,
  OLLIE_GREETINGS,
  OLLIE_SUGGESTIONS,
  ollieErrorReply,
} from '@/lib/ollie';
import { useAuth } from '@/state/auth';
import { invalidateCrewOverview } from '@/state/crewOverview';
import { useOllieVoice } from '@/state/ollieVoice';

export type ChatSurface = Extract<OllieSurface, 'coach' | 'progress'>;

/** A server action Ollie applied from chat (plan updated, skill added, focus set…). */
export interface OllieChatActionState {
  type: string;
  /** Short present-tense label while working, e.g. "Updating plan". */
  label: string;
  /** Server detail line, e.g. "Updated Guitar's plan." */
  detail: string;
  state: 'working' | 'done';
  error?: boolean;
}

export interface OllieChatItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** Bulbul MP3 for assistant turns (null when TTS was unavailable). */
  audioUrl?: string | null;
  /** Optional action chip rendered under an assistant reply. */
  action?: OllieChatActionState;
}

interface SurfaceThread {
  messages: OllieChatItem[];
  suggestions: string[];
}

export interface OpenOllieOptions {
  surface?: ChatSurface;
  skillId?: string;
  skillName?: string;
  /** Short context banner shown at the top of the sheet, e.g. "About Guitar". */
  intro?: string;
}

export interface OllieSession {
  surface: ChatSurface;
  skillId?: string;
  skillName?: string;
  intro?: string;
  greeting: string;
}

export interface OllieChatContextValue {
  open: boolean;
  session: OllieSession;
  /** The active surface's conversation (assistant + user turns). */
  messages: OllieChatItem[];
  /** Suggestions to show for the active surface. */
  suggestions: string[];
  sending: boolean;
  transcribing: boolean;
  voiceError: string | null;
  openOllie: (opts?: OpenOllieOptions) => void;
  closeOllie: () => void;
  sendMessage: (text: string) => void;
  /** Transcribe a short Saaras voice clip, then send the transcript to Ollie. */
  sendRecordedAudio: (audio: RecordedAudio) => void;
  clearVoiceError: () => void;
}

const EMPTY_THREADS: Record<ChatSurface, SurfaceThread> = {
  coach: { messages: [], suggestions: [] },
  progress: { messages: [], suggestions: [] },
};

const DEFAULT_SESSION: OllieSession = {
  surface: 'coach',
  greeting: OLLIE_GREETINGS.coach,
};

const OllieChatContext = createContext<OllieChatContextValue>({
  open: false,
  session: DEFAULT_SESSION,
  messages: [],
  suggestions: OLLIE_SUGGESTIONS.coach,
  sending: false,
  transcribing: false,
  voiceError: null,
  openOllie: () => undefined,
  closeOllie: () => undefined,
  sendMessage: () => undefined,
  sendRecordedAudio: () => undefined,
  clearVoiceError: () => undefined,
});

let idCounter = 0;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now()}-${idCounter}`;
}

const ACTION_COPY: Record<string, { working: string; done: string }> = {
  add_skill: { working: 'Adding skill', done: 'Skill added' },
  update_plan: { working: 'Updating plan', done: 'Plan updated' },
  select_skill: { working: 'Switching skill', done: 'Skill switched' },
  set_focus: { working: 'Updating focus', done: 'Focus updated' },
  log_practice: { working: 'Logging practice', done: 'Practice logged' },
  error: { working: "Couldn't apply", done: "Couldn't apply" },
};

function describeAction(action: OllieActionSummary): OllieChatActionState {
  const detail = typeof action.detail === 'string' && action.detail.trim() ? action.detail.trim() : '';
  const alreadyLogged = action.type === 'log_practice' && /^Already logged\b/i.test(detail);
  const copy = alreadyLogged
    ? { working: 'Already logged', done: 'Already logged' }
    : ACTION_COPY[action.type] ?? { working: 'Applying', done: 'Applied' };
  const failed = action.type === 'error';
  return {
    type: action.type,
    label: failed || alreadyLogged ? copy.done : copy.working,
    detail: detail || copy.done,
    state: failed || alreadyLogged ? 'done' : 'working',
    ...(failed ? { error: true } : {}),
  };
}

/* Wait a beat so the working → done transition is visible (instead of an instant chip). */
const ACTION_SETTLE_MS = 680;

function surfaceGreeting(surface: ChatSurface, opts: OpenOllieOptions): string {
  if (opts.skillName && surface === 'progress') {
    return `Ask me about ${opts.skillName}. Tap the mic, or type.`;
  }
  return OLLIE_GREETINGS[surface];
}

function surfaceSuggestions(surface: ChatSurface, opts: OpenOllieOptions): string[] {
  if (surface === 'progress' && opts.skillName) {
    return [`How is my ${opts.skillName} going?`, 'What should I focus on?', 'How did my week go?'];
  }
  return [...OLLIE_SUGGESTIONS[surface]];
}

/**
 * Global Ollie conversation state (coach + progress). The thread lives in app state, survives
 * opening/closing the sheet (per surface), auto-plays Bulbul reply audio and refreshes bootstrap
 * when Ollie applied an action (added a skill, changed a plan, switched focus…).
 */
export function OllieChatProvider({ children }: { children: React.ReactNode }) {
  const { refreshBootstrap } = useAuth();
  const voice = useOllieVoice();
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState<OllieSession>(DEFAULT_SESSION);
  const [threads, setThreads] = useState<Record<ChatSurface, SurfaceThread>>(EMPTY_THREADS);
  const [sending, setSending] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const openRef = useRef(false);
  const sessionRef = useRef<OllieSession>(DEFAULT_SESSION);
  const threadsRef = useRef(threads);
  const sendingRef = useRef(false);
  const transcribingRef = useRef(false);

  const patchThread = useCallback((surface: ChatSurface, updater: (prev: SurfaceThread) => SurfaceThread) => {
    setThreads((prev) => {
      const next = { ...prev, [surface]: updater(prev[surface]) };
      threadsRef.current = next;
      return next;
    });
  }, []);

  const openOllie = useCallback((opts?: OpenOllieOptions) => {
    const surface: ChatSurface = opts?.surface === 'progress' ? 'progress' : 'coach';
    const nextSession: OllieSession = {
      surface,
      skillId: opts?.skillId,
      skillName: opts?.skillName,
      intro: opts?.intro,
      greeting: surfaceGreeting(surface, opts ?? {}),
    };
    setSession(nextSession);
    sessionRef.current = nextSession;
    setVoiceError(null);
    setThreads((prev) => {
      const existing = prev[surface];
      const next = {
        ...prev,
        [surface]: {
          messages: existing.messages,
          suggestions: existing.messages.length === 0 ? surfaceSuggestions(surface, opts ?? {}) : existing.suggestions,
        },
      };
      threadsRef.current = next;
      return next;
    });
    openRef.current = true;
    setOpen(true);
  }, []);

  const closeOllie = useCallback(() => {
    voice.stop();
    openRef.current = false;
    setOpen(false);
    setVoiceError(null);
  }, [voice]);

  const clearVoiceError = useCallback(() => setVoiceError(null), []);

  const sendMessage = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || sendingRef.current || transcribingRef.current) return;
      const active = sessionRef.current;
      const surface = active.surface;
      const existing = threadsRef.current[surface].messages;
      const userItem: OllieChatItem = { id: nextId('u'), role: 'user', content: text };
      const withUser = [...existing, userItem];
      patchThread(surface, () => ({ messages: withUser, suggestions: [] }));
      sendingRef.current = true;
      setSending(true);
      setVoiceError(null);

      const apiMessages: OllieChatMessage[] = withUser
        .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 1200) }))
        .filter((m) => m.content.length > 0)
        .slice(-20);

      try {
        const res = await ollieChat({
          surface,
          messages: apiMessages,
          ...(active.skillId ? { skillId: active.skillId } : {}),
        });
        const reply = (res.reply ?? '').trim() || OLLIE_ERROR_LINE;
        const audioUrl = typeof res.audioUrl === 'string' && res.audioUrl ? res.audioUrl : null;
        const appliedActions = Array.isArray(res.actions) ? res.actions : [];
        const action = appliedActions.length > 0 ? describeAction(appliedActions[0]) : undefined;
        const assistant: OllieChatItem = {
          id: nextId('a'),
          role: 'assistant',
          content: reply,
          audioUrl,
          ...(action ? { action } : {}),
        };
        patchThread(surface, (prev) => ({
          messages: [...prev.messages, assistant],
          suggestions: Array.isArray(res.suggestions) ? res.suggestions.slice(0, 4) : [],
        }));
        if (audioUrl) {
          // Only speak if this surface is still the one on screen.
          if (sessionRef.current.surface === surface && openRef.current) voice.play(audioUrl);
        }
        if (action && !action.error) {
          // Let the chip visibly work, then softly refresh bootstrap and pop it to Done.
          const actionId = assistant.id;
          setTimeout(() => {
            void (async () => {
              try {
                invalidateCrewOverview();
                await refreshBootstrap();
              } catch {
                // The chip still resolves; Today/Skills retry on focus.
              }
              patchThread(surface, (prev) => ({
                ...prev,
                messages: prev.messages.map((m) =>
                  m.id === actionId && m.action
                    ? { ...m, action: { ...m.action, state: 'done' as const } }
                    : m,
                ),
              }));
            })();
          }, ACTION_SETTLE_MS);
        }
      } catch (err) {
        const message = ollieErrorReply(isApiError(err) ? err.message : errorMessage(err));
        const assistant: OllieChatItem = { id: nextId('a'), role: 'assistant', content: message, audioUrl: null };
        patchThread(surface, (prev) => ({
          messages: [...prev.messages, assistant],
          suggestions: prev.messages.length === 0 ? OLLIE_SUGGESTIONS[surface] : prev.suggestions,
        }));
      } finally {
        sendingRef.current = false;
        setSending(false);
      }
    },
    [patchThread, refreshBootstrap, voice],
  );

  const sendRecordedAudio = useCallback(
    async (audio: RecordedAudio) => {
      if (transcribingRef.current || sendingRef.current) return;
      transcribingRef.current = true;
      setTranscribing(true);
      setVoiceError(null);
      try {
        const res = await transcribeVoice(audio);
        const text = (res.text ?? '').trim();
        transcribingRef.current = false;
        setTranscribing(false);
        if (!text) {
          setVoiceError("Didn't catch that. Try again or type.");
          return;
        }
        void sendMessage(text);
      } catch (err) {
        transcribingRef.current = false;
        setTranscribing(false);
        setVoiceError(ollieErrorReply(isApiError(err) ? err.message : errorMessage(err)));
      }
    },
    [sendMessage],
  );

  const activeThread = threads[session.surface];
  const value = useMemo<OllieChatContextValue>(
    () => ({
      open,
      session,
      messages: activeThread.messages,
      suggestions: activeThread.messages.length === 0 ? activeThread.suggestions.length ? activeThread.suggestions : [] : activeThread.suggestions,
      sending,
      transcribing,
      voiceError,
      openOllie,
      closeOllie,
      sendMessage: (text: string) => void sendMessage(text),
      sendRecordedAudio: (audio: RecordedAudio) => void sendRecordedAudio(audio),
      clearVoiceError,
    }),
    [open, session, activeThread, sending, transcribing, voiceError, openOllie, closeOllie, sendMessage, sendRecordedAudio, clearVoiceError],
  );

  return <OllieChatContext.Provider value={value}>{children}</OllieChatContext.Provider>;
}

export function useOllieChat(): OllieChatContextValue {
  return useContext(OllieChatContext);
}
