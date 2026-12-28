import React from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import type { CrewMemberView, DailyBoard } from '@/api/contracts';
import { Avatar } from '@/components/ui';
import { colors, fonts } from '@/theme/tokens';
import { firstNameOf, memberDayStatus, sortMembersYouFirst } from './crewUtils';

/** Horizontal story circles (you first), shared by the Crew tab and Today's Crew block. */
export function CrewStories({
  members,
  todayBoard,
  onSelectMember,
  testID,
  storyTestIDPrefix,
}: {
  members: CrewMemberView[];
  todayBoard: DailyBoard;
  onSelectMember: (userId: string) => void;
  /** ScrollView testID, e.g. `crew-stories` or `today-crew-stories`. */
  testID: string;
  /** Per-circle prefix so each is `${storyTestIDPrefix}-${userId}`. */
  storyTestIDPrefix: string;
}) {
  const ordered = sortMembersYouFirst(members);
  if (ordered.length === 0) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      testID={testID}
      style={styles.scroll}
      contentContainerStyle={styles.content}
    >
      {ordered.map((member) => {
        const status = memberDayStatus(member.userId, todayBoard);
        return (
          <Pressable
            key={member.userId}
            testID={`${storyTestIDPrefix}-${member.userId}`}
            accessibilityRole="button"
            accessibilityLabel={`${member.displayName} update`}
            onPress={() => onSelectMember(member.userId)}
            style={({ pressed }) => [styles.item, pressed && { opacity: 0.85 }]}
          >
            <View style={[styles.ring, { borderColor: status.ringColor }]}>
              <View style={styles.inkRing}>
                <Avatar name={member.displayName} color={member.avatarColor} size={48} />
              </View>
            </View>
            <Text style={styles.name} numberOfLines={1}>
              {firstNameOf(member.displayName)}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { marginTop: 2 },
  content: { gap: 14, paddingVertical: 2, paddingRight: 6 },
  item: { alignItems: 'center', width: 66 },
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
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    lineHeight: 15,
    color: colors.ink,
    marginTop: 5,
    maxWidth: 62,
    textAlign: 'center',
  },
});
