import type { SkillIconKey, SkillThemeKey } from '@/lib/contracts';

export interface SkillVisual {
  themeKey: SkillThemeKey;
  /** Painted tile background. */
  bg: string;
  /** Soft paper tint for cards on cream. */
  soft: string;
  /** Type/icon colour that passes contrast on `bg`. */
  ink: string;
  /** Highlight colour. */
  accent: string;
}

const VISUALS: Record<SkillThemeKey, Omit<SkillVisual, 'themeKey'>> = {
  marigold: { bg: '#F6A723', soft: '#FFE9BE', ink: '#1B1A2F', accent: '#E4472B' },
  indigo: { bg: '#1E2A78', soft: '#DDE2F6', ink: '#FBF1DE', accent: '#FFC64B' },
  vermilion: { bg: '#E4472B', soft: '#FBDCD3', ink: '#FBF1DE', accent: '#FFC64B' },
  leaf: { bg: '#1E7A52', soft: '#D5EBDD', ink: '#FBF1DE', accent: '#FFC64B' },
  sky: { bg: '#2F6F9F', soft: '#D7E7F3', ink: '#FBF1DE', accent: '#FFC64B' },
  rose: { bg: '#B34262', soft: '#F4D8E0', ink: '#FBF1DE', accent: '#FFC64B' },
};

const THEME_ORDER: readonly SkillThemeKey[] = ['marigold', 'indigo', 'vermilion', 'leaf', 'sky', 'rose'];

/** Painted palette for a shelf theme key (safe fallback to marigold). */
export function skillTheme(themeKey: SkillThemeKey | null | undefined): Omit<SkillVisual, 'themeKey'> {
  return VISUALS[themeKey ?? 'marigold'] ?? VISUALS.marigold;
}

/** Deterministic theme/icon for a skill name (used when the server has not assigned one yet). */
export function fallbackSkillLook(name: string): { themeKey: SkillThemeKey; icon: SkillIconKey } {
  const n = name.trim().toLowerCase();
  const rules: Array<{ k: string[]; icon: SkillIconKey; theme: SkillThemeKey }> = [
    { k: ['guitar', 'ukulele', 'bass'], icon: 'guitar', theme: 'marigold' },
    { k: ['music', 'sing', 'piano', 'drum', 'violin', 'flute', 'sitar'], icon: 'music', theme: 'marigold' },
    { k: ['python', 'code', 'coding', 'programming', 'javascript', 'typescript', 'react', 'java', 'web', 'dsa', 'ml', 'ai'], icon: 'python', theme: 'indigo' },
    { k: ['upsc', 'exam', 'study', 'history', 'polity', 'geography', 'maths', 'math', 'physics', 'chemistry', 'biology', 'gate', 'cat', 'neet', 'jee'], icon: 'upsc', theme: 'vermilion' },
    { k: ['cook', 'cooking', 'baking', 'chef', 'recipe', 'kitchen'], icon: 'cooking', theme: 'leaf' },
    { k: ['fitness', 'gym', 'run', 'running', 'yoga', 'workout', 'cycle', 'swim', 'squat', 'stretch'], icon: 'fitness', theme: 'sky' },
    { k: ['tamil', 'hindi', 'english', 'spanish', 'french', 'german', 'japanese', 'language', 'speaking', 'vocab', 'grammar'], icon: 'tamil', theme: 'rose' },
    { k: ['draw', 'drawing', 'sketch', 'art', 'painting', 'paint', 'design', 'calligraphy', 'photography'], icon: 'art', theme: 'rose' },
    { k: ['read', 'reading', 'book', 'writing', 'write', 'journal', 'essay', 'blog'], icon: 'book', theme: 'leaf' },
  ];
  for (const rule of rules) {
    if (rule.k.some((key) => n === key || n.includes(key))) return { themeKey: rule.theme, icon: rule.icon };
  }
  let hash = 0;
  for (let i = 0; i < n.length; i += 1) hash = (hash * 31 + n.charCodeAt(i)) >>> 0;
  return { themeKey: THEME_ORDER[hash % THEME_ORDER.length], icon: 'custom' };
}
