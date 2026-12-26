// Mobile upload MIME compatibility (expo-audio reports m4a recordings as audio/m4a).

import { describe, expect, it } from 'vitest';
import { normalizeVoiceMime } from '@/lib/services/ollie';
import { extensionForMime, isAllowedAudioMime, mimeFromStoragePath } from '@/lib/services/proofs';
import { normalizeImageMime, photoExtensionForMime } from '@/lib/services/photos';

describe('mobile audio MIME (expo-audio m4a/mp4)', () => {
  it('accepts audio/m4a, audio/mp4 and audio/x-m4a for proof uploads', () => {
    expect(extensionForMime('audio/m4a')).toBe('m4a');
    expect(extensionForMime('audio/m4a;codecs=mp4a.40.2')).toBe('m4a');
    expect(extensionForMime('audio/mp4;codecs=mp4a.40.2')).toBe('mp4');
    expect(extensionForMime('audio/x-m4a')).toBe('m4a');
    expect(isAllowedAudioMime('audio/m4a')).toBe(true);
    expect(isAllowedAudioMime('video/mp4')).toBe(false);
    expect(mimeFromStoragePath('c/u/2026-12-27/p/proof.m4a')).toBe('audio/x-m4a');
  });

  it('normalizes audio/m4a to an allowed voice-transcribe MIME', () => {
    expect(normalizeVoiceMime('audio/m4a')).toBe('audio/x-m4a');
    expect(normalizeVoiceMime('audio/m4a;codecs=mp4a.40.2')).toBe('audio/x-m4a');
    expect(normalizeVoiceMime('audio/mp4')).toBe('audio/mp4');
    expect(normalizeVoiceMime('', 'recording.m4a')).toBe('audio/x-m4a');
  });
});

describe('mobile photo MIME', () => {
  it('accepts the JPEG/PNG/WebP multipart types mobile pickers send', () => {
    expect(photoExtensionForMime('image/jpeg')).toBe('jpg');
    expect(photoExtensionForMime('image/png')).toBe('png');
    expect(photoExtensionForMime('image/webp')).toBe('webp');
    expect(photoExtensionForMime('image/jpg')).toBe('jpg');
    expect(normalizeImageMime('IMAGE/JPEG; charset=binary')).toBe('image/jpeg');
    expect(photoExtensionForMime('image/heic')).toBeNull();
  });
});
