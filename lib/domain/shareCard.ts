// Canonical Proof Card copy (pure, no server imports).
// Byte-for-byte with the UI fixtures: see lib/fixtures.ts `fixtureShareCard*`.

import {
  EVENT_LABEL,
  type EventType,
  type ProofGrid,
  type ProofMode,
  type ProofStatus,
  type ShareCardTextInput,
  type Tile,
  type UncertainFlags,
} from '@/lib/contracts';

export const CARD_BRAND = 'ELO';

/** Only scored proofs generate a card; Bonus practice never creates one. */
export function canCreateShareCard(proof: { status: ProofStatus; mode: ProofMode }): boolean {
  return proof.status === 'scored' && proof.mode !== 'bonus';
}

const TILE_EMOJI: Record<Tile, string> = { 0: '⬜', 1: '🟨', 2: '🟩' };
export const UNCERTAIN_EMOJI = '❔';

const GRID_ORDER: readonly (keyof ProofGrid)[] = ['showUp', 'evidence', 'explain', 'struggle', 'growth'];

/** Grid emojis in fixed order Show Up → Evidence → Explain → Struggle → Growth, no spaces. */
export function shareCardGridEmojis(
  grid: ProofGrid,
  uncertain?: UncertainFlags | null,
): string {
  return GRID_ORDER.map((key) => {
    if (key !== 'showUp' && key !== 'growth' && uncertain?.[key]) return UNCERTAIN_EMOJI;
    return TILE_EMOJI[grid[key]];
  }).join('');
}

function eventLabel(event: EventType): string {
  return EVENT_LABEL[event];
}

/**
 * Exact Proof Card copy. Baseline and Rescue cards pass `beat: null` and omit
 * the Beat line; Bonus proofs never create a card. `skillName: null` omits the
 * skill line; Rescue adds “(Rescue, capped at 6.0)” after the score.
 */
export function buildShareCardText(input: ShareCardTextInput): string {
  const lines: string[] = [
    `🎯 ${CARD_BRAND} #${String(input.issueNo).padStart(2, '0')}`,
    eventLabel(input.event),
  ];

  if (input.skillName !== null && input.skillName !== '') {
    lines.push(input.skillName);
  }

  const score = `${input.proofScore.toFixed(1)}/10`;
  lines.push(input.isRescue ? `${score} (Rescue, capped at 6.0)` : score);
  lines.push(`Streak ${input.streak}🔥`);
  lines.push(shareCardGridEmojis(input.grid, input.uncertain));
  lines.push('');
  lines.push(`"${input.quote}"`);
  lines.push('');

  if (input.beat !== null) {
    lines.push(`Beat ${input.beat.k}/${input.beat.of} Crewmates?`);
  }
  lines.push(`Start your own practice: ${input.url}`);

  return lines.join('\n');
}
