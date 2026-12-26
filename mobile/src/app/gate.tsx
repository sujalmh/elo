import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { createCrew, joinCrew } from '@/api/endpoints';
import type { CrewSummary } from '@/api/contracts';
import { colors } from '@/theme/tokens';
import { Btn, Card, Chip, ErrorBanner, Field, Screen, Txt } from '@/components/ui';
import { LaunchScreen } from '@/components/LaunchScreen';
import { CheckIcon, OwlMark } from '@/components/icons';

type GateMode = 'create' | 'join';

export default function GateScreen() {
  const { phase, bootstrap, refreshBootstrap, signOut } = useAuth();
  const [mode, setMode] = useState<GateMode>('create');
  const [crewName, setCrewName] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CrewSummary | null>(null);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);

  const alreadyInCrew = Boolean(bootstrap?.crew) && !created;
  useEffect(() => {
    if (alreadyInCrew) router.replace('/');
  }, [alreadyInCrew]);

  if (phase === 'loading') return <LaunchScreen />;
  if (alreadyInCrew) return <LaunchScreen label="Taking you to your shelf…" />;

  const submitCreate = async () => {
    if (busy) return;
    const name = crewName.trim();
    if (name.length < 2) {
      setError('Give your Crew a name (at least 2 characters).');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await createCrew(name);
      setCreated(res.crew);
      setCopied(null);
      await refreshBootstrap();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submitJoin = async () => {
    if (busy) return;
    const clean = code.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (clean.length < 4) {
      setError('Enter the invite code your Crew shared.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await joinCrew(clean);
      await refreshBootstrap();
      router.replace('/');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (kind: 'code' | 'link') => {
    if (!created?.invite) return;
    const value = kind === 'code' ? created.invite.code : created.invite.url;
    await Clipboard.setStringAsync(value);
    setCopied(kind);
  };

  return (
    <Screen keyboard bottomPad={44}>
      <View style={styles.topRow}>
        <View style={styles.brandMini}>
          <OwlMark size={40} />
          <Txt variant="subhead">Elo</Txt>
        </View>
        <Pressable accessibilityRole="button" onPress={() => void signOut()} hitSlop={8}>
          <Txt variant="label" color={colors.inkSoft} style={{ textDecorationLine: 'underline' }}>
            Sign out
          </Txt>
        </Pressable>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {created ? (
          <>
            <Txt variant="title" style={{ marginTop: 10 }}>
              Your Crew is ready
            </Txt>
            <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 6, marginBottom: 18 }}>
              Share the code or invite link. Crews work best with 2–8 people.
            </Txt>
            <Card tone="marigoldSoft" style={{ alignItems: 'center', paddingVertical: 24 }}>
              <Txt variant="eyebrow">Invite code</Txt>
              <Txt style={styles.codeBig}>{created.invite?.code ?? '••••••'}</Txt>
              <Txt variant="bodyMedium" style={{ marginTop: 6 }}>
                {created.name} · {created.memberCount}/{created.maxMembers} members
              </Txt>
              <View style={styles.copyRow}>
                <Btn
                  label={copied === 'code' ? 'Code copied' : 'Copy code'}
                  variant={copied === 'code' ? 'leaf' : 'secondary'}
                  size="md"
                  full={false}
                  onPress={() => void copyText('code')}
                  icon={copied === 'code' ? <CheckIcon size={16} color={colors.cream} /> : undefined}
                  style={{ flexGrow: 1 }}
                />
                <Btn
                  label={copied === 'link' ? 'Link copied' : 'Copy invite link'}
                  variant={copied === 'link' ? 'leaf' : 'indigo'}
                  size="md"
                  full={false}
                  onPress={() => void copyText('link')}
                  icon={copied === 'link' ? <CheckIcon size={16} color={colors.cream} /> : undefined}
                  style={{ flexGrow: 1 }}
                />
              </View>
              <Txt variant="small" style={{ marginTop: 12, textAlign: 'center' }} color={colors.inkSoft}>
                Anyone with the link can join this Crew on Elo.
              </Txt>
            </Card>

            <Btn
              label="Set up my skills"
              onPress={() => router.replace('/')}
              style={{ marginTop: 22 }}
              testID="gate-continue"
            />
          </>
        ) : (
          <>
            <Txt variant="title" style={{ marginTop: 10 }}>
              Find your Crew
            </Txt>
            <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 6, marginBottom: 16 }}>
              Elo is practised in a Crew of 2–8. Create one and invite a friend, or join theirs with a code.
            </Txt>

            <View style={styles.modeRow}>
              <Chip
                label="Create a Crew"
                selected={mode === 'create'}
                onPress={() => {
                  setMode('create');
                  setError(null);
                }}
                tone="indigo"
                style={{ flex: 1, justifyContent: 'center' }}
              />
              <Chip
                label="Join with code"
                selected={mode === 'join'}
                onPress={() => {
                  setMode('join');
                  setError(null);
                }}
                tone="indigo"
                style={{ flex: 1, justifyContent: 'center' }}
              />
            </View>

            {error ? <ErrorBanner message={error} /> : null}

            {mode === 'create' ? (
              <Card tone="cream">
                <Txt variant="heading">Start a Crew</Txt>
                <Txt variant="small" style={{ marginTop: 4, marginBottom: 14 }}>
                  You&apos;ll be the admin and get a 6-character invite code to share.
                </Txt>
                <Field
                  testID="gate-crew-name"
                  label="Crew name"
                  value={crewName}
                  onChangeText={(text) => {
                    setCrewName(text);
                    if (error) setError(null);
                  }}
                  placeholder="e.g. The Practice Room"
                  maxLength={40}
                  autoCapitalize="words"
                  returnKeyType="done"
                  onSubmitEditing={() => void submitCreate()}
                  editable={!busy}
                />
                <Btn
                  testID="gate-create-submit"
                  label={busy ? 'Creating your Crew…' : 'Create Crew'}
                  onPress={() => void submitCreate()}
                  loading={busy}
                />
              </Card>
            ) : (
              <Card tone="cream">
                <Txt variant="heading">Join a Crew</Txt>
                <Txt variant="small" style={{ marginTop: 4, marginBottom: 14 }}>
                  Ask your Crew admin for their invite code.
                </Txt>
                <Field
                  testID="gate-code"
                  label="Invite code"
                  value={code}
                  onChangeText={(text) => {
                    setCode(text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8));
                    if (error) setError(null);
                  }}
                  placeholder="6-character code"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={8}
                  inputStyle={styles.codeInput}
                  returnKeyType="done"
                  onSubmitEditing={() => void submitJoin()}
                  editable={!busy}
                />
                <Btn
                  testID="gate-join-submit"
                  label={busy ? 'Joining your Crew…' : 'Join Crew'}
                  onPress={() => void submitJoin()}
                  loading={busy}
                />
              </Card>
            )}
          </>
        )}
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, marginBottom: 6 },
  brandMini: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  modeRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  codeBig: {
    fontFamily: 'Fraunces_700Bold',
    fontSize: 44,
    lineHeight: 50,
    letterSpacing: 5,
    color: colors.ink,
    marginTop: 6,
  },
  copyRow: { flexDirection: 'row', gap: 10, marginTop: 18, alignSelf: 'stretch' },
  codeInput: { letterSpacing: 3, fontSize: 20, textAlign: 'center' },
});
