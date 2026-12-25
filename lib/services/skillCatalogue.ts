// Server-only global skill catalogue helpers: resolve or create one canonical row per skill
// slug, and link shelf skills (`skills.catalogue_id`) to it. Service-role only.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { SkillIconKey, SkillThemeKey } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { resolveSkillIdentity, slugifySkill } from '@/lib/domain/skillCatalogue';
import { createAdminClient } from '@/lib/supabase/admin';

export interface CatalogueRow {
  id: string;
  slug: string;
  name: string;
  theme_key: SkillThemeKey;
  icon_key: SkillIconKey;
  created_by?: string | null;
}

const CATALOGUE_COLUMNS = 'id, slug, name, theme_key, icon_key';

function dbFail(scope: string, error: { code?: string } | null): never {
  console.error(`[skillCatalogue] ${scope} failed`, { code: error?.code });
  throw AppError.internal('We could not load or save the skill catalogue right now. Please try again.');
}

export async function findCatalogueBySlug(
  admin: SupabaseClient,
  slug: string,
): Promise<CatalogueRow | null> {
  if (!slug) return null;
  const { data, error } = await admin
    .from('skill_catalogue')
    .select(CATALOGUE_COLUMNS)
    .eq('slug', slug)
    .maybeSingle();
  if (error) dbFail('lookup by slug', error);
  return (data as CatalogueRow | null) ?? null;
}

export async function findCatalogueById(
  admin: SupabaseClient,
  id: string,
): Promise<CatalogueRow | null> {
  if (!id) return null;
  const { data, error } = await admin
    .from('skill_catalogue')
    .select(CATALOGUE_COLUMNS)
    .eq('id', id)
    .maybeSingle();
  if (error) dbFail('lookup by id', error);
  return (data as CatalogueRow | null) ?? null;
}

/** Read-only lookup for a raw skill name (no creation). Alias-aware via the deterministic slug. */
export async function lookupCatalogueByName(
  admin: SupabaseClient,
  rawName: string,
): Promise<CatalogueRow | null> {
  const identity = resolveSkillIdentity(rawName);
  if (!identity.slug) return null;
  return findCatalogueBySlug(admin, identity.slug);
}

/**
 * Resolve one global catalogue identity for a raw skill name or create it on first sight.
 * Race-safe: a concurrent unique-slug insert (23505) re-selects the winner.
 */
export async function resolveOrCreateCatalogue(
  admin: SupabaseClient,
  rawName: string,
  createdBy: string | null = null,
): Promise<CatalogueRow> {
  const identity = resolveSkillIdentity(rawName);
  if (!identity.slug) {
    throw AppError.validation('Add a skill name first.');
  }
  const existing = await findCatalogueBySlug(admin, identity.slug);
  if (existing) return existing;

  const { data, error } = await admin
    .from('skill_catalogue')
    .insert({
      slug: identity.slug,
      name: identity.name,
      theme_key: identity.themeKey,
      icon_key: identity.iconKey,
      created_by: createdBy,
    })
    .select(CATALOGUE_COLUMNS)
    .single();
  if (error) {
    if (error.code === '23505') {
      const raced = await findCatalogueBySlug(admin, identity.slug);
      if (raced) return raced;
    }
    dbFail('insert', error);
  }
  if (!data) dbFail('insert empty', null);
  return data as CatalogueRow;
}

/** Ensure a shelf skill has its catalogue_id; resolves/creates and writes it back when missing. */
export async function ensureSkillCatalogueForSkill(
  admin: SupabaseClient,
  skill: { id: string; name: string; catalogue_id?: string | null },
  userId: string | null = null,
): Promise<CatalogueRow> {
  if (skill.catalogue_id) {
    const byId = await findCatalogueById(admin, skill.catalogue_id);
    if (byId) return byId;
  }
  const catalogue = await resolveOrCreateCatalogue(admin, skill.name, userId);
  if (skill.catalogue_id !== catalogue.id) {
    const { error } = await admin
      .from('skills')
      .update({ catalogue_id: catalogue.id })
      .eq('id', skill.id);
    if (error) dbFail('link skill catalogue', error);
  }
  return catalogue;
}

/** Convenience used by onboarding/addSkill before inserting a skill row. */
export async function catalogueIdForNewSkill(
  admin: SupabaseClient,
  rawName: string,
  userId: string | null,
): Promise<string> {
  const row = await resolveOrCreateCatalogue(admin, rawName, userId);
  return row.id;
}

export { slugifySkill };
