'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  API,
  type OllieActionSummary,
  type OllieChatMessage,
  type OllieChatRequest,
  type OllieChatResponse,
  type OllieSurface,
  type OnboardingProposal,
} from '@/lib/contracts';
import { mergeProposal, normalizeProposal } from './onboardingFallback';

export const OLLIE_CHAT_ERROR_LINE = "I couldn't answer just now. Try again in a moment.";

/** A thread turn: the chat message plus optional reply audio (assistant turns). */
export interface ThreadMessage extends OllieChatMessage {
  audioUrl?: string | null;
}

export interface OllieFallbackInput {
  text: string;
  history: OllieChatMessage[];
  proposal: OnboardingProposal | null;
}

export interface OllieFallbackResult {
  reply: string;
  suggestions?: string[];
  proposal?: OnboardingProposal;
}

export interface UseOllieThreadOptions {
  surface: OllieSurface;
  /** Current onboarding proposal (sent on every onboarding turn). */
  proposal?: OnboardingProposal | null;
  /** Selected shelf skill for coach/progress surfaces. */
  skillId?: string;
  /** When true no network calls are made — the local fallback answers every turn. */
  preview?: boolean;
  /** Called whenever the proposal changes (server proposal or local fallback). */
  onProposal?: (proposal: OnboardingProposal) => void;
  /** Called with applied actions (coach/progress) so the host can router.refresh(). */
  onActions?: (actions: OllieActionSummary[]) => void;
  /** Called with the reply audio URL so the host can auto-play (respecting mute). */
  onAudio?: (url: string) => void;
  /** Local fallback used on preview or when the chat API fails; omit for the warm error line. */
  onFallback?: (input: OllieFallbackInput) => OllieFallbackResult | null;
}

export interface OllieThreadApi {
  /** Real conversation turns only (the client-side greeting is rendered separately). */
  messages: ThreadMessage[];
  suggestions: string[];
  sending: boolean;
  sendMessage: (text: string) => Promise<void>;
  setSuggestions: (next: string[]) => void;
  /** Replace the thread (used when switching surfaces or restoring a draft). */
  resetThread: (initial?: { messages?: ThreadMessage[]; suggestions?: string[] }) => void;
}

const MAX_API_MESSAGES = 20;
const MAX_API_CONTENT = 1200;

/** Collapse to what POST /api/ollie/chat accepts: last 20 non-empty turns, ≤1200 chars each. */
function toApiMessages(messages: ThreadMessage[]): OllieChatMessage[] {
  return messages
    .map(({ role, content }) => ({ role, content: content.trim().slice(0, MAX_API_CONTENT) }))
    .filter((message) => message.content.length > 0)
    .slice(-MAX_API_MESSAGES);
}

function isChatResponsePayload(value: unknown): value is OllieChatResponse {
  if (!value || typeof value !== 'object') return false;
  const data = value as Record<string, unknown>;
  return typeof data.reply === 'string' && data.reply.trim() !== '';
}

function cleanSuggestions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const text = item.trim();
    if (!text) continue;
    if (out.some((s) => s.toLowerCase() === text.toLowerCase())) continue;
    out.push(text.slice(0, 80));
    if (out.length >= 4) break;
  }
  return out;
}

function readOllieErrorMessage(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const error = (body as { error?: unknown }).error;
  if (!error || typeof error !== 'object') return null;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' && message.trim() !== '' ? message.trim() : null;
}

/**
 * Shared chat thread logic for Ollie (onboarding inline chat + global sheet):
 * appends the user turn, POSTs `/api/ollie/chat`, appends the reply, updates
 * suggestions/proposal, plays reply audio and refreshes on actions. Failures
 * either run the local fallback (onboarding) or append a warm error line while
 * keeping the thread and composer usable.
 */
