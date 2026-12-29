import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const { mockTranscribeWithSarvam } = vi.hoisted(() => ({
  mockTranscribeWithSarvam: vi.fn(),
}));

vi.mock('@/lib/sarvam/client', () => ({
  transcribeWithSarvam: mockTranscribeWithSarvam,
}));

import { MAX_STT_AUDIO_SECONDS, transcribeAudio } from '@/lib/ai/transcribe';

const ADMIN = {} as unknown as SupabaseClient;

describe('STT cost defense-in-depth cap in transcribeAudio', () => {
  afterEach(() => mockTranscribeWithSarvam.mockReset());

  it('caps counted audioSeconds before provider cost logging', async () => {
    mockTranscribeWithSarvam.mockResolvedValue({
      ok: true,
      transcript: 'hello there this is a test',
      languageCode: 'en-IN',
      modelId: 'saaras:v4',
      status: 200,
      errorCode: null,
      requestIds: ['req-1'],
    });
    await transcribeAudio({
      userId: 'user-1',
      proofId: 'proof-1',
      route: 'voice.transcribe',
      admin: ADMIN,
      bytes: new Uint8Array([1, 2, 3]),
      mime: 'audio/wav',
      durationSec: 1e9,
    });
    const call = mockTranscribeWithSarvam.mock.calls[0]?.[0] as { audioSeconds?: number };
    expect(call.audioSeconds).toBe(MAX_STT_AUDIO_SECONDS);
    expect(call.audioSeconds).toBeLessThanOrEqual(600);

    mockTranscribeWithSarvam.mockClear();
    await transcribeAudio({
      userId: 'user-1',
      proofId: 'proof-1',
      route: 'voice.transcribe',
      admin: ADMIN,
      bytes: new Uint8Array([1, 2, 3]),
      mime: 'audio/wav',
      durationSec: 5,
    });
    expect((mockTranscribeWithSarvam.mock.calls[0]?.[0] as { audioSeconds?: number }).audioSeconds).toBe(5);
  });
});
