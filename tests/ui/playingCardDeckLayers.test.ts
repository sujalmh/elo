import { describe, expect, it } from 'vitest';
import {
  DECK_COVER_CLEAR,
  DECK_COVER_HOLD,
  DECK_OPEN_FRONT,
  DECK_POSES,
  DECK_WRAP_ENTER,
  DECK_WRAP_PROGRESS_STOPS,
  deckCardVisual,
  deckCoverOpacityForProgress,
  deckDragEndpoints,
  deckFrontWrapPose,
  deckFrontWrapTrack,
  deckInterpolatePose,
  deckLayer1WrapPose,
  deckLayerForIndex,
  deckLayerForOffset,
  deckLeanedLayer1Pose,
  deckOffset,
  deckOpenFrontPose,
  deckRestPoseForLayer,
  deckRoleForIndex,
  deckSamplePoseTrack,
  deckWrapEnterPose,
  deckWrapPose,
  deckWrapTrack,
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

  it('keeps 2- and 3-card role semantics and lands next on the open front pose', () => {
    const width = 320;
    expect(rolesForCount(2)).toEqual(['front', 'next']);
    expect(rolesForCount(3)).toEqual(['front', 'next', 'back']);

    const next2 = deckCardVisual(1, 0, 2, { phase: 'drag', progress: 1, width });
    expectPoseClose(next2.pose, deckOpenFrontPose(width));
    expect(next2.pose.translateX).toBeCloseTo(width * DECK_OPEN_FRONT.translateXFactor, 5);
    expect(next2.pose.translateY).toBe(0);
    expect(next2.pose.scale).toBe(1);
    expect(next2.pose.rotate).toBeCloseTo(DECK_OPEN_FRONT.rotate, 5);
    expect(next2.pose.coverOpacity).toBe(0);

    const back3 = deckCardVisual(2, 0, 3, { phase: 'drag', progress: 1, width });
    expectPoseClose(back3.pose, deckLeanedLayer1Pose(width));
    expect(back3.pose.translateX).toBeCloseTo(width * DECK_OPEN_FRONT.translateXFactor, 5);
    expect(back3.pose.translateY).toBe(DECK_POSES.layer1.translateY);
    expect(back3.pose.scale).toBe(DECK_POSES.layer1.scale);
    expect(back3.pose.rotate).toBe(DECK_POSES.layer1.rotate);
    expect(back3.pose.coverOpacity).toBe(1);
  });
});

