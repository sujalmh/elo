// GET /api/books/search?q= — Open Library search (3s timeout), normalized + cached.
// Returns an empty list when Open Library is slow/unavailable; clients can add a book manually.

import type { BookSearchResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { searchBooks } from '@/lib/services/reading';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withRoute({ auth: 'user' }, async ({ request, getAdmin }) => {
  const q = request.nextUrl.searchParams.get('q') ?? '';
  const result = await searchBooks(q, getAdmin());
  return json<BookSearchResponse>(result);
});
