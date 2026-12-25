// PATCH /api/reading/privacy — two flags: shareReading (Crew-visible, default true, opt-out)
// and shareReadingPublic (public Proof Card context, default false, explicit opt-in).

import type { ReadingPrivacyRequest } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { readingPrivacySchema, updateReadingPrivacy } from '@/lib/services/reading';

export const runtime = 'nodejs';

export const PATCH = withRoute(
  { auth: 'user', schema: readingPrivacySchema },
  async ({ user, body, getAdmin }) => {
    const result = await updateReadingPrivacy(user.id, body as ReadingPrivacyRequest, getAdmin());
    return json(result);
  },
);
