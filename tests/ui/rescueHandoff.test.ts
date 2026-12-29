import { describe, expect, it } from 'vitest';
import {
  parseRescueLogQuery,
  rescueLogHref,
} from '@/components/today/todayLogQuery';

describe('2-minute rescue handoff', () => {
  it('builds the skill tracker deep link for a skill id', () => {
    expect(rescueLogHref('skill guitar/1')).toBe(
      '/app/today?log=rescue&skill=skill%20guitar%2F1',
    );
  });

  it('parses a rescue request and preserves a trimmed skill id', () => {
    expect(parseRescueLogQuery(new URLSearchParams('log=rescue&skill=sk-123'))).toEqual({
      skillId: 'sk-123',
    });
    expect(parseRescueLogQuery(new URLSearchParams('log=rescue&skill=%20sk-123%20'))).toEqual({
      skillId: 'sk-123',
    });
  });

  it('opens rescue without a skill when the id is absent', () => {
    expect(parseRescueLogQuery(new URLSearchParams('log=rescue'))).toEqual({ skillId: null });
  });

  it('ignores ordinary Today visits and preview-only queries', () => {
    expect(parseRescueLogQuery(new URLSearchParams(''))).toBeNull();
    expect(parseRescueLogQuery(new URLSearchParams('preview=1&state=rest'))).toBeNull();
    expect(parseRescueLogQuery(new URLSearchParams('log=normal&skill=sk-1'))).toBeNull();
  });
});
