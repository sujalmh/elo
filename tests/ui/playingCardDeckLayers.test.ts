import { describe, expect, it } from 'vitest';
import {
  deckLayerForIndex,
  deckLayerForOffset,
  deckOffset,
  visibleLayerCount,
  type DeckLayer,
} from '../../mobile/src/components/deck/deckLayers';

function layersForCount(count: number, activeIndex = 0): DeckLayer[] {
  return Array.from({ length: count }, (_, index) => deckLayerForIndex(index, activeIndex, count));
}

describe('PlayingCardDeck layer math', () => {
  it('renders one card for a single-card deck', () => {
    expect(layersForCount(1)).toEqual([0]);
    expect(visibleLayerCount(1)).toBe(1);
  });

  it('renders front + one back layer for two cards (never a third layer)', () => {
    expect(layersForCount(2)).toEqual([0, 1]);
    expect(layersForCount(2, 1)).toEqual([1, 0]);
    expect(visibleLayerCount(2)).toBe(2);
  });

  it('renders front + two back layers for three or more cards', () => {
    expect(layersForCount(3)).toEqual([0, 1, 2]);
    expect(layersForCount(3, 1)).toEqual([2, 0, 1]);
    expect(visibleLayerCount(3)).toBe(3);
    expect(visibleLayerCount(5)).toBe(3);
  });

  it('assigns next (offset 1) and back (offset count - 1) and hides the rest for 4+ cards', () => {
    expect(layersForCount(4)).toEqual([0, 1, 3, 2]);
    expect(layersForCount(5)).toEqual([0, 1, 3, 3, 2]);
  });

  it('wraps offsets cyclically for any active index', () => {
    expect(deckOffset(0, 4, 4)).toBe(0);
    expect(deckOffset(1, 4, 4)).toBe(1);
    expect(deckOffset(4, 4, 4)).toBe(0);
    expect(deckLayerForOffset(3, 4)).toBe(2);
    expect(deckLayerForIndex(3, 2, 4)).toBe(1);
  });

  it('returns empty/hidden layers for an empty deck', () => {
    expect(layersForCount(0)).toEqual([]);
    expect(visibleLayerCount(0)).toBe(0);
    expect(deckLayerForOffset(0, 0)).toBe(3);
  });
});
