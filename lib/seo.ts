// Shared site metadata defaults for Open Graph / Twitter unfurls (root layout + public pages).

export const SITE_TITLE = 'Elo — Your daily proof, rated.';

export const SITE_DESCRIPTION =
  'Pick any skill. Give Elo one short daily proof. Ollie listens, asks one question, and your Crew climbs a fair Season League. No XP, no popularity.';

export const OG_IMAGE = {
  url: '/og/elo-proof-card.png',
  width: 1200,
  height: 630,
  alt: 'Elo — Your daily proof, rated.',
} as const;

/** Absolute origin for canonical/OG URLs (Vercel production domain, preview, or local dev). */
export function siteOrigin(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return 'http://localhost:3000';
}
