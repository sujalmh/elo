import { describe, expect, it } from 'vitest';
import { COACH_SYSTEM, ollieChatRequestSchema } from '@/lib/ai/ollie';

describe('focus-idea brainstorm contract + prompt', () => {
  it('accepts the optional skipAudio flag used by the mobile ideas button', () => {
    const parsed = ollieChatRequestSchema.parse({
      surface: 'coach',
      skillId: 'skill-1',
      skipAudio: true,
      messages: [{ role: 'user', content: 'Give me focus ideas' }],
    });
    expect(parsed.skipAudio).toBe(true);
  });

  it('keeps skipAudio optional for existing chat callers', () => {
    const parsed = ollieChatRequestSchema.parse({
      surface: 'coach',
      messages: [{ role: 'user', content: 'Change my plan to 30 minutes' }],
    });
    expect(parsed.skipAudio).toBeUndefined();
  });

  it('tells the coach model how to answer focus-idea requests with varied, fresh lines', () => {
    expect(COACH_SYSTEM).toContain('focus ideas or suggestions');
    expect(COACH_SYSTEM).toContain('exactly 3 numbered lines');
    expect(COACH_SYSTEM).toContain('70 characters or fewer');
    expect(COACH_SYSTEM).toContain('genuinely different in angle');
    expect(COACH_SYSTEM).toContain('just like your current focus');
    expect(COACH_SYSTEM).toContain('Set action to null');
  });
});
