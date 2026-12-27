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
 * Tab scene shift: the vendored bottom-tabs 'shift' preset is only 150ms / 50px, which reads
 * as a cut at 30fps. This is a slightly longer, calmer slide+fade with a gentle scale settle
 * so Today ↔ Skills ↔ Crew ↔ You visibly glide instead of snapping.
 */
const TAB_SHIFT_SPEC: NonNullable<BottomTabNavigationOptions['transitionSpec']> = {
  animation: 'timing',
  config: { duration: 280, easing: Easing.out(Easing.cubic) },
};

const tabShiftInterpolator: NonNullable<BottomTabNavigationOptions['sceneStyleInterpolator']> = ({
  current,
}) => ({
  sceneStyle: {
    opacity: current.progress.interpolate({
      inputRange: [-1, 0, 1],
      outputRange: [0.25, 1, 0.25],
    }),
    transform: [
      {
        translateX: current.progress.interpolate({
          inputRange: [-1, 0, 1],
          outputRange: [-36, 0, 36],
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
        animation: reducedMotion ? 'none' : 'shift',
        ...(reducedMotion ? {} : { transitionSpec: TAB_SHIFT_SPEC, sceneStyleInterpolator: tabShiftInterpolator }),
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
