import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Linking } from 'react-native';
import { deleteAccount, fetchBootstrap, loginMobile, signupMobile } from '@/api/endpoints';
import type {
  BootstrapResponse,
  MobileAuthResponse,
  MobileSessionTokens,
  SkillSummary,
} from '@/api/contracts';
import { ApiError, errorMessage, isApiError, onSessionExpired, revokeMobileSession } from '@/api/client';
import { clearStoredTokens, loadTokens, persistTokens } from '@/api/tokens';
import { consumeGoogleCallbackUrl, isGoogleAuthCallbackUrl } from '@/lib/googleAuth';
import { skillVisualFor } from '@/theme/skillTheme';

export type AuthPhase = 'loading' | 'signedOut' | 'signedIn';

export type AuthResult = MobileAuthResponse;

interface AuthContextValue {
  phase: AuthPhase;
  bootstrap: BootstrapResponse | null;
  bootLoading: boolean;
  bootError: string | null;
  /** Re-read bootstrap from the server (source of truth after mutations). */
  refreshBootstrap: () => Promise<BootstrapResponse | null>;
  setBootstrap: React.Dispatch<React.SetStateAction<BootstrapResponse | null>>;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (input: { email: string; password: string; displayName: string }) => Promise<AuthResult>;
  /** Store bearer tokens returned by the browser Google handoff and load the signed-in session. */
  signInWithGoogleTokens: (tokens: MobileSessionTokens) => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccountAndSignOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Fallback shelf when bootstrap omits `skills` but carries `today`. */
export function deriveSkills(bootstrap: BootstrapResponse | null): SkillSummary[] {
  if (!bootstrap) return [];
  if (bootstrap.skills && bootstrap.skills.length > 0) return bootstrap.skills;
  const today = bootstrap.today;
  if (!today) return [];
  const look = skillVisualFor(today.skillName ?? 'Skill');
  return [
    {
      id: today.skillId ?? 'selected-skill',
      name: today.skillName ?? 'Skill',
      declaredLevel: 'some',
      focusMilestone: today.focusMilestone,
      themeKey: today.skillThemeKey ?? look.themeKey,
      icon: today.skillIcon ?? look.icon,
      plan: today.plan,
      isSelected: true,
      scheduledToday: today.isScheduled,
      minutesThisWeek: today.minutesToday ?? 0,
      weeklyTargetMinutes: today.plan.minutesTarget * today.plan.daysOfWeek.filter(Boolean).length,
      daysThisWeek: 0,
      weekMinutes: [0, 0, 0, 0, 0, 0, today.minutesToday ?? 0],
      totalMinutes: today.minutesToday ?? 0,
      totalProofs: 0,
      lastProofScore: null,
      todayCheckinId: today.checkin?.id ?? null,
      todayHasProof: Boolean(today.proof),
      elo: null,
    },
  ];
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [phase, setPhase] = useState<AuthPhase>('loading');
  const [bootstrap, setBootstrap] = useState<BootstrapResponse | null>(null);
  const [bootLoading, setBootLoading] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const bootSeqRef = useRef(0);
  /* Last auth-callback deep link already consumed, so the cold-start URL and a warm `url`
     event for the same redirect are never processed twice. */
  const handledCallbackUrlRef = useRef<string | null>(null);
  const callbackPromiseRef = useRef<{ url: string; promise: Promise<boolean> } | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadBootstrap = useCallback(async (): Promise<BootstrapResponse | null> => {
    const seq = ++bootSeqRef.current;
    if (mountedRef.current) {
      setBootLoading(true);
      setBootError(null);
    }
    try {
      const next = await fetchBootstrap();
      if (!mountedRef.current || seq !== bootSeqRef.current) return next;
      setBootstrap(next);
      setBootError(null);
      return next;
    } catch (error) {
      if (seq !== bootSeqRef.current) return null;
      if (isApiError(error) && error.sessionExpired) {
        // The session listener clears state and moves to signedOut.
        return null;
      }
      if (mountedRef.current) {
        setBootError(errorMessage(error));
      }
      return null;
    } finally {
      if (mountedRef.current && seq === bootSeqRef.current) setBootLoading(false);
    }
  }, []);

  /* One shared consumer for cold-start (`getInitialURL`) and warm (`url` event) callbacks:
     the same URL shares one promise and is never processed twice. */
  const handleGoogleCallbackUrl = useCallback(
    (url: string): Promise<boolean> => {
      handledCallbackUrlRef.current = url;
      if (callbackPromiseRef.current?.url === url) return callbackPromiseRef.current.promise;
      const promise = (async () => {
        const googleTokens = await consumeGoogleCallbackUrl(url);
        if (!googleTokens) return false;
        await persistTokens(googleTokens);
        if (!mountedRef.current) return false;
        setPhase('signedIn');
        await loadBootstrap();
        return true;
      })();
      callbackPromiseRef.current = { url, promise };
      return promise;
    },
    [loadBootstrap],
  );

  // Initial session restore from SecureStore, or from a cold-start Google auth-callback deep
  // link (`elo://auth-callback?...`) when Android/iOS launches the app from the browser handoff.
  useEffect(() => {
    let active = true;
    (async () => {
      let initialUrl: string | null = null;
      try {
        initialUrl = (await Linking.getInitialURL()) ?? null;
      } catch {
        initialUrl = null;
      }
      if (initialUrl && isGoogleAuthCallbackUrl(initialUrl)) {
        const handled = await handleGoogleCallbackUrl(initialUrl);
        if (handled) return;
        if (!active) return;
      }
      const tokens = await loadTokens();
      if (!active) return;
      if (!tokens) {
        setPhase('signedOut');
        return;
      }
      setPhase('signedIn');
      await loadBootstrap();
    })();
    return () => {
      active = false;
    };
  }, [handleGoogleCallbackUrl, loadBootstrap]);

  // Warm-start Google auth-callback deep links (app already running while the browser finishes).
  useEffect(() => {
    const sub = Linking.addEventListener('url', (event) => {
      const url = event.url;
      if (!url || !isGoogleAuthCallbackUrl(url) || handledCallbackUrlRef.current === url) return;
      void handleGoogleCallbackUrl(url);
    });
    return () => sub.remove();
  }, [handleGoogleCallbackUrl]);

  // Session expiry from the API client (refresh failure / 401).
  useEffect(() => {
    return onSessionExpired(() => {
      if (!mountedRef.current) return;
      void clearStoredTokens();
      setBootstrap(null);
      setBootError(null);
      setBootLoading(false);
      setPhase('signedOut');
    });
  }, []);

  const applyAuthResult = useCallback(
    async (result: AuthResult): Promise<AuthResult> => {
      if (result.status !== 'signed_in') return result;
      await persistTokens(result);
      setPhase('signedIn');
      await loadBootstrap();
      return result;
    },
    [loadBootstrap],
  );

  const signIn = useCallback(
    async (email: string, password: string) => {
      const result = await loginMobile(email, password);
      return applyAuthResult(result);
    },
    [applyAuthResult],
  );

  const signUp = useCallback(
    async (input: { email: string; password: string; displayName: string }) => {
      const result = await signupMobile(input);
      return applyAuthResult(result);
    },
    [applyAuthResult],
  );

  /* Browser Google handoff: tokens were minted by the web page via /api/auth/mobile/exchange.
     Persist them exactly like an email login, then load bootstrap and let TabsLayout route. */
  const signInWithGoogleTokens = useCallback(
    async (tokens: MobileSessionTokens) => {
      await persistTokens(tokens);
      if (!mountedRef.current) return;
      setPhase('signedIn');
      await loadBootstrap();
    },
    [loadBootstrap],
  );

  const clearLocalSession = useCallback(async () => {
    await clearStoredTokens();
    bootSeqRef.current += 1;
    if (mountedRef.current) {
      setBootstrap(null);
      setBootError(null);
      setBootLoading(false);
      setPhase('signedOut');
    }
  }, []);

  const signOut = useCallback(async () => {
    await revokeMobileSession();
    await clearLocalSession();
  }, [clearLocalSession]);

  const deleteAccountAndSignOut = useCallback(async () => {
    await deleteAccount();
    await revokeMobileSession();
    await clearLocalSession();
  }, [clearLocalSession]);

  const refreshBootstrap = useCallback(async () => {
    return loadBootstrap();
  }, [loadBootstrap]);

  const value = useMemo<AuthContextValue>(
    () => ({
      phase,
      bootstrap,
      bootLoading,
      bootError,
      refreshBootstrap,
      setBootstrap,
      signIn,
      signUp,
      signInWithGoogleTokens,
      signOut,
      deleteAccountAndSignOut,
    }),
    [
      phase,
      bootstrap,
      bootLoading,
      bootError,
      refreshBootstrap,
      signIn,
      signUp,
      signInWithGoogleTokens,
      signOut,
      deleteAccountAndSignOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export { ApiError };
