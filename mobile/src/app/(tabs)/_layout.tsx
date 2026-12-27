import React from 'react';
import { Easing } from 'react-native';
import { Redirect } from 'expo-router';
import { Tabs, type BottomTabNavigationOptions } from 'expo-router/js-tabs';
import { Dock } from '@/components/Dock';
import { LaunchScreen } from '@/components/LaunchScreen';
import { useReducedMotion } from '@/components/painted/Motion';
import { ErrorState, Screen } from '@/components/ui';
import { useAuth } from '@/state/auth';

/**
 * Tab scene transition: crossfade + lift (NO horizontal slide). The outgoing scene fades and
 * dips slightly while the incoming scene rises 8px into place; the Dock's active pill springs
 * between tabs in parallel. Short and calm so it stays instant and never feels sluggish.
 */
const TAB_FADE_SPEC: NonNullable<BottomTabNavigationOptions['transitionSpec']> = {
  animation: 'timing',
  config: { duration: 300, easing: Easing.out(Easing.cubic) },
};

const tabCrossfadeInterpolator: NonNullable<BottomTabNavigationOptions['sceneStyleInterpolator']> = ({
  current,
}) => ({
  sceneStyle: {
    opacity: current.progress.interpolate({
      inputRange: [-1, 0, 1],
      outputRange: [0.25, 1, 0.25],
    }),
    transform: [
      {
        translateY: current.progress.interpolate({
          inputRange: [-1, 0, 1],
          outputRange: [8, 0, 8],
        }),
      },
      {
        scale: current.progress.interpolate({
          inputRange: [-1, 0, 1],
          outputRange: [0.985, 1, 0.985],
        }),
      },
    ],
  },
});

/**
 * The (tabs) group owns the app's index route (`/`). Before rendering the dock it
 * enforces the session flow: signed out -> sign-in, no Crew -> Crew gate,
 * onboarding incomplete -> onboarding.
 */
export default function TabsLayout() {
  const { phase, bootstrap, bootError, refreshBootstrap } = useAuth();
  const reducedMotion = useReducedMotion();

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
      screenOptions={{
        headerShown: false,
        animation: reducedMotion ? 'none' : 'fade',
        ...(reducedMotion ? {} : { transitionSpec: TAB_FADE_SPEC, sceneStyleInterpolator: tabCrossfadeInterpolator }),
      }}
      backBehavior="history"
    >
      <Tabs.Screen name="index" options={{ title: 'Today' }} />
      <Tabs.Screen name="crew" options={{ title: 'Crew' }} />
      <Tabs.Screen name="skills" options={{ title: 'Skills' }} />
      <Tabs.Screen name="you" options={{ title: 'You' }} />
    </Tabs>
  );
}
