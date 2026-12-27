import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { createCrew, joinCrew } from '@/api/endpoints';
import type { CrewSummary } from '@/api/contracts';
import { colors, fonts, shadows } from '@/theme/tokens';
import { Btn, ErrorBanner, Field, Screen } from '@/components/ui';
import { LaunchScreen } from '@/components/LaunchScreen';
import { CheckIcon } from '@/components/icons';
import { OwlArch } from '@/components/painted/Ollie';
import { FieldDecor } from '@/components/painted/Scenes';
import { PopIn, Reveal } from '@/components/painted/Motion';
import { Wordmark } from '@/components/painted/Wordmark';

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
    <Screen
      keyboard
      bottomPad={44}
      background={colors.indigo}
      lightStatusBar
      decor={<FieldDecor tone="indigo" />}
      contentStyle={{ paddingHorizontal: 20 }}
    >
      <View style={styles.topRow}>
        <Wordmark size={32} color={colors.cream} />
        <Pressable accessibilityRole="button" onPress={() => void signOut()} hitSlop={8}>
          <Text style={styles.signOut}>Sign out</Text>
        </Pressable>
      </View>

      {created ? (
        <>
          <View style={styles.hero}>
            <PopIn delay={30} from={0.84}>
              <OwlArch width={152} />
            </PopIn>
            <Reveal delay={120} y={10} style={{ alignItems: 'center' }}>
              <Text style={styles.title}>Your Crew is ready.</Text>
              <Text style={styles.lead}>Share the code or invite link with 1–7 friends.</Text>
            </Reveal>
          </View>

          <Reveal delay={200} y={16}>
            <View style={styles.codeCard}>
              <Text style={styles.kicker}>Invite code</Text>
              <Text style={styles.codeBig}>{created.invite?.code ?? '••••••'}</Text>
              <Text style={styles.codeMeta} numberOfLines={1}>
                {created.name} · {created.memberCount}/{created.maxMembers} members
              </Text>
              {/* Stacked full-width: both labels ("Copy invite link", "Code copied") stay inside
                  the card on 360dp phones instead of fighting for one row. */}
              <View style={styles.copyRow}>
                <Btn
                  label={copied === 'code' ? 'Code copied' : 'Copy code'}
                  variant={copied === 'code' ? 'leaf' : 'secondary'}
                  size="md"
                  onPress={() => void copyText('code')}
                  icon={copied === 'code' ? <CheckIcon size={16} color={colors.cream} /> : undefined}
                />
                <Btn
                  label={copied === 'link' ? 'Link copied' : 'Copy invite link'}
                  variant={copied === 'link' ? 'leaf' : 'indigo'}
                  size="md"
                  onPress={() => void copyText('link')}
                  icon={copied === 'link' ? <CheckIcon size={16} color={colors.cream} /> : undefined}
                />
              </View>
              <Text style={styles.codeFine}>Anyone with the link can join this Crew on Elo.</Text>
            </View>
          </Reveal>

          <Btn
            label="Set up my skills"
            onPress={() => router.replace('/')}
            style={{ marginTop: 20 }}
            testID="gate-continue"
          />
        </>
      ) : (
        <>
          <View style={styles.hero}>
            <PopIn delay={30} from={0.84}>
              <OwlArch width={148} />
            </PopIn>
            <Reveal delay={120} y={10} style={{ alignItems: 'center' }}>
              <Text style={styles.title}>Find your Crew.</Text>
              <Text style={styles.lead}>A small Crew of 2–8 keeps each other honest.</Text>
            </Reveal>
          </View>

          <Reveal delay={190} y={16}>
            <View style={styles.formCard}>
              {/* Plain text tabs with an ink underline */}
              <View style={styles.modeRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: mode === 'create' }}
                  onPress={() => {
                    setMode('create');
                    setError(null);
                  }}
                  hitSlop={8}
                  style={styles.modeTab}
                >
                  <Text style={[styles.modeTabText, mode === 'create' && styles.modeTabTextActive]}>
                    Create a Crew
                  </Text>
                  <View style={[styles.modeTabLine, mode !== 'create' && { opacity: 0 }]} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: mode === 'join' }}
                  onPress={() => {
                    setMode('join');
                    setError(null);
                  }}
                  hitSlop={8}
                  style={styles.modeTab}
                >
                  <Text style={[styles.modeTabText, mode === 'join' && styles.modeTabTextActive]}>
                    Join with code
                  </Text>
                  <View style={[styles.modeTabLine, mode !== 'join' && { opacity: 0 }]} />
                </Pressable>
              </View>

              {error ? <ErrorBanner message={error} /> : null}

              {mode === 'create' ? (
                <>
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
                    inputStyle={styles.input}
                  />
                  <Text style={styles.hint}>You’ll be the admin and get a 6-character invite code.</Text>
                  <Btn
                    testID="gate-create-submit"
                    label={busy ? 'Creating your Crew…' : 'Create Crew'}
                    onPress={() => void submitCreate()}
                    loading={busy}
                    style={{ marginTop: 6 }}
                  />
                </>
              ) : (
                <>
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
                    inputStyle={[styles.input, styles.codeInput]}
                    returnKeyType="done"
                    onSubmitEditing={() => void submitJoin()}
                    editable={!busy}
                  />
                  <Text style={styles.hint}>Ask your Crew admin for their invite code.</Text>
                  <Btn
                    testID="gate-join-submit"
                    label={busy ? 'Joining your Crew…' : 'Join Crew'}
                    onPress={() => void submitJoin()}
                    loading={busy}
                    style={{ marginTop: 6 }}
                  />
                </>
              )}
            </View>
          </Reveal>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  signOut: { fontFamily: fonts.semibold, fontSize: 14, color: colors.cream, textDecorationLine: 'underline' },
  hero: { alignItems: 'center', marginTop: 2 },
  title: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 33,
    lineHeight: 38,
    letterSpacing: -0.6,
    color: colors.cream,
    textAlign: 'center',
    marginTop: 4,
  },
  lead: {
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 21,
    color: 'rgba(251,241,222,0.9)',
    textAlign: 'center',
    marginTop: 4,
    maxWidth: 300,
  },
  formCard: {
    backgroundColor: colors.cream,
    borderRadius: 22,
    borderWidth: 2.5,
    borderColor: colors.ink,
    padding: 18,
    marginTop: 16,
    ...shadows.card,
  },
  modeRow: { flexDirection: 'row', justifyContent: 'center', gap: 24, marginBottom: 14 },
  modeTab: { alignItems: 'center', paddingHorizontal: 4, paddingTop: 4, paddingBottom: 6 },
  modeTabText: { fontFamily: fonts.semibold, fontSize: 15.5, color: 'rgba(27,26,47,0.55)' },
  modeTabTextActive: { fontFamily: fonts.bold, color: colors.ink },
  modeTabLine: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 3, borderRadius: 2, backgroundColor: colors.ink },
  input: { backgroundColor: '#FFF9EE' },
  hint: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: colors.inkSoft, marginBottom: 12 },
  codeInput: { letterSpacing: 3, fontSize: 20, textAlign: 'center' },
  codeCard: {
    backgroundColor: colors.cream,
    borderRadius: 22,
    borderWidth: 2.5,
    borderColor: colors.ink,
    padding: 18,
    marginTop: 16,
    alignItems: 'center',
    ...shadows.card,
  },
  kicker: { fontFamily: fonts.bold, fontSize: 12.5, letterSpacing: 1, textTransform: 'uppercase', color: colors.vermilionDeep },
  codeBig: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 50,
    lineHeight: 56,
    letterSpacing: 6,
    color: colors.ink,
    marginTop: 6,
  },
  codeMeta: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19, color: colors.inkSoft, marginTop: 2 },
  copyRow: { gap: 10, marginTop: 16, alignSelf: 'stretch' },
  codeFine: { fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 17, color: colors.inkSoft, marginTop: 12, textAlign: 'center' },
  flex: { flex: 1 },
});
