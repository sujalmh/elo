import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const { mockTranscribeAudio } = vi.hoisted(() => ({
  mockTranscribeAudio: vi.fn(),
}));

vi.mock('@/lib/ai/transcribe', () => ({
  transcribeAudio: mockTranscribeAudio,
}));

import {
  MAX_VOICE_DURATION_MS,
  clampVoiceDurationSec,
  parseVoiceDurationMsField,
  transcribeVoice,
} from '@/lib/services/ollie';

const ADMIN = {} as unknown as SupabaseClient;

describe('voice duration parsing + service clamp', () => {
  afterEach(() => mockTranscribeAudio.mockReset());

  it('rejects huge durationMs (400), ignores negative/NaN/blank, accepts sane values', () => {
    expect(parseVoiceDurationMsField('15000')).toBe(15000);
    expect(parseVoiceDurationMsField('120000')).toBe(MAX_VOICE_DURATION_MS);
    expect(() => parseVoiceDurationMsField('1e9')).toThrowError(
      expect.objectContaining({ code: 'validation_error', status: 400 }),
    );
    expect(() => parseVoiceDurationMsField(String(MAX_VOICE_DURATION_MS + 1))).toThrowError(
      expect.objectContaining({ code: 'validation_error', status: 400 }),
    );
    for (const raw of ['-5', '0', 'NaN', 'Infinity', '', '   ', null, undefined]) {
      expect(parseVoiceDurationMsField(raw)).toBeNull();
    }
  });

  it('clamps service duration to [0.05, 120] seconds', () => {
    expect(clampVoiceDurationSec(1e9)).toBe(120);
    expect(clampVoiceDurationSec(120_001)).toBe(120);
    expect(clampVoiceDurationSec(1)).toBe(0.05);
    expect(clampVoiceDurationSec(1500)).toBe(1.5);
    for (const raw of [null, undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(clampVoiceDurationSec(raw as number | null | undefined)).toBeNull();
    }
  });

  it('transcribeVoice passes clamped durationSec (huge value → 120s) to transcribeAudio', async () => {
    mockTranscribeAudio.mockResolvedValue({
      transcript: 'hello there',
      languageCode: 'en-IN',
      modelId: 'saaras:v4',
      requestId: 'req-1',
    });
    const result = await transcribeVoice(
      'user-1',
      { bytes: new Uint8Array([1, 2, 3]), mime: 'audio/wav', durationMs: 1e9 },
      ADMIN,
    );
    expect(result.text).toBe('hello there');
    expect((mockTranscribeAudio.mock.calls[0]?.[0] as { durationSec?: number }).durationSec).toBe(120);

    mockTranscribeAudio.mockClear();
    await transcribeVoice(
      'user-1',
      { bytes: new Uint8Array([1, 2, 3]), mime: 'audio/wav', durationMs: 1 },
      ADMIN,
    );
    expect((mockTranscribeAudio.mock.calls[0]?.[0] as { durationSec?: number }).durationSec).toBe(0.05);

    mockTranscribeAudio.mockClear();
    await transcribeVoice(
      'user-1',
      { bytes: new Uint8Array([1, 2, 3]), mime: 'audio/wav', durationMs: -10 },
      ADMIN,
    );
    expect((mockTranscribeAudio.mock.calls[0]?.[0] as { durationSec?: number }).durationSec).toBeNull();
  });
});
