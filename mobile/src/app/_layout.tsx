import React, { useEffect } from 'react';
import { Stack, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { colors, fontAssets } from '@/theme/tokens';
import { AuthProvider, useAuth } from '@/state/auth';

void SplashScreen.preventAutoHideAsync().catch(() => {
  // Splash control is best-effort (e.g. Fast Refresh / web).
});

export const unstable_settings = {
  anchor: '(tabs)',
};

function RootNavigator() {
  const { phase } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  // If the session expires or the user signs out anywhere in the stack, return to sign-in.
  useEffect(() => {
    if (phase !== 'signedOut') return;
    if (pathname === '/sign-in' || pathname === '/sign-up') return;
    router.replace('/sign-in');
  }, [phase, pathname, router]);

  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.cream },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="sign-in" options={{ animation: 'fade' }} />
        <Stack.Screen name="sign-up" options={{ animation: 'fade' }} />
        <Stack.Screen name="gate" />
        <Stack.Screen name="onboarding" />
        <Stack.Screen name="log" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="recorder" />
        <Stack.Screen name="ollie/[proofId]" />
        <Stack.Screen name="receipt/[proofId]" />
        <Stack.Screen name="skill/[id]" />
        <Stack.Screen name="activity-new" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="reading/[skillId]" />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(fontAssets);

  useEffect(() => {
    if (fontsLoaded || fontError) {
      void SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <RootNavigator />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
