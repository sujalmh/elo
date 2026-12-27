import React, { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { colors, fonts, shadows } from '@/theme/tokens';
import { Btn, ErrorBanner, Field, Screen } from '@/components/ui';
import { GoogleAuthBlock } from '@/components/GoogleAuthBlock';
import { OwlArch } from '@/components/painted/Ollie';
import { PopIn, Reveal } from '@/components/painted/Motion';
import { Wordmark } from '@/components/painted/Wordmark';
import { signInWithGoogleBrowser } from '@/lib/googleAuth';

const GOOGLE_FALLBACK =
  "Google sign-in didn't work just now. Try again, or use email and password.";

export default function SignInScreen() {
  const { signIn, signInWithGoogleTokens } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  /* Keep the focused field + Sign in button above the keyboard once it settles. */
  const scrollFormIntoView = useCallback(() => {
    const timers = [80, 300, 560].map((ms) =>
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), ms),
    );
    return () => timers.forEach(clearTimeout);
  }, []);

  const googleSignIn = async () => {
    if (busy || googleBusy) return;
    setError(null);
    setGoogleBusy(true);
    try {
      const result = await signInWithGoogleBrowser();
      if (result.status === 'cancelled') return;
      if (result.status === 'error') {
        setError(result.message);
        return;
      }
      await signInWithGoogleTokens(result.tokens);
      router.replace('/');
    } catch {
      setError(GOOGLE_FALLBACK);
    } finally {
      setGoogleBusy(false);
    }
  };

  const submit = async () => {
    if (busy || googleBusy) return;
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter the email address you signed up with.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const result = await signIn(cleanEmail, password);
      if (result.status === 'confirm_email') {
        setConfirmEmail(result.email);
        return;
      }
      router.replace('/');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (confirmEmail) {
    return (
      <Screen background={colors.cream} contentStyle={{ flexGrow: 1, paddingTop: 12 }}>
        <View style={styles.topRow}>
          <Wordmark size={32} color={colors.ink} />
        </View>
        <PopIn style={{ alignItems: 'center', marginTop: 6 }}>
          <OwlArch width={190} />
        </PopIn>
        <View style={[styles.formCard, { marginTop: 18 }]}>
          <Text style={styles.cardTitle}>Confirm your email</Text>
          <Text style={styles.cardBody}>
            We sent a confirmation link to {confirmEmail}. Open it, then come back and sign in.
          </Text>
          <Btn
            label="Back to sign in"
            onPress={() => {
              setConfirmEmail(null);
              setPassword('');
            }}
            style={{ marginTop: 16 }}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      keyboard
      scrollRef={scrollRef}
      bottomPad={36}
      background={colors.cream}
      contentStyle={{ paddingHorizontal: 20 }}
    >
      <View style={styles.topRow}>
        <Wordmark size={32} color={colors.ink} />
        <Pressable accessibilityRole="button" onPress={() => router.push('/sign-up')} hitSlop={10}>
          <Text style={styles.topLink}>Create account</Text>
        </Pressable>
      </View>

      <View style={styles.hero}>
        <PopIn delay={30} from={0.84}>
          <OwlArch width={188} />
        </PopIn>
        <Reveal delay={130} y={10}>
          <Text style={styles.headline}>Welcome back.</Text>
          <Text style={styles.sub}>Sign in to pick up today&apos;s proof.</Text>
        </Reveal>
      </View>

      <Reveal delay={220} y={18}>
        <View style={styles.formCard}>
          {error ? <ErrorBanner message={error} /> : null}

          <GoogleAuthBlock
            testID="signin-google"
            loading={googleBusy}
            disabled={busy}
            onPress={() => void googleSignIn()}
          />

          <Field
            testID="signin-email"
            label="Email"
            value={email}
            onChangeText={(text) => {
              setEmail(text);
              if (error) setError(null);
            }}
            placeholder="you@example.com"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="next"
            onFocus={scrollFormIntoView}
            editable={!busy && !googleBusy}
            inputStyle={styles.input}
          />
          <Field
            testID="signin-password"
            label="Password"
            value={password}
            onChangeText={(text) => {
              setPassword(text);
              if (error) setError(null);
            }}
            placeholder="Your password"
            secureTextEntry
            autoCapitalize="none"
            autoComplete="password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={() => void submit()}
            onFocus={scrollFormIntoView}
            editable={!busy && !googleBusy}
            inputStyle={styles.input}
          />

          <Btn
            testID="signin-submit"
            label={busy ? 'Signing in…' : 'Sign in'}
            onPress={() => void submit()}
            loading={busy}
            disabled={googleBusy}
            style={{ marginTop: 4 }}
          />
        </View>
      </Reveal>

      <Pressable
        accessibilityRole="button"
        onPress={() => router.push('/sign-up')}
        style={styles.switchRow}
        hitSlop={8}
      >
        <Text style={styles.switchText}>
          New to Elo? <Text style={styles.switchLink}>Create an account</Text>
        </Text>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  topLink: {
    fontFamily: fonts.semibold,
    fontSize: 14.5,
    color: colors.indigoDeep,
    textDecorationLine: 'underline',
  },
  hero: { alignItems: 'center', marginTop: 4 },
  headline: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 34,
    lineHeight: 38,
    letterSpacing: -0.6,
    color: colors.ink,
    textAlign: 'center',
    marginTop: 4,
  },
  sub: {
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 21,
    color: colors.inkSoft,
    textAlign: 'center',
    marginTop: 4,
  },
  formCard: {
    backgroundColor: colors.white,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.hairline,
    padding: 18,
    marginTop: 18,
    ...shadows.hero,
  },
  cardTitle: { fontFamily: fonts.display, fontWeight: '700', fontSize: 24, lineHeight: 29, color: colors.ink },
  cardBody: { fontFamily: fonts.body, fontSize: 15.5, lineHeight: 22, color: colors.inkSoft, marginTop: 8 },
  input: { backgroundColor: colors.white },
  switchRow: { alignSelf: 'center', marginTop: 18, paddingHorizontal: 8, paddingVertical: 4 },
  switchText: { fontFamily: fonts.medium, fontSize: 14.5, color: colors.inkSoft },
  switchLink: { fontFamily: fonts.bold, color: colors.indigoDeep, textDecorationLine: 'underline' },
});
