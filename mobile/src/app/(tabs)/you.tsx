import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import { router } from 'expo-router';
import { deriveSkills, useAuth } from '@/state/auth';
import { errorMessage, isApiError } from '@/api/client';
import {
  getContact,
  getReadingOverview,
  leaveCrew,
  updateContact,
  updateProfile,
  updateReadingPrivacy,
} from '@/api/endpoints';
import { shareReminderIcs } from '@/lib/reminderIcs';
import { formatTimeLabel } from '@/lib/format';
import {
  OLLIE_LANGS,
  type ContactSettings,
  type OllieLang,
} from '@/api/contracts';
import { appLanguageOptionLabel } from '@/i18n/languages';
import { useI18n } from '@/i18n/I18nProvider';
import { isReadingSkillName } from '@/theme/skillTheme';
import { colors, fonts, layout } from '@/theme/tokens';
import {
  Avatar,
  Badge,
  Btn,
  Card,
  ErrorBanner,
  Field,
  NoticeBanner,
  Screen,
  SectionHeader,
  Sheet,
  ToggleRow,
  Txt,
} from '@/components/ui';
import { CheckIcon, ChevronRightIcon } from '@/components/icons';
import { SkeletonPulse } from '@/components/painted/Motion';
import { Wordmark } from '@/components/painted/Wordmark';

const E164_RE = /^\+[1-9]\d{7,14}$/;

function normalizePhone(raw: string): string {
  return raw.trim().replace(/[\s\-().]/g, '');
}

/** Reserves the loaded Call reminders card's shape so "Reading visibility" never jumps. */
function CallingSettingsSkeleton() {
  return (
    <SkeletonPulse testID="you-calling-skeleton">
      <View style={[styles.skelLine, { width: 96 }]} />
      <View style={styles.skelInput} />
      <View style={styles.skelHint} />
      <View style={styles.skelToggleRow}>
        <View style={styles.flex}>
          <View style={[styles.skelLine, { width: '58%' }]} />
          <View style={[styles.skelLine, { width: '94%', height: 9, marginTop: 7 }]} />
        </View>
        <View style={styles.skelSwitch} />
      </View>
      <View style={styles.skelToggleRow}>
        <View style={styles.flex}>
          <View style={[styles.skelLine, { width: '44%' }]} />
          <View style={[styles.skelLine, { width: '86%', height: 9, marginTop: 7 }]} />
        </View>
        <View style={styles.skelSwitch} />
      </View>
      <View style={[styles.skelLine, { width: '74%', height: 10, marginTop: 2 }]} />
      <View style={styles.skelButton} />
    </SkeletonPulse>
  );
}

function ReadingVisibilitySkeleton() {
  return (
    <SkeletonPulse testID="you-reading-skeleton">
      <View style={styles.skelToggleRow}>
        <View style={styles.flex}>
          <View style={[styles.skelLine, { width: '68%' }]} />
          <View style={[styles.skelLine, { width: '94%', height: 9, marginTop: 7 }]} />
        </View>
        <View style={styles.skelSwitch} />
      </View>
      <View style={styles.inlineDivider} />
      <View style={styles.skelToggleRow}>
        <View style={styles.flex}>
          <View style={[styles.skelLine, { width: '62%' }]} />
          <View style={[styles.skelLine, { width: '88%', height: 9, marginTop: 7 }]} />
        </View>
        <View style={styles.skelSwitch} />
      </View>
    </SkeletonPulse>
  );
}

