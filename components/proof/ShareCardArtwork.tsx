'use client';

import { useEffect, useState } from 'react';
import type { EloCardSummary, ProofGrid, UncertainFlags } from '@/lib/contracts';
import { Owl } from '@/components/brand/Owl';
import { RepoQr } from '@/components/brand/RepoQr';
import { Wordmark } from '@/components/brand/Wordmark';
import { Ribbon } from '@/components/ui/Ribbon';
import { Seal } from '@/components/ui/Seal';
import { ProofFive } from './ProofFive';
import { EloWeekStrip } from './EloWeekStrip';
import {
  ShareCardWeekStrip,
  type ShareCardWeekDay,
} from './ShareCardWeekStrip';
import styles from './ShareCardArtwork.module.css';

export interface ShareCardArtworkProps {
  issueNo: number;
  eventLabel: string;
  proofScore: number;
  capped: boolean;
  isRescue: boolean;
  isBaseline: boolean;
  grid: ProofGrid;
  uncertain?: UncertainFlags | null;
  quote: string;
  sharerName: string;
  skillName: string | null;
  streak: number;
  beat: { k: number; of: number } | null;
  dayNo: number | null;
  photoUrl: string | null;
  url: string | null;
  /** Mon to Sun day-status strip; hidden when the receipt has no week data yet. */
  week?: ShareCardWeekDay[] | null;
  /** Elo rating + daily changes; preferred over the status strip when available. */
  elo?: EloCardSummary | null;
  /** Cream capture frame around the card; turn off when embedding the card on a page. */
  framed?: boolean;
  className?: string;
}

function padIssue(issueNo: number): string {
  return String(Math.max(0, Math.round(issueNo))).padStart(2, '0');
}

/**
 * Compact painted Proof Card used inside the share sheet and the PNG capture.
 * Mirrors mobile's PaintedProofCard compact layout: ribbon, wax seal, arch
 * photo, score, Proof 5, quote, issued footer, streak and the elo wordmark inside the card.
 */
export function ShareCardArtwork({
  issueNo,
  eventLabel,
  proofScore,
  capped,
  isRescue,
  isBaseline,
  grid,
  uncertain = null,
  quote,
  sharerName,
  skillName,
  streak,
  beat,
  dayNo,
  photoUrl,
  week = null,
  elo = null,
  framed = true,
  className,
}: ShareCardArtworkProps) {
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);
  useEffect(() => {
    setFailedPhotoUrl(null);
  }, [photoUrl]);
  const showPhoto = Boolean(photoUrl) && failedPhotoUrl !== photoUrl;
  const trimmedName = sharerName.trim() || 'Friend';
  const firstName = trimmedName.split(/\s+/)[0] || trimmedName;
  const ribbonText = dayNo ? `${firstName}'s Day ${dayNo}` : `${trimmedName}'s Proof Card`;
  const scoreNote = isRescue
    ? 'Rescue, capped at 6.0'
    : capped
      ? 'Max 6.0'
      : isBaseline
        ? 'Baseline proof'
        : null;
  const issue = padIssue(issueNo);

  return (
    <div
      className={[styles.artwork, framed ? '' : styles.artworkBare, className ?? '']
        .filter(Boolean)
        .join(' ')}
    >
      <article className={styles.card} aria-label="Proof Card preview">
        <span className={styles.innerLine} aria-hidden="true" />
        <div className={styles.ribbonWrap}>
          <Ribbon tone="marigold" className={styles.ribbon}>
            {ribbonText}
          </Ribbon>
        </div>
        <div className={styles.sealWrap}>
          <Seal kind="checked" />
        </div>

        <div className={styles.serialRow}>
          <span className={styles.serial}>Elo #{issue}</span>
          <span className={styles.event}>{eventLabel}</span>
        </div>

        <div className={styles.arch}>
          {showPhoto ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className={styles.photo}
              src={photoUrl ?? ''}
              alt=""
              crossOrigin="anonymous"
              onError={() => setFailedPhotoUrl(photoUrl)}
            />
          ) : (
            <div className={styles.placeholder}>
              <Owl variant="hero" title="" className={styles.placeholderOwl} />
              <span className={styles.photoTag}>Practice photo</span>
            </div>
          )}
          <div className={styles.nameBanner}>
            <strong>{trimmedName}</strong>
            {skillName ? <span>{skillName}</span> : null}
          </div>
        </div>

        <div className={styles.scoreRow}>
          <div className={styles.scoreCopy}>
            <span className={styles.scoreLabel}>Proof Score</span>
            <div className={styles.scoreLine}>
              <strong className={styles.scoreBig}>{proofScore.toFixed(1)}</strong>
              <span className={styles.scoreOf}>/10</span>
            </div>
            {scoreNote ? <span className={styles.scoreNote}>{scoreNote}</span> : null}
          </div>
          <span className={styles.issueBadge} aria-hidden="true">
            <span className={styles.issueSmall}>Issue</span>
            <span className={styles.issueNo}>{issue}</span>
          </span>
        </div>

        <ProofFive
          grid={grid}
          uncertain={uncertain}
          animate={false}
          className={styles.cardFive}
        />

        {quote ? (
          <blockquote className={styles.quote}>
            &ldquo;{quote}&rdquo;
          </blockquote>
        ) : null}

        {elo && elo.week.length === 7 ? (
          <EloWeekStrip
            week={elo.week}
            rating={elo.rating}
            todayDelta={elo.todayDelta}
            label="Daily Elo"
            className={styles.weekStrip}
            testId="share-elo-strip"
          />
        ) : (
          <ShareCardWeekStrip week={week} className={styles.weekStrip} label="This week" />
        )}

        <div className={styles.foot}>
          <span className={styles.stamp} aria-hidden="true">
            <Owl variant="stamp" title="" />
          </span>
          <div className={styles.footText}>
            <strong>{`Issued to ${trimmedName}`}</strong>
            <span>
              <span>{`No. ${issue}`}</span>
              {beat ? (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>{`Beat ${beat.k} of ${beat.of}`}</span>
                </>
              ) : null}
            </span>
          </div>
          <RepoQr className={styles.qr} />
        </div>

        <div className={styles.streakFoot}>
          <span className={styles.streakChip}>
            {streak === 1 ? `${streak} day streak` : `${streak} days streak`}
          </span>
        </div>

        <div className={styles.brandRow}>
          <Wordmark tone="ink" className={styles.brandWordmark} />
        </div>
      </article>
    </div>
  );
}