describe('PlayingCardDeck open front pose, de-ghosted cover and wrap arc', () => {
  const WIDTH = 320;

  it('leans the arriving front on phase-1 end and settles it to centered rest during wrap', () => {
    expect(DECK_OPEN_FRONT.translateXFactor).toBeLessThanOrEqual(-0.09);
    expect(DECK_OPEN_FRONT.translateXFactor).toBeGreaterThanOrEqual(-0.11);
    expect(DECK_OPEN_FRONT.rotate).toBeLessThanOrEqual(-1.5);
    expect(DECK_OPEN_FRONT.rotate).toBeGreaterThanOrEqual(-2.1);

    const open = deckOpenFrontPose(WIDTH);
    expect(open.translateX).toBeCloseTo(-0.1 * WIDTH, 5);
    expect(open.translateY).toBe(0);
    expect(open.scale).toBe(1);
    expect(open.opacity).toBe(1);
    expect(DECK_POSES.front.opacity).toBe(1);
    expect(open.coverOpacity).toBe(0);

    const nextEnd = deckCardVisual(1, 0, 4, { phase: 'drag', progress: 1, width: WIDTH });
    const frontStart = deckCardVisual(1, 1, 4, { phase: 'wrap', wrapProgress: 0, width: WIDTH });
    expect(frontStart.role).toBe('front');
    // Phase-1 end == phase-2 start exactly.
    expectPoseClose(nextEnd.pose, frontStart.pose);
    expectPoseClose(frontStart.pose, open);

    const mid = deckCardVisual(1, 1, 4, { phase: 'wrap', wrapProgress: 0.62, width: WIDTH });
    expect(mid.pose.translateX).toBeLessThan(-0.08 * WIDTH);
    expect(mid.pose.translateX).toBeGreaterThan(-0.11 * WIDTH);
    expect(mid.pose.translateY).toBe(0);
    expect(mid.pose.scale).toBe(1);

    const settled = deckCardVisual(1, 1, 4, { phase: 'wrap', wrapProgress: 1, width: WIDTH });
    expectPoseClose(settled.pose, DECK_POSES.front);
  });

  it('keeps the next card cover opaque until the leaving card is clear, then fades it quickly', () => {
    expect(DECK_COVER_HOLD).toBeGreaterThanOrEqual(0.4);
    expect(DECK_COVER_HOLD).toBeLessThanOrEqual(0.5);
    expect(DECK_COVER_CLEAR).toBeGreaterThanOrEqual(0.55);
    expect(DECK_COVER_CLEAR).toBeLessThanOrEqual(0.6);

    expect(deckCoverOpacityForProgress(0)).toBe(1);
    expect(deckCoverOpacityForProgress(0.3)).toBe(1);
    expect(deckCoverOpacityForProgress(DECK_COVER_HOLD)).toBe(1);
    expect(deckCoverOpacityForProgress(DECK_COVER_CLEAR)).toBe(0);
    expect(deckCoverOpacityForProgress(1)).toBe(0);
    const mid = deckCoverOpacityForProgress((DECK_COVER_HOLD + DECK_COVER_CLEAR) / 2);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);

    // At slow drag progress the next card stays a covered back while the front is leaving.
    const nextCovered = deckCardVisual(1, 0, 4, { phase: 'drag', progress: 0.4, width: WIDTH });
    expect(nextCovered.role).toBe('next');
    expect(nextCovered.pose.coverOpacity).toBe(1);
    expect(nextCovered.pose.opacity).toBe(1);

    const nextResolved = deckCardVisual(1, 0, 4, { phase: 'drag', progress: 0.58, width: WIDTH });
    expect(nextResolved.pose.coverOpacity).toBe(0);
    expect(nextResolved.pose.opacity).toBe(1);
  });

  it('arcs the wrapped card through a visible peek/hold plateau to the exact rest pose', () => {
    expect(DECK_WRAP_ENTER.translateXFactor).toBeGreaterThanOrEqual(0.75);
    expect(DECK_WRAP_ENTER.translateXFactor).toBeLessThanOrEqual(0.85);
    expect(DECK_WRAP_ENTER.translateY).toBeLessThanOrEqual(-24);
    expect(DECK_WRAP_ENTER.translateY).toBeGreaterThanOrEqual(-32);
    expect(DECK_WRAP_ENTER.rotate).toBeGreaterThanOrEqual(9);
    expect(DECK_WRAP_ENTER.rotate).toBeLessThanOrEqual(12);
    expect(DECK_WRAP_ENTER.opacity).toBe(1);

    for (const layer of [1, 2] as const) {
      const enter = deckWrapPose(layer, WIDTH, 0);
      expectPoseClose(enter, deckWrapEnterPose(WIDTH));
      expect(enter.opacity).toBe(1);
      expect(enter.coverOpacity).toBe(1);

      const peek = deckWrapPose(layer, WIDTH, 0.28);
      expect(peek.translateX).toBeCloseTo(0.48 * WIDTH, 5);
      expect(peek.translateY).toBeCloseTo(-18, 5);
      expect(peek.rotate).toBeCloseTo(8, 5);
      expect(peek.opacity).toBe(1);
      expect(peek.coverOpacity).toBe(1);

      const hold = deckWrapPose(layer, WIDTH, 0.62);
      expect(hold.translateX).toBeCloseTo(0.46 * WIDTH, 5);
      expect(hold.translateY).toBeCloseTo(-6, 5);
      expect(hold.rotate).toBeCloseTo(5, 5);
      expect(hold.opacity).toBe(1);
      expect(hold.coverOpacity).toBe(1);

      expectPoseClose(deckWrapPose(layer, WIDTH, 1), deckRestPoseForLayer(layer));

      const track = deckWrapTrack(layer, WIDTH);
      expect(track.opacity.every((value) => value === 1)).toBe(true);
      expect(track.coverOpacity.every((value) => value === 1)).toBe(true);
      expect(track.translateX[0]).toBeGreaterThan(track.translateX[1]);
      expect(track.translateX[1]).toBeGreaterThan(track.translateX[2]);
      expect(track.translateX[2]).toBeGreaterThan(track.translateX[3]);
      expect(track.translateY[0]).toBeLessThan(track.translateY[1]);
      expect(track.translateY[1]).toBeLessThan(track.translateY[2]);
      expect(track.translateY[2]).toBeLessThan(track.translateY[3]);
      expect(track.rotate[0]).toBeGreaterThan(track.rotate[1]);
      expect(track.rotate[1]).toBeGreaterThan(track.rotate[2]);
      expect(track.rotate[2]).toBeGreaterThan(track.rotate[3]);
      // Peek + hold spans >= 30% of the wrap so the card-back medallion stays visible for
      // several 30fps frames before it tucks behind the front.
      expect(DECK_WRAP_PROGRESS_STOPS[2] - DECK_WRAP_PROGRESS_STOPS[1]).toBeGreaterThanOrEqual(0.3);
      expect(deckSamplePoseTrack(track, 0.5).opacity).toBe(1);
    }
    // Layer-2 wrapped cards use the same (or smaller) right-shift factors as layer 1.
    expect(deckWrapPose(2, WIDTH, 0.28).translateX).toBeLessThanOrEqual(
      deckWrapPose(1, WIDTH, 0.28).translateX,
    );
    expect(deckWrapPose(2, WIDTH, 0.62).translateX).toBeLessThanOrEqual(
      deckWrapPose(1, WIDTH, 0.62).translateX,
    );
  });

  it('keeps layer 1 leaned with the front through drag and wrap for 3+ cards', () => {
    for (const count of [3, 4, 5]) {
      for (const progress of [0, 0.3, 0.62, 1]) {
        const front = deckCardVisual(1, 1, count, {
          phase: 'wrap',
          wrapProgress: progress,
          width: WIDTH,
        });
        const layer1 = deckCardVisual(2, 1, count, {
          phase: 'wrap',
          wrapProgress: progress,
          width: WIDTH,
        });
        expect(layer1.role).toBe('next');
        expect(layer1.pose.translateX).toBeCloseTo(front.pose.translateX, 5);
        expect(layer1.pose.translateX).toBeCloseTo(deckFrontWrapPose(WIDTH, progress).translateX, 5);
        expect(layer1.pose.translateX).toBeCloseTo(deckLayer1WrapPose(WIDTH, progress).translateX, 5);
        expect(layer1.pose.translateY).toBe(DECK_POSES.layer1.translateY);
        expect(layer1.pose.scale).toBe(DECK_POSES.layer1.scale);
        expect(layer1.pose.rotate).toBe(DECK_POSES.layer1.rotate);
        expect(layer1.pose.opacity).toBe(1);
        expect(layer1.pose.coverOpacity).toBe(1);
      }
      expectPoseClose(
        deckCardVisual(2, 1, count, { phase: 'wrap', wrapProgress: 0, width: WIDTH }).pose,
        deckLeanedLayer1Pose(WIDTH),
      );
      expectPoseClose(
        deckCardVisual(2, 1, count, { phase: 'wrap', wrapProgress: 1, width: WIDTH }).pose,
        DECK_POSES.layer1,
      );
    }
  });

  it('keeps the wrapped medallion inside the exposed right window on 3+ card geometry', () => {
    const width = 362;
    const screenWidth = width + 40;
    const gutter = 20;
    const half = width / 2;
    const open = deckOpenFrontPose(width);
    const leaned = deckLeanedLayer1Pose(width);
    expect(leaned.translateX).toBeCloseTo(open.translateX, 5);

    // Boss geometry: layer-1 right edge ≈ 20 + 181 + 0.48*362 − 36 ≈ 339 at the open lean.
    const layer1OpenRight = gutter + half + half * leaned.scale + leaned.translateX;
    expect(screenWidth - layer1OpenRight).toBeGreaterThanOrEqual(60);

    for (const progress of [0.28, 0.62]) {
      const wrapped = deckWrapPose(2, width, progress);
      const layer1 = deckLayer1WrapPose(width, progress);
      const layer1Right = gutter + half + half * layer1.scale + layer1.translateX;
      const medallionCenter = gutter + half + wrapped.translateX;
      expect(medallionCenter - 16).toBeGreaterThan(layer1Right);
      expect(medallionCenter + 16).toBeLessThan(screenWidth);
    }
  });

  it('keeps the new front leaned during the wrap peek/hold, then centers it', () => {
    const openX = deckOpenFrontPose(WIDTH).translateX;
    const track = deckFrontWrapTrack(WIDTH);
    const start = deckSamplePoseTrack(track, 0);
    const hold = deckSamplePoseTrack(track, 0.62);
    const end = deckSamplePoseTrack(track, 1);
    expectPoseClose(start, deckOpenFrontPose(WIDTH));
    expect(hold.translateX).toBeLessThanOrEqual(-0.08 * WIDTH);
    expect(hold.translateX).toBeGreaterThan(openX);
    expect(hold.translateY).toBe(0);
    expect(hold.scale).toBe(1);
    expect(hold.opacity).toBe(1);
    expect(hold.coverOpacity).toBe(0);
    expectPoseClose(end, DECK_POSES.front);
    expect(deckFrontWrapPose(WIDTH, 0.3).translateX).toBeLessThan(-0.09 * WIDTH);
  });
});

