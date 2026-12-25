// POST /api/checkins/:id/photo — attach or replace the optional practice photo for an owned
// check-in. multipart/form-data field `photo` (JPG/PNG/WebP, <=4 MB). Stored privately in the
// `practice-photos` bucket; returns a short-lived signed URL (null when storage fails).
// GET returns the current signed URL (null when no photo).

import type { CheckinPhotoResponse } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { json, withRoute } from '@/lib/http';
import { getCheckinPhoto, photoMimeFor, setCheckinPhoto } from '@/lib/services/checkins';

export const runtime = 'nodejs';

export const POST = withRoute({ auth: 'user' }, async ({ request, user, params, getAdmin }) => {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw AppError.validation('The photo upload could not be read. Please try again.');
  }
  const file = form.get('photo');
  if (!file || typeof file === 'string') {
    throw AppError.validation('Attach a photo to upload.');
  }
  const photo = {
    bytes: new Uint8Array(await file.arrayBuffer()),
    mime: photoMimeFor(file),
  };
  const result = await setCheckinPhoto(user.id, params.id ?? '', photo, getAdmin());
  // Photo storage is non-fatal: the log is saved either way, so `ok` just confirms the request was accepted.
  return json<CheckinPhotoResponse>({ ok: true, photoUrl: result.photoUrl });
});

export const GET = withRoute({ auth: 'user' }, async ({ user, params, getAdmin }) => {
  const result = await getCheckinPhoto(user.id, params.id ?? '', getAdmin());
  return json<CheckinPhotoResponse>({ ok: true, photoUrl: result.photoUrl });
});
