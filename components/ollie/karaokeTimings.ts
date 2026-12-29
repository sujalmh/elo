export interface WordTiming {
  /** Word plus its trailing whitespace, so wrapping keeps natural spacing and newlines. */
  text: string;
  start: number;
  /** End of the spoken word plus any trailing pause (highlight holds through the pause). */
  end: number;
}

/**
 * Splits reply text into words weighted by character length plus punctuation pauses
 * (comma/semicolon/colon ~ mid pause, sentence end / paragraph break ~ longer pause).
 * Weights map linearly onto audio progress 0..1 for a stable per-word timing table.
 */
export function buildKaraokeTimings(text: string): { words: WordTiming[]; total: number } {
  const raw = String(text ?? '').match(/\S+\s*/g) ?? [];
  let cursor = 0;
  const words: WordTiming[] = raw.map((rawWord) => {
    const letters = rawWord.replace(/[^\p{L}\p{N}'\u2019-]/gu, '');
    const base = Math.max(2.2, letters.length + 0.6);
    const stem = rawWord.trimEnd();
    let pause = 0;
    if (/[,;:]$/.test(stem)) pause += 2.4;
    else if (/[.!?\u2026]$/.test(stem)) pause += 4.2;
    const newlines = rawWord.match(/\n/g)?.length ?? 0;
    if (newlines > 0) pause += 3 * newlines;
    const start = cursor;
    cursor += base + pause;
    return { text: rawWord, start, end: cursor };
  });
  return { words, total: Math.max(cursor, 1) };
}