describe('PlayingCardDeck 4+ card drag continuity', () => {
  const WIDTH = 320;

  it('animates offset 2 (preLayer1) hidden → leaned layer1 and offset count-1 (fadingBack) layer2 → hidden', () => {
    for (const count of [4, 5]) {
      const pre = deckCardVisual(2, 0, count, { phase: 'drag', progress: 0, width: WIDTH });
      expect(pre.role).toBe('preLayer1');
      expectPoseClose(pre.pose, DECK_POSES.hidden);
      expect(pre.pose.opacity).toBe(0);

      const preEnd = deckCardVisual(2, 0, count, { phase: 'drag', progress: 1, width: WIDTH });
      expectPoseClose(preEnd.pose, deckLeanedLayer1Pose(WIDTH));
      expect(preEnd.pose.translateX).toBeCloseTo(WIDTH * DECK_OPEN_FRONT.translateXFactor, 5);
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
        deckCardVisual(index, 0, count, { phase: 'drag', progress: 1, width: WIDTH }),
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

      // The card that becomes layer1 is at the exact leaned layer1 pose covered at wrap start.
      if (count >= 3) {
        const nextLayer = after[(2) % count];
        expect(nextLayer.role).toBe('next');
        expectPoseClose(nextLayer.pose, deckLeanedLayer1Pose(WIDTH));
        expect(nextLayer.pose.coverOpacity).toBe(1);
        const nextLayerSettled = deckCardVisual(2, 1, count, {
          phase: 'wrap',
          wrapProgress: 1,
          width: WIDTH,
        });
        expectPoseClose(nextLayerSettled.pose, DECK_POSES.layer1);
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
      const restAfterWrap = deckCardVisual(0, 1, count, { phase: 'rest', progress: 0, width: WIDTH });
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
          wrapProgress: 1,
          width: WIDTH,
        });
        const afterWrap = deckCardVisual(index, 1, count, { phase: 'rest', progress: 0, width: WIDTH });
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
    expect(deckDragEndpoints('preLayer1', 300).to).toEqual(deckLeanedLayer1Pose(300));
    expect(deckDragEndpoints('back', 300).to).toEqual(deckLeanedLayer1Pose(300));
    expect(deckDragEndpoints('fadingBack')).toEqual({ from: DECK_POSES.layer2, to: DECK_POSES.hidden });
    expect(deckDragEndpoints('next', 300).to).toEqual(deckOpenFrontPose(300));
  });

  it('keeps the 2-card wrap path on layer 1 with the approved waypoints', () => {
    const width = 320;
    const wrappedPeek = deckCardVisual(0, 1, 2, {
      phase: 'wrap',
      wrapped: true,
      wrapProgress: 0.28,
      width,
    });
    expect(wrappedPeek.layer).toBe(1);
    expect(wrappedPeek.pose.translateX).toBeCloseTo(0.48 * width, 5);
    expect(wrappedPeek.pose.translateY).toBeCloseTo(-18, 5);
    expect(wrappedPeek.pose.rotate).toBeCloseTo(8, 5);
    const wrappedHold = deckCardVisual(0, 1, 2, {
      phase: 'wrap',
      wrapped: true,
      wrapProgress: 0.62,
      width,
    });
    expect(wrappedHold.pose.translateX).toBeCloseTo(0.46 * width, 5);
    expect(wrappedHold.pose.translateY).toBeCloseTo(-6, 5);
    expect(wrappedHold.pose.rotate).toBeCloseTo(5, 5);
    expectPoseClose(
      deckCardVisual(1, 0, 2, { phase: 'drag', progress: 1, width }).pose,
      deckOpenFrontPose(width),
    );
  });
});
