import { describe, expect, it } from 'vitest';
import type { OllieChatMessage } from '@/lib/contracts';
import type { SkillWithPlan } from '@/lib/services/profiles';
import { mapOllieShelfState, trimOllieMessages } from '@/lib/services/ollie';
import { deterministicFocusIdeas } from '@/lib/ai/ollie';

describe('coach state shrink', () => {
  it('keeps the last 8 messages and caps each at 800 characters', () => {
    const messages: OllieChatMessage[] = Array.from({ length: 12 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `message-${i}-` + 'x'.repeat(1200),
    }));
    const trimmed = trimOllieMessages(messages);
    expect(trimmed).toHaveLength(8);
    expect(trimmed[0]?.content.startsWith('message-4-')).toBe(true);
    expect(trimmed.every((m) => m.content.length <= 800)).toBe(true);
    expect(trimmed[7]?.content.startsWith('message-11-')).toBe(true);
  });

  it('shelf entries omit canDo arrays and keep compact plan/focus fields', () => {
    const shelf = [
      {
        skill: {
          id: 's1',
          name: 'Guitar',
          declaredLevel: 'some',
          ladder: {
            source: 'template',
            starterTask: 't',
            firstWeekPlan: 'p',
            cheatSheet: ['a', 'b', 'c'],
            levels: [],
          },
          focusMilestone: 'Switch chords',
          active: true,
        },
        plan: {
          id: 'p1',
          skillId: 's1',
          daysOfWeek: [false, true, true, true, true, true, false],
          minutesTarget: 20,
          preferredTime: '19:30',
          ifThenText: 'If x then y',
          cueAfter: 'after dinner',
        },
      },
      {
        skill: {
          id: 's2',
          name: 'Python',
          declaredLevel: 'new',
          ladder: {
            source: 'template',
            starterTask: 't',
            firstWeekPlan: 'p',
            cheatSheet: ['a', 'b', 'c'],
            levels: [],
          },
          focusMilestone: '',
          active: true,
        },
        plan: {
          id: 'p2',
          skillId: 's2',
          daysOfWeek: [true, true, true, true, true, true, true],
          minutesTarget: 15,
          preferredTime: '07:00',
          ifThenText: 'If x then y',
        },
      },
    ] as unknown as SkillWithPlan[];
    const mapped = mapOllieShelfState(shelf);
    expect(mapped).toHaveLength(2);
    expect(mapped.every((entry) => !('canDo' in entry))).toBe(true);
    expect(mapped[0]).toEqual({
      id: 's1',
      name: 'Guitar',
      declaredLevel: 'some',
      focus: 'Switch chords',
      plan: {
        minutesTarget: 20,
        daysOfWeek: [false, true, true, true, true, true, false],
        preferredTime: '19:30',
        cueAfter: 'after dinner',
      },
    });
    expect(mapped[1]?.focus).toBeNull();
  });

  it('builds three deterministic, distinct focus ideas excluding the current focus', () => {
    const canDos = [
      'I can hold the pick loosely.',
      'I can switch from C to G slowly.',
      'I can count four beats out loud.',
      'I can play a full verse cleanly.',
    ];
    const ideas = deterministicFocusIdeas({
      skillName: 'Guitar',
      canDos,
      currentFocus: 'Hold the pick loosely',
    });
    expect(ideas).toHaveLength(3);
    expect(ideas[0]).not.toMatch(/hold the pick/i);
    expect(new Set(ideas.map((i) => i.toLowerCase())).size).toBe(3);
    expect(ideas.every((i) => i.length <= 70)).toBe(true);
    expect(deterministicFocusIdeas({ skillName: 'Guitar', canDos, currentFocus: 'Hold the pick loosely' })).toEqual(ideas);
    expect(deterministicFocusIdeas({ skillName: 'Guitar', canDos: [], currentFocus: null })).toEqual([
      'Try a two-minute Guitar warm-up',
      'Teach one Guitar idea to a friend',
      'Practise one Guitar step slowly',
    ]);
  });
});
