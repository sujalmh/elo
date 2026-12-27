import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { colors, fonts, shadows } from '@/theme/tokens';
import { Btn, ErrorBanner, Field, Screen } from '@/components/ui';
import { OwlArch } from '@/components/painted/Ollie';
import { FieldDecor } from '@/components/painted/Scenes';
import { PopIn, Reveal } from '@/components/painted/Motion';
import { Wordmark } from '@/components/painted/Wordmark';

export default function SignInScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy) return;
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
      <Screen background={colors.indigo} lightStatusBar decor={<FieldDecor tone="indigo" />} contentStyle={{ flexGrow: 1, paddingTop: 12 }}>
        <View style={styles.topRow}>
          <Wordmark size={36} color={colors.cream} />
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
      bottomPad={36}
      background={colors.indigo}
      lightStatusBar
      decor={<FieldDecor tone="indigo" />}
      contentStyle={{ paddingHorizontal: 20 }}
    >
      <View style={styles.topRow}>
        <Wordmark size={36} color={colors.cream} />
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
            editable={!busy}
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
            editable={!busy}
            inputStyle={styles.input}
          />

          <Btn
            testID="signin-submit"
            label={busy ? 'Signing in…' : 'Sign in'}
            onPress={() => void submit()}
            loading={busy}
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
    color: colors.cream,
    textDecorationLine: 'underline',
  },
  hero: { alignItems: 'center', marginTop: 4 },
  headline: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 36,
    lineHeight: 40,
    letterSpacing: -0.6,
    color: colors.cream,
    textAlign: 'center',
    marginTop: 2,
  },
  sub: {
    fontFamily: fonts.medium,
    fontSize: 15.5,
    lineHeight: 21,
    color: 'rgba(251,241,222,0.88)',
    textAlign: 'center',
    marginTop: 4,
  },
  formCard: {
    backgroundColor: colors.cream,
    borderRadius: 22,
    borderWidth: 2.5,
    borderColor: colors.ink,
    padding: 18,
    marginTop: 18,
    ...shadows.card,
  },
  cardTitle: { fontFamily: fonts.display, fontWeight: '700', fontSize: 24, lineHeight: 29, color: colors.ink },
  cardBody: { fontFamily: fonts.body, fontSize: 15.5, lineHeight: 22, color: colors.inkSoft, marginTop: 8 },
  input: { backgroundColor: '#FFF9EE' },
  switchRow: { alignSelf: 'center', marginTop: 18, paddingHorizontal: 8, paddingVertical: 4 },
  switchText: { fontFamily: fonts.medium, fontSize: 14.5, color: 'rgba(251,241,222,0.86)' },
  switchLink: { fontFamily: fonts.bold, color: colors.cream, textDecorationLine: 'underline' },
});
