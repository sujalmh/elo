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
 * - next: offset 1, scales up to the open front pose during drag.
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

/**
 * Phase-1 end / phase-2 start pose for the arriving front card: slightly leaned and shifted
 * left so the exposed right window (~10% of card width + 20pt gutter) reveals the wrapped
 * card-back sliding in behind it. Phase-1 progress 1 equals phase-2 wrapProgress 0 exactly.
 */
export const DECK_OPEN_FRONT = {
  translateXFactor: -0.1,
  translateY: 0,
  scale: 1,
  rotate: -1.8,
  opacity: 1,
  coverOpacity: 0,
} as const;

export function deckOpenFrontPose(width: number): DeckPose {
  return {
    translateX: width * DECK_OPEN_FRONT.translateXFactor,
    translateY: DECK_OPEN_FRONT.translateY,
    scale: DECK_OPEN_FRONT.scale,
    rotate: DECK_OPEN_FRONT.rotate,
    opacity: DECK_OPEN_FRONT.opacity,
    coverOpacity: DECK_OPEN_FRONT.coverOpacity,
  };
}

/** The new layer-1 card leans with the arriving front so the right-hand wrap window stays open. */
export function deckLeanedLayer1Pose(width: number): DeckPose {
  return {
    ...DECK_POSES.layer1,
    translateX: width * DECK_OPEN_FRONT.translateXFactor,
  };
}

/**
 * Phase 2 entry: off the right edge, top-right corner well above the front card,
 * rotated in behind the deck. Opacity stays 1 throughout the whole wrap.
 */