export default function YouScreen() {
  const { bootstrap, refreshBootstrap, signOut, deleteAccountAndSignOut } = useAuth();
  const { setLanguage, t } = useI18n();
  const profile = bootstrap?.profile ?? null;
  const skills = useMemo(() => deriveSkills(bootstrap), [bootstrap]);

  // Profile
  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [ollieLang, setOllieLang] = useState<OllieLang>(profile?.ollieLang ?? 'en-IN');
  const [langOpen, setLangOpen] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);

  // Contact / calls
  const [contact, setContact] = useState<ContactSettings | null>(null);
  const [contactLoading, setContactLoading] = useState(true);
  const [contactLoadError, setContactLoadError] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [callConsent, setCallConsent] = useState(false);
  const [callReminders, setCallReminders] = useState(false);
  const [contactSaving, setContactSaving] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const [contactNotice, setContactNotice] = useState<string | null>(null);

  // Reading visibility (loaded from the Reading skill overview when one exists)
  const readingSkillId = useMemo(
    () => skills.find((s) => isReadingSkillName(s.name))?.id,
    [skills],
  );
  const [readingFlags, setReadingFlags] = useState<{
    skillId: string;
    shareReading: boolean;
    shareReadingPublic: boolean;
  } | null>(null);
  const readingFlagKey = readingSkillId ?? '';
  const hasReadingFlags = readingFlags?.skillId === readingFlagKey;
  const shareReading = hasReadingFlags ? readingFlags.shareReading : true;
  const shareReadingPublic = hasReadingFlags ? readingFlags.shareReadingPublic : false;
  const readingLoaded = !readingSkillId || hasReadingFlags;
  const [readingBusy, setReadingBusy] = useState<'crew' | 'public' | null>(null);
  const [readingError, setReadingError] = useState<string | null>(null);

  // Calendar reminder (.ics)
  const [icsBusy, setIcsBusy] = useState(false);
  const [icsError, setIcsError] = useState<string | null>(null);
  const [icsNotice, setIcsNotice] = useState<string | null>(null);

  // Leave Crew
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveBusy, setLeaveBusy] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);

  // Delete account
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [signOutBusy, setSignOutBusy] = useState(false);

  const loadContact = useCallback(async () => {
    setContactLoading(true);
    setContactLoadError(null);
    try {
      const res = await getContact();
      setContact(res.contact);
      setPhone(res.contact.phoneE164 ?? '');
      setCallConsent(res.contact.callConsent);
      setCallReminders(res.contact.callRemindersEnabled);
    } catch (err) {
      setContactLoadError(errorMessage(err));
    } finally {
      setContactLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    getContact()
      .then((res) => {
        if (!alive) return;
        setContact(res.contact);
        setPhone(res.contact.phoneE164 ?? '');
        setCallConsent(res.contact.callConsent);
        setCallReminders(res.contact.callRemindersEnabled);
        setContactLoadError(null);
      })
      .catch((err) => {
        if (alive) setContactLoadError(errorMessage(err));
      })
      .finally(() => {
        if (alive) setContactLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Reading visibility flags: read from the Reading skill overview when one exists.
  useEffect(() => {
    if (!readingSkillId) return undefined;
    let alive = true;
    getReadingOverview(readingSkillId)
      .then((res) => {
        if (!alive) return;
        setReadingFlags({
          skillId: readingSkillId,
          shareReading: res.shareReading,
          shareReadingPublic: res.shareReadingPublic,
        });
      })
      .catch(() => {
        if (!alive) return;
        setReadingFlags({
          skillId: readingSkillId,
          shareReading: true,
          shareReadingPublic: false,
        });
      });
    return () => {
      alive = false;
    };
  }, [readingSkillId]);

  if (!profile) {
    return (
      <Screen>
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.indigo} />
        </View>
      </Screen>
    );
  }

  const cleanName = displayName.trim().replace(/\s+/g, ' ');
  const profileChanged = cleanName !== profile.displayName || ollieLang !== profile.ollieLang;

  const saveProfile = async () => {
    if (profileBusy || !profileChanged) return;
    if (cleanName.length < 2) {
      setProfileError('Display name must be at least 2 characters.');
      return;
    }
    if (cleanName.length > 40) {
      setProfileError('Keep your display name to 40 characters or fewer.');
      return;
    }
    setProfileError(null);
    setProfileNotice(null);
    setProfileBusy(true);
    try {
      await updateProfile({
        ...(cleanName !== profile.displayName ? { displayName: cleanName } : {}),
        ...(ollieLang !== profile.ollieLang ? { ollieLang } : {}),
      });
      await refreshBootstrap();
      setLanguage(ollieLang);
      setProfileNotice('Profile saved.');
      setProfileBusy(false);
    } catch (err) {
      setProfileError(errorMessage(err));
      setProfileBusy(false);
    }
  };

  const saveContact = async () => {
    if (contactSaving) return;
    setContactError(null);
    setContactNotice(null);
    const normalized = normalizePhone(phone);
    if (normalized && !E164_RE.test(normalized)) {
      setContactError('Add a phone number in international format, like +919876543210.');
      return;
    }
    if (callConsent && !normalized) {
      setContactError('Add a phone number before giving call consent.');
      return;
    }
    setContactSaving(true);
    try {
      const res = await updateContact({
        phoneE164: normalized ? normalized : null,
        callConsent,
        callRemindersEnabled: callReminders,
      });
      setContact(res.contact);
      setPhone(res.contact.phoneE164 ?? '');
      setCallConsent(res.contact.callConsent);
      setCallReminders(res.contact.callRemindersEnabled);
      setContactNotice(
        res.contact.callable
          ? 'Calling settings saved. Call reminders are on for this number.'
          : 'Calling settings saved.',
      );
      setContactSaving(false);
    } catch (err) {
      setContactError(errorMessage(err));
      setContactSaving(false);
    }
  };

  const contactChanged = contact
    ? normalizePhone(phone) !== (contact.phoneE164 ?? '') ||
      callConsent !== contact.callConsent ||
      callReminders !== contact.callRemindersEnabled
    : false;

  const toggleReading = async (kind: 'crew' | 'public', next: boolean) => {
    if (readingBusy) return;
    setReadingError(null);
    const prev = { shareReading, shareReadingPublic };
    setReadingFlags({
      skillId: readingFlagKey,
      shareReading: kind === 'crew' ? next : prev.shareReading,
      shareReadingPublic: kind === 'public' ? next : prev.shareReadingPublic,
    });
    setReadingBusy(kind);
    try {
      const res = await updateReadingPrivacy(
        kind === 'crew' ? { shareReading: next } : { shareReadingPublic: next },
      );
      setReadingFlags({
        skillId: readingFlagKey,
        shareReading: res.shareReading,
        shareReadingPublic: res.shareReadingPublic,
      });
    } catch (err) {
      setReadingFlags({ skillId: readingFlagKey, ...prev });
      setReadingError(errorMessage(err));
    } finally {
      setReadingBusy(null);
    }
  };

  const reminderPlan = skills.find((s) => s.isSelected)?.plan ?? skills[0]?.plan ?? bootstrap?.today?.plan ?? null;
  const reminderTime = reminderPlan?.preferredTime ?? '19:30';

  const addReminderToCalendar = async () => {
    if (icsBusy) return;
    setIcsError(null);
    setIcsNotice(null);
    setIcsBusy(true);
    try {
      await shareReminderIcs();
      setIcsNotice('Reminder ready.');
    } catch (err) {
      if (isApiError(err) && err.status === 404) {
        setIcsError('Finish onboarding first so Elo has a practice plan to turn into a reminder.');
      } else {
        setIcsError(errorMessage(err));
      }
    } finally {
      setIcsBusy(false);
    }
  };

  const confirmLeaveCrew = async () => {
    if (leaveBusy) return;
    setLeaveError(null);
    setLeaveBusy(true);
    try {
      await leaveCrew();
      await refreshBootstrap();
      setLeaveOpen(false);
      router.replace('/gate');
    } catch (err) {
      setLeaveError(errorMessage(err));
      setLeaveBusy(false);
    }
  };

  const confirmSignOut = () => {
    if (signOutBusy) return;
    Alert.alert(t('Sign out of Elo?'), t('You can sign back in any time.'), [
      { text: t('Cancel'), style: 'cancel' },
      {
        text: t('Sign out'),
        style: 'destructive',
        onPress: () => {
          setSignOutBusy(true);
          void signOut().finally(() => setSignOutBusy(false));
        },
      },
    ]);
  };

  const confirmDelete = async () => {
    if (deleteBusy) return;
    if (deleteConfirm.trim().toUpperCase() !== 'DELETE') return;
    setDeleteError(null);
    setDeleteBusy(true);
    try {
      await deleteAccountAndSignOut();
      setDeleteOpen(false);
    } catch (err) {
      setDeleteError(errorMessage(err));
      setDeleteBusy(false);
    }
  };

  const memberSince = (() => {
    const d = new Date(profile.createdAt);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', month: 'short', year: 'numeric' });
  })();

  return (
    <Screen keyboard bottomPad={layout.dockBottomPad}>
      <View style={styles.topRow}>
        <Wordmark size={30} color={colors.ink} dot={colors.vermilion} />
        {memberSince ? (
          <Text style={styles.memberSince}>{`With Elo since ${memberSince}`}</Text>
        ) : null}
      </View>
      <View style={styles.headerRow}>
        <View style={styles.flex}>
          <Text style={styles.heroTitle}>You.</Text>
          <Text style={styles.heroName} numberOfLines={1}>
            {profile.displayName}
            {bootstrap?.crew ? ` · ${bootstrap.crew.name}` : ''}
          </Text>
        </View>
        <View style={styles.avatarWrap}>
          <Avatar name={profile.displayName} color={profile.avatarColor} size={58} />
        </View>
      </View>

      {/* Profile */}
      <SectionHeader title="Profile" />
      <Card tone="cream">
        {profileError ? <ErrorBanner message={profileError} /> : null}
        {profileNotice ? <NoticeBanner tone="success" message={profileNotice} /> : null}
        <Field
          label="Display name"
          value={displayName}
          onChangeText={(text) => {
            setDisplayName(text);
            setProfileNotice(null);
            if (profileError) setProfileError(null);
          }}
          maxLength={40}
          autoCapitalize="words"
          editable={!profileBusy}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`App language, ${appLanguageOptionLabel(ollieLang)}`}
          onPress={() => setLangOpen(true)}
          style={styles.rowBtn}
          hitSlop={4}
        >
          <Txt variant="bodyMedium" style={styles.flex}>
            App language
          </Txt>
          <Txt variant="label" color={colors.inkSoft}>
            {appLanguageOptionLabel(ollieLang)}
          </Txt>
          <ChevronRightIcon size={18} />
        </Pressable>
        <Btn
          label={profileBusy ? 'Saving…' : 'Save profile'}
          variant={profileChanged ? 'indigo' : 'secondary'}
          size="md"
          onPress={() => void saveProfile()}
          loading={profileBusy}
          disabled={!profileChanged}
          style={{ marginTop: layout.cardGap }}
        />
      </Card>

      {/* Calling */}
      <SectionHeader title="Call reminders" />
      <Card tone="cream">
        {contactLoading ? (
          <CallingSettingsSkeleton />
        ) : contactLoadError ? (
          <>
            <ErrorBanner message={contactLoadError} />
            <Btn label="Try again" variant="secondary" size="md" onPress={() => void loadContact()} />
          </>
        ) : (
          <>
            {contactError ? <ErrorBanner message={contactError} /> : null}
            {contactNotice ? <NoticeBanner tone="success" message={contactNotice} /> : null}
            <Field
              label="Phone number"
              value={phone}
              onChangeText={(text) => {
                setPhone(text);
                setContactNotice(null);
                if (contactError) setContactError(null);
              }}
              placeholder="+919876543210"
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              autoCorrect={false}
              editable={!contactSaving}
            />
            <ToggleRow
              title="I consent to reminder calls"
              subtitle="Calls from Elo, 8 am to 9:30 pm IST."
              value={callConsent}
              onValueChange={(next) => {
                setCallConsent(next);
                setContactNotice(null);
                if (contactError) setContactError(null);
              }}
              disabled={contactSaving}
            />
            <ToggleRow
              title="Call reminders on"
              value={callReminders}
              onValueChange={(next) => {
                setCallReminders(next);
                setContactNotice(null);
                if (contactError) setContactError(null);
              }}
              disabled={contactSaving}
            />
            {contact?.callable ? (
              <View style={styles.callStatusSlot}>
                <Badge label="Ready for calls" tone="leaf" />
              </View>
            ) : callConsent && callReminders && normalizePhone(phone) ? (
              <View style={styles.callStatusSlot}>
                <Badge label="Save to enable calls" tone="neutral" />
              </View>
            ) : null}
            <Btn
              testID="you-contact-save"
              label={contactSaving ? 'Saving…' : 'Save calls'}
              variant={contactChanged ? 'indigo' : 'secondary'}
              size="md"
              onPress={() => void saveContact()}
              loading={contactSaving}
              disabled={!contactChanged}
              style={{ marginTop: layout.cardGap }}
            />
          </>
        )}
      </Card>

      {/* Reading visibility */}
      <SectionHeader title="Reading" />
      <Card tone="cream">
        {readingError ? <ErrorBanner message={readingError} /> : null}
        {!readingLoaded ? (
          <ReadingVisibilitySkeleton />
        ) : (
          <>
            <ToggleRow
              title="Share reading with my Crew"
              value={shareReading}
              onValueChange={(next) => void toggleReading('crew', next)}
              disabled={readingBusy !== null}
            />
            <View style={styles.inlineDivider} />
            <ToggleRow
              title="Show my book on Proof Cards"
              value={shareReadingPublic}
              onValueChange={(next) => void toggleReading('public', next)}
              disabled={readingBusy !== null}
            />
          </>
        )}
      </Card>

      {/* Practice reminder (.ics) */}
      <SectionHeader title="Practice reminder" />
      <Card tone="cream">
        {icsError ? <ErrorBanner message={icsError} /> : null}
        {icsNotice ? <NoticeBanner tone="success" message={icsNotice} /> : null}
        <Pressable
          testID="you-ics-download"
          accessibilityRole="button"
          accessibilityLabel="Add practice reminder to calendar (.ics)"
          onPress={() => void addReminderToCalendar()}
          disabled={icsBusy}
          style={({ pressed }) => [styles.actionRow, pressed && { opacity: 0.8 }]}
        >
          <View style={styles.flex}>
            <Txt variant="bodyMedium">Add to calendar</Txt>
            <Txt variant="small" style={{ marginTop: 2 }}>
              {icsBusy ? 'Preparing…' : `Reminder at ${formatTimeLabel(reminderTime, t)}`}
            </Txt>
          </View>
          {icsBusy ? (
            <ActivityIndicator size="small" color={colors.indigo} />
          ) : (
            <ChevronRightIcon size={18} />
          )}
        </Pressable>
      </Card>

      {/* Your Crew */}
      {bootstrap?.crew ? (
        <>
          <SectionHeader title="Your Crew" />
          <Card tone="cream">
            <Txt variant="subhead">{bootstrap.crew.name}</Txt>
            <Txt variant="small" style={{ marginTop: 3 }}>
              {`${bootstrap.crew.memberCount} of ${bootstrap.crew.maxMembers} members`}
              {' · '}
              {bootstrap.crew.role === 'admin' ? "You're the admin" : "You're a member"}
            </Txt>
            <Btn
              testID="you-leave-crew"
              label="Leave Crew"
              variant="secondary"
              size="md"
              onPress={() => {
                setLeaveError(null);
                setLeaveOpen(true);
              }}
              style={{ marginTop: layout.cardGap }}
            />
          </Card>
        </>
      ) : null}

      {/* Account actions */}
      <SectionHeader title="Account" />
      <Card tone="cream">
        <Pressable
          accessibilityRole="button"
          onPress={confirmSignOut}
          disabled={signOutBusy}
          style={({ pressed }) => [styles.actionRow, pressed && { opacity: 0.8 }]}
        >
          <View style={styles.flex}>
            <Txt variant="bodyMedium" color={colors.vermilionDeep}>
              {signOutBusy ? 'Signing out…' : 'Sign out'}
            </Txt>
          </View>
          {signOutBusy ? (
            <ActivityIndicator size="small" color={colors.vermilionDeep} />
          ) : (
            <ChevronRightIcon size={18} color={colors.vermilionDeep} />
          )}
        </Pressable>
        <View style={styles.inlineDivider} />
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setDeleteConfirm('');
            setDeleteError(null);
            setDeleteOpen(true);
          }}
          style={({ pressed }) => [styles.actionRow, pressed && { opacity: 0.8 }]}
        >
          <View style={styles.flex}>
            <Txt variant="bodyMedium" color={colors.vermilionDeep}>
              Delete account
            </Txt>
          </View>
          <ChevronRightIcon size={18} color={colors.vermilionDeep} />
        </Pressable>
      </Card>

      {/* Language sheet */}
      <Sheet fit visible={langOpen} onClose={() => setLangOpen(false)} title="App language">
        {OLLIE_LANGS.map((lang) => {
          const selected = lang === ollieLang;
          return (
            <Pressable
              key={lang}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => {
                setOllieLang(lang);
                setLanguage(lang);
                setProfileNotice(null);
                setProfileError(null);
                setLangOpen(false);
                if (lang !== profile.ollieLang) {
                  /* Persist immediately so the choice survives an app restart even without Save profile. */
                  void updateProfile({ ollieLang: lang })
                    .then(() => refreshBootstrap())
                    .catch((err) => {
                      setProfileError(errorMessage(err));
                    });
                }
              }}
              style={[styles.langOption, selected && styles.langOptionOn]}
            >
              <Txt variant="bodyMedium" style={styles.flex}>
                {appLanguageOptionLabel(lang)}
              </Txt>
              {selected ? <CheckIcon size={18} /> : null}
            </Pressable>
          );
        })}
      </Sheet>

      {/* Leave Crew confirm sheet */}
      <Sheet
        fit
        visible={leaveOpen}
        onClose={() => {
          if (!leaveBusy) setLeaveOpen(false);
        }}
        title={bootstrap?.crew ? `Leave ${bootstrap.crew.name}?` : 'Leave your Crew?'}
        footer={
          <>
            {leaveError ? <ErrorBanner message={leaveError} /> : null}
            <Btn
              testID="you-leave-crew-confirm"
              label={leaveBusy ? 'Leaving Crew…' : 'Leave Crew'}
              variant="danger"
              onPress={() => void confirmLeaveCrew()}
              loading={leaveBusy}
            />
          </>
        }
      >
        <Txt variant="body">
          You&apos;ll lose access to this Crew&apos;s feed and boards. Your practice data stays.
        </Txt>
        <Btn
          label="Stay"
          variant="secondary"
          size="md"
          onPress={() => setLeaveOpen(false)}
          disabled={leaveBusy}
          style={{ marginTop: layout.cardGap }}
        />
      </Sheet>

      {/* Delete account sheet */}
      <Sheet
        fit
        visible={deleteOpen}
        onClose={() => {
          if (!deleteBusy) setDeleteOpen(false);
        }}
        title="Delete your account?"
        footer={
          <>
            {deleteError ? <ErrorBanner message={deleteError} /> : null}
            <Btn
              testID="you-delete-confirm"
              label={deleteBusy ? 'Deleting…' : 'Delete account'}
              variant="danger"
              onPress={() => void confirmDelete()}
              loading={deleteBusy}
              disabled={deleteConfirm.trim().toUpperCase() !== 'DELETE'}
            />
          </>
        }
      >
        <Txt variant="body">
          This deletes your profile, logs, proofs and settings. It cannot be undone.
        </Txt>
        <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 10 }}>
          Type DELETE to confirm.
        </Txt>
        <Field
          testID="you-delete-input"
          value={deleteConfirm}
          onChangeText={(text) => {
            setDeleteConfirm(text);
            if (deleteError) setDeleteError(null);
          }}
          placeholder="DELETE"
          autoCapitalize="characters"
          autoCorrect={false}
          editable={!deleteBusy}
          style={{ marginTop: layout.cardGap }}
        />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centerBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4, marginBottom: 12 },
  memberSince: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, color: colors.inkSoft },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  avatarWrap: { marginTop: 2 },
  heroTitle: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 38,
    lineHeight: 42,
    letterSpacing: -0.8,
    color: colors.ink,
  },
  heroName: { fontFamily: fonts.medium, fontSize: 15.5, lineHeight: 21, color: colors.inkSoft, marginTop: 2 },
  rowBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, minHeight: 44 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  callStatusSlot: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },

  /* Loading skeletons that mirror the loaded cards (no layout jump) */
  skelLine: { height: 12, borderRadius: 6, backgroundColor: 'rgba(27,26,47,0.14)' },
  skelHint: { width: 152, height: 9, borderRadius: 5, backgroundColor: 'rgba(27,26,47,0.10)', marginTop: 8 },
  skelInput: {
    height: 50,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: 'rgba(27,26,47,0.06)',
    marginTop: 8,
    marginBottom: 12,
  },
  skelToggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72, paddingVertical: 10 },
  skelSwitch: { width: 50, height: 30, borderRadius: 15, backgroundColor: 'rgba(27,26,47,0.14)' },
  skelButton: { height: 46, borderRadius: 16, backgroundColor: 'rgba(27,26,47,0.12)', marginTop: 12 },
  inlineDivider: { height: 1.5, backgroundColor: 'rgba(27,26,47,0.10)', marginVertical: 2 },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  langOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'transparent',
    marginBottom: 4,
  },
  langOptionOn: { backgroundColor: colors.butterSoft, borderColor: 'rgba(232,180,92,0.45)' },
});
