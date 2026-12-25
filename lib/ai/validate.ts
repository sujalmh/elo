// Pure validation helpers for AI outputs (no I/O, no env). Covered by tests/ai.

import type { OllieLang } from '@/lib/domain/types';

/* ------------------------------------------------------------------ */
/* Quote validation (exact substring after whitespace + case folding)  */
/* ------------------------------------------------------------------ */

/** Collapse runs of whitespace, trim, lowercase — used only for substring comparison. */
export function normalizeForMatch(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

export function isExactSubstring(quote: string, transcript: string): boolean {
  const normalizedQuote = normalizeForMatch(quote);
  if (!normalizedQuote) return false;
  return normalizeForMatch(transcript).includes(normalizedQuote);
}

/** Returns the model's quote trimmed as-is when it is a verbatim transcript substring; else null. */
export function validateQuote(raw: unknown, transcript: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return isExactSubstring(trimmed, transcript) ? trimmed : null;
}

export const MAX_SHARE_QUOTES = 3;
export const MAX_SHARE_QUOTE_CHARS = 80;

/**
 * Keep up to 3 distinct verbatim substrings (trimmed, ≤80 chars each), in model order.
 * Rejects non-strings, empty strings, >80 chars, non-substrings and duplicates.
 */
export function validateShareQuotes(quotes: unknown, transcript: string): string[] {
  if (!Array.isArray(quotes)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of quotes) {
    if (typeof raw !== 'string') continue;
    const quote = raw.trim();
    if (!quote || quote.length > MAX_SHARE_QUOTE_CHARS) continue;
    const key = normalizeForMatch(quote);
    if (!key || seen.has(key)) continue;
    if (!isExactSubstring(quote, transcript)) continue;
    seen.add(key);
    out.push(quote);
    if (out.length >= MAX_SHARE_QUOTES) break;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Native-script checks (Unicode ranges)                               */
/* ------------------------------------------------------------------ */

export const INDIC_SCRIPT_PATTERNS: Record<string, RegExp> = {
  'hi-IN': /[\u0900-\u097F]/g,
  'mr-IN': /[\u0900-\u097F]/g,
  'bn-IN': /[\u0980-\u09FF]/g,
  'pa-IN': /[\u0A00-\u0A7F]/g,
  'gu-IN': /[\u0A80-\u0AFF]/g,
  'od-IN': /[\u0B00-\u0B7F]/g,
  'ta-IN': /[\u0B80-\u0BFF]/g,
  'te-IN': /[\u0C00-\u0C7F]/g,
  'kn-IN': /[\u0C80-\u0CFF]/g,
  'ml-IN': /[\u0D00-\u0D7F]/g,
};

const LATIN_PATTERN = /[A-Za-z]/g;

function countMatches(text: string, pattern: RegExp): number {
  const matches = text.match(pattern);
  return matches ? matches.length : 0;
}

/**
 * True when `text` is written in the expected script for `languageCode`.
 * - Indic languages: at least one native-script letter and at least as many native letters as Latin.
 * - en-IN: Latin letters dominate (and at least one exists).
 * - Unknown language codes: true.
 */
export function hasNativeScript(text: string, languageCode: string): boolean {
  if (typeof text !== 'string' || !text.trim()) return false;
  const natively = text.normalize('NFC');
  const latin = countMatches(natively, LATIN_PATTERN);
  if (languageCode === 'en-IN') {
    let indic = 0;
    for (const pattern of [INDIC_SCRIPT_PATTERNS['hi-IN'], INDIC_SCRIPT_PATTERNS['bn-IN'], INDIC_SCRIPT_PATTERNS['ta-IN'], INDIC_SCRIPT_PATTERNS['te-IN'], INDIC_SCRIPT_PATTERNS['kn-IN'], INDIC_SCRIPT_PATTERNS['ml-IN'], INDIC_SCRIPT_PATTERNS['gu-IN'], INDIC_SCRIPT_PATTERNS['pa-IN'], INDIC_SCRIPT_PATTERNS['od-IN']]) {
      if (pattern) indic += countMatches(natively, pattern);
    }
    return latin > 0 && latin > indic;
  }
  const pattern = INDIC_SCRIPT_PATTERNS[languageCode];
  if (!pattern) return true;
  const native = countMatches(natively, pattern);
  return native > 0 && native >= latin;
}

/* ------------------------------------------------------------------ */
/* Follow-up line selection                                            */
/* ------------------------------------------------------------------ */

export interface FollowupCandidate {
  textEn: string;
  textNative: string;
}

export interface EffectiveFollowupLine {
  textEn: string;
  textNative: string;
  /** Language of the spoken line (and audio). Falls back to en-IN with textEn. */
  languageCode: OllieLang;
  ttsText: string;
  ttsLanguage: OllieLang;
}

/**
 * Validate `text_native` against the user's Ollie language script. When it is empty or in
 * the wrong script, speak the English line with en-IN instead (text stays truthful).
 */
export function chooseFollowupLine(candidate: FollowupCandidate, ollieLang: OllieLang): EffectiveFollowupLine {
  const textEn = candidate.textEn.trim();
  const nativeTrimmed = candidate.textNative.trim();
  if (nativeTrimmed && hasNativeScript(nativeTrimmed, ollieLang)) {
    return {
      textEn,
      textNative: nativeTrimmed,
      languageCode: ollieLang,
      ttsText: nativeTrimmed,
      ttsLanguage: ollieLang,
    };
  }
  return {
    textEn,
    textNative: textEn,
    languageCode: 'en-IN',
    ttsText: textEn,
    ttsLanguage: 'en-IN',
  };
}

/* ------------------------------------------------------------------ */
/* STT key terms                                                       */
/* ------------------------------------------------------------------ */

export const MAX_KEYTERMS = 50;
export const MAX_KEYTERM_CHARS = 64;

/** Trim, collapse whitespace, cap at 64 chars / 50 items, drop empties and case-insensitive duplicates. */
export function sanitizeKeyterms(keyterms: readonly unknown[] | null | undefined): string[] {
  if (!Array.isArray(keyterms)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of keyterms) {
    if (typeof raw !== 'string') continue;
    const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_KEYTERM_CHARS).trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= MAX_KEYTERMS) break;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* MP3 duration estimate (for STT cost when caller has no duration)    */
/* ------------------------------------------------------------------ */

const MPEG1_LAYER3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const MPEG2_LAYER3_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const MP3_SAMPLE_RATES: Record<number, number[]> = {
  3: [44100, 48000, 32000], // MPEG 1
  2: [22050, 24000, 16000], // MPEG 2
  0: [11025, 12000, 8000], // MPEG 2.5
};

/** Best-effort MP3 frame walk (ID3v2 skipped). Returns null when no frames are found. */
export function estimateMp3DurationSec(bytes: Uint8Array): number | null {
  let offset = 0;
  if (
    bytes.length >= 10 &&
    bytes[0] === 0x49 &&
    bytes[1] === 0x44 &&
    bytes[2] === 0x33 // "ID3"
  ) {
    const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
    offset = 10 + size;
  }
  let duration = 0;
  let frames = 0;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff || (bytes[offset + 1] & 0xe0) !== 0xe0) {
      offset += 1;
      continue;
    }
    const versionBits = (bytes[offset + 1] >> 3) & 0x03;
    const layerBits = (bytes[offset + 1] >> 1) & 0x03;
    const bitrateIndex = (bytes[offset + 2] >> 4) & 0x0f;
    const sampleRateIndex = (bytes[offset + 2] >> 2) & 0x03;
    const padding = (bytes[offset + 2] >> 1) & 0x01;
    const sampleRates = MP3_SAMPLE_RATES[versionBits];
    if (versionBits === 1 || layerBits !== 1 || !sampleRates || bitrateIndex === 0 || bitrateIndex === 15 || sampleRateIndex === 3) {
      offset += 1;
      continue;
    }
    const isMpeg1 = versionBits === 3;
    const bitrate = (isMpeg1 ? MPEG1_LAYER3_BITRATES : MPEG2_LAYER3_BITRATES)[bitrateIndex] * 1000;
    const sampleRate = sampleRates[sampleRateIndex];
    const samplesPerFrame = isMpeg1 ? 1152 : 576;
    const frameLength = Math.floor(((samplesPerFrame / 8) * bitrate) / sampleRate) + padding;
    if (!bitrate || !sampleRate || frameLength <= 0) {
      offset += 1;
      continue;
    }
    duration += samplesPerFrame / sampleRate;
    frames += 1;
    offset += frameLength;
  }
  return frames > 0 ? Math.round(duration * 1000) / 1000 : null;
}

/** Word count used only for soft length checks. */
export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}
