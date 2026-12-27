import { describe, expect, it } from 'vitest';
import { APP_LANGUAGE_CODES } from '@/lib/domain/languages';
import { updateProfileSchema } from '@/lib/services/profiles';

describe('single app/chat language profile setting', () => {
  it('accepts every supported English + Indian language code', () => {
    expect(APP_LANGUAGE_CODES).toHaveLength(11);
    for (const code of APP_LANGUAGE_CODES) {
      expect(updateProfileSchema.safeParse({ ollieLang: code }).success, code).toBe(true);
    }
  });

  it('rejects unsupported language codes and still accepts display-name-only updates', () => {
    expect(updateProfileSchema.safeParse({ ollieLang: 'fr-FR' }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ displayName: 'Riya' }).success).toBe(true);
    expect(updateProfileSchema.safeParse({}).success).toBe(false);
  });
});
