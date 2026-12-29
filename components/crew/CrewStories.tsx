'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CrewMemberView, DailyBoard, PracticeFeedItem } from '@/lib/contracts';
import { Medallion } from '@/components/brand/Medallion';
import { firstNameOf, memberDayStatus, sortMembersYouFirst } from './crewUtils';
import styles from './CrewStories.module.css';

export interface CrewStoriesProps {
  members: CrewMemberView[];
  todayBoard: DailyBoard;
  practiceFeed?: PracticeFeedItem[] | null;
  proofDate?: string | null;
  onSelectMember: (userId: string) => void;
  /** Scroll container test id, e.g. `crew-stories`. */
  testId: string;
  /** Per-circle prefix so each is `${storyTestIdPrefix}-${userId}`. */
  storyTestIdPrefix: string;
}

/**
 * Horizontal painted story circles (you first) shown on the Crew tab.
 * Web affordances: native horizontal trackpad/touch scroll plus Prev/Next buttons
 * and keyboard-focusable story buttons that open the person dialog.
 */
export function CrewStories({
  members,
  todayBoard,
  practiceFeed,
  proofDate,
  onSelectMember,
  testId,
  storyTestIdPrefix,
}: CrewStoriesProps) {
  const ordered = sortMembersYouFirst(members);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const updateArrows = useCallback(() => {
    const node = scrollerRef.current;
    if (!node) return;
    const maxScroll = Math.max(0, node.scrollWidth - node.clientWidth);
    setCanPrev(node.scrollLeft > 2);
    setCanNext(node.scrollLeft < maxScroll - 2);
  }, []);

  useEffect(() => {
    const node = scrollerRef.current;
    if (!node) return undefined;
    updateArrows();
    node.addEventListener('scroll', updateArrows, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateArrows);
      observer.observe(node);
    }
    window.addEventListener('resize', updateArrows);
    return () => {
      node.removeEventListener('scroll', updateArrows);
      observer?.disconnect();
      window.removeEventListener('resize', updateArrows);
    };
  }, [ordered.length, updateArrows]);

  if (ordered.length === 0) return null;

  const scrollByStep = (direction: 1 | -1) => {
    const node = scrollerRef.current;
    if (!node) return;
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    node.scrollBy({ left: direction * Math.max(180, node.clientWidth * 0.7), behavior: reduced ? 'auto' : 'smooth' });
  };

  return (
    <div className={styles.wrap}>
      <div
        ref={scrollerRef}
        className={styles.scroller}
        data-testid={testId}
        role="group"
        aria-label="Crew updates"
      >
        <ul className={styles.list}>
          {ordered.map((member) => {
            const status = memberDayStatus(member.userId, todayBoard, practiceFeed, proofDate);
            return (
              <li key={member.userId} className={styles.item}>
                <button
                  type="button"
                  className={styles.storyBtn}
                  data-testid={`${storyTestIdPrefix}-${member.userId}`}
                  aria-label={`${member.displayName} update`}
                  onClick={() => onSelectMember(member.userId)}
                >
                  <span
                    className={styles.ring}
                    style={{ borderColor: status.ringColor }}
                  >
                    <span className={styles.inkRing}>
                      <Medallion
                        initial={member.displayName}
                        color={member.avatarColor}
                        size="md"
                        title=""
                      />
                    </span>
                  </span>
                  <span className={styles.name}>{firstNameOf(member.displayName)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      {ordered.length > 2 ? (
        <div className={styles.arrows}>
          <button
            type="button"
            className={styles.arrowBtn}
            aria-label="Previous stories"
            data-testid="crew-stories-prev"
            disabled={!canPrev}
            onClick={() => scrollByStep(-1)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path
                d="M14.5 5.5 L8 12 L14.5 18.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            className={styles.arrowBtn}
            aria-label="Next stories"
            data-testid="crew-stories-next"
            disabled={!canNext}
            onClick={() => scrollByStep(1)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path
                d="M9.5 5.5 L16 12 L9.5 18.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.8"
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
