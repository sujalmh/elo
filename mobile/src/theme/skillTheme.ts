import type { SkillIconKey, SkillThemeKey } from '@/api/contracts';

export interface SkillVisual {
  bg: string;
  soft: string;
  ink: string;
  accent: string;
}

const VISUALS: Record<SkillThemeKey, SkillVisual> = {
  marigold: { bg: '#F8E3B4', soft: '#FDF4D9', ink: '#272838', accent: '#E8B45C' },
  indigo: { bg: '#DDD8F8', soft: '#EFECFD', ink: '#272838', accent: '#6B6FD6' },
  vermilion: { bg: '#FBE1CC', soft: '#FFF0E6', ink: '#272838', accent: '#E08B72' },
  leaf: { bg: '#D8EEE2', soft: '#E9F5EE', ink: '#272838', accent: '#4E9A78' },
  sky: { bg: '#D9E8F5', soft: '#E9F3FA', ink: '#272838', accent: '#5B8DB0' },
  rose: { bg: '#F7DCE4', soft: '#FBE6EC', ink: '#272838', accent: '#C76A85' },
};

const THEME_ORDER: readonly SkillThemeKey[] = ['marigold', 'indigo', 'vermilion', 'leaf', 'sky', 'rose'];

export function skillTheme(themeKey: SkillThemeKey | null | undefined): SkillVisual {
  return VISUALS[themeKey ?? 'marigold'] ?? VISUALS.marigold;
}

const VISUAL_PRESETS: { keywords: string[]; icon: SkillIconKey; themeKey: SkillThemeKey }[] = [
  { keywords: ['guitar', 'ukulele', 'bass'], icon: 'guitar', themeKey: 'marigold' },
  { keywords: ['music', 'sing', 'singing', 'vocal', 'piano', 'keyboard', 'drum', 'violin', 'flute', 'sitar', 'harmonica'], icon: 'music', themeKey: 'marigold' },
  { keywords: ['python', 'code', 'coding', 'programming', 'javascript', 'typescript', 'react', 'rust', 'java', 'web', 'dsa', 'algorithm', 'machine learning', 'ml', 'ai'], icon: 'python', themeKey: 'indigo' },
  { keywords: ['upsc', 'exam', 'study', 'studies', 'history', 'polity', 'geography', 'economics', 'maths', 'math', 'physics', 'chemistry', 'biology', 'gate', 'cat', 'neet', 'jee', 'revision'], icon: 'upsc', themeKey: 'vermilion' },
  { keywords: ['cook', 'cooking', 'baking', 'bake', 'chef', 'recipe', 'kitchen'], icon: 'cooking', themeKey: 'leaf' },
  { keywords: ['fitness', 'gym', 'run', 'running', 'yoga', 'workout', 'cycle', 'cycling', 'swim', 'swimming', 'squat', 'stretch'], icon: 'fitness', themeKey: 'sky' },
  { keywords: ['tamil', 'hindi', 'english', 'spanish', 'french', 'german', 'japanese', 'korean', 'language', 'speaking', 'communication', 'vocab', 'grammar'], icon: 'tamil', themeKey: 'rose' },
  { keywords: ['draw', 'drawing', 'sketch', 'sketching', 'art', 'painting', 'paint', 'design', 'calligraphy', 'illustration', 'photography', 'photo'], icon: 'art', themeKey: 'rose' },
  { keywords: ['read', 'reading', 'book', 'books', 'writing', 'write', 'journal', 'essay', 'blog'], icon: 'book', themeKey: 'leaf' },
];

/**
 * Token-based keyword match (mirrors the server skillVisualFor):
 * - multi-word keywords match as a phrase (substring of the normalized name)
 * - single-word keywords of 4+ letters match a token by equality, prefix or suffix
 *   (so "leetcode" → code, "daily workout" → workout, "start a garden" does not match "art")
 * - short keywords (< 4 letters) need an exact token match.
 */
function keywordMatches(normalized: string, tokens: string[], keyword: string): boolean {
  if (keyword.includes(' ')) return normalized === keyword || normalized.includes(keyword);
  if (keyword.length >= 4) {
    return tokens.some((token) => token === keyword || token.startsWith(keyword) || token.endsWith(keyword));
  }
  return tokens.includes(keyword);
}

/** Deterministic theme + icon for a skill name (mirrors lib/domain/skills.ts). */
export function skillVisualFor(name: string): SkillVisual & { themeKey: SkillThemeKey; icon: SkillIconKey } {
  const normalized = name.trim().toLowerCase().replace(/\s+/g, ' ');
  const tokens = normalized.split(/[^a-z0-9]+/).filter(Boolean);
  for (const preset of VISUAL_PRESETS) {
    if (preset.keywords.some((keyword) => keywordMatches(normalized, tokens, keyword))) {
      return { ...VISUALS[preset.themeKey], themeKey: preset.themeKey, icon: preset.icon };
    }
  }
  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0;
  const themeKey = THEME_ORDER[hash % THEME_ORDER.length];
  return { ...VISUALS[themeKey], themeKey, icon: 'custom' };
}

export function isReadingSkillName(name: string | null | undefined): boolean {
  return (name ?? '').trim().toLowerCase().includes('reading');
}

export const QUICK_SKILLS = ['Guitar', 'Python', 'Reading', 'Cooking', 'UPSC', 'Fitness', 'Tamil'] as const;
