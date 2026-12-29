import React from 'react';
import {
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import type { CrewMemberView } from '@/api/contracts';
import { Avatar, Badge, Sheet, Txt } from '@/components/ui';
import { colors, fonts } from '@/theme/tokens';
import { CrewPhotoFrame, CrewUpdateActions, type CrewActionHandlers } from './CrewUpdateCard';
import { finePrintFor, type CrewUpdateEntry, type MemberDayStatus } from './crewUtils';

/** Person story sheet: big avatar + name + role, skill + status, quote and actions. */
export function CrewPersonSheet({
  member,
  status,
  entry,
  handlers,
  onClose,
}: {
  member: CrewMemberView | null;
  status: MemberDayStatus | null;
  entry: CrewUpdateEntry | null;
  handlers: CrewActionHandlers | null;
  onClose: () => void;
}) {
  const proofItem = entry?.kind === 'proof' ? entry.proof : null;
  const practice = entry?.kind === 'practice' ? entry.practice : null;
  const quote = (proofItem?.quote || proofItem?.transcript || practice?.note || '').trim();
  const fine = proofItem
    ? finePrintFor(proofItem)
    : practice
      ? practice.isBonus
        ? 'Practice logged · Bonus'
        : 'Practice logged'
      : null;
  const skillName = practice?.skillName ?? member?.skillName ?? 'Skill';
  return (
    <Sheet fit visible={member !== null} onClose={onClose} title="Update">
      {member && status ? (
        <View testID="crew-person-sheet">
          <View style={styles.head}>
            <View style={[styles.ring, { borderColor: status.ringColor }]}>
              <View style={styles.inkRing}>
                <Avatar name={member.displayName} color={member.avatarColor} size={62} />
              </View>
            </View>
            <View style={styles.flex}>
              <Text style={styles.name} numberOfLines={1}>
                {member.displayName}
                {member.isMe ? ' ' : ''}
                {member.isMe ? '(you)' : ''}
              </Text>
              <Text style={styles.meta} numberOfLines={1}>
                {member.role === 'admin' ? 'Admin' : 'Member'}
              </Text>
            </View>
          </View>
          <View style={styles.metaRow}>
            <Txt variant="bodyMedium" style={styles.flex} numberOfLines={1}>
              {skillName}
            </Txt>
            <Badge label={status.badge} tone={status.tone} />
          </View>
          {practice ? (
            <View testID="crew-person-practice">
              <View style={styles.practiceRow}>
                <Badge label={`Logged ${practice.minutes} min`} tone="indigo" />
              </View>
              {practice.photoUrl ? (
                <CrewPhotoFrame
                  photoUrl={practice.photoUrl}
                  height={160}
                  testID={`crew-person-photo-${practice.checkinId}`}
                />
              ) : null}
              {quote ? (
                <View style={styles.quote}>
                  <Text style={styles.quoteText}>“{quote}”</Text>
                </View>
              ) : null}
              {fine ? <Text style={styles.fine}>{fine}</Text> : null}
            </View>
          ) : (
            <>
              {proofItem?.photoUrl ? (
                <CrewPhotoFrame
                  photoUrl={proofItem.photoUrl}
                  height={160}
                  testID={`crew-person-photo-${proofItem.proofId}`}
                />
              ) : null}
              {quote ? (
                <View style={styles.quote}>
                  <Text style={styles.quoteText}>“{quote}”</Text>
                </View>
              ) : null}
              {fine ? <Text style={styles.fine}>{fine}</Text> : null}
              {proofItem && handlers ? <CrewUpdateActions item={proofItem} {...handlers} /> : null}
            </>
          )}
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  ring: {
    borderWidth: 2.5,
    borderRadius: 999,
    padding: 2,
    backgroundColor: colors.cream,
  },
  inkRing: {
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 999,
    padding: 1.5,
    backgroundColor: colors.cream,
  },
  name: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 22,
    lineHeight: 27,
    color: colors.ink,
  },
  meta: { fontFamily: fonts.body, fontSize: 12.5, lineHeight: 17, color: colors.inkSoft, marginTop: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  practiceRow: { flexDirection: 'row', alignItems: 'center', marginTop: 14 },
  quote: {
    alignSelf: 'stretch',
    backgroundColor: colors.paper,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderLeftWidth: 5,
    borderLeftColor: colors.butter,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginTop: 12,
  },
  quoteText: { fontFamily: fonts.displayItalic, fontSize: 15.5, lineHeight: 21, color: colors.ink },
  fine: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, color: colors.inkSoft, marginTop: 8 },
});
