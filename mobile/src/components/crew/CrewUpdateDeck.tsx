import React, { useCallback } from 'react';
import { View, useWindowDimensions } from 'react-native';
import type { FeedItem } from '@/api/contracts';
import { Card, Txt } from '@/components/ui';
import { PlayingCardDeck } from '@/components/deck/PlayingCardDeck';
import { CrewUpdateCard, type CrewActionHandlers } from './CrewUpdateCard';

/**
 * Stacked playing-card deck of Crew update cards (same swipe-to-reveal rhythm as Today's
 * skill deck): card width = window - 40 (centered with even gutters), swipe left to peel the
 * top card and reveal the next update.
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
  const cardWidth = Math.max(260, windowWidth - 40);
  const firstProofId = items[0]?.proofId ?? '';
  const keyExtractor = useCallback((item: FeedItem) => item.proofId, []);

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

  return (
    <PlayingCardDeck
      data={items}
      keyExtractor={keyExtractor}
      cardWidth={cardWidth}
      resetKey={firstProofId}
      testID={testID}
      cardTestIDPrefix={cardTestIDPrefix}
      renderCard={(item) => (
        <CrewUpdateCard
          item={item}
          onPress={onCardPress}
          actions={actionsFor ? actionsFor(item) : null}
        />
      )}
    />
  );
}
