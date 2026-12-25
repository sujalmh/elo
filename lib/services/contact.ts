// Server-only contact + call consent settings (optional phone, explicit consent, global toggle).
// Phone numbers are private: only the owner's own GET/PATCH /api/contact ever returns them.

import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ContactSettings, ContactSettingsResponse, UpdateContactRequest } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { parseInput } from '@/lib/http';
import { createAdminClient } from '@/lib/supabase/admin';

export const CONTACT_COLUMNS =
  'user_id, phone_e164, call_consent_at, call_consent_version, call_reminders_enabled, updated_at';

/** Version recorded with every consent grant. Bump if the consent copy materially changes. */
export const CALL_CONSENT_VERSION = '2026-12-26';

export const E164_PATTERN = /^\+[1-9][0-9]{7,14}$/;

export interface ContactRow {
  user_id: string;
  phone_e164: string | null;
  call_consent_at: string | null;
  call_consent_version: string | null;
  call_reminders_enabled: boolean;
  updated_at?: string;
}

export const updateContactSchema = z
  .object({
    phoneE164: z
      .union([z.string().trim(), z.null()])
      .optional()
      .transform((value) => (value === '' ? null : value)),
    callConsent: z.boolean().optional(),
    callRemindersEnabled: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.phoneE164 !== undefined ||
      value.callConsent !== undefined ||
      value.callRemindersEnabled !== undefined,
    { message: 'Send at least one contact field to update.' },
  ) satisfies z.ZodType<UpdateContactRequest>;

export function isContactCallable(contact: ContactRow | null | undefined): boolean {
  return Boolean(
    contact &&
      contact.phone_e164 &&
      E164_PATTERN.test(contact.phone_e164) &&
      contact.call_consent_at &&
      contact.call_reminders_enabled,
  );
}

export function mapContactSettings(contact: ContactRow | null): ContactSettings {
  const phoneE164 = contact?.phone_e164 ?? null;
  const callConsent = Boolean(contact?.call_consent_at);
  const callRemindersEnabled = contact?.call_reminders_enabled === true;
  return {
    phoneE164,
    callConsent,
    callConsentAt: contact?.call_consent_at ?? null,
    callConsentVersion: contact?.call_consent_version ?? null,
    callRemindersEnabled,
    callable: Boolean(phoneE164 && E164_PATTERN.test(phoneE164) && callConsent && callRemindersEnabled),
  };
}

function dbFail(scope: string, error: { code?: string } | null): never {
  console.error(`[contact] ${scope} failed`, { code: error?.code });
  throw AppError.internal('We could not save your contact settings right now. Please try again.');
}

export async function getContactRow(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<ContactRow | null> {
  const { data, error } = await admin
    .from('contact_settings')
    .select(CONTACT_COLUMNS)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) dbFail('read', error);
  return (data as ContactRow | null) ?? null;
}

/** Batch-read contact rows for many users (service use only; never returned to other users). */
export async function getContactRows(
  admin: SupabaseClient,
  userIds: readonly string[],
): Promise<Map<string, ContactRow>> {
  const unique = [...new Set(userIds)];
  const out = new Map<string, ContactRow>();
  if (unique.length === 0) return out;
  const { data, error } = await admin
    .from('contact_settings')
    .select(CONTACT_COLUMNS)
    .in('user_id', unique);
  if (error) dbFail('batch read', error);
  for (const row of (data ?? []) as ContactRow[]) out.set(row.user_id, row);
  return out;
}

export async function getContactSettings(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<ContactSettingsResponse> {
  const row = await getContactRow(userId, admin);
  return { contact: mapContactSettings(row) };
}

export async function updateContact(
  userId: string,
  input: UpdateContactRequest,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<ContactSettingsResponse> {
  const data = parseInput(updateContactSchema, input, 'Contact update');
  const existing = await getContactRow(userId, admin);

  const patch: Record<string, unknown> = { user_id: userId };

  let nextPhone = existing?.phone_e164 ?? null;
  if (data.phoneE164 !== undefined) {
    if (data.phoneE164 !== null && !E164_PATTERN.test(data.phoneE164)) {
      throw AppError.validation('Add a phone number in international format, like +919876543210.');
    }
    nextPhone = data.phoneE164;
    patch.phone_e164 = nextPhone;
  }

  let nextConsentAt = existing?.call_consent_at ?? null;
  let nextConsentVersion = existing?.call_consent_version ?? null;
  if (data.callConsent !== undefined) {
    if (data.callConsent) {
      if (!nextPhone) {
        throw AppError.validation('Add a phone number before giving call consent.');
      }
      nextConsentAt = existing?.call_consent_at ?? now.toISOString();
      nextConsentVersion = existing?.call_consent_version ?? CALL_CONSENT_VERSION;
    } else {
      nextConsentAt = null;
      nextConsentVersion = null;
    }
    patch.call_consent_at = nextConsentAt;
    patch.call_consent_version = nextConsentVersion;
  }

  const nextReminders = data.callRemindersEnabled ?? existing?.call_reminders_enabled ?? false;
  if (data.callRemindersEnabled !== undefined) {
    patch.call_reminders_enabled = data.callRemindersEnabled;
  }

  const row: ContactRow = {
    user_id: userId,
    phone_e164: nextPhone,
    call_consent_at: nextConsentAt,
    call_consent_version: nextConsentVersion,
    call_reminders_enabled: nextReminders,
    updated_at: existing?.updated_at,
  };

  if (Object.keys(patch).length === 1) {
    // Nothing to write (shouldn't happen after schema refine, but stay safe).
    return { contact: mapContactSettings(row) };
  }

  const { data: saved, error } = await admin
    .from('contact_settings')
    .upsert(patch, { onConflict: 'user_id' })
    .select(CONTACT_COLUMNS)
    .single();
  if (error || !saved) dbFail('upsert', error);
  return { contact: mapContactSettings(saved as ContactRow) };
}
