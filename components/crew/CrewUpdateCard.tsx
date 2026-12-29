'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { EVENT_LABEL, type FeedItem, type PracticeFeedItem } from '@/lib/contracts';
import { Medallion } from '@/components/brand/Medallion';
import { finePrintFor } from './crewUtils';
import styles from './CrewUpdateCard.module.css';

export interface CrewActionHandlers {
  witnessBusyId: string | null;
  cheeringId: string | null;
  onVouch: (proofId: string) => void;
  onFlag: (item: FeedItem) => void;
  onCheer: (proofId: string) => void;
}

function CameraGlyph() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M4 7.5h3l1.4-2h7.2L17 7.5h3a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 20 19H4a1.5 1.5 0 0 1-1.5-1.5V9A1.5 1.5 0 0 1 4 7.5Z"
        fill="var(--cream, #fbf1de)"
        stroke="var(--ink, #1b1a2f)"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="13" r="3.6" fill="var(--butter, #f6c453)" stroke="var(--ink, #1b1a2f)" strokeWidth="2" />
    </svg>
  );
}

function CheerGlyph({ filled }: { filled: boolean }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M12 20.5 C5.5 16.4 3 12.9 3 9.4 C3 6.6 5.1 4.6 7.7 4.6 C9.4 4.6 10.9 5.5 12 7 C13.1 5.5 14.6 4.6 16.3 4.6 C18.9 4.6 21 6.6 21 9.4 C21 12.9 18.5 16.4 12 20.5 Z"
        fill={filled ? '#E4472B' : '#FBF1DE'}
        stroke="#1B1A2F"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Painted photo frame for Crew updates and the person sheet; falls back to paper on error. */
export function CrewPhotoFrame({
  photoUrl,
  height = 136,
  testId,
}: {
  photoUrl: string;
  height?: number;
  testId?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = failedUrl === photoUrl;
  return (
    <div
      className={styles.photoFrame}
      style={{ height }}
      data-testid={testId}
      data-photo-fallback={failed ? 'true' : undefined}
    >
      {failed ? (
        <div className={styles.photoFallback} role="img" aria-label="Practice photo">
          <CameraGlyph />
        </div>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className={styles.photoImage}
          src={photoUrl}
          alt="Practice photo"
          loading="lazy"
          onError={() => setFailedUrl(photoUrl)}
        />
      )}
    </div>
  );
}

/** Shared Vouch / Flag / Cheer row for update cards and the person sheet. */
export function CrewUpdateActions({
  item,
  handlers,
  testIdPrefix = 'crew-update',
  receiptHref = null,
}: {
  item: FeedItem;
  handlers: CrewActionHandlers;
  testIdPrefix?: string;
  receiptHref?: string | null;
}) {
  const hasAny =
    Boolean(item.vouchedByDisplayName) ||
    Boolean(item.myWitnessAction) ||
    item.canVouch ||
    item.canFlag ||
    item.canCheer ||
    item.cheerCount > 0 ||
    item.cheeredByMe ||
    Boolean(receiptHref);
  if (!hasAny) return null;

  const witnessBusy = handlers.witnessBusyId === item.proofId;
  const witnessLocked = handlers.witnessBusyId !== null;
  const cheering = handlers.cheeringId === item.proofId;
  const vouchedLine = item.vouchedByDisplayName
    ? `Vouched by ${item.vouchedByDisplayName}`
    : item.myWitnessAction
      ? `You ${item.myWitnessAction === 'vouch' ? 'vouched for' : 'flagged'} this proof.`
      : null;

  return (
    <div className={styles.foot}>
      <span className={styles.footNote}>{vouchedLine ?? ''}</span>
      <div className={styles.footActions}>
        {item.canVouch ? (
          <button
            type="button"
            className={styles.vouchBtn}
            data-testid={`${testIdPrefix}-vouch-${item.proofId}`}
            disabled={witnessBusy}
            onClick={() => handlers.onVouch(item.proofId)}
          >
            {witnessBusy ? 'Vouching…' : 'Vouch'}
          </button>
        ) : null}
        {item.canFlag ? (
          <button
            type="button"
            className={styles.flagBtn}
            data-testid={`${testIdPrefix}-flag-${item.proofId}`}
            disabled={witnessLocked}
            onClick={() => handlers.onFlag(item)}
          >
            Flag
          </button>
        ) : null}
        {receiptHref ? (
          <Link
            href={receiptHref}
            className={styles.seeLink}
            data-testid={`${testIdPrefix}-receipt-${item.proofId}`}
          >
            See your card
          </Link>
        ) : null}
        {item.canCheer ? (
          <button
            type="button"
            className={styles.cheerBtn}
            data-testid={`${testIdPrefix}-cheer-${item.proofId}`}
            aria-label={`Cheer ${item.displayName}`}
            aria-pressed={item.cheeredByMe}
            disabled={cheering}
            onClick={() => handlers.onCheer(item.proofId)}
          >
            <CheerGlyph filled={item.cheeredByMe} />
            <span>
              {cheering ? 'Sending…' : item.cheeredByMe ? 'Cheered' : 'Cheer'}
              {item.cheerCount > 0 ? ` · ${item.cheerCount}` : ''}
            </span>
          </button>
        ) : item.cheerCount > 0 || item.cheeredByMe ? (
          <span className={styles.cheeredNote}>
            {item.cheeredByMe ? (
              <>
                <span>{item.cheerCount}</span>
                <span aria-hidden="true"> · </span>
                <span>You cheered</span>
              </>
            ) : (
              `${item.cheerCount} ${item.cheerCount === 1 ? 'cheer' : 'cheers'}`
            )}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function CardShell({
  children,
  footer,
  onOpen,
  openLabel,
}: {
  children: ReactNode;
  footer?: ReactNode;
  onOpen?: () => void;
  openLabel?: string;
}) {
  return (
    <article className={styles.card}>
      {onOpen ? (
        <button
          type="button"
          className={styles.openButton}
          aria-label={openLabel}
          onClick={onOpen}
        >
          {children}
        </button>
      ) : (
        <div className={styles.openBody}>{children}</div>
      )}
      {footer}
      <span className={styles.innerLine} aria-hidden="true" />
    </article>
  );
}

/** One proof update card with playing-card framing: header, score, photo, quote, actions. */
export function CrewUpdateCard({
  item,
  onPress,
  actions,
  preview = false,
  receiptHref,
  testIdPrefix = 'crew-update',
}: {
  item: FeedItem;
  onPress?: (item: FeedItem) => void;
  actions?: CrewActionHandlers | null;
  preview?: boolean;
  receiptHref?: string | null;
  testIdPrefix?: string;
}) {
  const fine = finePrintFor(item);
  const quote = (item.quote || item.transcript || '').trim();
  const scored = item.proofScore != null;
  const statusLabel =
    item.status === 'needs_witness'
      ? 'Needs a Crewmate'
      : item.status === 'scored'
        ? 'Scored'
        : 'Pending';
  return (
    <CardShell
      onOpen={onPress ? () => onPress(item) : undefined}
      openLabel={onPress ? `${item.displayName} update` : undefined}
      footer={
        actions ? (
          <CrewUpdateActions
            item={item}
            handlers={actions}
            testIdPrefix={testIdPrefix}
            receiptHref={receiptHref ?? null}
          />
        ) : null
      }
    >
      <div className={styles.head}>
        <span className={styles.avatarRing}>
          <Medallion initial={item.displayName} color={item.avatarColor} size="md" title="" />
        </span>
        <div className={styles.who}>
          <p className={styles.name}>
            {item.displayName}
            {item.isMe ? ' (you)' : ''}
          </p>
          <p className={styles.meta}>
            {item.skillName ?? 'Skill'} · {EVENT_LABEL[item.event]}
          </p>
        </div>
        {scored ? (
          <span className={styles.scoreBadge}>
            {item.proofScore!.toFixed(1)}
          </span>
        ) : (
          <span className={styles.statusBadge}>{statusLabel}</span>
        )}
      </div>
      {item.photoUrl ? (
        <CrewPhotoFrame
          photoUrl={item.photoUrl}
          height={136}
          testId={`crew-update-photo-${item.proofId}`}
        />
      ) : null}
      {quote ? (
        <blockquote className={styles.quote}>
          <p>{quote}</p>
        </blockquote>
      ) : null}
      {fine ? <p className={styles.fine}>{fine}</p> : null}
    </CardShell>
  );
}

/** Painted playing-card shell for a practice-log update (no score or actions). */
export function PracticeUpdateCard({
  item,
  onPress,
}: {
  item: PracticeFeedItem;
  onPress?: () => void;
}) {
  const note = (item.note ?? '').trim();
  return (
    <CardShell
      onOpen={onPress}
      openLabel={onPress ? `${item.displayName} practice update` : undefined}
    >
      <div className={styles.head}>
        <span className={styles.avatarRing}>
          <Medallion initial={item.displayName} color={item.avatarColor} size="md" title="" />
        </span>
        <div className={styles.who}>
          <p className={styles.name}>
            {item.displayName}
            {item.isMe ? ' (you)' : ''}
          </p>
          <p className={styles.meta}>{item.skillName ?? 'Skill'}</p>
        </div>
        <span className={styles.loggedPill}>{`Logged ${item.minutes} min`}</span>
      </div>
      {item.photoUrl ? (
        <CrewPhotoFrame
          photoUrl={item.photoUrl}
          height={136}
          testId={`crew-practice-photo-${item.checkinId}`}
        />
      ) : null}
      {note ? (
        <blockquote className={styles.quote}>
          <p>{note}</p>
        </blockquote>
      ) : null}
      <p className={styles.fine}>
        {item.isBonus ? (
          <>
            <span>Practice logged</span>
            <span aria-hidden="true"> · </span>
            <span>Bonus</span>
          </>
        ) : (
          'Practice logged'
        )}
      </p>
    </CardShell>
  );
}
