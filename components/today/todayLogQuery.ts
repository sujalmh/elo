import { PAGES } from '@/lib/contracts';

export interface RescueLogRequest {
  skillId: string | null;
}

/** Deep link from the skill tracker's 2-minute card into Today's rescue log sheet. */
export function rescueLogHref(skillId: string): string {
  return `${PAGES.today}?log=rescue&skill=${encodeURIComponent(skillId)}`;
}

/** Parse the one-shot rescue deep link; returns null for ordinary Today visits. */
export function parseRescueLogQuery(params: Pick<URLSearchParams, 'get'>): RescueLogRequest | null {
  if (params.get('log') !== 'rescue') return null;
  const raw = params.get('skill');
  const skillId = raw && raw.trim() ? raw.trim() : null;
  return { skillId };
}
