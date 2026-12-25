/** Starter skill tiles for onboarding step 1 (design/ui-plan.md §5.6). */

export type SkillKey = 'guitar' | 'python' | 'upsc' | 'cooking' | 'fitness' | 'tamil';
export type SkillIconName = SkillKey | 'custom';

export interface StarterSkill {
  key: SkillKey;
  name: string;
}

export const STARTER_SKILLS: readonly StarterSkill[] = [
  { key: 'guitar', name: 'Guitar' },
  { key: 'python', name: 'Python' },
  { key: 'upsc', name: 'UPSC' },
  { key: 'cooking', name: 'Cooking' },
  { key: 'fitness', name: 'Fitness' },
  { key: 'tamil', name: 'Tamil' },
];

export function isSkillKey(value: unknown): value is SkillKey {
  return typeof value === 'string' && STARTER_SKILLS.some((skill) => skill.key === value);
}

export function skillNameFor(key: SkillKey): string {
  return STARTER_SKILLS.find((skill) => skill.key === key)?.name ?? '';
}
