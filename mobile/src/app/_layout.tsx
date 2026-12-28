import React, { useEffect } from 'react';
import { Stack, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { colors, fontAssets } from '@/theme/tokens';
import { AuthProvider, useAuth } from '@/state/auth';
import { OllieVoiceProvider } from '@/state/ollieVoice';
import { OllieChatProvider } from '@/state/ollieChat';
import { OllieChatSheet } from '@/components/ollie/OllieChatSheet';
import { I18nProvider } from '@/i18n/I18nProvider';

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
    if (pathname === '/sign-in' || pathname === '/sign-up' || pathname === '/auth-callback') return;
    router.replace('/sign-in');
  }, [phase, pathname, router]);

  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.cream },
          /* Calm crossfade + in-screen scale/rise entrance (no full-width horizontal slide). */
          animation: 'fade',
          animationDuration: 220,
        }}
      >
        <Stack.Screen name="(tabs)" options={{ animation: 'fade', animationDuration: 160 }} />
        <Stack.Screen name="sign-in" options={{ animation: 'fade_from_bottom' }} />
        <Stack.Screen name="sign-up" options={{ animation: 'fade_from_bottom' }} />
        <Stack.Screen name="auth-callback" options={{ animation: 'fade' }} />
        <Stack.Screen name="gate" options={{ animation: 'fade' }} />
        <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
        <Stack.Screen name="log" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="recorder" options={{ animation: 'fade' }} />
        <Stack.Screen name="ollie/[proofId]" options={{ animation: 'fade' }} />
        <Stack.Screen name="receipt/[proofId]" options={{ animation: 'fade' }} />
        {/* Shared-element hero morph runs in-screen on the overview; the native edge-swipe back
            gesture stays alive alongside the custom Back button + Android hardware back. */}
        <Stack.Screen name="skill/[id]/index" options={{ animation: 'fade', animationDuration: 140 }} />
        <Stack.Screen name="skill/[id]/focus" options={{ animation: 'fade' }} />
        <Stack.Screen name="skill/[id]/logs" options={{ animation: 'fade' }} />
        <Stack.Screen name="skill/[id]/plan" options={{ animation: 'fade' }} />
        <Stack.Screen name="activity-new" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="reading/[skillId]" options={{ animation: 'fade' }} />
      </Stack>
    </>
  );
}

/**
 * Ollie (Sarvam) providers live above the navigator so the chat sheet, voice playback and
 * thread state are shared by Today, Skills, Receipt and onboarding. Keyed by the signed-in
 * profile so a sign-out / different account starts with a clean thread and audio player.
 */
function AppShell() {
  const { phase, bootstrap } = useAuth();
  /* Sign-out moves through `signedOut`, so the next signed-in user gets a fresh thread + player
     without remounting mid-session when the profile finishes loading after sign-in. */
  const shellKey = phase === 'signedIn' ? 'signed-in' : 'signed-out';
  const signedIn = phase === 'signedIn';
  const profileLanguage = signedIn ? bootstrap?.profile.ollieLang : null;
  return (
    <I18nProvider profileLanguage={profileLanguage} signedIn={signedIn}>
      <OllieVoiceProvider key={shellKey}>
        <OllieChatProvider>
          <RootNavigator />
          <OllieChatSheet />
        </OllieChatProvider>
      </OllieVoiceProvider>
    </I18nProvider>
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
        <AppShell />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
