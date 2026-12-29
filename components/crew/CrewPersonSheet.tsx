'use client';

import { useEffect, useId, useRef } from 'react';
import { PAGES, type CrewMemberView } from '@/lib/contracts';
import { Medallion } from '@/components/brand/Medallion';
import { CrewPhotoFrame, CrewUpdateActions, type CrewActionHandlers } from './CrewUpdateCard';
import {
  canOpenCrewReceipt,
  finePrintFor,
  type CrewUpdateEntry,
  type MemberDayStatus,
} from './crewUtils';
import styles from './CrewPersonSheet.module.css';

export interface CrewPersonSheetProps {
  member: CrewMemberView | null;
  status: MemberDayStatus | null;
  entry: CrewUpdateEntry | null;
  handlers: CrewActionHandlers | null;
  preview?: boolean;
  onClose: () => void;
}

/**
 * Person update dialog: centered modal on desktop, bottom sheet on phones.
 * Big avatar + name + role, skill + status, quote/photo and shared actions.
 */
export function CrewPersonSheet({
  member,
  status,
  entry,
  handlers,
  preview = false,
  onClose,
}: CrewPersonSheetProps) {
  const uid = useId();
  const titleId = `${uid}-person-title`;
  const closeRef = useRef<HTMLButtonElement>(null);
  const open = member !== null && status !== null;

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement as HTMLElement | null;
    const frame = window.requestAnimationFrame(() => closeRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      if (previous && typeof previous.focus === 'function') previous.focus();
    };
  }, [open, onClose]);

  if (!member || !status) return null;

  const proofItem = entry?.kind === 'proof' ? entry.proof : null;
  const practice = entry?.kind === 'practice' ? entry.practice : null;
  const quote = (proofItem?.quote || proofItem?.transcript || practice?.note || '').trim();
  const fine = proofItem ? finePrintFor(proofItem) : null;
  const skillName = practice?.skillName ?? member.skillName ?? 'Skill';
  const photoUrl = practice?.photoUrl ?? proofItem?.photoUrl ?? null;
  const photoTestId = practice
    ? `crew-person-photo-${practice.checkinId}`
    : proofItem
      ? `crew-person-photo-${proofItem.proofId}`
      : undefined;
  const receiptHref =
    proofItem && canOpenCrewReceipt(proofItem, preview) ? PAGES.receipt(proofItem.proofId) : null;

  return (
    <div
      className={styles.overlay}
      data-testid="crew-person-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={styles.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="crew-person-sheet"
      >
        <div className={styles.sheetHead}>
          <span className={styles.kicker}>Update</span>
          <button
            ref={closeRef}
            type="button"
            className={styles.closeBtn}
            aria-label="Close"
            data-testid="crew-person-close"
            onClick={onClose}
          >
            <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
              <path
                d="M4 4l12 12M16 4L4 16"
                stroke="currentColor"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <div className={styles.head}>
          <span className={styles.ring} style={{ borderColor: status.ringColor }}>
            <span className={styles.inkRing}>
              <Medallion
                initial={member.displayName}
                color={member.avatarColor}
                size="lg"
                title=""
              />
            </span>
          </span>
          <div className={styles.headCopy}>
            <h2 id={titleId} className={styles.name}>
              {member.displayName}
              {member.isMe ? ' (you)' : ''}
            </h2>
            <p className={styles.role}>{member.role === 'admin' ? 'Admin' : 'Member'}</p>
          </div>
        </div>

        <div className={styles.metaRow}>
          <span className={styles.skillName}>{skillName}</span>
          <span className={styles.badge} data-tone={status.tone}>
            {status.badge}
          </span>
        </div>

        {practice ? (
          <div className={styles.entry} data-testid="crew-person-practice">
            <p className={styles.practiceLine}>
              <span className={styles.practicePlate}>{`Logged ${practice.minutes} min`}</span>
              <span className={styles.practiceWord}>{status.word}</span>
            </p>
            {photoUrl ? (
              <CrewPhotoFrame photoUrl={photoUrl} height={160} testId={photoTestId} />
            ) : null}
            {quote ? (
              <blockquote className={styles.quote}>
                <p>{quote}</p>
              </blockquote>
            ) : null}
            <p className={styles.fine}>
              {practice.isBonus ? (
                <>
                  <span>Practice logged</span>
                  <span aria-hidden="true"> · </span>
                  <span>Bonus</span>
                </>
              ) : (
                'Practice logged'
              )}
            </p>
          </div>
        ) : (
          <div className={styles.entry}>
            {photoUrl ? (
              <CrewPhotoFrame photoUrl={photoUrl} height={160} testId={photoTestId} />
            ) : null}
            {quote ? (
              <blockquote className={styles.quote}>
                <p>{quote}</p>
              </blockquote>
            ) : null}
            {fine ? <p className={styles.fine}>{fine}</p> : null}
            {proofItem && handlers ? (
              <CrewUpdateActions
                item={proofItem}
                handlers={handlers}
                testIdPrefix="crew-person"
                receiptHref={receiptHref}
              />
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
