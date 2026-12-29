'use client';

import { useCallback } from 'react';
import { PAGES, type FeedItem } from '@/lib/contracts';
import { PlayingCardDeck } from '@/components/deck/PlayingCardDeck';
import {
  CrewUpdateCard,
  PracticeUpdateCard,
  type CrewActionHandlers,
} from './CrewUpdateCard';
import { canOpenCrewReceipt, type CrewUpdateEntry } from './crewUtils';
import cardStyles from './CrewUpdateCard.module.css';

export interface CrewUpdateDeckProps {
  items: CrewUpdateEntry[];
  solo?: boolean;
  /** Dev preview: receipts only link for fixture proofs with preview routes. */
  preview?: boolean;
  testId: string;
  /** Per-card prefix so each card is `${cardTestIdPrefix}-${key}`. */
  cardTestIdPrefix: string;
  /** Prefix for card action test ids (Vouch / Flag / Cheer / receipt). */
  actionTestIdPrefix?: string;
  onCardPress?: (userId: string) => void;
  actionsFor?: (item: FeedItem) => CrewActionHandlers | null;
  emptyMessage?: string;
  className?: string;
}

/**
 * Stacked playing-card deck of Crew update cards (same swipe-to-reveal rhythm as
 * Today's skill deck). Proof updates and practice logs share the deck.
 */
export function CrewUpdateDeck({
  items,
  solo = false,
  preview = false,
  testId,
  cardTestIdPrefix,
  actionTestIdPrefix = 'crew-update',
  onCardPress,
  actionsFor,
  emptyMessage,
  className,
}: CrewUpdateDeckProps) {
  const firstKey = items[0]?.key ?? '';
  const keyExtractor = useCallback((item: CrewUpdateEntry) => item.key, []);

  if (items.length === 0) {
    return (
      <div className={className} data-testid={testId}>
        <div className={cardStyles.emptyCard}>
          <p className={cardStyles.emptyText}>
            {emptyMessage ?? (solo ? 'Invite a Crewmate to see updates.' : 'No updates yet today.')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <PlayingCardDeck
      data={items}
      keyExtractor={keyExtractor}
      resetKey={firstKey}
      ariaLabel="Crew updates"
      prevLabel="Previous update"
      nextLabel="Next update"
      testId={testId}
      cardTestIdPrefix={cardTestIdPrefix}
      className={className}
      renderCard={(entry) =>
        entry.kind === 'proof' ? (
          <CrewUpdateCard
            item={entry.proof}
            preview={preview}
            onPress={onCardPress ? () => onCardPress(entry.proof.userId) : undefined}
            actions={actionsFor ? actionsFor(entry.proof) : null}
            receiptHref={
              canOpenCrewReceipt(entry.proof, preview) ? PAGES.receipt(entry.proof.proofId) : null
            }
            testIdPrefix={actionTestIdPrefix}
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
