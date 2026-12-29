import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import type { FeedItem, PracticeFeedItem } from '@/api/contracts';
import { Avatar, Badge, Btn, Card, Txt } from '@/components/ui';
import { CameraIcon } from '@/components/icons';
import { colors, fonts, shadows } from '@/theme/tokens';
import { eventLabel } from '@/lib/format';
import { finePrintFor } from './crewUtils';

export interface CrewActionHandlers {
  witnessBusyId: string | null;
  cheeringId: string | null;
  onVouch: (proofId: string) => void;
  onFlag: (item: FeedItem) => void;
  onCheer: (proofId: string) => void;
}

/** Shared Vouch / Flag / Cheer row for update cards and the person story sheet. */
export function CrewUpdateActions({ item, ...handlers }: CrewActionHandlers & { item: FeedItem }) {
  const hasAny =
    item.vouchedByDisplayName ||
    item.myWitnessAction ||
    item.canVouch ||
    item.canFlag ||
    item.canCheer ||
    item.cheerCount > 0 ||
    item.cheeredByMe;
  if (!hasAny) return null;
  return (
    <View style={styles.foot}>
      {item.vouchedByDisplayName ? (
        <Txt variant="tiny" style={styles.flex} numberOfLines={1}>
          Vouched by {item.vouchedByDisplayName}
        </Txt>
      ) : item.myWitnessAction ? (
        <Txt variant="tiny" style={styles.flex} numberOfLines={1}>
          You {item.myWitnessAction === 'vouch' ? 'vouched for' : 'flagged'} this proof.
        </Txt>
      ) : (
        <View style={styles.flex} />
      )}
      {item.canVouch ? (
        <Btn
          label={handlers.witnessBusyId === item.proofId ? 'Vouching…' : 'Vouch'}
          variant="leaf"
          size="sm"
          full={false}
          loading={handlers.witnessBusyId === item.proofId}
          onPress={() => handlers.onVouch(item.proofId)}
        />
      ) : null}
      {item.canFlag ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => handlers.onFlag(item)}
          disabled={handlers.witnessBusyId !== null}
          hitSlop={8}
          style={{ paddingHorizontal: 4, paddingVertical: 6 }}
        >
          <Text style={styles.flagLink}>Flag</Text>
        </Pressable>
      ) : null}
      {item.canCheer ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Cheer ${item.displayName}`}
          onPress={() => handlers.onCheer(item.proofId)}
          disabled={handlers.cheeringId === item.proofId}
          style={({ pressed }) => [styles.cheerBtn, pressed && { opacity: 0.85 }]}
        >
          {handlers.cheeringId === item.proofId ? (
            <ActivityIndicator size="small" color={colors.ink} />
          ) : (
            <Text style={styles.cheerText}>
              Cheer{item.cheerCount > 0 ? ` · ${item.cheerCount}` : ''}
            </Text>
          )}
        </Pressable>
      ) : item.cheerCount > 0 || item.cheeredByMe ? (
        <Text style={styles.cheeredText}>
          {item.cheerCount}
          {item.cheeredByMe ? ' · You cheered' : ' cheers'}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Painted photo frame for a Crew update (also used in the person sheet). If the signed URL
 * fails to load, quietly falls back to a painted paper panel in the same frame.
 */
export function CrewPhotoFrame({
  photoUrl,
  height = 136,
  testID,
}: {
  photoUrl: string;
  height?: number;
  testID?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = failedUrl === photoUrl;
  return (
    <View style={[styles.photoFrame, { height }]} testID={testID}>
      {failed ? (
        <View style={styles.photoFallback}>
          <CameraIcon size={30} color={colors.ink} />
        </View>
      ) : (
        <Image
          source={{ uri: photoUrl }}
          style={styles.photoImage}
          resizeMode="cover"
          onError={() => setFailedUrl(photoUrl)}
        />
      )}
    </View>
  );
}

/**
 * One Crew update card with playing-card framing: ink outline, inner frame line, header
 * (avatar/name/score), optional practice photo, quote, fine print and shared actions.
 */
export function CrewUpdateCard({
  item,
  onPress,
  actions,
}: {
  item: FeedItem;
  onPress?: (item: FeedItem) => void;
  actions?: CrewActionHandlers | null;
}) {
  const fine = finePrintFor(item);
  const quote = (item.quote || item.transcript || '').trim();
  return (
    <View style={styles.wrap}>
      <Card tone="cream" style={styles.card}>
        <Pressable
          accessibilityRole={onPress ? 'button' : undefined}
          accessibilityLabel={onPress ? `${item.displayName} update` : undefined}
          onPress={onPress ? () => onPress(item) : undefined}
          disabled={!onPress}
          style={({ pressed }) => (pressed && onPress ? { opacity: 0.92 } : null)}
        >
          <View style={styles.head}>
            <View style={styles.avatarRing}>
              <Avatar name={item.displayName} color={item.avatarColor} size={36} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.name} numberOfLines={1}>
                {item.displayName}
                {item.isMe ? ' ' : ''}
                {item.isMe ? '(you)' : ''}
              </Text>
              <Text style={styles.meta} numberOfLines={1}>
                {item.skillName ?? 'Skill'} · {eventLabel(item.event)}
              </Text>
            </View>
            {item.proofScore != null ? (
              <View style={styles.scoreBadge}>
                <Text style={styles.scoreText}>{item.proofScore.toFixed(1)}</Text>
              </View>
            ) : (
              <Badge
                label={
                  item.status === 'needs_witness'
                    ? 'Needs a Crewmate'
                    : item.status === 'scored'
                      ? 'Scored'
                      : 'Pending'
                }
                tone="neutral"
              />
            )}
          </View>
          {item.photoUrl ? (
            <CrewPhotoFrame
              photoUrl={item.photoUrl}
              height={136}
              testID={`crew-update-photo-${item.proofId}`}
            />
          ) : null}
          {quote ? (
            <View style={styles.quote}>
              <Text style={styles.quoteText}>“{quote}”</Text>
            </View>
          ) : null}
          {fine ? <Text style={styles.fine}>{fine}</Text> : null}
        </Pressable>
        {actions ? <CrewUpdateActions item={item} {...actions} /> : null}
        <View pointerEvents="none" style={styles.cardInnerLine} />
      </Card>
    </View>
  );
}

/** Painted playing-card shell for a practice-log update (no proof score or actions). */
export function PracticeUpdateCard({
  item,
  onPress,
}: {
  item: PracticeFeedItem;
  onPress?: () => void;
}) {
  const note = (item.note ?? '').trim();
  return (
    <View style={styles.wrap}>
      <Card tone="cream" style={styles.card}>
        <Pressable
          accessibilityRole={onPress ? 'button' : undefined}
          accessibilityLabel={onPress ? `${item.displayName} practice update` : undefined}
          onPress={onPress}
          disabled={!onPress}
          style={({ pressed }) => (pressed && onPress ? { opacity: 0.92 } : null)}
        >
          <View style={styles.head}>
            <View style={styles.avatarRing}>
              <Avatar name={item.displayName} color={item.avatarColor} size={36} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.name} numberOfLines={1}>
                {item.displayName}
                {item.isMe ? ' ' : ''}
                {item.isMe ? '(you)' : ''}
              </Text>
              <Text style={styles.meta} numberOfLines={1}>
                {item.skillName ?? 'Skill'}
              </Text>
            </View>
            <View style={styles.loggedPill}>
              <Text style={styles.loggedText}>{`Logged ${item.minutes} min`}</Text>
            </View>
          </View>
          {item.photoUrl ? (
            <CrewPhotoFrame
              photoUrl={item.photoUrl}
              height={136}
              testID={`crew-practice-photo-${item.checkinId}`}
            />
          ) : null}
          {note ? (
            <View style={styles.quote}>
              <Text style={styles.quoteText}>“{note}”</Text>
            </View>
          ) : null}
          <Text style={styles.fine}>
            {item.isBonus ? 'Practice logged · Bonus' : 'Practice logged'}
          </Text>
        </Pressable>
        <View pointerEvents="none" style={styles.cardInnerLine} />
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { alignSelf: 'stretch' },
  card: {
    padding: 16,
    borderRadius: 20,
    borderWidth: 2,
    ...shadows.card,
  },
  cardInnerLine: {
    position: 'absolute',
    top: 5,
    left: 5,
    right: 5,
    bottom: 5,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: 'rgba(39,40,56,0.22)',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatarRing: {
    borderWidth: 1.5,
    borderRadius: 22,
    padding: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
  },
  name: { fontFamily: fonts.semibold, fontSize: 15.5, lineHeight: 20, color: colors.ink, flexShrink: 1 },
  meta: { fontFamily: fonts.body, fontSize: 12.5, lineHeight: 17, color: colors.inkSoft, marginTop: 1 },
  scoreBadge: {
    minWidth: 46,
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.mint,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  scoreText: { fontFamily: fonts.display, fontWeight: '700', fontSize: 18, lineHeight: 21, color: colors.ink },
  loggedPill: {
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 12,
    backgroundColor: colors.butter,
    paddingHorizontal: 10,
    paddingVertical: 5,
    alignItems: 'center',
    ...shadows.cardSmall,
  },
  loggedText: { fontFamily: fonts.display, fontWeight: '700', fontSize: 12.5, color: colors.ink },
  photoFrame: {
    marginTop: 12,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
    overflow: 'hidden',
  },
  photoImage: { width: '100%', height: '100%' },
  photoFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.paper,
  },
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
  foot: { flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 10 },
  flagLink: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.vermilionDeep, textDecorationLine: 'underline' },
  cheerBtn: {
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 12,
    backgroundColor: colors.butter,
    paddingHorizontal: 12,
    paddingVertical: 7,
    minWidth: 78,
    alignItems: 'center',
    ...shadows.cardSmall,
  },
  cheerText: { fontFamily: fonts.display, fontWeight: '700', fontSize: 13.5, color: colors.ink },
  cheeredText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.inkSoft },
});
