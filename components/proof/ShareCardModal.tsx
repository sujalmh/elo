'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Seal } from '@/components/ui/Seal';
import { EVENT_LABEL, MAX_CUSTOM_QUOTE_CHARS, type ProofGrid, type ReceiptResponse } from '@/lib/contracts';
import { buildShareCardText } from '@/lib/domain/shareCard';
import { ProofFive } from './ProofFive';
import styles from './Receipt.module.css';

export interface ShareCardModalProps {
  open: boolean;
  onClose: () => void;
  receipt: ReceiptResponse;
  profileName: string;
  skillName: string;
}

const EMPTY_GRID: ProofGrid = {
  showUp: 0,
  evidence: 0,
  explain: 0,
  struggle: 0,
  growth: 0,
};

export function padIssue(issueNo: number): string {
  return String(Math.max(0, Math.round(issueNo))).padStart(2, '0');
}

/** Hand-drawn barcode (decorative) — matches the sketch-board card footer. */
export function Barcode({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="68"
      height="32"
      viewBox="0 0 68 32"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="2" width="3" height="28" fill="#1B1A2F" />
      <rect x="7" y="2" width="1.5" height="28" fill="#1B1A2F" />
      <rect x="11" y="2" width="4" height="26" fill="#1B1A2F" />
      <rect x="18" y="2" width="2" height="28" fill="#1B1A2F" />
      <rect x="22" y="2" width="1.5" height="25" fill="#1B1A2F" />
      <rect x="26" y="2" width="3.5" height="28" fill="#1B1A2F" />
      <rect x="32" y="2" width="2" height="27" fill="#1B1A2F" />
      <rect x="36" y="2" width="4.5" height="28" fill="#1B1A2F" />
      <rect x="43" y="2" width="1.5" height="26" fill="#1B1A2F" />
      <rect x="47" y="2" width="3" height="28" fill="#1B1A2F" />
      <rect x="52" y="2" width="2" height="27" fill="#1B1A2F" />
      <rect x="56" y="2" width="4" height="28" fill="#1B1A2F" />
      <rect x="63" y="2" width="2.5" height="28" fill="#1B1A2F" />
    </svg>
  );
}

function copyWithFallback(value: string): Promise<boolean> {
  return (async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch {
      /* fall through to select-and-copy */
    }
    try {
      const area = document.createElement('textarea');
      area.value = value;
      area.setAttribute('readonly', 'true');
      area.style.position = 'fixed';
      area.style.top = '0';
      area.style.left = '-9999px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.focus();
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      if (ok) return true;
    } catch {
      /* fall through to prompt */
    }
    try {
      window.prompt('Copy your Proof Card:', value);
    } catch {
      /* ignore */
    }
    return false;
  })();
}

/**
 * Share Proof Card sheet (native <dialog>): live mini Proof Card preview, the
 * exact canonical share text from `buildShareCardText`, quote picker, custom
 * line (max 80 chars), skill toggle, copy text / copy link.
 * Self-contained for Day 0: never calls the real share-card API.
 */
