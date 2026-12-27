/**
 * Tiny module store for shared-element skill transitions: source cards record their exact
 * on-screen rect before navigating; SkillDetail reads it and morphs a painted hero band from
 * that rect into the detail header (and reverses on Back). Pure JS, no native deps.
 */
export interface SkillMorphOrigin {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}

const origins = new Map<string, SkillMorphOrigin>();

export function rememberSkillOrigin(skillId: string, origin: SkillMorphOrigin): void {
  if (!skillId || origin.width <= 0 || origin.height <= 0) return;
  origins.set(skillId, origin);
}

export function peekSkillOrigin(skillId: string | null | undefined): SkillMorphOrigin | null {
  if (!skillId) return null;
  return origins.get(skillId) ?? null;
}

export function clearSkillOrigin(skillId: string): void {
  origins.delete(skillId);
}
