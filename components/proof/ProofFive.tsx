import type { CSSProperties } from 'react';
import type { ProofGrid, UncertainFlags } from '@/lib/contracts';
import styles from './Receipt.module.css';

export const PROOF_FIVE_KEYS = [
  'showUp',
  'evidence',
  'explain',
  'struggle',
  'growth',
] as const;

export type ProofFiveKey = (typeof PROOF_FIVE_KEYS)[number];

export const PROOF_FIVE_LABELS: Record<ProofFiveKey, string> = {
  showUp: 'Show Up',
  evidence: 'Evidence',
  explain: 'Explain',
  struggle: 'Struggle',
  growth: 'Growth',
};

export interface ProofFiveProps {
  /** Grid values; ignored when `pending` is true or null. */
  grid?: ProofGrid | null;
  /** Uncertain checks render as a neutral ❔ tile counted as 1. */
  uncertain?: UncertainFlags | null;
  /** Render five dashed gem placeholders (Needs a Crewmate). */
  pending?: boolean;
  /** Pop-in entry animation with 55ms stagger. Default true. */
  animate?: boolean;
  className?: string;
}

function isUncertainKey(
  key: ProofFiveKey,
  uncertain: UncertainFlags | null | undefined,
): boolean {
  if (!uncertain) return false;
  if (key === 'evidence' || key === 'explain' || key === 'struggle') {
    return Boolean(uncertain[key]);
  }
  return false;
}

function fillFor(value: 0 | 1 | 2): string {
  if (value === 2) return '#1E7A52';
  if (value === 1) return '#F6A723';
  return '#FBF1DE';
}

function innerStrokeFor(value: 0 | 1 | 2): string {
  if (value === 2) return 'rgba(251,241,222,0.35)';
  if (value === 1) return 'rgba(27,26,47,0.22)';
  return 'rgba(27,26,47,0.25)';
}

/**
 * Proof 5: five octagonal gem tokens — Show Up, Evidence, Explain, Struggle,
 * Growth. 2 = leaf gem, 1 = marigold gem, 0 = cream gem; a Prism-unsure check
 * becomes a neutral tile with ❔ (still counted as 1). Needs a Crewmate uses
 * dashed placeholder outlines instead.
 */
export function ProofFive({
  grid,
  uncertain = null,
  pending = false,
  animate = true,
  className,
}: ProofFiveProps) {
  const classes = [styles.proofFive, className].filter(Boolean).join(' ');
  const showPending = pending || !grid;

  return (
    <ol className={classes} aria-label="Proof 5">
      {PROOF_FIVE_KEYS.map((key, index) => {
        const label = PROOF_FIVE_LABELS[key];
        const value = grid ? grid[key] : 0;
        const unsure = !showPending && isUncertainKey(key, uncertain);
        const animateGem = animate && !showPending;
        const gemStyle = animateGem
          ? ({ animationDelay: `${320 + index * 55}ms` } as CSSProperties)
          : undefined;

        let ariaLabel: string;
        if (showPending) {
          ariaLabel = `${label}: waiting for a Crew-mate`;
        } else if (unsure) {
          ariaLabel = 'Neutral 1, Ollie was unsure';
        } else {
          ariaLabel = `${label}: ${value} of 2`;
        }

        return (
          <li key={key} className={styles.gemCol}>
            <span
              className={[
                styles.gem,
                animateGem ? styles.gemPop : '',
                showPending ? styles.gemPending : '',
              ]
                .filter(Boolean)
                .join(' ')}
              style={gemStyle}
              role="img"
              aria-label={ariaLabel}
            >
              {showPending ? (
                <svg
                  className={styles.gemSvg}
                  viewBox="0 0 48 48"
                  aria-hidden="true"
                  focusable="false"
                >
                  <polygon
                    points="15,4 33,4 44,15 44,33 33,44 15,44 4,33 4,15"
                    fill="#FBF1DE"
                    fillOpacity="0.45"
                    stroke="#1B1A2F"
                    strokeWidth="2.2"
                    strokeDasharray="3.4 2.6"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <>
                  <svg
                    className={styles.gemSvg}
                    viewBox="0 0 48 48"
                    aria-hidden="true"
                    focusable="false"
                  >
                    <polygon
                      points="15,4 33,4 44,15 44,33 33,44 15,44 4,33 4,15"
                      fill={unsure ? '#F3E4CB' : fillFor(value)}
                      stroke="#1B1A2F"
                      strokeWidth="2.4"
                      strokeLinejoin="round"
                    />
                    <polygon
                      points="17,8 31,8 40,17 40,31 31,40 17,40 8,31 8,17"
                      fill="none"
                      stroke={unsure ? 'rgba(27,26,47,0.25)' : innerStrokeFor(value)}
                      strokeWidth="1.3"
                    />
                  </svg>
                  <span
                    className={[
                      styles.gemValue,
                      unsure
                        ? styles.gemValueUnsure
                        : value === 2
                          ? styles.gemValueLeaf
                          : styles.gemValueInk,
                    ].join(' ')}
                    aria-hidden="true"
                  >
                    {unsure ? '❔' : value}
                  </span>
                </>
              )}
            </span>
            <span className={styles.gemLabel}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

export default ProofFive;
