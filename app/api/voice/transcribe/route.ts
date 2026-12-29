// POST /api/voice/transcribe — Saaras STT for short Ollie voice messages.
// multipart/form-data: field `audio` (File, also accepts `file`), optional `languageCode`.

import type { VoiceTranscribeResponse } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { json, withRoute } from '@/lib/http';
import { enforceRateLimit } from '@/lib/rateLimit';
import { transcribeVoice } from '@/lib/services/ollie';

export const runtime = 'nodejs';
export const maxDuration = 30;

export const POST = withRoute({ auth: 'user' }, async ({ request, user, getAdmin }) => {
  await enforceRateLimit(getAdmin(), `voice:${user.id}`, 30, 60_000);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw AppError.validation('The recording could not be read. Tap the mic and try again.');
  }

  const rawAudio = form.get('audio') ?? form.get('file');
  if (!rawAudio || typeof rawAudio === 'string') {
    throw AppError.validation('No audio was received. Tap the mic and try again.');
  }
  const audio = rawAudio as File;
  const languageRaw = form.get('languageCode');
  const languageCode = typeof languageRaw === 'string' ? languageRaw : null;
  let durationMs: number | null = null;
  const durationRaw = form.get('durationMs');
  if (typeof durationRaw === 'string' && durationRaw.trim() !== '') {
    const parsed = Number(durationRaw);
    if (Number.isFinite(parsed) && parsed > 0) durationMs = parsed;
  }

  const bytes = new Uint8Array(await audio.arrayBuffer());
  const result = await transcribeVoice(
    user.id,
    {
      bytes,
      mime: typeof audio.type === 'string' ? audio.type : '',
      filename: typeof audio.name === 'string' && audio.name ? audio.name : null,
      languageCode,
      durationMs,
    },
    getAdmin(),
  );
  return json<VoiceTranscribeResponse>(result);
});
