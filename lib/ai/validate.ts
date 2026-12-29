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

/* ------------------------------------------------------------------ */
/* General audio duration estimates (STT cost accounting)              */
/* ------------------------------------------------------------------ */

/** Conservative fallback bitrate (~128 kbps) when a container has no readable duration. */
export const FALLBACK_AUDIO_BYTES_PER_SEC = 16_000;

function roundDuration(seconds: number): number | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.round(seconds * 1000) / 1000;
}

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  if (offset < 0 || offset + length > bytes.length) return '';
  let out = '';
  for (let i = 0; i < length; i++) out += String.fromCharCode(bytes[offset + i]);
  return out;
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 4 > bytes.length) return 0;
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function readU32BE(bytes: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 4 > bytes.length) return 0;
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function readU64BE(bytes: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 8 > bytes.length) return 0;
  const hi = readU32BE(bytes, offset);
  const lo = readU32BE(bytes, offset + 4);
  return hi * 2 ** 32 + lo;
}

/** Parse a RIFF/WAVE header and return `dataSize / byteRate` when available. */
export function estimateWavDurationSec(bytes: Uint8Array): number | null {
  if (bytes.length < 44) return null;
  if (asciiAt(bytes, 0, 4) !== 'RIFF' || asciiAt(bytes, 8, 4) !== 'WAVE') return null;
  let offset = 12;
  let byteRate = 0;
  let sampleRate = 0;
  let channels = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;
  while (offset + 8 <= bytes.length) {
    const id = asciiAt(bytes, offset, 4);
    const size = readU32LE(bytes, offset + 4);
    const body = offset + 8;
    if (id === 'fmt ' && body + 16 <= bytes.length) {
      const blockAlign = bytes[body + 12] | (bytes[body + 13] << 8);
      byteRate = readU32LE(bytes, body + 8);
      channels = bytes[body + 2] | (bytes[body + 3] << 8);
      sampleRate = readU32LE(bytes, body + 4);
      bitsPerSample = bytes[body + 14] | (bytes[body + 15] << 8);
      if (!byteRate && sampleRate && channels && bitsPerSample) {
        byteRate = sampleRate * channels * (bitsPerSample / 8);
      }
      if (!byteRate && blockAlign && sampleRate) byteRate = sampleRate * blockAlign;
    } else if (id === 'data') {
      dataOffset = body;
      dataSize = size;
      break;
    }
    const advance = 8 + size + (size % 2);
    if (advance <= 8) break;
    offset += advance;
  }
  if (!byteRate || dataOffset < 0) return null;
  const declared = dataSize > 0 ? dataSize : bytes.length - dataOffset;
  const available = Math.min(declared, bytes.length - dataOffset);
  if (available <= 0) return null;
  return roundDuration(available / byteRate);
}

/** Parse ISO BMFF (M4A/MP4) `moov/mvhd` timescale/duration. */
export function estimateMp4DurationSec(bytes: Uint8Array): number | null {
  if (bytes.length < 16) return null;
  const findBox = (start: number, end: number, type: string, descend: boolean): { body: number; end: number } | null => {
    let offset = start;
    while (offset + 8 <= end) {
      let size = readU32BE(bytes, offset);
      const boxType = asciiAt(bytes, offset + 4, 4);
      let header = 8;
      if (size === 1) {
        if (offset + 16 > end) return null;
        const large = readU64BE(bytes, offset + 8);
        if (!Number.isSafeInteger(large) || large < 16) return null;
        size = large;
        header = 16;
      } else if (size === 0) {
        size = end - offset;
      }
      if (size < header || offset + size > end) return null;
      if (boxType === type) return { body: offset + header, end: offset + size };
      if (descend && boxType === 'moov') {
        const inner = findBox(offset + header, offset + size, type, descend);
        if (inner) return inner;
      }
      offset += size;
    }
    return null;
  };
  const mvhd = findBox(0, bytes.length, 'mvhd', true);
  if (!mvhd) return null;
  if (mvhd.body + 20 > mvhd.end) return null;
  const version = bytes[mvhd.body];
  if (version === 0) {
    if (mvhd.body + 20 > mvhd.end) return null;
    const timescale = readU32BE(bytes, mvhd.body + 12);
    const duration = readU32BE(bytes, mvhd.body + 16);
    if (!timescale || !duration) return null;
    return roundDuration(duration / timescale);
  }
  if (version === 1) {
    if (mvhd.body + 32 > mvhd.end) return null;
    const timescale = readU32BE(bytes, mvhd.body + 20);
    const duration = readU64BE(bytes, mvhd.body + 24);
    if (!timescale || !duration) return null;
    return roundDuration(duration / timescale);
  }
  return null;
}

