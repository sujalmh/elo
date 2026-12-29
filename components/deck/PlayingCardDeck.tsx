'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Star4 } from '@/components/brand/Motifs';
import styles from './PlayingCardDeck.module.css';

export interface PlayingCardDeckProps<T> {
  data: T[];
  keyExtractor: (item: T, index: number) => string;
  renderCard: (item: T, index: number, state: { isFront: boolean }) => ReactNode;
  /** Controlled active index. Omit for internal index state. */
  activeIndex?: number;
  onIndexChange?: (index: number) => void;
  /** Changing this resets an uncontrolled deck to card 0 and clears drag state. */
  resetKey?: string | number | null;
  /** Accessible name for the carousel region. */
  ariaLabel?: string;
  prevLabel?: string;
  nextLabel?: string;
  testId?: string;
  cardTestIdPrefix?: string;
  className?: string;
  cardClassName?: string;
  empty?: ReactNode;
  /** Reserve card space before the first client measurement (SSR/first paint). */
  initialHeight?: number;
  /** Click/tap the front card (not a drag) advances it to the back of the deck. */
  clickToAdvance?: boolean;
}

type DeckPhase = 'idle' | 'drag' | 'settle' | 'fling' | 'wrap';

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastT: number;
  startT: number;
  width: number;
  active: boolean;
}

const SETTLE_MS = 260;
const FLING_MS = 230;
const WRAP_MS = 350;
const ADVANCE_PROGRESS = 0.28;
const FLING_VELOCITY = -0.45;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(media.matches);
    update();
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', update);
      return () => media.removeEventListener('change', update);
    }
    media.addListener(update);
    return () => media.removeListener(update);
  }, []);
  return reduced;
}

/**
 * Painted stacked playing-card deck. Front card faces the reader; up to two
 * card backs sit behind it with a cream diagonal-stripe cover and star
 * medallion. Swipe/drag left (mouse, touch or pen) or use the Prev/Next buttons
 * and Left/Right arrow keys. Rapid gestures are ignored while settling or
 * wrapping, and reduced motion swaps instantly.
 */
