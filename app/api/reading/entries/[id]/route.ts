// PATCH /api/reading/entries/:id — update shelf status, progress, total pages, rating or note.

import type { UpdateReadingEntryRequest } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { updateReadingEntry, updateReadingEntrySchema } from '@/lib/services/reading';

export const runtime = 'nodejs';

export const PATCH = withRoute(
  { auth: 'user', schema: updateReadingEntrySchema },
  async ({ user, params, body, getAdmin }) => {
    const result = await updateReadingEntry(user.id, params.id, body as UpdateReadingEntryRequest, getAdmin());
    return json(result);
  },
);
