import React, { useCallback } from 'react';
import { View, useWindowDimensions } from 'react-native';
import type { FeedItem } from '@/api/contracts';
import { Card, Txt } from '@/components/ui';
import { PlayingCardDeck } from '@/components/deck/PlayingCardDeck';
import { CrewUpdateCard, PracticeUpdateCard, type CrewActionHandlers } from './CrewUpdateCard';
import type { CrewUpdateEntry } from './crewUtils';

/**
 * Stacked playing-card deck of Crew update cards (same swipe-to-reveal rhythm as Today's
 * skill deck): card width = window - 40 (centered with even gutters), swipe left to peel the
 * top card and reveal the next update. Proof updates and practice logs share the deck.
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
  items: CrewUpdateEntry[];
  solo?: boolean;
  testID: string;
  /** Per-card prefix so each card is `${cardTestIDPrefix}-${key}`. */
  cardTestIDPrefix: string;
  onCardPress?: (userId: string) => void;
  actionsFor?: (item: FeedItem) => CrewActionHandlers | null;
  emptyMessage?: string;
}) {
  const { width: windowWidth } = useWindowDimensions();
  const cardWidth = Math.max(260, windowWidth - 40);
  const firstKey = items[0]?.key ?? '';
  const keyExtractor = useCallback((item: CrewUpdateEntry) => item.key, []);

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
      resetKey={firstKey}
      testID={testID}
      cardTestIDPrefix={cardTestIDPrefix}
      renderCard={(entry) =>
        entry.kind === 'proof' ? (
          <CrewUpdateCard
            item={entry.proof}
            onPress={onCardPress ? () => onCardPress(entry.proof.userId) : undefined}
            actions={actionsFor ? actionsFor(entry.proof) : null}
          />
        ) : (
          <PracticeUpdateCard
            item={entry.practice}
            onPress={onCardPress ? () => onCardPress(entry.practice.userId) : undefined}
          />
        )
      }
    />
  );
}
