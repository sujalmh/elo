/**
 * Pure layer + role math for PlayingCardDeck. Kept React-free so the stacking and
 * animation-continuity rules can be unit-tested without a renderer.
 *
 * Rest layer meanings (the layer a card occupies when the deck is at rest):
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

/* ------------------------------------------------------------------ */
/* Roles + animation phases                                            */
/* ------------------------------------------------------------------ */

export type DeckPhase = 'rest' | 'drag' | 'wrap';

/**
 * Visual role of a card for the current active index:
 * - front: offset 0, interactive front card.
 * - next: offset 1, scales up to front during drag.
 * - back: offset count-1 when count === 3, moves layer2 -> layer1 during drag.
 * - preLayer1: offset 2 when count >= 4, rises hidden -> layer1 during drag so it is
 *   already at layer1 rest when the next card promotes.
 * - fadingBack: offset count-1 when count >= 4, fades layer2 -> hidden during drag so
 *   the old back card is already gone when the next card promotes.
 * - hidden: every other non-front card (mounted for height measurement only).
 * - wrapped: the just-swiped card re-entering from the right during phase 2.
 */
export type DeckRole = 'front' | 'next' | 'back' | 'preLayer1' | 'fadingBack' | 'hidden' | 'wrapped';

export interface DeckRoleOptions {
  /** 'rest' and 'drag' share the same role mapping; 'wrap' is the post-promote phase 2. */
  phase?: DeckPhase;
  /** In phase 'wrap': this index is the just-swiped card re-entering behind the deck. */
  wrapped?: boolean;
}

export interface DeckCardRole {
  role: DeckRole;
  /** Rest layer (front card layout/clipping uses this; role drives animation). */
  layer: DeckLayer;
  /** Stacking order: front > next > preLayer1 > layer2/fadingBack > hidden. */
  zIndex: number;
}

const Z_INDEX = {
  front: 4,
  next: 3,
  preLayer1: 2,
  layer2: 1,
  hidden: 0,
} as const;

export function deckRoleForIndex(
  index: number,
  activeIndex: number,
  count: number,
  options: DeckRoleOptions = {},
): DeckCardRole {
  if (count <= 0) return { role: 'hidden', layer: 3, zIndex: Z_INDEX.hidden };
  const phase = options.phase ?? 'rest';
  const offset = deckOffset(index, activeIndex, count);
  const layer = deckLayerForOffset(offset, count);

  if (phase === 'wrap') {
    if (options.wrapped === true) {
      return {
        role: 'wrapped',
        layer,
        zIndex: layer === 1 ? Z_INDEX.next : layer === 2 ? Z_INDEX.layer2 : Z_INDEX.hidden,
      };
    }
    if (offset === 0) return { role: 'front', layer: 0, zIndex: Z_INDEX.front };
    if (count >= 2 && offset === 1) return { role: 'next', layer: 1, zIndex: Z_INDEX.next };
    return { role: 'hidden', layer: 3, zIndex: Z_INDEX.hidden };
  }

  if (offset === 0) return { role: 'front', layer: 0, zIndex: Z_INDEX.front };
  if (count === 1) return { role: 'hidden', layer: 3, zIndex: Z_INDEX.hidden };
  if (offset === 1) return { role: 'next', layer: 1, zIndex: Z_INDEX.next };
  if (count === 3 && offset === 2) {
    return { role: 'back', layer: 2, zIndex: Z_INDEX.layer2 };
  }
  if (count >= 4 && offset === 2) {
    return { role: 'preLayer1', layer: 3, zIndex: Z_INDEX.preLayer1 };
  }
  if (count >= 4 && offset === count - 1) {
    return { role: 'fadingBack', layer: 2, zIndex: Z_INDEX.layer2 };
  }
  return { role: 'hidden', layer: 3, zIndex: Z_INDEX.hidden };
}

/* ------------------------------------------------------------------ */
/* Poses (pure numeric model used by the deck and continuity tests)    */
/* ------------------------------------------------------------------ */

export interface DeckPose {
  translateX: number;
  translateY: number;
  scale: number;
  /** Degrees. */
  rotate: number;
  opacity: number;
  coverOpacity: number;
}

/**
 * Numeric rest poses. The front card shows no cover (coverOpacity 0); back cards keep an
 * opaque painted cover (coverOpacity 1). Hidden sits behind the back layers with opacity 0.
 */
