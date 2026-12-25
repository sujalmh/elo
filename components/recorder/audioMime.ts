/**
 * Shared MediaRecorder MIME selection for the proof recorder and Ollie voice inputs.
 *
 * Safari (especially iOS) records MP4/AAC reliably and plays it back in <audio>,
 * while WebM/Opus blobs from Safari can show an unplayable native audio control.
 * Chrome/Firefox keep WebM/Opus first.
 */

export const WEBM_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
] as const;

export const MP4_MIME_CANDIDATES = ['audio/mp4', 'audio/mp4;codecs=mp4a.40.2', 'audio/x-m4a'] as const;

/** True on Safari / iOS WebKit (including iPadOS desktop-mode UA). */
export function isAppleWebKit(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  if (typeof document !== 'undefined' && /Macintosh/.test(ua) && 'ontouchend' in document) return true;
  return /Safari/.test(ua) && !/Chrome|Chromium|CriOS|Android|Edg|OPR|Firefox|FxiOS/.test(ua);
}

/** Supported MIME candidates in preference order for this browser. */
export function recorderMimeCandidates(): readonly string[] {
  if (isAppleWebKit()) {
    return ['audio/mp4', 'audio/mp4;codecs=mp4a.40.2', ...WEBM_MIME_CANDIDATES, 'audio/x-m4a'];
  }
  return ['audio/webm;codecs=opus', 'audio/webm', ...MP4_MIME_CANDIDATES, 'audio/ogg;codecs=opus'];
}

/**
 * Pick the first supported MediaRecorder MIME type. Returns `''` to let the
 * browser choose its default when `isTypeSupported` is missing, or `null`
 * when MediaRecorder itself is unavailable.
 */
export function pickRecorderAudioMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  if (typeof MediaRecorder.isTypeSupported !== 'function') return '';
  for (const candidate of recorderMimeCandidates()) {
    try {
      if (MediaRecorder.isTypeSupported(candidate)) return candidate;
    } catch {
      /* keep trying the remaining candidates */
    }
  }
  return '';
}

/** Safe file extension for an allowed audio MIME type. */
export function extensionForAudioMime(mime: string): string {
  const base = (mime || '').split(';')[0].trim().toLowerCase();
  if (base === 'audio/mp4' || base.includes('mp4') || base.includes('m4a') || base.includes('aac')) return '.m4a';
  if (base.includes('ogg')) return '.ogg';
  if (base.includes('wav')) return '.wav';
  return '.webm';
}
