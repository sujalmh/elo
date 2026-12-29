// Shared cron/admin Bearer auth: Authorization: Bearer <CRON_SECRET>.
// Comparison is constant-time over sha256 digests so neither secret value nor length leaks.

import { createHash, timingSafeEqual } from 'node:crypto';
import { requireCronSecret } from '@/lib/env';

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/** True only for a syntactically Bearer header whose token matches CRON_SECRET (constant-time). */
export function hasValidCronSecret(request: Request): boolean {
  const header = request.headers.get('authorization');
  if (!header) return false;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  if (!match) return false;
  const expected = requireCronSecret();
  return timingSafeEqual(sha256(match[1]), sha256(expected));
}