/** Parse Ogg pages; reads Vorbis/Opus sample rate and the final granule position. */
export function estimateOggDurationSec(bytes: Uint8Array): number | null {
  if (bytes.length < 28 || asciiAt(bytes, 0, 4) !== 'OggS') return null;
  let offset = 0;
  let sampleRate = 0;
  let lastGranule = 0;
  let pages = 0;
  while (offset + 27 <= bytes.length) {
    if (asciiAt(bytes, offset, 4) !== 'OggS') break;
    const granuleLo = readU32LE(bytes, offset + 6);
    const granuleHi = readU32LE(bytes, offset + 10);
    // 0xFFFFFFFFFFFFFFFF (-1) means no packet finishes on this page; never treat it as a time.
    const granuleSentinel = granuleLo === 0xffffffff && granuleHi === 0xffffffff;
    const granule = granuleHi * 2 ** 32 + granuleLo;
    const segments = bytes[offset + 26];
    const segmentTable = offset + 27;
    if (segmentTable + segments > bytes.length) break;
    let payloadSize = 0;
    for (let i = 0; i < segments; i++) payloadSize += bytes[segmentTable + i];
    const payloadStart = segmentTable + segments;
    const pageEnd = payloadStart + payloadSize;
    if (pageEnd > bytes.length) break;
    if (!sampleRate && payloadSize >= 16) {
      const head = asciiAt(bytes, payloadStart, 8);
      if (head === 'OpusHead') {
        sampleRate = 48_000;
      } else if (bytes[payloadStart] === 1 && asciiAt(bytes, payloadStart + 1, 6) === 'vorbis') {
        const sr = readU32LE(bytes, payloadStart + 12);
        if (sr >= 8000 && sr <= 192_000) sampleRate = sr;
      }
    }
    if (!granuleSentinel && Number.isFinite(granule) && granule > lastGranule) lastGranule = granule;
    pages += 1;
    offset = pageEnd;
  }
  if (pages === 0 || lastGranule <= 0) return null;
  if (!sampleRate) sampleRate = 48_000;
  return roundDuration(lastGranule / sampleRate);
}

interface EbmlHeader {
  id: number;
  size: number | null;
  headerSize: number;
}

function readEbmlId(bytes: Uint8Array, offset: number): { id: number; length: number } | null {
  if (offset >= bytes.length || bytes[offset] === 0) return null;
  const first = bytes[offset];
  let length = 1;
  let mask = 0x80;
  while (length <= 4 && (first & mask) === 0) {
    mask >>= 1;
    length += 1;
  }
  if (length > 4 || offset + length > bytes.length) return null;
  let id = 0;
  for (let i = 0; i < length; i++) id = id * 256 + bytes[offset + i];
  return { id, length };
}

function readEbmlSize(bytes: Uint8Array, offset: number): { size: number | null; length: number } | null {
  if (offset >= bytes.length || bytes[offset] === 0) return null;
  const first = bytes[offset];
  let length = 1;
  let mask = 0x80;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length += 1;
  }
  if (length > 8 || offset + length > bytes.length) return null;
  let value = first & (mask - 1);
  let allOnes = value === mask - 1;
  for (let i = 1; i < length; i++) {
    const byte = bytes[offset + i];
    value = value * 256 + byte;
    if (byte !== 0xff) allOnes = false;
  }
  if (allOnes) return { size: null, length }; // unknown size
  if (!Number.isSafeInteger(value)) return null;
  return { size: value, length };
}

function readEbmlHeader(bytes: Uint8Array, offset: number): EbmlHeader | null {
  const id = readEbmlId(bytes, offset);
  if (!id) return null;
  const size = readEbmlSize(bytes, offset + id.length);
  if (!size) return null;
  return { id: id.id, size: size.size, headerSize: id.length + size.length };
}

