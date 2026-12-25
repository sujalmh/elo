import { describe, expect, it } from 'vitest';
import {
  canonicalSkillName,
  isCatalogueSlug,
  normalizeSkillName,
  resolveSkillIdentity,
  skillSlugFor,
  slugifySkill,
} from '@/lib/domain/skillCatalogue';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

describe('skill catalogue identity', () => {
  it('normalizes NFKC, whitespace and control characters', () => {
    expect(normalizeSkillName('  Machine\t Learning\u200b  ')).toBe('Machine Learning');
    expect(normalizeSkillName('Ｇｕｉｔａｒ')).toBe('Guitar');
    expect(normalizeSkillName('')).toBe('');
  });

  it('builds deterministic valid slugs including symbols and Unicode', () => {
    expect(slugifySkill('Machine Learning')).toBe('machine-learning');
    expect(slugifySkill('C++')).toBe('c-plus-plus');
    expect(slugifySkill('C#')).toBe('c-sharp');
    expect(slugifySkill('Design & Art')).toBe('design-and-art');

    const tamil = slugifySkill('தமிழ்');
    expect(tamil).toMatch(SLUG_RE);
    expect(tamil).toBe(slugifySkill('தமிழ்'));
    expect(tamil).not.toBe(slugifySkill('हिन्दी'));
    expect(slugifySkill('हिन्दी')).toMatch(SLUG_RE);

    // Long names stay within the 80-char catalogue constraint and remain deterministic.
    const long = slugifySkill('Extremely '.repeat(20) + 'Long Skill Name');
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long).toMatch(SLUG_RE);
    expect(long).toBe(slugifySkill('Extremely '.repeat(20) + 'Long Skill Name'));

    expect(slugifySkill('   ')).toMatch(SLUG_RE);
    expect(resolveSkillIdentity('   ').slug).toBe('');
  });

  it('applies only exact conservative aliases (no fuzzy merging)', () => {
    expect(resolveSkillIdentity('js')).toMatchObject({ name: 'JavaScript', slug: 'javascript' });
    expect(resolveSkillIdentity(' JS ')).toMatchObject({ name: 'JavaScript', slug: 'javascript' });
    expect(resolveSkillIdentity('ts')).toMatchObject({ name: 'TypeScript', slug: 'typescript' });
    expect(resolveSkillIdentity('py')).toMatchObject({ name: 'Python', slug: 'python' });
    expect(resolveSkillIdentity('reactjs')).toMatchObject({ name: 'React', slug: 'react' });
    expect(resolveSkillIdentity('nodejs')).toMatchObject({ name: 'Node.js', slug: 'node' });
    expect(resolveSkillIdentity('ml')).toMatchObject({ name: 'Machine Learning', slug: 'machine-learning' });
    expect(resolveSkillIdentity('book')).toMatchObject({ name: 'Reading', slug: 'reading' });
    expect(resolveSkillIdentity('books')).toMatchObject({ name: 'Reading', slug: 'reading' });

    // Not exact aliases → their own slugs, never merged into the canonical alias target.
    expect(skillSlugFor('js framework')).toBe('js-framework');
    expect(skillSlugFor('javascripts')).toBe('javascripts');
    expect(skillSlugFor('my books')).toBe('my-books');
    expect(canonicalSkillName('Guitar')).toBe('Guitar');
  });

  it('derives deterministic painted visuals for known and custom skills', () => {
    const guitar = resolveSkillIdentity('Guitar');
    expect(guitar.themeKey).toBe('marigold');
    expect(guitar.iconKey).toBe('guitar');
    const python = resolveSkillIdentity('Python');
    expect(python.themeKey).toBe('indigo');
    expect(python.iconKey).toBe('python');
    const custom = resolveSkillIdentity('Origami');
    expect(custom.slug).toBe('origami');
    expect(custom.slug).toBe(resolveSkillIdentity('origami').slug);
    expect(custom.themeKey).toBe(resolveSkillIdentity('origami').themeKey);
    expect(custom.iconKey).toBe('custom');
  });

  it('validates catalogue slug format', () => {
    expect(isCatalogueSlug('machine-learning')).toBe(true);
    expect(isCatalogueSlug('c-plus-plus')).toBe(true);
    expect(isCatalogueSlug('Bad Slug')).toBe(false);
    expect(isCatalogueSlug('')).toBe(false);
  });
});
