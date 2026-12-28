import React, { useEffect, useState } from 'react';
import { Redirect, router } from 'expo-router';
import { LaunchScreen } from '@/components/LaunchScreen';
import { Btn, Card, Screen, Txt } from '@/components/ui';
import { useAuth } from '@/state/auth';

/**
 * Landing route for the browser Google handoff callback (`elo://auth-callback?...` /
 * `exp://.../--/auth-callback?...`). AuthProvider consumes the deep link (cold start via
 * Linking.getInitialURL or warm start via the `url` event), stores the tokens and moves to
 * signedIn; this route shows progress while that finishes and a clear retry state when the
 * link is stale or mismatched.
 */
export default function AuthCallbackScreen() {
  const { phase } = useAuth();
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (phase === 'signedIn') return undefined;
    const timer = setTimeout(() => setTimedOut(true), 4000);
    return () => clearTimeout(timer);
  }, [phase]);

  if (phase === 'signedIn') return <Redirect href="/" />;
  if (!timedOut) return <LaunchScreen label="Finishing sign-in…" />;

  return (
    <Screen bottomPad={32}>
      <Card tone="cream" style={{ marginTop: 48 }}>
        <Txt variant="title">Sign-in didn&apos;t finish</Txt>
        <Txt variant="body" style={{ marginTop: 8 }}>
          The Google sign-in link expired or didn&apos;t match. Go back and try again.
        </Txt>
        <Btn
          label="Back to sign in"
          onPress={() => router.replace('/sign-in')}
          style={{ marginTop: 18 }}
        />
      </Card>
    </Screen>
  );
}
