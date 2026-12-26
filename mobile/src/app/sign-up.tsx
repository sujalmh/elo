import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { colors } from '@/theme/tokens';
import { Btn, Card, ErrorBanner, Field, Screen, Txt } from '@/components/ui';
import { CheckIcon, OwlMark } from '@/components/icons';

export default function SignUpScreen() {
  const { signUp } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState<string | null>(null);

  const submit = async () => {
    if (busy) return;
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
      <Screen contentStyle={{ flexGrow: 1, justifyContent: 'center' }}>
        <View style={styles.brand}>
          <OwlMark size={84} />
          <Txt variant="hero" style={styles.wordmark}>
            Elo
          </Txt>
        </View>
        <Card tone="cream">
          <Txt variant="heading">Check your email</Txt>
          <Txt variant="body" style={{ marginTop: 8 }}>
            We created your account and sent a confirmation link to {confirmEmail}. Open it, then sign in to
            build your shelf.
          </Txt>
          <Btn
            label="Go to sign in"
            onPress={() => router.replace('/sign-in')}
            style={{ marginTop: 18 }}
          />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen keyboard bottomPad={52}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <View style={styles.brand}>
          <OwlMark size={76} />
          <Txt variant="title" style={{ marginTop: 8 }}>
            Start your shelf
          </Txt>
          <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 2, textAlign: 'center' }}>
            One proof a day. A Crew to keep you honest.
          </Txt>
        </View>

        <Card tone="cream" style={styles.card}>
          {error ? <ErrorBanner message={error} /> : null}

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
            editable={!busy}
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
            editable={!busy}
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
            editable={!busy}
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
            <Txt variant="small" style={styles.consentText}>
              I&apos;m 18 or older and agree to Elo&apos;s Privacy Policy.
            </Txt>
          </Pressable>

          <Btn
            testID="signup-submit"
            label={busy ? 'Creating your account…' : 'Create account'}
            onPress={() => void submit()}
            loading={busy}
            style={{ marginTop: 12 }}
          />
        </Card>

        <Pressable
          accessibilityRole="button"
          onPress={() => router.replace('/sign-in')}
          style={styles.switchRow}
          hitSlop={8}
        >
          <Txt variant="body" color={colors.inkSoft}>
            Already have an account?{' '}
          </Txt>
          <Txt variant="bodyMedium" color={colors.indigo} style={styles.link}>
            Sign in
          </Txt>
        </Pressable>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  brand: { alignItems: 'center', paddingTop: 14, paddingBottom: 14 },
  wordmark: { fontSize: 40, lineHeight: 44 },
  card: { padding: 20 },
  consentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 2, marginBottom: 4 },
  checkbox: {
    width: 26,
    height: 26,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkboxOn: { backgroundColor: colors.marigold },
  consentText: { flex: 1, fontSize: 13.5, lineHeight: 19, color: colors.ink },
  switchRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 20, flexWrap: 'wrap' },
  link: { textDecorationLine: 'underline' },
});
