import React, { useEffect, useState } from 'react';
import { Redirect } from 'expo-router';
import { LaunchScreen } from '@/components/LaunchScreen';
import { useAuth } from '@/state/auth';

/**
 * Landing route for the browser Google handoff callback (`elo://auth-callback?…` /
 * `exp://…/--/auth-callback?…`). The sign-in/sign-up screen that opened the auth session
 * verifies the `state` nonce, stores the returned tokens and routes onward; this route only
 * keeps Expo Router from showing an unmatched screen while that finishes. If someone opens it
 * without a handoff in progress, it falls back to sign-in after a short wait.
 */
export default function AuthCallbackScreen() {
  const { phase } = useAuth();
  const [waited, setWaited] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), 3000);
    return () => clearTimeout(timer);
  }, []);

  if (phase === 'signedIn') return <Redirect href="/" />;
  if (waited) return <Redirect href="/sign-in" />;
  return <LaunchScreen label="Finishing sign-in…" />;
}