export function useOllieThread(options: UseOllieThreadOptions): OllieThreadApi {
  const { surface, preview = false } = options;

  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [suggestions, setSuggestionsState] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  const messagesRef = useRef<ThreadMessage[]>([]);
  const sendingRef = useRef(false);
  const mountedRef = useRef(true);
  const proposalRef = useRef<OnboardingProposal | null>(options.proposal ?? null);
  const skillIdRef = useRef<string | undefined>(options.skillId);
  const surfaceRef = useRef<OllieSurface>(surface);
  const previewRef = useRef(preview);
  const onProposalRef = useRef(options.onProposal);
  const onActionsRef = useRef(options.onActions);
  const onAudioRef = useRef(options.onAudio);
  const onFallbackRef = useRef(options.onFallback);

  proposalRef.current = options.proposal ?? proposalRef.current;
  skillIdRef.current = options.skillId;
  surfaceRef.current = surface;
  previewRef.current = preview;
  onProposalRef.current = options.onProposal;
  onActionsRef.current = options.onActions;
  onAudioRef.current = options.onAudio;
  onFallbackRef.current = options.onFallback;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const setSuggestions = useCallback((next: string[]) => {
    setSuggestionsState(cleanSuggestions(next));
  }, []);

  const resetThread = useCallback((initial?: { messages?: ThreadMessage[]; suggestions?: string[] }) => {
    const nextMessages = initial?.messages ? [...initial.messages] : [];
    messagesRef.current = nextMessages;
    setMessages(nextMessages);
    setSuggestionsState(cleanSuggestions(initial?.suggestions ?? []));
    setSending(false);
    sendingRef.current = false;
  }, []);

  const applyProposal = useCallback((next: OnboardingProposal) => {
    proposalRef.current = next;
    onProposalRef.current?.(next);
  }, []);

  const runFallback = useCallback(
    (text: string, history: ThreadMessage[], note?: string | null): boolean => {
      const fallback = onFallbackRef.current;
      if (!fallback) return false;
      let result: OllieFallbackResult | null = null;
      try {
        result = fallback({ text, history, proposal: proposalRef.current });
      } catch {
        result = null;
      }
      if (!result) return false;
      if (surfaceRef.current === 'onboarding' && result.proposal) {
        const merged = mergeProposal(proposalRef.current, result.proposal);
        applyProposal(merged);
      }
      const nextMessages: ThreadMessage[] = [
        ...history,
        { role: 'assistant', content: result.reply || OLLIE_CHAT_ERROR_LINE, audioUrl: null },
        ...(note ? [{ role: 'assistant' as const, content: note, audioUrl: null }] : []),
      ];
      messagesRef.current = nextMessages;
      if (mountedRef.current) {
        setMessages(nextMessages);
        setSuggestionsState(cleanSuggestions(result.suggestions ?? []));
      }
      return true;
    },
    [applyProposal],
  );

  const sendMessage = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || sendingRef.current) return;
      const userTurn: ThreadMessage = { role: 'user', content: text };
      const history = [...messagesRef.current, userTurn];
      messagesRef.current = history;
      sendingRef.current = true;
      setMessages(history);
      setSuggestionsState([]);
      setSending(true);

      const finish = () => {
        sendingRef.current = false;
        if (mountedRef.current) setSending(false);
      };

      if (previewRef.current) {
        if (!runFallback(text, history)) {
          const next: ThreadMessage[] = [
            ...history,
            { role: 'assistant', content: OLLIE_CHAT_ERROR_LINE, audioUrl: null },
          ];
          messagesRef.current = next;
          if (mountedRef.current) setMessages(next);
        }
        finish();
        return;
      }

      try {
        const payload: OllieChatRequest = {
          surface: surfaceRef.current,
          messages: toApiMessages(history),
        };
        if (surfaceRef.current === 'onboarding' && proposalRef.current) {
          payload.proposal = proposalRef.current;
        }
        if (skillIdRef.current) payload.skillId = skillIdRef.current;

        const res = await fetch(API.ollie.chat, {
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

        if (!res.ok || !isChatResponsePayload(body)) {
          if (!mountedRef.current) return;
          const serverMessage = !res.ok ? readOllieErrorMessage(body) : null;
          if (!runFallback(text, history, serverMessage)) {
            const next: ThreadMessage[] = [
              ...history,
              { role: 'assistant', content: serverMessage ?? OLLIE_CHAT_ERROR_LINE, audioUrl: null },
            ];
            messagesRef.current = next;
            setMessages(next);
          }
          finish();
          return;
        }

        const data = body;
        const audioUrl = typeof data.audioUrl === 'string' && data.audioUrl ? data.audioUrl : null;
        const assistant: ThreadMessage = { role: 'assistant', content: data.reply.trim(), audioUrl };
        const nextMessages: ThreadMessage[] = [...history, assistant];
        messagesRef.current = nextMessages;

        if (surfaceRef.current === 'onboarding') {
          const incoming = normalizeProposal(data.proposal);
          if (incoming) {
            const merged = mergeProposal(proposalRef.current, incoming);
            applyProposal(merged);
          }
        }

        if (!mountedRef.current) return;
        setMessages(nextMessages);
        setSuggestionsState(cleanSuggestions(data.suggestions));

        if (audioUrl) {
          onAudioRef.current?.(audioUrl);
        }
        if (Array.isArray(data.actions) && data.actions.length > 0) {
          onActionsRef.current?.(data.actions);
        }
        finish();
      } catch {
        if (!mountedRef.current) return;
        if (!runFallback(text, history)) {
          const next: ThreadMessage[] = [
            ...history,
            { role: 'assistant', content: OLLIE_CHAT_ERROR_LINE, audioUrl: null },
          ];
          messagesRef.current = next;
          setMessages(next);
        }
        finish();
      }
    },
    [applyProposal, runFallback],
  );

  return { messages, suggestions, sending, sendMessage, setSuggestions, resetThread };
}

/** Parse a stored onboarding draft safely (guarded JSON parse). */
export function parseStoredOnboardingDraft(
  raw: string | null,
): { messages: ThreadMessage[]; proposal: OnboardingProposal | null } | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as unknown;
    if (!data || typeof data !== 'object') return null;
    const record = data as Record<string, unknown>;
    const messages: ThreadMessage[] = [];
    if (Array.isArray(record.messages)) {
      for (const entry of record.messages) {
        if (!entry || typeof entry !== 'object') continue;
        const item = entry as Record<string, unknown>;
        if ((item.role === 'user' || item.role === 'assistant') && typeof item.content === 'string' && item.content.trim()) {
          const audioUrl = typeof item.audioUrl === 'string' && item.audioUrl ? item.audioUrl : null;
          messages.push({ role: item.role, content: item.content.slice(0, 2000), audioUrl });
        }
        if (messages.length >= 60) break;
      }
    }
    const proposal = normalizeProposal(record.proposal);
    if (messages.length === 0 && !proposal) return null;
    return { messages, proposal };
  } catch {
    return null;
  }
}
