'use client';

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { OllieChatSheet, OLLIE_INITIAL_SUGGESTIONS, type OllieChatSurface } from './OllieChatSheet';
import { useOllieAudio } from './useOllieAudio';
import { useOllieThread } from './useOllieThread';

export interface OpenChatOptions {
  surface?: OllieChatSurface;
  skillId?: string;
  intro?: string;
  languageCode?: string;
}

export interface OllieChatContextValue {
  openChat: (opts?: OpenChatOptions) => void;
  closeChat: () => void;
  isOpen: boolean;
}

const noop = () => undefined;

/** Safe no-op default so useOllieChat never crashes outside the provider. */
const OllieChatContext = createContext<OllieChatContextValue>({
  openChat: noop,
  closeChat: noop,
  isOpen: false,
});

export function useOllieChat(): OllieChatContextValue {
  return useContext(OllieChatContext);
}

interface ChatSession {
  surface: OllieChatSurface;
  skillId?: string;
  intro?: string;
  languageCode?: string;
}

/**
 * Mounts one global Ollie chat conversation + sheet around the app shell.
 * Thread state persists across open/close within the same surface and resets
 * when switching between coach and progress.
 */
export function OllieChatProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const audio = useOllieAudio();
  const [isOpen, setIsOpen] = useState(false);
  const [session, setSession] = useState<ChatSession>({ surface: 'coach' });
  const lastSurfaceRef = useRef<OllieChatSurface | null>(null);

  const surface = session.surface;

  const thread = useOllieThread({
    surface,
    skillId: session.skillId,
    onAudio: (url) => audio.play(url),
    onActions: () => router.refresh(),
  });

  const { resetThread } = thread;

  const openChat = useCallback(
    (opts?: OpenChatOptions) => {
      const nextSurface: OllieChatSurface = opts?.surface === 'progress' ? 'progress' : 'coach';
      if (lastSurfaceRef.current !== nextSurface) {
        lastSurfaceRef.current = nextSurface;
        resetThread({ suggestions: OLLIE_INITIAL_SUGGESTIONS[nextSurface] });
      }
      setSession({
        surface: nextSurface,
        skillId: opts?.skillId,
        intro: opts?.intro,
        languageCode: opts?.languageCode,
      });
      setIsOpen(true);
    },
    [resetThread],
  );

  const closeChat = useCallback(() => {
    setIsOpen(false);
  }, []);

  const value = useMemo<OllieChatContextValue>(
    () => ({ openChat, closeChat, isOpen }),
    [openChat, closeChat, isOpen],
  );

  return (
    <OllieChatContext.Provider value={value}>
      {children}
      <OllieChatSheet
        open={isOpen}
        surface={surface}
        intro={session.intro}
        languageCode={session.languageCode}
        thread={thread}
        audio={audio}
        onClose={closeChat}
      />
    </OllieChatContext.Provider>
  );
}
