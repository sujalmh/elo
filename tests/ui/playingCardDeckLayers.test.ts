import { describe, expect, it } from 'vitest';
import {
  DECK_POSES,
  DECK_WRAP_ENTER,
  deckCardVisual,
  deckDragEndpoints,
  deckInterpolatePose,
  deckLayerForIndex,
  deckLayerForOffset,
  deckOffset,
  deckRestPoseForLayer,
  deckRoleForIndex,
  deckWrapEnterPose,
  visibleLayerCount,
  type DeckLayer,
  type DeckPose,
  type DeckRole,
} from '../../mobile/src/components/deck/deckLayers';

function layersForCount(count: number, activeIndex = 0): DeckLayer[] {
  return Array.from({ length: count }, (_, index) => deckLayerForIndex(index, activeIndex, count));
}

function rolesForCount(count: number, activeIndex = 0): DeckRole[] {
  return Array.from({ length: count }, (_, index) => deckRoleForIndex(index, activeIndex, count).role);
}

function expectPoseClose(actual: DeckPose, expected: DeckPose) {
  expect(actual.translateX).toBeCloseTo(expected.translateX, 5);
  expect(actual.translateY).toBeCloseTo(expected.translateY, 5);
  expect(actual.scale).toBeCloseTo(expected.scale, 5);
  expect(actual.rotate).toBeCloseTo(expected.rotate, 5);
  expect(actual.opacity).toBeCloseTo(expected.opacity, 5);
  expect(actual.coverOpacity).toBeCloseTo(expected.coverOpacity, 5);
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

describe('PlayingCardDeck role mapping and z-order', () => {
  it('maps roles and stacking for counts 1–5 at rest', () => {
    expect(rolesForCount(1)).toEqual(['front']);
    expect(rolesForCount(2)).toEqual(['front', 'next']);
    expect(rolesForCount(3)).toEqual(['front', 'next', 'back']);
    expect(rolesForCount(4)).toEqual(['front', 'next', 'preLayer1', 'fadingBack']);
    expect(rolesForCount(5)).toEqual(['front', 'next', 'preLayer1', 'hidden', 'fadingBack']);

    const zFor = (count: number) =>
      Array.from({ length: count }, (_, index) => deckRoleForIndex(index, 0, count).zIndex);
    expect(zFor(2)).toEqual([4, 3]);
    expect(zFor(3)).toEqual([4, 3, 1]);
    expect(zFor(4)).toEqual([4, 3, 2, 1]);
    expect(zFor(5)).toEqual([4, 3, 2, 0, 1]);
  });

  it('identifies preLayer1, fadingBack and wrapped by cyclic offset for 4+ cards', () => {
    // active = 3 of 4: offset 2 is index 1, offset count-1 is index 2.
    expect(deckRoleForIndex(1, 3, 4).role).toBe('preLayer1');
    expect(deckOffset(1, 3, 4)).toBe(2);
    expect(deckRoleForIndex(2, 3, 4).role).toBe('fadingBack');
    expect(deckOffset(2, 3, 4)).toBe(3);

    // After promoting to active 0, the old front (index 3) is the wrapped card at
    // offset count-1 and settles on layer 2.
    const wrapped = deckRoleForIndex(3, 0, 4, { phase: 'wrap', wrapped: true });
    expect(deckOffset(3, 0, 4)).toBe(3);
    expect(wrapped).toEqual({ role: 'wrapped', layer: 2, zIndex: 1 });

    // Count 2 wraps to layer 1; count 3 wraps to layer 2.
    expect(deckRoleForIndex(0, 1, 2, { phase: 'wrap', wrapped: true })).toEqual({
      role: 'wrapped',
      layer: 1,
      zIndex: 3,
    });
    expect(deckRoleForIndex(0, 1, 3, { phase: 'wrap', wrapped: true })).toEqual({
      role: 'wrapped',
      layer: 2,
      zIndex: 1,
    });
  });

  it('keeps 2- and 3-card drag roles unchanged', () => {
    expect(rolesForCount(2)).toEqual(['front', 'next']);
    expect(rolesForCount(3)).toEqual(['front', 'next', 'back']);

    const next2 = deckCardVisual(1, 0, 2, { phase: 'drag', progress: 1 });
    expectPoseClose(next2.pose, DECK_POSES.front);
    expect(next2.pose.coverOpacity).toBe(0);

    const back3 = deckCardVisual(2, 0, 3, { phase: 'drag', progress: 1 });
    expectPoseClose(back3.pose, DECK_POSES.layer1);
    expect(back3.pose.coverOpacity).toBe(1);
  });
});

describe('PlayingCardDeck 4+ card drag continuity', () => {
  it('animates offset 2 (preLayer1) hidden → layer1 and offset count-1 (fadingBack) layer2 → hidden', () => {
    for (const count of [4, 5]) {
      const pre = deckCardVisual(2, 0, count, { phase: 'drag', progress: 0 });
      expect(pre.role).toBe('preLayer1');
      expectPoseClose(pre.pose, DECK_POSES.hidden);
      expect(pre.pose.opacity).toBe(0);

      const preEnd = deckCardVisual(2, 0, count, { phase: 'drag', progress: 1 });
      expectPoseClose(preEnd.pose, DECK_POSES.layer1);
      expect(preEnd.pose.opacity).toBe(1);
      expect(preEnd.pose.coverOpacity).toBe(1);

      const back = deckCardVisual(count - 1, 0, count, { phase: 'drag', progress: 0 });
      expect(back.role).toBe('fadingBack');
      expectPoseClose(back.pose, DECK_POSES.layer2);
      expect(back.pose.opacity).toBe(1);

      const backEnd = deckCardVisual(count - 1, 0, count, { phase: 'drag', progress: 1 });
      expectPoseClose(backEnd.pose, DECK_POSES.hidden);
      expect(backEnd.pose.opacity).toBe(0);
      expect(backEnd.pose.coverOpacity).toBe(1);

      // During drag: front > layer1(next) > preLayer1 > fadingBack > hidden.
      const z = (index: number) => deckRoleForIndex(index, 0, count, { phase: 'drag' }).zIndex;
      expect(z(0)).toBeGreaterThan(z(1));
      expect(z(1)).toBeGreaterThan(z(2));
      expect(z(2)).toBeGreaterThan(z(count - 1));
      if (count === 5) expect(z(count - 1)).toBeGreaterThan(z(3));
    }
  });

  it('places hidden offset 3 statically on 5-card decks', () => {
    const visual = deckCardVisual(3, 0, 5, { phase: 'drag', progress: 1 });
    expect(visual.role).toBe('hidden');
    expect(visual.pose.opacity).toBe(0);
    expectPoseClose(visual.pose, DECK_POSES.hidden);
    expect(visual.zIndex).toBe(0);
  });
});

describe('PlayingCardDeck promote + wrap continuity (counts 2–5)', () => {
  const WIDTH = 320;

  it('matches every non-swiped card at progress 1 to its next-active rest pose', () => {
    for (const count of [2, 3, 4, 5]) {
      const before = Array.from({ length: count }, (_, index) =>
        deckCardVisual(index, 0, count, { phase: 'drag', progress: 1 }),
      );
      const after = Array.from({ length: count }, (_, index) =>
        deckCardVisual(index, 1, count, {
          phase: 'wrap',
          wrapped: index === 0,
          wrapProgress: 0,
          width: WIDTH,
        }),
      );

      for (let index = 1; index < count; index += 1) {
        expect(after[index].role).not.toBe('wrapped');
        expectPoseClose(before[index].pose, after[index].pose);
        expect(before[index].pose.coverOpacity).toBeCloseTo(after[index].pose.coverOpacity, 5);
      }

      // The card that becomes layer1 is at the exact layer1 rest pose covered.
      if (count >= 3) {
        const nextLayer = after[(2) % count];
        expect(nextLayer.role).toBe('next');
        expectPoseClose(nextLayer.pose, DECK_POSES.layer1);
        expect(nextLayer.pose.coverOpacity).toBe(1);
      }

      // Old offset count-1 is invisible/hidden after promote on 4+ cards.
      if (count >= 4) {
        const oldBack = after[(count - 1) % count];
        expect(oldBack.role).toBe('hidden');
        expect(oldBack.pose.opacity).toBe(0);
      }
    }
  });

  it('puts the swiped card at the wrap-enter pose after promote and at its rest pose when wrap ends', () => {
    for (const count of [2, 3, 4, 5]) {
      const wrappedStart = deckCardVisual(0, 1, count, {
        phase: 'wrap',
        wrapped: true,
        wrapProgress: 0,
        width: WIDTH,
      });
      expect(wrappedStart.role).toBe('wrapped');
      expectPoseClose(wrappedStart.pose, deckWrapEnterPose(WIDTH));
      expect(wrappedStart.pose.translateX).toBe(WIDTH * DECK_WRAP_ENTER.translateXFactor);
      expect(wrappedStart.pose.coverOpacity).toBe(1);

      const wrappedEnd = deckCardVisual(0, 1, count, {
        phase: 'wrap',
        wrapped: true,
        wrapProgress: 1,
        width: WIDTH,
      });
      const restAfterWrap = deckCardVisual(0, 1, count, { phase: 'rest', progress: 0 });
      expect(restAfterWrap.role).toBe(count === 2 ? 'next' : count === 3 ? 'back' : 'fadingBack');
      expectPoseClose(wrappedEnd.pose, restAfterWrap.pose);
      expectPoseClose(
        wrappedEnd.pose,
        count === 2 ? DECK_POSES.layer1 : DECK_POSES.layer2,
      );
      expect(wrappedEnd.pose.coverOpacity).toBe(1);
    }
  });

  it('has no jump when wrap clears: every card matches its rest pose at wrapProgress 1', () => {
    for (const count of [2, 3, 4, 5]) {
      for (let index = 0; index < count; index += 1) {
        const duringWrap = deckCardVisual(index, 1, count, {
          phase: 'wrap',
          wrapped: index === 0,
          wrapProgress: index === 0 ? 1 : 0,
          width: WIDTH,
        });
        const afterWrap = deckCardVisual(index, 1, count, { phase: 'rest', progress: 0 });
        expectPoseClose(duringWrap.pose, afterWrap.pose);
      }
    }
  });

  it('orders z-index after promote: front > layer1 > wrapped layer2 > hidden', () => {
    for (const count of [3, 4, 5]) {
      const z = (index: number) =>
        deckRoleForIndex(index, 1, count, {
          phase: 'wrap',
          wrapped: index === 0,
        }).zIndex;
      // active = 1: front index 1, next index 2, wrapped index 0, remaining hidden.
      expect(z(1)).toBeGreaterThan(z(2));
      expect(z(2)).toBeGreaterThan(z(0));
      for (let index = 3; index < count; index += 1) {
        expect(z(0)).toBeGreaterThan(z(index));
      }
    }
  });

  it('interpolates poses linearly and clamps progress', () => {
    const from = DECK_POSES.layer2;
    const to = DECK_POSES.hidden;
    expect(deckInterpolatePose(from, to, 0)).toEqual(from);
    expect(deckInterpolatePose(from, to, -1)).toEqual(from);
    expect(deckInterpolatePose(from, to, 2)).toEqual(to);
    expect(deckInterpolatePose(from, to, 0.5).translateY).toBeCloseTo(34, 5);
    expect(deckRestPoseForLayer(0)).toEqual(DECK_POSES.front);
    expect(deckRestPoseForLayer(1)).toEqual(DECK_POSES.layer1);
    expect(deckRestPoseForLayer(2)).toEqual(DECK_POSES.layer2);
    expect(deckRestPoseForLayer(3)).toEqual(DECK_POSES.hidden);
    expect(deckDragEndpoints('preLayer1')).toEqual({ from: DECK_POSES.hidden, to: DECK_POSES.layer1 });
    expect(deckDragEndpoints('fadingBack')).toEqual({ from: DECK_POSES.layer2, to: DECK_POSES.hidden });
  });
});
