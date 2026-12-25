import { describe, expect, it } from 'vitest';
import { mapShareCardRow, mapSharedReadingJson, type ShareCardRow } from '@/lib/services/publicCard';

function row(overrides: Partial<ShareCardRow> = {}): ShareCardRow {
  return {
    id: 'CardId12345678',
    proof_id: 'proof-1',
    user_id: 'user-1',
    issue_no: 2,
    proof_date: '2026-12-26',
    event_type: 'tricky_bit',
    proof_score: 6.7,
    capped: false,
    is_rescue: false,
    is_baseline: false,
    grid_json: { showUp: 2, evidence: 2, explain: 1, struggle: 1, growth: 2 },
    uncertain_json: null,
    streak: 2,
    card_quote: 'Clean F chord today.',
    sharer_name: 'Riya',
    skill_name: 'Guitar',
    beat_k: 0,
    beat_of: 3,
    reading_json: { title: 'The Hobbit', authors: ['J.R.R. Tolkien'], progressPct: 42 },
    created_at: '2026-12-26T10:00:00.000Z',
    ...overrides,
  };
}

describe('public Proof Card reading context gating', () => {
  it('parses valid reading snapshots and drops malformed ones', () => {
    expect(mapSharedReadingJson({ title: ' Book ', authors: ['A', 2], progressPct: 42.6 })).toEqual({
      title: 'Book',
      authors: ['A'],
      progressPct: 43,
    });
    expect(mapSharedReadingJson({ title: '', authors: [] })).toBeNull();
    expect(mapSharedReadingJson({ title: 'Book', authors: [], progressPct: 'x' })).toEqual({
      title: 'Book',
      authors: [],
      progressPct: null,
    });
    expect(mapSharedReadingJson(null)).toBeNull();
    expect(mapSharedReadingJson('nope')).toBeNull();
  });

  it('includes reading only when the reader confirmed shareReadingPublic is true', () => {
    const shown = mapShareCardRow(row(), null, true);
    expect(shown.reading).toEqual({ title: 'The Hobbit', authors: ['J.R.R. Tolkien'], progressPct: 42 });

    const hidden = mapShareCardRow(row(), null, false);
    expect('reading' in hidden).toBe(false);
    expect(JSON.stringify(hidden)).not.toContain('Hobbit');
  });

  it('omits the reading key entirely when no snapshot exists', () => {
    const noContext = mapShareCardRow(row({ reading_json: null }), null, true);
    expect('reading' in noContext).toBe(false);
    const noField = mapShareCardRow(row({ reading_json: undefined }), null, true);
    expect('reading' in noField).toBe(false);
  });

  it('keeps the card snapshot fields intact', () => {
    const mapped = mapShareCardRow(row(), 'https://example.test/p.jpg', true);
    expect(mapped.cardId).toBe('CardId12345678');
    expect(mapped.sharerName).toBe('Riya');
    expect(mapped.skillName).toBe('Guitar');
    expect(mapped.proofScore).toBe(6.7);
    expect(mapped.practicePhotoUrl).toBe('https://example.test/p.jpg');
  });
});
