// Ollie's Notebook transitions (deterministic, no AI arithmetic).
// One entry per scored proof (Bonus included — it gets feedback + an entry).
// A later From Memory or Before & After proof may reference an earlier proof
// via `sourceProofIds`; its Explain check decides the entry's status:
//   Explain 2 → retained, Explain 0 or 1 → needs_relearning.
// The latest applicable transition in chronological order wins.

import { EVENT_LABELS, type EventType, type Tier } from '@/lib/domain/types';
import type { NotebookStatus } from '@/lib/contracts';

export interface NotebookEntryInput {
  proofId: string;
  proofDate: string;
  /** Creation order within a day; lower comes first. */
  sequence?: number;
  event: EventType;
  /** Structured-model title (≤60 chars); a deterministic fallback is used when null/blank. */
  title?: string | null;
}

export interface NotebookTransitionProof {
  id: string;
  proofDate: string;
  sequence?: number;
  event: EventType;
  /** Resolved Explain check value (0 | 1 | 2) of this scored proof. */
  explain: Tier;
  /** Earlier proof ids referenced by this From Memory / Before & After proof. */
  sourceProofIds?: readonly string[];
}

export interface NotebookEntry {
  proofId: string;
  proofDate: string;
  title: string;
  status: NotebookStatus;
}

const TRANSITION_EVENTS: readonly EventType[] = ['from_memory', 'before_after'];

function compareChronologically(
  a: { proofDate: string; sequence?: number },
  b: { proofDate: string; sequence?: number },
): number {
  return a.proofDate.localeCompare(b.proofDate) || (a.sequence ?? 0) - (b.sequence ?? 0);
}

function isAfter(
  candidate: { proofDate: string; sequence?: number },
  entry: { proofDate: string; sequence?: number },
): boolean {
  return compareChronologically(candidate, entry) > 0;
}

function fallbackTitle(event: EventType, proofDate: string): string {
  return `${EVENT_LABELS[event]} (${proofDate})`;
}

/** Title from the structured model when present and non-blank, else the deterministic fallback. */
export function resolveNotebookTitle(
  event: EventType,
  proofDate: string,
  title?: string | null,
): string {
  const trimmed = title?.trim();
  return trimmed ? trimmed : fallbackTitle(event, proofDate);
}

/**
 * Status of one entry after every later scored proof's transition is applied.
 * `scoredProofs` are all scored proofs of the Season in any order; only later
 * From Memory / Before & After proofs that reference `entryProofId` count.
 */
export function deriveNotebookStatus(
  entryProofId: string,
  entries: readonly NotebookEntryInput[],
  scoredProofs: readonly NotebookTransitionProof[],
): NotebookStatus {
  const entry = entries.find((candidate) => candidate.proofId === entryProofId);
  if (!entry) throw new RangeError(`Unknown notebook entry: ${entryProofId}`);

  const transitions = scoredProofs
    .map((proof, index) => ({ proof, index }))
    .filter(
      ({ proof }) =>
        proof.id !== entryProofId &&
        TRANSITION_EVENTS.includes(proof.event) &&
        proof.sourceProofIds?.includes(entryProofId) === true &&
        isAfter(proof, entry),
    )
    .sort(
      (a, b) =>
        compareChronologically(a.proof, b.proof) || a.index - b.index,
    );

  const latest = transitions.at(-1)?.proof;
  if (!latest) return 'learned';
  return latest.explain === 2 ? 'retained' : 'needs_relearning';
}

/**
 * Build the Notebook: one entry per scored proof (including Bonus) in
 * chronological order, with resolved titles and transitioned statuses.
 */
export function deriveNotebookEntries(
  entries: readonly NotebookEntryInput[],
  scoredProofs: readonly NotebookTransitionProof[],
): NotebookEntry[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => compareChronologically(a.entry, b.entry) || a.index - b.index)
    .map(({ entry }) => ({
      proofId: entry.proofId,
      proofDate: entry.proofDate,
      title: resolveNotebookTitle(entry.event, entry.proofDate, entry.title),
      status: deriveNotebookStatus(entry.proofId, entries, scoredProofs),
    }));
}
