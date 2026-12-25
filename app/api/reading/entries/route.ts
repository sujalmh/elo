// POST /api/reading/entries — add a searched (cached) or manual book to the Reading shelf.

import type { CreateReadingEntryRequest } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { createReadingEntry, createReadingEntrySchema } from '@/lib/services/reading';

export const runtime = 'nodejs';

export const POST = withRoute(
  { auth: 'user', schema: createReadingEntrySchema },
  async ({ user, body, getAdmin }) => {
    const result = await createReadingEntry(user.id, body as CreateReadingEntryRequest, getAdmin());
    return json(result, { status: 201 });
  },
);
