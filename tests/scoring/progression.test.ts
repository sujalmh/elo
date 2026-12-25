import { describe, expect, it } from 'vitest';
import {
  deriveNotebookEntries,
  deriveNotebookStatus,
  resolveNotebookTitle,
  type NotebookEntryInput,
  type NotebookTransitionProof,
} from '@/lib/scoring/progression';

const entry = (
  proofId: string,
  proofDate: string,
  event: NotebookEntryInput['event'] = 'teach_it',
  title: string | null = null,
  sequence?: number,
): NotebookEntryInput => ({ proofId, proofDate, event, title, sequence });

const transition = (
  id: string,
  proofDate: string,
  event: NotebookTransitionProof['event'],
  explain: NotebookTransitionProof['explain'],
  sourceProofIds: string[] = [],
  sequence?: number,
): NotebookTransitionProof => ({ id, proofDate, sequence, event, explain, sourceProofIds });

describe('Notebook entries', () => {
  it('creates one entry per scored proof with 105B title or deterministic fallback', () => {
    const entries = [
      entry('p2', '2026-12-26', 'tricky_bit', '  My tricky bit title  '),
      entry('p1', '2026-12-25', 'teach_it', null),
      entry('p3', '2026-12-27', 'remix', '   '),
    ];
    const result = deriveNotebookEntries(entries, []);
    expect(result.map((e) => e.proofId)).toEqual(['p1', 'p2', 'p3']);
    expect(result[0].title).toBe('Practice update (2026-12-25)');
    expect(result[1].title).toBe('My tricky bit title');
    expect(result[2].title).toBe('Try it another way (2026-12-27)');
    expect(result.every((e) => e.status === 'learned')).toBe(true);
    expect(resolveNotebookTitle('before_after', '2026-12-29', undefined)).toBe(
      'Then and now (2026-12-29)',
    );
  });

  it('includes Bonus entries (Bonus gets feedback + a Notebook entry)', () => {
    const result = deriveNotebookEntries(
      [entry('bonus', '2026-12-26', 'tricky_bit', 'Rest-day bonus')],
      [],
    );
    expect(result).toEqual([
      {
        proofId: 'bonus',
        proofDate: '2026-12-26',
        title: 'Rest-day bonus',
        status: 'learned',
      },
    ]);
  });
});

describe('Notebook transitions', () => {
  const entries = [entry('p1', '2026-12-25', 'teach_it', 'First lesson')];

  it('From Memory Explain 2 referencing an earlier proof → retained', () => {
    const scored = [transition('p3', '2026-12-27', 'from_memory', 2, ['p1'])];
    expect(deriveNotebookStatus('p1', entries, scored)).toBe('retained');
  });

  it('From Memory Explain 0 or 1 → needs_relearning', () => {
    expect(
      deriveNotebookStatus('p1', entries, [transition('p3', '2026-12-27', 'from_memory', 1, ['p1'])]),
    ).toBe('needs_relearning');
    expect(
      deriveNotebookStatus('p1', entries, [transition('p3', '2026-12-27', 'from_memory', 0, ['p1'])]),
    ).toBe('needs_relearning');
  });

  it('Before & After also triggers transitions', () => {
    const scored = [transition('p5', '2026-12-29', 'before_after', 2, ['p1'])];
    expect(deriveNotebookStatus('p1', entries, scored)).toBe('retained');
  });

  it('latest applicable transition in chronological order wins, regardless of input order', () => {
    const scored = [
      transition('p5', '2026-12-29', 'before_after', 1, ['p1']), // latest → needs_relearning
      transition('p3', '2026-12-27', 'from_memory', 2, ['p1']), // earlier → retained
    ];
    expect(deriveNotebookStatus('p1', entries, scored)).toBe('needs_relearning');

    const reverse = [
      transition('p3', '2026-12-27', 'from_memory', 1, ['p1']),
      transition('p5', '2026-12-29', 'before_after', 2, ['p1']),
    ];
    expect(deriveNotebookStatus('p1', entries, reverse)).toBe('retained');
  });

  it('uses same-day sequence to decide later, and ignores same-day earlier/self references', () => {
    const sameDayEntries = [entry('p1', '2026-12-27', 'teach_it', null, 2)];
    const laterSameDay = [transition('p2', '2026-12-27', 'from_memory', 2, ['p1'], 3)];
    const earlierSameDay = [transition('p0', '2026-12-27', 'from_memory', 0, ['p1'], 1)];
    expect(deriveNotebookStatus('p1', sameDayEntries, laterSameDay)).toBe('retained');
    expect(deriveNotebookStatus('p1', sameDayEntries, earlierSameDay)).toBe('learned');
    // Self-reference never transitions.
    expect(
      deriveNotebookStatus('p1', sameDayEntries, [
        transition('p1', '2026-12-27', 'from_memory', 2, ['p1'], 9),
      ]),
    ).toBe('learned');
  });

  it('only From Memory and Before & After can trigger a transition', () => {
    for (const event of ['teach_it', 'tricky_bit', 'remix'] as const) {
      const scored = [transition('pX', '2026-12-28', event, 2, ['p1'])];
      expect(deriveNotebookStatus('p1', entries, scored)).toBe('learned');
    }
  });

  it('ignores references that do not include the entry', () => {
    const scored = [
      transition('p3', '2026-12-27', 'from_memory', 0, ['other-proof']),
      transition('p5', '2026-12-29', 'before_after', 2, []),
    ];
    expect(deriveNotebookStatus('p1', entries, scored)).toBe('learned');
  });

  it('bonus proofs can be entries and can trigger transitions to earlier entries', () => {
    const allEntries = [
      entry('p1', '2026-12-25', 'teach_it', null),
      entry('bonus', '2026-12-26', 'tricky_bit', 'Bonus'),
    ];
    const scored = [
      transition('bonus', '2026-12-26', 'from_memory', 2, ['p1']),
      transition('p4', '2026-12-28', 'before_after', 0, ['bonus']),
    ];
    const result = deriveNotebookEntries(allEntries, scored);
    expect(result.find((e) => e.proofId === 'p1')?.status).toBe('retained');
    expect(result.find((e) => e.proofId === 'bonus')?.status).toBe('needs_relearning');
  });
});
