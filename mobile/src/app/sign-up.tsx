import React, { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { colors, fonts, shadows } from '@/theme/tokens';
import { Btn, ErrorBanner, Field, Screen } from '@/components/ui';
import { GoogleAuthBlock } from '@/components/GoogleAuthBlock';
import { CheckIcon } from '@/components/icons';
import { OwlArch } from '@/components/painted/Ollie';
import { FieldDecor } from '@/components/painted/Scenes';
import { PopIn, Reveal } from '@/components/painted/Motion';
import { Wordmark } from '@/components/painted/Wordmark';
import { signInWithGoogleBrowser } from '@/lib/googleAuth';

const GOOGLE_FALLBACK =
  "Google sign-in didn't work just now. Try again, or use email and password.";

export default function SignUpScreen() {
  const { signUp, signInWithGoogleTokens } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  /* Keep the focused field + Create account button above the keyboard once it settles. */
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
    const cleanName = displayName.trim();
    const cleanEmail = email.trim();
    if (cleanName.length < 2) {
      setError('Tell us the name your Crew should see (at least 2 characters).');
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Choose a password of at least 8 characters.');
      return;
    }
    if (!consent) {
      setError("Please confirm you're 18 or older and agree to Elo's Privacy Policy.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const result = await signUp({ email: cleanEmail, password, displayName: cleanName });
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
      <Screen background={colors.indigo} lightStatusBar decor={<FieldDecor tone="indigo" />} contentStyle={{ flexGrow: 1, paddingTop: 12 }}>
        <View style={styles.topRow}>
          <Wordmark size={36} color={colors.cream} />
        </View>
        <PopIn style={{ alignItems: 'center', marginTop: 6 }}>
          <OwlArch width={190} />
        </PopIn>
        <View style={[styles.formCard, { marginTop: 18 }]}>
          <Text style={styles.cardTitle}>Check your email</Text>
          <Text style={styles.cardBody}>
            We created your account and sent a confirmation link to {confirmEmail}. Open it, then sign in to
            build your shelf.
          </Text>
          <Btn label="Go to sign in" onPress={() => router.replace('/sign-in')} style={{ marginTop: 16 }} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      keyboard
      scrollRef={scrollRef}
      bottomPad={40}
      background={colors.indigo}
      lightStatusBar
      decor={<FieldDecor tone="indigo" />}
      contentStyle={{ paddingHorizontal: 20 }}
    >
      <View style={styles.topRow}>
        <Wordmark size={36} color={colors.cream} />
        <Pressable accessibilityRole="button" onPress={() => router.replace('/sign-in')} hitSlop={10}>
          <Text style={styles.topLink}>Sign in</Text>
        </Pressable>
      </View>

      <View style={styles.hero}>
        <PopIn delay={30} from={0.84}>
          <OwlArch width={136} />
        </PopIn>
        <Reveal delay={120} y={10} style={{ alignItems: 'center' }}>
          <Text style={styles.headline}>Start your shelf.</Text>
          <Text style={styles.sub}>One proof a day. A Crew to keep you honest.</Text>
        </Reveal>
      </View>

      <Reveal delay={200} y={18}>
        <View style={styles.formCard}>
          {error ? <ErrorBanner message={error} /> : null}

          <GoogleAuthBlock
            testID="signup-google"
            loading={googleBusy}
            disabled={busy}
            onPress={() => void googleSignIn()}
          />

          <Field
            testID="signup-name"
            label="Display name"
            value={displayName}
            onChangeText={(text) => {
              setDisplayName(text);
              if (error) setError(null);
            }}
            placeholder="What your Crew will call you"
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            maxLength={40}
            editable={!busy && !googleBusy}
            onFocus={scrollFormIntoView}
            inputStyle={styles.input}
          />
          <Field
            testID="signup-email"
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
            onFocus={scrollFormIntoView}
            editable={!busy && !googleBusy}
            inputStyle={styles.input}
          />
          <Field
            testID="signup-password"
            label="Password"
            value={password}
            onChangeText={(text) => {
              setPassword(text);
              if (error) setError(null);
            }}
            placeholder="At least 8 characters"
            hint="At least 8 characters."
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            onFocus={scrollFormIntoView}
            editable={!busy && !googleBusy}
            inputStyle={styles.input}
          />

          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: consent }}
            onPress={() => {
              setConsent((v) => !v);
              if (error) setError(null);
            }}
            style={styles.consentRow}
            hitSlop={6}
          >
            <View style={[styles.checkbox, consent && styles.checkboxOn]}>
              {consent ? <CheckIcon size={16} color={colors.ink} /> : null}
            </View>
            <Text style={styles.consentText}>
              I&apos;m 18 or older and agree to Elo&apos;s Privacy Policy.
            </Text>
          </Pressable>

          <Btn
            testID="signup-submit"
            label={busy ? 'Creating your account…' : 'Create account'}
            onPress={() => void submit()}
            loading={busy}
            disabled={googleBusy}
            style={{ marginTop: 10 }}
          />
        </View>
      </Reveal>

      <Pressable
        accessibilityRole="button"
        onPress={() => router.replace('/sign-in')}
        style={styles.switchRow}
        hitSlop={8}
      >
        <Text style={styles.switchText}>
          Already have an account? <Text style={styles.switchLink}>Sign in</Text>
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
    color: colors.cream,
    textDecorationLine: 'underline',
  },
  hero: { alignItems: 'center', marginTop: 2 },
  headline: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 34,
    lineHeight: 38,
    letterSpacing: -0.6,
    color: colors.cream,
    textAlign: 'center',
    marginTop: 2,
  },
  sub: {
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 20,
    color: 'rgba(251,241,222,0.88)',
    textAlign: 'center',
    marginTop: 3,
  },
  formCard: {
    backgroundColor: colors.cream,
    borderRadius: 22,
    borderWidth: 2.5,
    borderColor: colors.ink,
    padding: 18,
    marginTop: 14,
    ...shadows.card,
  },
  cardTitle: { fontFamily: fonts.display, fontWeight: '700', fontSize: 24, lineHeight: 29, color: colors.ink },
  cardBody: { fontFamily: fonts.body, fontSize: 15.5, lineHeight: 22, color: colors.inkSoft, marginTop: 8 },
  input: { backgroundColor: '#FFF9EE' },
  consentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 2, marginBottom: 4 },
  checkbox: {
    width: 26,
    height: 26,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: '#FFF9EE',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxOn: { backgroundColor: colors.marigold },
  consentText: { flex: 1, fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 19, color: colors.ink },
  switchRow: { alignSelf: 'center', marginTop: 18, paddingHorizontal: 8, paddingVertical: 4 },
  switchText: { fontFamily: fonts.medium, fontSize: 14.5, color: 'rgba(251,241,222,0.86)' },
  switchLink: { fontFamily: fonts.bold, color: colors.cream, textDecorationLine: 'underline' },
});
