import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { FeedItem } from '@/api/contracts';
import { Avatar, Badge, Btn, Card, Txt } from '@/components/ui';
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
 * One Crew update card: avatar + name (+ you), `skill · event`, score badge, quote, fine print
 * and the shared actions row. Used inside the swipeable deck on Crew and Today.
 */
export function CrewUpdateCard({
  item,
  width,
  testID,
  onPress,
  actions,
}: {
  item: FeedItem;
  width: number;
  testID?: string;
  onPress?: (item: FeedItem) => void;
  actions?: CrewActionHandlers | null;
}) {
  const fine = finePrintFor(item);
  const quote = (item.quote || item.transcript || '').trim();
  return (
    <View style={[styles.wrap, { width }]} testID={testID}>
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
                {item.isMe ? ' (you)' : ''}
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
          {quote ? (
            <View style={styles.quote}>
              <Text style={styles.quoteText}>“{quote}”</Text>
            </View>
          ) : null}
          {fine ? <Text style={styles.fine}>{fine}</Text> : null}
        </Pressable>
        {actions ? <CrewUpdateActions item={item} {...actions} /> : null}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { alignSelf: 'stretch' },
  card: { flex: 1, padding: 13 },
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
  quote: {
    alignSelf: 'stretch',
    backgroundColor: colors.paper,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderLeftWidth: 5,
    borderLeftColor: colors.butter,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 10,
  },
  quoteText: { fontFamily: fonts.displayItalic, fontSize: 15.5, lineHeight: 21, color: colors.ink },
  fine: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, color: colors.inkSoft, marginTop: 8 },
  foot: { flexDirection: 'row', alignItems: 'center', marginTop: 10, gap: 10 },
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
