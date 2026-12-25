// POST /api/checkins — creates a practice log for one shelf skill on today's Proof Day and
// returns the derived mode (full / Rescue / Bonus), full threshold, Show Up tile, cutoff,
// uploads remaining and whether the log counts as extra practice only.
// Accepts JSON CheckinRequest (primary) or multipart/form-data with the same fields plus an
// optional `photo` file (<=4 MB JPG/PNG/WebP).

import type { CheckinRequest, CheckinResponse } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { json, parseInput, readJson, withRoute } from '@/lib/http';
import { createCheckin, checkinSchema, photoMimeFor } from '@/lib/services/checkins';
import type { PracticePhotoInput } from '@/lib/services/photos';

export const runtime = 'nodejs';

function flag(value: FormDataEntryValue | null): boolean | undefined {
  if (typeof value !== 'string') return undefined;
  const v = value.trim().toLowerCase();
  if (['true', '1', 'on', 'yes'].includes(v)) return true;
  if (['false', '0', 'off', 'no'].includes(v)) return false;
  return undefined;
}

function optionalText(value: FormDataEntryValue | null): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export const POST = withRoute({ auth: 'user' }, async ({ request, user, getAdmin }) => {
  const contentType = request.headers.get('content-type')?.toLowerCase() ?? '';
  let body: CheckinRequest;
  let photo: PracticePhotoInput | null = null;

  if (contentType.includes('multipart/form-data')) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw AppError.validation('The check-in could not be read. Please try again.');
    }
    const minutesRaw = form.get('minutes');
    const raw: Record<string, unknown> = {
      minutes: typeof minutesRaw === 'string' && minutesRaw.trim() !== '' ? Number(minutesRaw) : Number.NaN,
    };
    const note = optionalText(form.get('note'));
    if (note !== undefined) raw.note = note;
    const skillId = optionalText(form.get('skillId'));
    if (skillId !== undefined) raw.skillId = skillId;
    const bonus = flag(form.get('bonus'));
    if (bonus !== undefined) raw.bonus = bonus;
    const rescue = flag(form.get('rescue'));
    if (rescue !== undefined) raw.rescue = rescue;
    body = parseInput(checkinSchema, raw, 'Check-in');

    const file = form.get('photo');
    if (file && typeof file !== 'string' && file.size >= 0) {
      photo = {
        bytes: new Uint8Array(await file.arrayBuffer()),
        mime: photoMimeFor(file),
      };
    }
  } else {
    body = await readJson(request, checkinSchema);
  }

  const result = await createCheckin(user.id, body, getAdmin(), new Date(), photo);
  return json<CheckinResponse>(result);
});