export const DECK_POSES: Record<'front' | 'layer1' | 'layer2' | 'hidden', DeckPose> = {
  front: { translateX: 0, translateY: 0, scale: 1, rotate: 0, opacity: 1, coverOpacity: 0 },
  layer1: { translateX: 0, translateY: 16, scale: 0.96, rotate: 1.5, opacity: 1, coverOpacity: 1 },
  layer2: { translateX: 0, translateY: 30, scale: 0.92, rotate: -1.5, opacity: 1, coverOpacity: 1 },
  hidden: { translateX: 0, translateY: 38, scale: 0.88, rotate: 0, opacity: 0, coverOpacity: 1 },
};

/** Phase 2 entry: off the right edge, slightly tilted, behind the deck. */
export const DECK_WRAP_ENTER = {
  translateXFactor: 0.75,
  translateY: -6,
  scale: 0.94,
  rotate: 9,
  opacity: 0.9,
  coverOpacity: 1,
} as const;

export function deckWrapEnterPose(width: number): DeckPose {
  return {
    translateX: width * DECK_WRAP_ENTER.translateXFactor,
    translateY: DECK_WRAP_ENTER.translateY,
    scale: DECK_WRAP_ENTER.scale,
    rotate: DECK_WRAP_ENTER.rotate,
    opacity: DECK_WRAP_ENTER.opacity,
    coverOpacity: DECK_WRAP_ENTER.coverOpacity,
  };
}

export function deckRestPoseForLayer(layer: DeckLayer): DeckPose {
  if (layer === 0) return DECK_POSES.front;
  if (layer === 1) return DECK_POSES.layer1;
  if (layer === 2) return DECK_POSES.layer2;
  return DECK_POSES.hidden;
}

export function deckInterpolatePose(from: DeckPose, to: DeckPose, t: number): DeckPose {
  const p = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0));
  return {
    translateX: from.translateX + (to.translateX - from.translateX) * p,
    translateY: from.translateY + (to.translateY - from.translateY) * p,
    scale: from.scale + (to.scale - from.scale) * p,
    rotate: from.rotate + (to.rotate - from.rotate) * p,
    opacity: from.opacity + (to.opacity - from.opacity) * p,
    coverOpacity: from.coverOpacity + (to.coverOpacity - from.coverOpacity) * p,
  };
}

/** Progress endpoints for each non-front, non-wrapped role. */
export function deckDragEndpoints(role: DeckRole): { from: DeckPose; to: DeckPose } {
  switch (role) {
    case 'next':
      return { from: DECK_POSES.layer1, to: DECK_POSES.front };
    case 'preLayer1':
      return { from: DECK_POSES.hidden, to: DECK_POSES.layer1 };
    case 'back':
      return { from: DECK_POSES.layer2, to: DECK_POSES.layer1 };
    case 'fadingBack':
      return { from: DECK_POSES.layer2, to: DECK_POSES.hidden };
    case 'front':
      return { from: DECK_POSES.front, to: DECK_POSES.front };
    case 'hidden':
    case 'wrapped':
      return { from: DECK_POSES.hidden, to: DECK_POSES.hidden };
  }
}

export interface DeckVisualOptions extends DeckRoleOptions {
  /** Drag/fling progress 0..1 for phase 0/1 (clamped). */
  progress?: number;
  /** Wrap progress 0..1 for the wrapped card in phase 2 (clamped). */
  wrapProgress?: number;
  /** Card width used for the wrapped card's start translateX. */
  width?: number;
}

export interface DeckCardVisual extends DeckCardRole {
  pose: DeckPose;
}

/**
 * Complete pure visual state for a card. `progress = 1` models the moment just before
 * promotion; `phase = 'wrap'` models the moment just after promotion (wrapped card starts
 * at wrapProgress 0; other cards sit at their new rest poses).
 */
export function deckCardVisual(
  index: number,
  activeIndex: number,
  count: number,
  options: DeckVisualOptions = {},
): DeckCardVisual {
  const state = deckRoleForIndex(index, activeIndex, count, options);
  if (state.role === 'wrapped') {
    const rest = deckRestPoseForLayer(state.layer);
    const enter = deckWrapEnterPose(options.width ?? 0);
    return {
      ...state,
      pose: deckInterpolatePose(enter, rest, options.wrapProgress ?? 0),
    };
  }
  if ((options.phase ?? 'rest') === 'wrap') {
    return { ...state, pose: deckRestPoseForLayer(state.layer) };
  }
  if (state.role === 'front') {
    return { ...state, pose: DECK_POSES.front };
  }
  const endpoints = deckDragEndpoints(state.role);
  return {
    ...state,
    pose: deckInterpolatePose(endpoints.from, endpoints.to, options.progress ?? 0),
  };
}
