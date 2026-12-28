import { describe, expect, it } from 'vitest';
import { COACH_SYSTEM, OLLIE_PREAMBLE, ONBOARDING_SYSTEM, PROGRESS_SYSTEM, ollieChatRequestSchema } from '@/lib/ai/ollie';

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

  it('tells the coach model how to answer focus-idea requests with three short, fresh lines', () => {
    expect(COACH_SYSTEM).toContain('focus ideas or suggestions');
    expect(COACH_SYSTEM).toContain('exactly 3 short imperative ideas');
    expect(COACH_SYSTEM).toContain('4-9 words each');
    expect(COACH_SYSTEM).toContain('one per line');
    expect(COACH_SYSTEM).toContain('No numbering');
    expect(COACH_SYSTEM).toContain('state.ladder_can_do');
    expect(COACH_SYSTEM).toContain('no "Here are three ideas"');
    expect(COACH_SYSTEM).toContain('Set action to null');
  });

  it('locks the texting-friend style rules across every Ollie chat surface', () => {
    expect(OLLIE_PREAMBLE).toContain('1-2 short sentences');
    expect(OLLIE_PREAMBLE).toContain('under 30 words');
    expect(OLLIE_PREAMBLE).toContain('One idea per sentence');
    expect(OLLIE_PREAMBLE).toContain('No preamble');
    expect(OLLIE_PREAMBLE).toContain('em dashes or exclamation marks');
    expect(OLLIE_PREAMBLE).toContain('Do not restate');
    expect(OLLIE_PREAMBLE).toContain('Sarvam, Saaras, Bulbul, Prism, 105B, "AI", "model"');
    expect(OLLIE_PREAMBLE).toContain('unless the learner explicitly asks how scoring works');
    expect(OLLIE_PREAMBLE).toContain('binary contrasts');
    for (const surface of [ONBOARDING_SYSTEM, COACH_SYSTEM, PROGRESS_SYSTEM]) {
      expect(surface).toContain('1-2 short sentences');
      expect(surface).toContain('Never mention backend services, providers or models');
    }
  });
});
