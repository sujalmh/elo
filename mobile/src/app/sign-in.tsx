import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { colors } from '@/theme/tokens';
import { Btn, Card, ErrorBanner, Field, Screen, Txt } from '@/components/ui';
import { OwlMark } from '@/components/icons';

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
      <Screen contentStyle={{ flexGrow: 1, justifyContent: 'center' }}>
        <View style={styles.brand}>
          <OwlMark size={92} />
          <Txt variant="hero" style={styles.wordmark}>
            Elo
          </Txt>
        </View>
        <Card tone="cream">
          <Txt variant="heading">Confirm your email</Txt>
          <Txt variant="body" style={{ marginTop: 8 }}>
            We sent a confirmation link to {confirmEmail}. Open it, then come back and sign in.
          </Txt>
          <Btn
            label="Back to sign in"
            onPress={() => {
              setConfirmEmail(null);
              setPassword('');
            }}
            style={{ marginTop: 18 }}
          />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen keyboard bottomPad={48}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <View style={styles.brand}>
          <OwlMark size={88} />
          <Txt variant="hero" style={styles.wordmark}>
            Elo
          </Txt>
          <Txt variant="body" color={colors.inkSoft} style={styles.tagline}>
            Your daily proof, rated.
          </Txt>
        </View>

        <Card tone="cream" style={styles.card}>
          <Txt variant="title">Welcome back</Txt>
          <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 4, marginBottom: 16 }}>
            Sign in to pick up today&apos;s proof.
          </Txt>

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
          />

          <Btn
            testID="signin-submit"
            label={busy ? 'Signing in…' : 'Sign in'}
            onPress={() => void submit()}
            loading={busy}
            style={{ marginTop: 6 }}
          />
        </Card>

        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/sign-up')}
          style={styles.switchRow}
          hitSlop={8}
        >
          <Txt variant="body" color={colors.inkSoft}>
            New to Elo?{' '}
          </Txt>
          <Txt variant="bodyMedium" color={colors.indigo} style={styles.link}>
            Create an account
          </Txt>
        </Pressable>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  brand: { alignItems: 'center', paddingTop: 22, paddingBottom: 18 },
  wordmark: { fontSize: 44, lineHeight: 46, marginTop: 6 },
  tagline: { marginTop: 2 },
  card: { padding: 20 },
  switchRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 22, flexWrap: 'wrap' },
  link: { textDecorationLine: 'underline' },
});
