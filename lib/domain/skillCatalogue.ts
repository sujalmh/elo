// Global skill catalogue identity: normalization, Unicode-safe slug, conservative exact aliases
// and deterministic painted visuals. Pure/client-safe — no I/O, no env.

import { skillVisualFor } from '@/lib/domain/skills';
import type { SkillIconKey, SkillThemeKey } from '@/lib/contracts';

export interface CatalogueIdentity {
  /** Canonical display name (alias canonical when known, else first-seen normalized name). */
  name: string;
  slug: string;
  themeKey: SkillThemeKey;
  iconKey: SkillIconKey;
}

export interface SkillAliasTarget {
  slug: string;
  name: string;
}

/**
 * Exact-match conservative aliases only (no fuzzy merging). Keys are normalized lowercase names.
 * `books`/`book` land inside the Reading skill, matching the expansion plan.
 */
const EXACT_ALIASES: Readonly<Record<string, SkillAliasTarget>> = {
  js: { slug: 'javascript', name: 'JavaScript' },
  javascript: { slug: 'javascript', name: 'JavaScript' },
  ts: { slug: 'typescript', name: 'TypeScript' },
  typescript: { slug: 'typescript', name: 'TypeScript' },
  py: { slug: 'python', name: 'Python' },
  python: { slug: 'python', name: 'Python' },
  reactjs: { slug: 'react', name: 'React' },
  react: { slug: 'react', name: 'React' },
  nodejs: { slug: 'node', name: 'Node.js' },
  node: { slug: 'node', name: 'Node.js' },
  ml: { slug: 'machine-learning', name: 'Machine Learning' },
  'machine learning': { slug: 'machine-learning', name: 'Machine Learning' },
  'machine-learning': { slug: 'machine-learning', name: 'Machine Learning' },
  book: { slug: 'reading', name: 'Reading' },
  books: { slug: 'reading', name: 'Reading' },
  reading: { slug: 'reading', name: 'Reading' },
};

const MAX_NAME = 60;
const MAX_SLUG = 80;

/** NFKC + trim + collapse whitespace/control characters. */
export function normalizeSkillName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f\u200b-\u200d\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fnv1a(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

/**
 * Unicode-safe deterministic slug over [a-z0-9-]: ASCII letters/digits stay, common symbols
 * (`+`, `#`, `&`) become words, and non-ASCII letters/numbers become `u<hex-code-point>` tokens.
 */
export function slugifySkill(raw: string): string {
  const normalized = normalizeSkillName(raw).toLowerCase();
  const tokens: string[] = [];
  let ascii = '';
  const flushAscii = () => {
    if (ascii) {
      tokens.push(ascii);
      ascii = '';
    }
  };

  for (const ch of normalized) {
    if (/[a-z0-9]/.test(ch)) {
      ascii += ch;
      continue;
    }
    flushAscii();
    if (ch === '+') tokens.push('plus');
    else if (ch === '#') tokens.push('sharp');
    else if (ch === '&') tokens.push('and');
    else if (/[\p{L}\p{N}]/u.test(ch)) {
      const codePoint = ch.codePointAt(0) ?? 0;
      tokens.push(`u${codePoint.toString(16)}`);
    }
  }
  flushAscii();

  let slug = tokens.filter(Boolean).join('-');
  if (slug.length > MAX_SLUG) {
    const keep = slug.slice(0, MAX_SLUG - 8).replace(/-+$/g, '');
    slug = `${keep}-${fnv1a(normalized)}`;
  }
  if (!slug) slug = `skill-${fnv1a(normalized || 'skill')}`;
  return slug.slice(0, MAX_SLUG);
}

/** Resolve canonical identity for a raw skill name (alias-aware). Empty input → '' slug. */
export function resolveSkillIdentity(raw: string): CatalogueIdentity {
  const name = normalizeSkillName(raw).slice(0, MAX_NAME);
  if (!name) return { name: '', slug: '', themeKey: 'marigold', iconKey: 'custom' };
  const alias = EXACT_ALIASES[name.toLowerCase()];
  const canonicalName = alias?.name ?? name;
  const slug = alias?.slug ?? slugifySkill(name);
  const visual = skillVisualFor(canonicalName);
  return {
    name: canonicalName,
    slug,
    themeKey: visual.themeKey,
    iconKey: visual.icon,
  };
}

/** Lookup slug for a raw query/name; unknown names still get their deterministic slug. */
export function skillSlugFor(raw: string): string {
  return resolveSkillIdentity(raw).slug;
}

export function isCatalogueSlug(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= MAX_SLUG && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

/** Canonical display name for a raw name when it is a known exact alias; else normalized raw. */
export function canonicalSkillName(raw: string): string {
  const name = normalizeSkillName(raw).slice(0, MAX_NAME);
  if (!name) return '';
  return EXACT_ALIASES[name.toLowerCase()]?.name ?? name;
}
