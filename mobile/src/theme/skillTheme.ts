import type { SkillIconKey, SkillThemeKey } from '@/api/contracts';

export interface SkillVisual {
  bg: string;
  soft: string;
  ink: string;
  accent: string;
}

const VISUALS: Record<SkillThemeKey, SkillVisual> = {
  marigold: { bg: '#F6A723', soft: '#FFE9BE', ink: '#1B1A2F', accent: '#E4472B' },
  indigo: { bg: '#1E2A78', soft: '#DDE2F6', ink: '#FBF1DE', accent: '#FFC64B' },
  vermilion: { bg: '#E4472B', soft: '#FBDCD3', ink: '#FBF1DE', accent: '#FFC64B' },
  leaf: { bg: '#1E7A52', soft: '#D5EBDD', ink: '#FBF1DE', accent: '#FFC64B' },
  sky: { bg: '#2F6F9F', soft: '#D7E7F3', ink: '#FBF1DE', accent: '#FFC64B' },
  rose: { bg: '#B34262', soft: '#F4D8E0', ink: '#FBF1DE', accent: '#FFC64B' },
};

const THEME_ORDER: readonly SkillThemeKey[] = ['marigold', 'indigo', 'vermilion', 'leaf', 'sky', 'rose'];

export function skillTheme(themeKey: SkillThemeKey | null | undefined): SkillVisual {
  return VISUALS[themeKey ?? 'marigold'] ?? VISUALS.marigold;
}

/** Deterministic theme + icon for a skill name (mirrors lib/domain/skills.ts). */
export function skillVisualFor(name: string): SkillVisual & { themeKey: SkillThemeKey; icon: SkillIconKey } {
  const normalized = name.trim().toLowerCase();
  const presets: { keywords: string[]; icon: SkillIconKey; themeKey: SkillThemeKey }[] = [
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
  for (const preset of presets) {
    if (preset.keywords.some((keyword) => normalized === keyword || normalized.includes(keyword))) {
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
