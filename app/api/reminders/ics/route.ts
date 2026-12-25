// GET /api/reminders/ics — recurring reminder for the signed-in user's active skill + plan.
// Auth: user session cookie (withRoute). Returns text/calendar as an attachment; never cached.
// 404 `not_found` when the user has no active skill/plan yet (onboarding not finished).

import { withRoute } from '@/lib/http';
import { getReminderIcs } from '@/lib/services/ics';

export const dynamic = 'force-dynamic';

export const GET = withRoute({ auth: 'user' }, async ({ user, getAdmin }) => {
  const { ics, filename } = await getReminderIcs(user.id, getAdmin());

  return new Response(ics, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});
