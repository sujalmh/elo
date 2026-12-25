// GET /api/contact — my contact + call consent settings (own phone only).
// PATCH /api/contact — update phone, consent and call-reminders toggle; re-syncs pending jobs.

import type { UpdateContactRequest } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { resyncUserCallJobs } from '@/lib/services/activityCalls';
import { getContactSettings, updateContact, updateContactSchema } from '@/lib/services/contact';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withRoute({ auth: 'user' }, async ({ user, getAdmin }) => {
  const result = await getContactSettings(user.id, getAdmin());
  return json(result);
});

export const PATCH = withRoute(
  { auth: 'user', schema: updateContactSchema },
  async ({ user, body, getAdmin }) => {
    const result = await updateContact(user.id, body as UpdateContactRequest, getAdmin());
    await resyncUserCallJobs(getAdmin(), user.id);
    return json(result);
  },
);