export function ShareCardModal({
  open,
  onClose,
  receipt,
  profileName,
  skillName,
}: ShareCardModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  const proof = receipt.proof;
  const candidates = receipt.share.candidates;
  const proofScore = proof.proofScore ?? 0;
  const grid = proof.grid ?? EMPTY_GRID;
  const uncertain = proof.uncertain ?? null;

  const initial = useMemo(() => {
    if (candidates.length > 0) {
      if (receipt.quote) {
        const exact = candidates.findIndex((candidate) => candidate === receipt.quote);
        if (exact >= 0) return { index: exact as number | null, custom: '' };
        return { index: null, custom: receipt.quote };
      }
      return { index: 0 as number | null, custom: '' };
    }
    return { index: null, custom: receipt.quote ?? '' };
  }, [candidates, receipt.quote]);

  const [selectedIndex, setSelectedIndex] = useState<number | null>(initial.index);
  const [customText, setCustomText] = useState(initial.custom);
  const [skillVisible, setSkillVisible] = useState(true);
  const [copied, setCopied] = useState<'text' | 'link' | null>(null);
  const [url, setUrl] = useState<string>(receipt.share.card?.url ?? '');

  useEffect(() => {
    setUrl(receipt.share.card?.url ?? `${window.location.origin}/share/preview`);
  }, [receipt.share.card?.url]);

  /* Open/close the native dialog as `open` changes. */
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        try {
          if (typeof dialog.showModal === 'function') dialog.showModal();
          else dialog.setAttribute('open', '');
        } catch {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(
    () => () => {
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    },
    [],
  );

  const quote =
    selectedIndex !== null ? (candidates[selectedIndex] ?? '') : customText.trim();
  const skillAvailable = skillName.trim().length > 0 && !proof.isBaseline;
  const shownSkill = skillVisible && skillAvailable ? skillName : null;
  const beat = receipt.share.card?.preview.beat ?? null;

  const shareText = buildShareCardText({
    issueNo: proof.issueNo,
    event: proof.event,
    proofScore,
    capped: proof.capped,
    isRescue: proof.isRescue,
    isBaseline: proof.isBaseline,
    skillName: shownSkill,
    streak: receipt.tracker.streak.current,
    grid,
    uncertain,
    quote,
    beat,
    url,
  });

  const markCopied = (kind: 'text' | 'link') => {
    setCopied(kind);
    if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = window.setTimeout(() => {
      setCopied(null);
      copiedTimerRef.current = null;
    }, 2000);
  };

  const selectCandidate = (index: number) => {
    setSelectedIndex(index);
    setCustomText('');
    setCopied(null);
  };

  const handleCustomChange = (value: string) => {
    setCustomText(value);
    setSelectedIndex(null);
    setCopied(null);
  };

  const handleCopyText = async () => {
    if (quote.trim().length === 0) return;
    const ok = await copyWithFallback(shareText);
    if (ok) markCopied('text');
  };

  const handleCopyLink = async () => {
    if (!url) return;
    const ok = await copyWithFallback(url);
    if (ok) markCopied('link');
  };

  return (
    <dialog
      ref={dialogRef}
      className={styles.modal}
      aria-labelledby="share-card-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
    >
      <div className={styles.modalSheet}>
        <div className={styles.modalHead}>
          <h2 id="share-card-title" className={styles.modalTitle}>
            Share your Proof Card
          </h2>
          <button
            type="button"
            className={styles.modalClose}
            onClick={onClose}
            aria-label="Close share card"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#1B1A2F"
              strokeWidth="3"
              strokeLinecap="round"
              aria-hidden="true"
              focusable="false"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        {/* Live mini Proof Card preview — no audio, no transcript. */}
        <div className={styles.miniCard} role="group" aria-label="Proof Card preview">
          <div className={styles.miniSeal}>
            <Seal kind="checked" />
          </div>
          <div className={styles.miniTop}>
            <span className={styles.miniEvent}>{EVENT_LABEL[proof.event]}</span>
            <span className={styles.miniMeta}>Elo #{padIssue(proof.issueNo)}</span>
          </div>
          <div className={styles.miniScoreRow}>
            <span className={styles.miniScore}>{proofScore.toFixed(1)}</span>
            <span className={styles.miniOutOf}>/10</span>
            {proof.isRescue ? (
              <span className={styles.miniNote}>Rescue, capped at 6.0</span>
            ) : proof.isBaseline ? (
              <span className={styles.miniNote}>Baseline proof</span>
            ) : null}
          </div>
          <ProofFive grid={grid} uncertain={uncertain} animate={false} className={styles.miniFive} />
          {quote.length > 0 ? (
            <p className={styles.miniQuote}>
              <mark>{quote}</mark>
            </p>
          ) : null}
          <div className={styles.miniFooter}>
            <div className={styles.miniPerson}>
              <span className={styles.miniName}>{profileName}</span>
              {shownSkill ? <span className={styles.miniSkill}>{shownSkill}</span> : null}
            </div>
            <Barcode className={styles.miniBarcode} />
          </div>
        </div>

        {/* Quote picker */}
        <div className={styles.picker}>
          <h3 className={styles.fieldLabel}>Choose a quote</h3>
          {candidates.length > 0 ? (
            <div className={styles.quoteList}>
              {candidates.map((candidate, index) => {
                const active = selectedIndex === index;
                return (
                  <button
                    key={`${index}-${candidate}`}
                    type="button"
                    className={[styles.quoteRow, active ? styles.quoteRowActive : '']
                      .filter(Boolean)
                      .join(' ')}
                    aria-pressed={active}
                    onClick={() => selectCandidate(index)}
                  >
                    {candidate}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className={styles.quoteEmpty}>
              No saved quotes for this proof. Write your own line below.
            </p>
          )}

          <label className={styles.fieldLabel} htmlFor="share-custom-quote">
            Write your own line
          </label>
          <input
            id="share-custom-quote"
            className={styles.customInput}
            type="text"
            value={customText}
            maxLength={MAX_CUSTOM_QUOTE_CHARS}
            onChange={(event) => handleCustomChange(event.target.value)}
            placeholder="One line from your proof"
            autoComplete="off"
            aria-describedby="share-custom-count"
          />
          <div className={styles.customMeta}>
            <span id="share-custom-count" className={styles.customCount} aria-live="polite">
              {customText.length} / {MAX_CUSTOM_QUOTE_CHARS}
            </span>
          </div>

          <label className={styles.skillToggle}>
            <input
              type="checkbox"
              checked={skillVisible && skillAvailable}
              disabled={!skillAvailable}
              onChange={(event) => {
                setSkillVisible(event.target.checked);
                setCopied(null);
              }}
            />
            <span>Show skill?</span>
          </label>
        </div>

        {/* Exact canonical share text */}
        <div className={styles.shareTextBox}>
          <h3 className={styles.fieldLabel}>Share text</h3>
          <pre className={styles.shareText}>{shareText}</pre>
        </div>

        <div className={styles.modalActions}>
          <Button
            variant="primary"
            size="lg"
            full
            onClick={() => void handleCopyText()}
            disabled={quote.trim().length === 0}
          >
            {copied === 'text' ? 'Copied' : 'Copy text'}
          </Button>
          <div className={styles.modalLinks}>
            <Button
              variant="underline"
              className={styles.modalLink}
              onClick={() => void handleCopyLink()}
              disabled={!url}
            >
              {copied === 'link' ? 'Copied' : 'Copy link'}
            </Button>
            <Button variant="underline" className={styles.modalLink} onClick={onClose}>
              Close
            </Button>
          </div>
          <span className={styles.srOnly} role="status" aria-live="polite">
            {copied === 'text'
              ? 'Share text copied.'
              : copied === 'link'
                ? 'Link copied.'
                : ''}
          </span>
        </div>
      </div>
    </dialog>
  );
}

export default ShareCardModal;