/** Parse WebM/Matroska Segment Info TimecodeScale + Duration. */
export function estimateWebmDurationSec(bytes: Uint8Array): number | null {
  const EBML_ID = 0x1a45dfa3;
  const SEGMENT_ID = 0x18538067;
  const INFO_ID = 0x1549a966;
  const TIMECODE_SCALE_ID = 0x2ad7b1;
  const DURATION_ID = 0x4489;
  let timecodeScale = 1_000_000;
  let durationTicks: number | null = null;

  const readUint = (start: number, length: number): number => {
    let value = 0;
    for (let i = 0; i < length && start + i < bytes.length; i++) value = value * 256 + bytes[start + i];
    return value;
  };

  const parseInfo = (start: number, end: number): void => {
    let offset = start;
    while (offset + 2 <= end) {
      const header = readEbmlHeader(bytes, offset);
      if (!header) break;
      const bodyStart = offset + header.headerSize;
      const bodyEnd = header.size === null ? end : Math.min(end, bodyStart + header.size);
      if (bodyStart > end) break;
      if (header.id === TIMECODE_SCALE_ID) {
        const scale = readUint(bodyStart, bodyEnd - bodyStart);
        if (scale > 0) timecodeScale = scale;
      } else if (header.id === DURATION_ID) {
        const length = bodyEnd - bodyStart;
        if (length === 4 && bodyStart + 4 <= bytes.length) {
          try {
            const value = new DataView(bytes.buffer, bytes.byteOffset + bodyStart, 4).getFloat32(0, false);
            if (Number.isFinite(value)) durationTicks = value;
          } catch {
            // ignore malformed float
          }
        } else if (length === 8 && bodyStart + 8 <= bytes.length) {
          try {
            const value = new DataView(bytes.buffer, bytes.byteOffset + bodyStart, 8).getFloat64(0, false);
            if (Number.isFinite(value)) durationTicks = value;
          } catch {
            // ignore malformed float
          }
        }
      }
      offset = bodyEnd;
      if (header.size === null) break;
    }
  };

  const parseSegment = (start: number, end: number): void => {
    let offset = start;
    while (offset + 2 <= end) {
      const header = readEbmlHeader(bytes, offset);
      if (!header) break;
      const bodyStart = offset + header.headerSize;
      const bodyEnd = header.size === null ? end : Math.min(end, bodyStart + header.size);
      if (bodyStart > end) break;
      if (header.id === INFO_ID) parseInfo(bodyStart, bodyEnd);
      offset = bodyEnd;
      if (header.size === null) break;
    }
  };

  let offset = 0;
  while (offset + 4 <= bytes.length) {
    const header = readEbmlHeader(bytes, offset);
    if (!header) break;
    const bodyStart = offset + header.headerSize;
    const bodyEnd = header.size === null ? bytes.length : Math.min(bytes.length, bodyStart + header.size);
    if (header.id === EBML_ID) {
      offset = bodyEnd;
    } else if (header.id === SEGMENT_ID) {
      parseSegment(bodyStart, bodyEnd);
      break;
    } else {
      offset = bodyEnd;
    }
    if (bodyEnd <= offset - header.headerSize) break;
  }

  if (durationTicks === null || durationTicks <= 0 || !timecodeScale) return null;
  return roundDuration((durationTicks * timecodeScale) / 1_000_000_000);
}

/**
 * Best-effort audio duration for STT cost accounting across WAV, M4A/MP4, OGG, WebM and MP3.
 * Falls back to a conservative bytes/bitrate estimate when the container has no duration
 * (e.g. MediaRecorder WebM without a Duration element). Returns null only for empty audio.
 */
export function estimateAudioDurationSec(bytes: Uint8Array, mime: string | null | undefined): number | null {
  if (!bytes || bytes.length === 0) return null;
  const base = String(mime ?? '').split(';')[0].trim().toLowerCase();
  let parsed: number | null = null;
  if (base === 'audio/wav' || base === 'audio/x-wav' || base === 'audio/wave' || base === 'audio/vnd.wave') {
    parsed = estimateWavDurationSec(bytes);
  } else if (base === 'audio/mp4' || base === 'audio/m4a' || base === 'audio/x-m4a') {
    parsed = estimateMp4DurationSec(bytes);
  } else if (base === 'audio/ogg' || base === 'application/ogg') {
    parsed = estimateOggDurationSec(bytes);
  } else if (base === 'audio/webm' || base === 'video/webm') {
    parsed = estimateWebmDurationSec(bytes);
  } else if (base === 'audio/mpeg' || base === 'audio/mp3') {
    parsed = estimateMp3DurationSec(bytes);
  }
  if (parsed === null) {
    // Try known parsers before giving up, in case a client sent a generic MIME type.
    if (!base || base === 'application/octet-stream') {
      parsed =
        estimateWavDurationSec(bytes) ??
        estimateMp4DurationSec(bytes) ??
        estimateOggDurationSec(bytes) ??
        estimateWebmDurationSec(bytes) ??
        estimateMp3DurationSec(bytes);
    }
  }
  if (parsed !== null && parsed > 0) return parsed;
  return roundDuration(Math.max(0.001, bytes.length / FALLBACK_AUDIO_BYTES_PER_SEC));
}

/** Word count used only for soft length checks. */
export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}