export function PlayingCardDeck<T>({
  data,
  keyExtractor,
  renderCard,
  activeIndex: controlledIndex,
  onIndexChange,
  resetKey,
  ariaLabel,
  prevLabel = 'Previous card',
  nextLabel = 'Next card',
  testId,
  cardTestIdPrefix,
  className,
  cardClassName,
  empty = null,
  initialHeight = 330,
  clickToAdvance = false,
}: PlayingCardDeckProps<T>) {
  const count = data.length;
  const reducedMotion = usePrefersReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const frontRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const timersRef = useRef<number[]>([]);
  const suppressClickRef = useRef(false);
  const onIndexRef = useRef(onIndexChange);
  onIndexRef.current = onIndexChange;

  const [internalIndex, setInternalIndex] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [phase, setPhase] = useState<DeckPhase>('idle');
  const phaseRef = useRef<DeckPhase>('idle');
  const [wrapKeys, setWrapKeys] = useState<{ front: string; wrapped: string } | null>(null);
  const [frontHeight, setFrontHeight] = useState(0);

  const rawIndex = controlledIndex !== undefined ? controlledIndex : internalIndex;
  const activeIndex = count > 0 ? ((rawIndex % count) + count) % count : 0;
  const activeItem = count > 0 ? data[activeIndex] : null;
  const activeKey = activeItem !== null ? keyExtractor(activeItem, activeIndex) : '';
  const activeKeyRef = useRef(activeKey);
  activeKeyRef.current = activeKey;

  const updatePhase = useCallback((next: DeckPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const clearTimers = useCallback(() => {
    for (const timer of timersRef.current) window.clearTimeout(timer);
    timersRef.current = [];
  }, []);

  const later = useCallback((fn: () => void, ms: number) => {
    const timer = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((item) => item !== timer);
      fn();
    }, ms);
    timersRef.current.push(timer);
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  /* Reset transient animation state when requested (data changed / new deck). */
  useEffect(() => {
    clearTimers();
    dragRef.current = null;
    suppressClickRef.current = false;
    setDragX(0);
    setWrapKeys(null);
    updatePhase('idle');
    if (controlledIndex === undefined) setInternalIndex(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  /* Keep an uncontrolled index inside the current data bounds. */
  useEffect(() => {
    if (count <= 0) {
      if (internalIndex !== 0) setInternalIndex(0);
      return;
    }
    if (internalIndex >= count) setInternalIndex(0);
  }, [count, internalIndex]);

  /* Stage height follows the front card so content changes never clip. */
  useLayoutEffect(() => {
    const node = frontRef.current;
    if (!node || count <= 0) {
      setFrontHeight(0);
      return undefined;
    }
    const measure = () => {
      const height = Math.ceil(node.getBoundingClientRect().height);
      if (height > 0) setFrontHeight((previous) => (previous === height ? previous : height));
    };
    measure();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      observer.observe(node);
    }
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [activeKey, count, data]);

  const commitIndex = useCallback(
    (nextIndex: number) => {
      if (controlledIndex === undefined) setInternalIndex(nextIndex);
      onIndexRef.current?.(nextIndex);
    },
    [controlledIndex],
  );

  const settleBack = useCallback(() => {
    if (reducedMotion) {
      setDragX(0);
      updatePhase('idle');
      return;
    }
    updatePhase('settle');
    setDragX(0);
    later(() => {
      if (phaseRef.current === 'settle') updatePhase('idle');
    }, SETTLE_MS + 20);
  }, [later, reducedMotion, updatePhase]);

  const wrapTo = useCallback(
    (nextIndex: number, swipedKey: string) => {
      const nextItem = data[nextIndex];
      if (!nextItem) {
        setDragX(0);
        updatePhase('idle');
        return;
      }
      const nextKey = keyExtractor(nextItem, nextIndex);
      commitIndex(nextIndex);
      if (reducedMotion) {
        setDragX(0);
        setWrapKeys(null);
        updatePhase('idle');
        return;
      }
      setDragX(0);
      setWrapKeys({ front: nextKey, wrapped: swipedKey });
      updatePhase('wrap');
      later(() => {
        if (phaseRef.current === 'wrap') {
          setWrapKeys(null);
          updatePhase('idle');
        }
      }, WRAP_MS + 20);
    },
    [commitIndex, data, keyExtractor, later, reducedMotion, updatePhase],
  );

  const finishDrag = useCallback(
    (drag: DragState, endX: number) => {
      const dx = endX - drag.startX;
      const width = Math.max(1, drag.width);
      const progress = clamp(-dx / width, 0, 1);
      const elapsed = Math.max(1, performance.now() - drag.startT);
      const vx = (endX - drag.startX) / elapsed;
      const advance = count > 1 && (progress > ADVANCE_PROGRESS || vx < FLING_VELOCITY);
      if (!advance) {
        settleBack();
        return;
      }
      const swipedKey = activeKeyRef.current;
      const nextIndex = (activeIndex + 1) % count;
      if (reducedMotion) {
        setDragX(0);
        commitIndex(nextIndex);
        updatePhase('idle');
        return;
      }
      updatePhase('fling');
      setDragX(-width * 1.25);
      later(() => {
        wrapTo(nextIndex, swipedKey);
      }, FLING_MS + 10);
    },
    [activeIndex, commitIndex, count, later, reducedMotion, settleBack, updatePhase, wrapTo],
  );

  const step = useCallback(
    (direction: 1 | -1) => {
      if (count <= 1 || phaseRef.current !== 'idle') return;
      const oldKey = activeKeyRef.current;
      const nextIndex = (activeIndex + direction + count) % count;
      if (reducedMotion) {
        commitIndex(nextIndex);
        return;
      }
      wrapTo(nextIndex, oldKey);
    },
    [activeIndex, commitIndex, count, reducedMotion, wrapTo],
  );

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      step(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      step(-1);
    }
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    suppressClickRef.current = false;
    if (count <= 1 || phaseRef.current !== 'idle') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastT: performance.now(),
      startT: performance.now(),
      width: Math.max(1, rect.width),
      active: false,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.active) {
      if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
        dragRef.current = null;
        return;
      }
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      drag.active = true;
      updatePhase('drag');
      try {
        stageRef.current?.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is best-effort; move handlers still work in the stage.
      }
    }
    if (event.cancelable) event.preventDefault();
    drag.lastX = event.clientX;
    drag.lastT = performance.now();
    setDragX(dx < 0 ? dx : dx * 0.22);
  };

  const finishPointer = (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (!drag.active) return;
    suppressClickRef.current = true;
    try {
      stageRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore release errors.
    }
    if (cancelled) {
      settleBack();
      return;
    }
    drag.lastX = event.clientX;
    drag.lastT = performance.now();
    finishDrag(drag, event.clientX);
  };

  const handleClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!clickToAdvance) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, select, [role="button"]')) return;
    step(1);
  };

  if (count <= 0 || !activeItem) {
    return <div className={[styles.root, className].filter(Boolean).join(' ')}>{empty}</div>;
  }

  const widthForProgress = Math.max(1, dragRef.current?.width ?? 320);
  const dragProgress = clamp(-dragX / widthForProgress, 0, 1);
  const motionPhase = phase === 'drag' || phase === 'settle' || phase === 'fling';
  const smooth = phase === 'settle' || phase === 'fling';
  const busy = phase !== 'idle';

  const nextIndex = count >= 2 ? (activeIndex + 1) % count : null;
  const backIndex = count >= 3 ? (activeIndex - 1 + count) % count : null;

  const layers: Array<{
    role: 'front' | 'next' | 'back';
    index: number;
    item: T;
    key: string;
  }> = [{ role: 'front', index: activeIndex, item: activeItem, key: activeKey }];
  if (nextIndex !== null) {
    const item = data[nextIndex];
    layers.push({ role: 'next', index: nextIndex, item, key: keyExtractor(item, nextIndex) });
  }
  if (backIndex !== null) {
    const item = data[backIndex];
    layers.push({ role: 'back', index: backIndex, item, key: keyExtractor(item, backIndex) });
  }

  const renderLayerStyle = (role: 'front' | 'next' | 'back'): CSSProperties | undefined => {
    if (!motionPhase) return undefined;
    if (role === 'front') {
      const rotate = dragX < 0 ? dragProgress * -10 : dragProgress * 4;
      const translateY = Math.min(10, dragProgress * 10);
      return {
        transform: `translate3d(${dragX}px, ${translateY}px, 0) rotate(${rotate}deg)`,
        opacity: 1,
      };
    }
    if (role === 'next') {
      const translateX = -dragProgress * widthForProgress * 0.1;
      const translateY = 14 * (1 - dragProgress);
      const scale = 0.965 + 0.035 * dragProgress;
      const rotate = 1.2 - 3 * dragProgress;
      return {
        transform: `translate3d(${translateX}px, ${translateY}px, 0) scale(${scale}) rotate(${rotate}deg)`,
      };
    }
    const translateX = -dragProgress * widthForProgress * 0.1;
    const translateY = 28 + (16 - 28) * dragProgress;
    const scale = 0.925 + (0.96 - 0.925) * dragProgress;
    const rotate = -1.2 + (1.5 + 1.2) * dragProgress;
    return {
      transform: `translate3d(${translateX}px, ${translateY}px, 0) scale(${scale}) rotate(${rotate}deg)`,
    };
  };

  const nextCoverOpacity =
    phase === 'drag' || phase === 'settle' || phase === 'fling'
      ? dragProgress <= 0.45
        ? 1
        : dragProgress >= 0.58
          ? 0
          : 1 - (dragProgress - 0.45) / 0.13
      : 1;

  return (
    <div
      ref={rootRef}
      className={[styles.root, className].filter(Boolean).join(' ')}
      data-testid={testId}
    >
      <div
        ref={stageRef}
        className={[
          styles.stage,
          smooth ? styles.smooth : '',
          phase === 'drag' ? styles.dragging : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={
          frontHeight > 0
            ? { height: frontHeight }
            : { minHeight: Math.max(0, initialHeight) }
        }
        data-measured={frontHeight > 0 ? 'true' : 'false'}
        role="region"
        aria-roledescription="carousel"
        aria-label={ariaLabel}
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => finishPointer(event, false)}
        onPointerCancel={(event) => finishPointer(event, true)}
        onClickCapture={handleClickCapture}
      >
        {layers.map(({ role, index, item, key }) => {
          const isFront = role === 'front';
          const isWrapped = wrapKeys?.wrapped === key;
          const isWrapFront = wrapKeys?.front === key;
          const layerClass = [
            styles.layer,
            role === 'front' ? styles.layerFront : '',
            role === 'next' ? styles.layerNext : '',
            role === 'back' ? styles.layerBack : '',
            isWrapFront ? styles.wrapFront : '',
            isWrapped ? (role === 'back' ? styles.wrapBack : styles.wrapNext) : '',
            cardClassName ?? '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <div
              key={key}
              ref={isFront ? frontRef : undefined}
              className={layerClass}
              style={renderLayerStyle(role)}
              data-testid={cardTestIdPrefix ? `${cardTestIdPrefix}-${key}` : undefined}
              data-deck-role={role}
              data-deck-front={isFront ? 'true' : undefined}
              aria-hidden={isFront ? undefined : true}
              {...(!isFront ? { inert: true } : {})}
            >
              <div className={styles.face}>{renderCard(item, index, { isFront })}</div>
              {!isFront ? (
                <>
                  <div
                    className={styles.backCover}
                    style={role === 'next' ? { opacity: nextCoverOpacity } : undefined}
                  >
                    <span className={styles.backStripe} aria-hidden="true" />
                    <span className={styles.backInner} aria-hidden="true" />
                    <span className={styles.backMedallion} aria-hidden="true">
                      <Star4 className={styles.backStar} />
                    </span>
                  </div>
                  <span className={styles.backBorder} aria-hidden="true" />
                </>
              ) : null}
            </div>
          );
        })}
      </div>

      {count > 1 ? (
        <div className={styles.controls}>
          <button
            type="button"
            className={styles.navBtn}
            onClick={() => step(-1)}
            disabled={busy}
            aria-label={prevLabel}
            data-testid={testId ? `${testId}-prev` : undefined}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path
                d="M14.5 5.5 L8 12 L14.5 18.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <span className={styles.counter} aria-live="polite" aria-atomic="true">
            {activeIndex + 1} / {count}
          </span>
          <button
            type="button"
            className={styles.navBtn}
            onClick={() => step(1)}
            disabled={busy}
            aria-label={nextLabel}
            data-testid={testId ? `${testId}-next` : undefined}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path
                d="M9.5 5.5 L16 12 L9.5 18.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      ) : null}
    </div>
  );
}
