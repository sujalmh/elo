/**
 * Pure layer math for PlayingCardDeck. Kept React-free so the stacking rules can be
 * unit-tested without a renderer.
 *
 * Layer meanings:
 *   0 = front card (interactive, unclipped, natural height)
 *   1 = next card (depth 1)
 *   2 = last swiped / back card (depth 2, only when there are at least 3 cards)
 *   3 = hidden (mounted only so its height can be measured)
 *
 * A one-card deck renders one card. A two-card deck renders the front + one back layer
 * (never a third synthetic layer). Three or more cards render front + two back layers.
 */
export type DeckLayer = 0 | 1 | 2 | 3;

export function deckOffset(index: number, activeIndex: number, count: number): number {
  if (count <= 0) return 0;
  return ((index - activeIndex) % count + count) % count;
}

export function deckLayerForOffset(offset: number, count: number): DeckLayer {
  if (count <= 0) return 3;
  if (offset === 0) return 0;
  if (count === 1) return 3;
  if (offset === 1) return 1;
  if (count >= 3 && offset === count - 1) return 2;
  return 3;
}

export function deckLayerForIndex(index: number, activeIndex: number, count: number): DeckLayer {
  return deckLayerForOffset(deckOffset(index, activeIndex, count), count);
}

export function visibleLayerCount(count: number): 0 | 1 | 2 | 3 {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  return 3;
}
