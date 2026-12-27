/**
 * Elo-style skill ratings start at 400 for every new skill (par/anchor 1000, K=32, floor 100).
 * The server exposes 400 for unrated skills; these helpers keep the mobile UI aligned with that
 * contract everywhere a rating is shown.
 */
export const ELO_START_RATING = 400;
export const ELO_PAR_RATING = 1000;

/** Rounded display rating; falls back to the 400 starting rating when the value is missing. */
export function eloRatingOrStart(rating: number | null | undefined): number {
  return typeof rating === 'number' && Number.isFinite(rating) ? Math.round(rating) : ELO_START_RATING;
}