export const DECK_WRAP_ENTER = {
  translateXFactor: 0.78,
  translateY: -28,
  scale: 0.94,
  rotate: 11,
  opacity: 1,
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

/**
 * Wrap waypoints: enter -> visible peek (right window, medallion clear of the front) ->
 * short hold/slide while the front and layer 1 stay leaned -> tuck to the exact rest pose.
 *
 * The arriving front and layer 1 both lean left by 0.10 * width during the transition, so
 * the exposed right window is ~63pt (right of leaned layer 1 to the screen edge). Peek/hold
 * sit at 0.48/0.46 * width across every layer: with layer 1 leaned, the wrapped card's
 * medallion (~32pt wide) sits fully inside that window for count 2, 3, 4 and 5.
 */
export const DECK_WRAP_PROGRESS_STOPS = [0, 0.28, 0.62, 1] as const;
export const DECK_WRAP_PEEK = {
  translateXFactor: 0.48,
  translateY: -18,
  rotate: 8,
} as const;
export const DECK_WRAP_HOLD = {
  translateXFactor: 0.46,
  translateY: -6,
  rotate: 5,
} as const;

/** Front settles from the open pose to centered rest over the wrap duration. */
export const DECK_FRONT_WRAP_PROGRESS_STOPS = [0, 0.62, 1] as const;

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

/** Next card's painted back stays fully opaque until the leaving card is well clear. */
export const DECK_COVER_HOLD = 0.45;
export const DECK_COVER_CLEAR = 0.58;

export function deckCoverOpacityForProgress(progress: number): number {
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  if (p <= DECK_COVER_HOLD) return 1;
  if (p >= DECK_COVER_CLEAR) return 0;
  return 1 - (p - DECK_COVER_HOLD) / (DECK_COVER_CLEAR - DECK_COVER_HOLD);
}

/** Numeric pose keyframes that both the Animated deck and pure tests sample. */
export interface DeckPoseTrack {
  progress: readonly number[];
  translateX: readonly number[];
  translateY: readonly number[];
  scale: readonly number[];
  rotate: readonly number[];
  opacity: readonly number[];
  coverOpacity: readonly number[];
}

export function deckWrapTrack(layer: DeckLayer, width: number): DeckPoseTrack {
  const enter = deckWrapEnterPose(width);
  const rest = deckRestPoseForLayer(layer);
  return {
    progress: DECK_WRAP_PROGRESS_STOPS,
    translateX: [
      enter.translateX,
      width * DECK_WRAP_PEEK.translateXFactor,
      width * DECK_WRAP_HOLD.translateXFactor,
      rest.translateX,
    ],
    translateY: [
      enter.translateY,
      DECK_WRAP_PEEK.translateY,
      DECK_WRAP_HOLD.translateY,
      rest.translateY,
    ],
    scale: [enter.scale, enter.scale, rest.scale, rest.scale],
    rotate: [
      enter.rotate,
      DECK_WRAP_PEEK.rotate,
      DECK_WRAP_HOLD.rotate,
      rest.rotate,
    ],
    opacity: [1, 1, 1, rest.opacity],
    coverOpacity: [1, 1, 1, rest.coverOpacity],
  };
}

export function deckFrontWrapTrack(width: number): DeckPoseTrack {
  const open = deckOpenFrontPose(width);
  const rest = DECK_POSES.front;
  return {
    progress: DECK_FRONT_WRAP_PROGRESS_STOPS,
    translateX: [open.translateX, open.translateX * 0.9, rest.translateX],
    translateY: [open.translateY, open.translateY, rest.translateY],
    scale: [open.scale, open.scale, rest.scale],
    rotate: [open.rotate, open.rotate + 0.2, rest.rotate],
    opacity: [1, 1, 1],
    coverOpacity: [0, 0, 0],
  };
}

/**
 * Layer 1 follows the front's horizontal settle during wrap while keeping its rest
 * y/scale/rotate/cover: leaned layer-1 pose at wrapProgress 0 -> exact layer-1 rest at 1.
 */
export function deckLayer1WrapTrack(width: number): DeckPoseTrack {
  const front = deckFrontWrapTrack(width);
  const rest = DECK_POSES.layer1;
  return {
    progress: front.progress,
    translateX: [...front.translateX],
    translateY: [rest.translateY, rest.translateY, rest.translateY],
    scale: [rest.scale, rest.scale, rest.scale],
    rotate: [rest.rotate, rest.rotate, rest.rotate],
    opacity: [1, 1, 1],
    coverOpacity: [1, 1, 1],
  };
}

export function deckSamplePoseTrack(track: DeckPoseTrack, progress: number): DeckPose {
  const t = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  const last = track.progress.length - 1;
  if (t <= track.progress[0]) {
    return {
      translateX: track.translateX[0],
      translateY: track.translateY[0],
      scale: track.scale[0],
      rotate: track.rotate[0],
      opacity: track.opacity[0],
      coverOpacity: track.coverOpacity[0],
    };
  }
  if (t >= track.progress[last]) {
    return {
      translateX: track.translateX[last],
      translateY: track.translateY[last],
      scale: track.scale[last],
      rotate: track.rotate[last],
      opacity: track.opacity[last],
      coverOpacity: track.coverOpacity[last],
    };
  }
  let segment = 0;
  while (segment < last - 1 && t > track.progress[segment + 1]) segment += 1;
  const p0 = track.progress[segment];
  const p1 = track.progress[segment + 1];
  const local = p1 === p0 ? 0 : (t - p0) / (p1 - p0);
  const lerp = (values: readonly number[]) =>
    values[segment] + (values[segment + 1] - values[segment]) * local;
  return {
    translateX: lerp(track.translateX),
    translateY: lerp(track.translateY),
    scale: lerp(track.scale),
    rotate: lerp(track.rotate),
    opacity: lerp(track.opacity),
    coverOpacity: lerp(track.coverOpacity),
  };
}

export function deckWrapPose(layer: DeckLayer, width: number, wrapProgress: number): DeckPose {
  return deckSamplePoseTrack(deckWrapTrack(layer, width), wrapProgress);
}

export function deckFrontWrapPose(width: number, wrapProgress: number): DeckPose {
  return deckSamplePoseTrack(deckFrontWrapTrack(width), wrapProgress);
}

export function deckLayer1WrapPose(width: number, wrapProgress: number): DeckPose {
  return deckSamplePoseTrack(deckLayer1WrapTrack(width), wrapProgress);
}

/** Progress endpoints for each non-front, non-wrapped role. */
export function deckDragEndpoints(role: DeckRole, width = 0): { from: DeckPose; to: DeckPose } {
  switch (role) {
    case 'next':
      return { from: DECK_POSES.layer1, to: deckOpenFrontPose(width) };
    case 'preLayer1':
      return { from: DECK_POSES.hidden, to: deckLeanedLayer1Pose(width) };
    case 'back':
      return { from: DECK_POSES.layer2, to: deckLeanedLayer1Pose(width) };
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
  /** Wrap progress 0..1 for phase 2 (clamped); drives the wrapped card and the new front. */
  wrapProgress?: number;
  /** Card width used for translateX poses (open lean, wrap entry, waypoints). */
  width?: number;
}

export interface DeckCardVisual extends DeckCardRole {
  pose: DeckPose;
}

/**
 * Complete pure visual state for a card. `progress = 1` models the moment just before
 * promotion (next card at the open front pose); `phase = 'wrap'` models the moment just
 * after promotion (wrapped card starts at wrapProgress 0; the new front starts at the same
 * open pose; other cards sit at their new rest poses).
 */
export function deckCardVisual(
  index: number,
  activeIndex: number,
  count: number,
  options: DeckVisualOptions = {},
): DeckCardVisual {
  const state = deckRoleForIndex(index, activeIndex, count, options);
  const width = options.width ?? 0;
  const phase = options.phase ?? 'rest';
  const progress = options.progress ?? 0;
  const wrapProgress = options.wrapProgress ?? 0;

  if (phase === 'wrap') {
    if (state.role === 'wrapped') {
      return { ...state, pose: deckWrapPose(state.layer, width, wrapProgress) };
    }
    if (state.role === 'front') {
      return { ...state, pose: deckFrontWrapPose(width, wrapProgress) };
    }
    if (state.role === 'next') {
      return { ...state, pose: deckLayer1WrapPose(width, wrapProgress) };
    }
    return { ...state, pose: deckRestPoseForLayer(state.layer) };
  }

  if (state.role === 'front') {
    return { ...state, pose: DECK_POSES.front };
  }
  const endpoints = deckDragEndpoints(state.role, width);
  const pose = deckInterpolatePose(endpoints.from, endpoints.to, progress);
  if (state.role === 'next') {
    pose.coverOpacity = deckCoverOpacityForProgress(progress);
  }
  return { ...state, pose };
}
