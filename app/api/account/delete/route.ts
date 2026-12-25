// POST /api/account/delete — permanently delete the signed-in user's account (DPDP withdrawal).
// Auth: user session cookie + same-origin check + body `{ confirmation: "DELETE" }` (withRoute).
// Deletes Storage objects first, then the auth user (DB rows cascade). Clears the local session
// cookie afterwards and returns `{ ok: true }`. Deleting a Crew's last member leaves the Crew row
// with no active members; other members' data is never touched.

import { z } from 'zod';
import type { DeleteAccountResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { deleteAccount } from '@/lib/services/account';

export const dynamic = 'force-dynamic';

const deleteAccountSchema = z.object({
  confirmation: z.literal('DELETE'),
});

export const POST = withRoute(
  { auth: 'user', schema: deleteAccountSchema },
  async ({ user, getAdmin, supabase }) => {
    await deleteAccount(user.id, getAdmin());

    // The auth user no longer exists; clear the local session cookies best-effort so the
    // browser is signed out even if the refresh round-trip is skipped.
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      // Session is already dead server-side; nothing else to do.
    }

    return json<DeleteAccountResponse>({ ok: true });
  },
);
