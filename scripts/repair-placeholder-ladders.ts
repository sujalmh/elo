// One-off / repeatable ops repair: replace stored placeholder ladders (source='ai' skeleton
// echoes such as "..." / "I can ..." / literal "can_do") with the deterministic template ladder
// and a valid focus milestone. Idempotent; prints counts only (no emails or user ids).
//
// Run: bun scripts/repair-placeholder-ladders.ts   (reads .env.local; never prints keys)

import { createAdminClient } from '../lib/supabase/admin';
import { buildTemplateLadder, isPlaceholderLadder } from '../lib/ai/ladder';
import { defaultFocusFor } from '../lib/services/profiles';
import type { DeclaredLevel, Ladder, OllieLang } from '../lib/contracts';

const LEVELS: readonly DeclaredLevel[] = ['new', 'some', 'comfortable'];
const LANGS: readonly OllieLang[] = [
  'en-IN', 'hi-IN', 'bn-IN', 'gu-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'od-IN', 'pa-IN', 'ta-IN', 'te-IN',
];

interface SkillRow {
  id: string;
  name: string;
  declared_level: string;
  focus_milestone: string | null;
  ladder_json: unknown;
  active: boolean;
}

async function main(): Promise<void> {
  const admin = createAdminClient();
  const { data: skills, error } = await admin
    .from('skills')
    .select('id, name, declared_level, focus_milestone, ladder_json, active');
  if (error) throw new Error(`skills read failed: ${error.code}`);

  const rows = (skills ?? []) as SkillRow[];
  const suspects = rows.filter((row) => {
    const ladder = row.ladder_json as Ladder | null;
    if (!ladder || typeof ladder !== 'object') return true;
    // Template ladders are generated deterministically and always pass; only AI-sourced or
    // structurally broken ladders can be placeholders.
    return ladder.source === 'ai' || isPlaceholderLadder(ladder);
  });
  if (suspects.length === 0) {
    console.log('repair-placeholder-ladders: nothing to repair');
    return;
  }

  const { data: plans } = await admin.from('habit_plans').select('skill_id, user_id, minutes_target');
  const { data: profiles } = await admin.from('profiles').select('id, ollie_lang');
  const minutesBySkill = new Map<string, number>();
  for (const plan of (plans ?? []) as Array<{ skill_id: string; minutes_target: number }>) {
    minutesBySkill.set(plan.skill_id, plan.minutes_target);
  }
  const langByUser = new Map<string, string>();
  for (const profile of (profiles ?? []) as Array<{ id: string; ollie_lang: string }>) {
    langByUser.set(profile.id, profile.ollie_lang);
  }
  // Plans carry user_id; fetch it separately so we can pick the profile language.
  const { data: skillOwners } = await admin.from('skills').select('id, user_id');
  const userBySkill = new Map<string, string>();
  for (const row of (skillOwners ?? []) as Array<{ id: string; user_id: string }>) {
    userBySkill.set(row.id, row.user_id);
  }

  let repaired = 0;
  for (const row of suspects) {
    const ladder = row.ladder_json as Ladder | null;
    if (ladder && !isPlaceholderLadder(ladder)) continue; // real AI ladder — leave untouched
    const level: DeclaredLevel = (LEVELS as readonly string[]).includes(row.declared_level)
      ? (row.declared_level as DeclaredLevel)
      : 'some';
    const rawLang = langByUser.get(userBySkill.get(row.id) ?? '') ?? 'en-IN';
    const language: OllieLang = (LANGS as readonly string[]).includes(rawLang) ? (rawLang as OllieLang) : 'en-IN';
    const template = buildTemplateLadder({
      skill: row.name,
      declaredLevel: level,
      minutes: minutesBySkill.get(row.id) ?? 20,
      language,
    });
    const currentFocus = row.focus_milestone?.trim() ?? '';
    const canDos = template.levels.flatMap((l) => l.canDo);
    const focus = canDos.includes(currentFocus) ? currentFocus : defaultFocusFor(template, level);

    const { error: updateError } = await admin
      .from('skills')
      .update({ ladder_json: template, focus_milestone: focus })
      .eq('id', row.id);
    if (updateError) throw new Error(`skill update failed: ${updateError.code}`);
    repaired += 1;
    console.log(`repaired ${JSON.stringify(row.name)} (active=${row.active}) -> template ladder`);
  }

  console.log(`repair-placeholder-ladders: repaired ${repaired} of ${rows.length} skills`);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : 'unknown error';
  console.error(`repair-placeholder-ladders failed: ${message}`);
  process.exit(1);
});
