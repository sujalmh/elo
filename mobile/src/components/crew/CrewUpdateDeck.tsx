import React, { useEffect, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import type { FeedItem } from '@/api/contracts';
import { Card, Txt } from '@/components/ui';
import { colors } from '@/theme/tokens';
import { CrewUpdateCard, type CrewActionHandlers } from './CrewUpdateCard';

const CARD_GAP = 12;

/**
 * Horizontal snapping deck of Crew update cards (same rhythm as Today's skill deck):
 * card width = window - 40 - 28 so the next card peeks 28pt at the right edge.
 */
export function CrewUpdateDeck({
  items,
  solo = false,
  testID,
  cardTestIDPrefix,
  onCardPress,
  actionsFor,
  emptyMessage,
}: {
  items: FeedItem[];
  solo?: boolean;
  testID: string;
  /** Per-card prefix so each card is `${cardTestIDPrefix}-${proofId}`. */
  cardTestIDPrefix: string;
  onCardPress?: (item: FeedItem) => void;
  actionsFor?: (item: FeedItem) => CrewActionHandlers | null;
  emptyMessage?: string;
}) {
  const { width: windowWidth } = useWindowDimensions();
  const cardWidth = Math.max(260, windowWidth - 40 - 28);
  const [index, setIndex] = useState(0);
  const deckRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const firstProofId = items[0]?.proofId ?? '';

  // A new first card resets the deck back to the first page.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setIndex(0);
      deckRef.current?.scrollTo({ x: 0, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [firstProofId]);

  const onDeckScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(event.nativeEvent.contentOffset.x / (cardWidth + CARD_GAP));
    const clamped = Math.max(0, Math.min(items.length - 1, next));
    setIndex((prev) => (prev === clamped ? prev : clamped));
  };

  if (items.length === 0) {
    return (
      <View testID={testID}>
        <Card tone="cream">
          <Txt variant="bodyMedium">
            {emptyMessage ?? (solo ? 'Invite a Crewmate to see updates.' : 'No updates yet today.')}
          </Txt>
        </Card>
      </View>
    );
  }

  const activeIndex = Math.min(index, items.length - 1);

  return (
    <View testID={testID}>
      <ScrollView
        ref={deckRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={cardWidth + CARD_GAP}
        snapToAlignment="start"
        decelerationRate="fast"
        style={styles.deck}
        contentContainerStyle={styles.deckContent}
        onScroll={onDeckScroll}
        scrollEventThrottle={32}
        onMomentumScrollEnd={onDeckScroll}
      >
        {items.map((item) => (
          <CrewUpdateCard
            key={item.proofId}
            item={item}
            width={cardWidth}
            testID={`${cardTestIDPrefix}-${item.proofId}`}
            onPress={onCardPress}
            actions={actionsFor ? actionsFor(item) : null}
          />
        ))}
      </ScrollView>
      {items.length > 1 ? (
        <View style={styles.dotsRow}>
          {items.map((item, i) => (
            <View key={item.proofId} style={[styles.dot, i === activeIndex && styles.dotActive]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  deck: { marginHorizontal: -20 },
  deckContent: {
    paddingHorizontal: 20,
    gap: CARD_GAP,
    paddingTop: 4,
    paddingBottom: 8,
    alignItems: 'stretch',
  },
  dotsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 2 },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.cream,
    borderWidth: 1.5,
    borderColor: colors.ink,
  },
  dotActive: {
    width: 18,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.butter,
    borderWidth: 1.5,
    borderColor: colors.ink,
  },
});
