import React from 'react';
import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { Dock } from '@/components/Dock';
import { LaunchScreen } from '@/components/LaunchScreen';
import { ErrorState, Screen } from '@/components/ui';
import { useAuth } from '@/state/auth';

/**
 * The (tabs) group owns the app's index route (`/`). Before rendering the dock it
 * enforces the session flow: signed out -> sign-in, no Crew -> Crew gate,
 * onboarding incomplete -> onboarding.
 */
export default function TabsLayout() {
  const { phase, bootstrap, bootError, refreshBootstrap } = useAuth();

  if (phase === 'loading') return <LaunchScreen label="Opening Elo…" />;
  if (phase === 'signedOut') return <Redirect href="/sign-in" />;
  if (!bootstrap) {
    if (bootError) {
      return (
        <Screen scroll={false} contentStyle={{ justifyContent: 'center' }}>
          <ErrorState
            title="We couldn't load Elo"
            message={bootError}
            onRetry={() => {
              void refreshBootstrap();
            }}
          />
        </Screen>
      );
    }
    return <LaunchScreen label="Loading your shelf…" />;
  }
  if (!bootstrap.crew) return <Redirect href="/gate" />;
  if (bootstrap.needsOnboarding) return <Redirect href="/onboarding" />;

  return (
    <Tabs
      tabBar={(props) => <Dock {...props} />}
      screenOptions={{ headerShown: false, animation: 'shift' }}
      backBehavior="history"
    >
      <Tabs.Screen name="index" options={{ title: 'Today' }} />
      <Tabs.Screen name="crew" options={{ title: 'Crew' }} />
      <Tabs.Screen name="skills" options={{ title: 'Skills' }} />
      <Tabs.Screen name="you" options={{ title: 'You' }} />
    </Tabs>
  );
}
