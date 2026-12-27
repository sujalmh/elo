import React from 'react';
import { Easing } from 'react-native';
import { Redirect } from 'expo-router';
import { Tabs, type BottomTabNavigationOptions } from 'expo-router/js-tabs';
import { Dock } from '@/components/Dock';
import { LaunchScreen } from '@/components/LaunchScreen';
import { useReducedMotion } from '@/components/painted/Motion';
import { ErrorState, Screen } from '@/components/ui';
import { colors } from '@/theme/tokens';
import { useAuth } from '@/state/auth';

/**
 * Tab scene transition: fade-through-paper + lift (NO horizontal slide, NO double-printed text).
 * The outgoing scene reaches opacity 0 by ~42% progress; the incoming scene stays at opacity 0
 * until ~58% then fades in to focus. The warm paper scene background fills the brief dip so it
 * never flashes dark. The Dock's active pill springs between tabs in parallel.
 */
const TAB_FADE_SPEC: NonNullable<BottomTabNavigationOptions['transitionSpec']> = {
  animation: 'timing',
  config: { duration: 300, easing: Easing.out(Easing.cubic) },
};

const tabFadeThroughInterpolator: NonNullable<BottomTabNavigationOptions['sceneStyleInterpolator']> = ({
  current,
}) => ({
  sceneStyle: {
    backgroundColor: colors.cream,
    opacity: current.progress.interpolate({
      inputRange: [-1, -0.42, 0, 0.42, 1],
      outputRange: [0, 0, 1, 0, 0],
    }),
    transform: [
      {
        translateY: current.progress.interpolate({
          inputRange: [-1, 0, 1],
          outputRange: [8, 0, -4],
        }),
      },
      {
        scale: current.progress.interpolate({
          inputRange: [-1, 0, 1],
          outputRange: [0.985, 1, 0.99],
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
        ...(reducedMotion ? {} : { transitionSpec: TAB_FADE_SPEC, sceneStyleInterpolator: tabFadeThroughInterpolator }),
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
