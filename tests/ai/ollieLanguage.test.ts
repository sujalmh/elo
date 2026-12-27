import { describe, expect, it } from 'vitest';
import { OLLIE_PREAMBLE, ollieSystemPrompt } from '@/lib/ai/ollie';

describe('Ollie dynamic chat language prompt', () => {
  it('asks Ollie to detect and mirror the latest learner message language', () => {
    expect(OLLIE_PREAMBLE).toMatch(/detect the language of the learner's most recent message/i);
    expect(OLLIE_PREAMBLE).toMatch(/same language/i);
    expect(OLLIE_PREAMBLE).toMatch(/fall back to the app language/i);
    expect(OLLIE_PREAMBLE).toMatch(/Never translate skill names/i);
  });

  it('includes the rule in all chat surfaces', () => {
    for (const surface of ['onboarding', 'coach', 'progress'] as const) {
      expect(ollieSystemPrompt(surface)).toMatch(/detect the language of the learner's most recent message/i);
    }
  });
});
