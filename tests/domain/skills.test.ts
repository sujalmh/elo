import { describe, expect, it } from 'vitest';
import { cleanSkillName, skillNameMatchKey, skillVisualFor } from '@/lib/domain/skills';

describe('skillVisualFor keyword matching', () => {
  it('keeps the existing presets for normal skill names', () => {
    expect(skillVisualFor('Guitar')).toMatchObject({ themeKey: 'marigold', icon: 'guitar' });
    expect(skillVisualFor('Python')).toMatchObject({ themeKey: 'indigo', icon: 'python' });
    expect(skillVisualFor('Reading')).toMatchObject({ themeKey: 'leaf', icon: 'book' });
    expect(skillVisualFor('Workout')).toMatchObject({ themeKey: 'sky', icon: 'fitness' });
    expect(skillVisualFor('Public Speaking')).toMatchObject({ themeKey: 'rose', icon: 'tamil' });
  });

  it('uses whole/word-boundary matching so "daily workout" is fitness, not python', () => {
    expect(skillVisualFor('daily workout')).toMatchObject({ themeKey: 'sky', icon: 'fitness' });
    expect(skillVisualFor('everyday workout')).toMatchObject({ themeKey: 'sky', icon: 'fitness' });
    expect(skillVisualFor('LeetCode')).toMatchObject({ themeKey: 'indigo', icon: 'python' });
    expect(skillVisualFor('leetcode')).toMatchObject({ themeKey: 'indigo', icon: 'python' });
  });

  it('matches short keywords only as exact tokens', () => {
    expect(skillVisualFor('art')).toMatchObject({ themeKey: 'rose', icon: 'art' });
    expect(skillVisualFor('start a garden')).toMatchObject({ icon: 'custom' });
    expect(skillVisualFor('start a garden').icon).not.toBe('art');
    expect(skillVisualFor('run')).toMatchObject({ themeKey: 'sky', icon: 'fitness' });
    expect(skillVisualFor('running')).toMatchObject({ themeKey: 'sky', icon: 'fitness' });
    expect(skillVisualFor('brunch')).toMatchObject({ icon: 'custom' });
    expect(skillVisualFor('AI')).toMatchObject({ themeKey: 'indigo', icon: 'python' });
  });

  it('keeps unrelated names deterministic', () => {
    expect(skillVisualFor('Origami')).toEqual(skillVisualFor('origami'));
    expect(skillVisualFor('Origami').icon).toBe('custom');
    expect(skillVisualFor('  ').icon).toBe('custom');
  });
});

describe('cleanSkillName + skillNameMatchKey', () => {
  it('strips leading/trailing frequency words and normalizes casing/proper nouns', () => {
    expect(cleanSkillName('daily workout')).toBe('Workout');
    expect(cleanSkillName('  daily   workout  ')).toBe('Workout');
    expect(cleanSkillName('everyday guitar')).toBe('Guitar');
    expect(cleanSkillName('every day guitar')).toBe('Guitar');
    expect(cleanSkillName('weekly review')).toBe('Review');
    expect(cleanSkillName('Workout daily')).toBe('Workout');
    expect(cleanSkillName('workout')).toBe('Workout');
    expect(cleanSkillName('leetcode')).toBe('LeetCode');
    expect(cleanSkillName('python')).toBe('Python');
    expect(cleanSkillName('C++')).toBe('C++');
    expect(cleanSkillName('public speaking')).toBe('Public speaking');
    expect(cleanSkillName('Python on weekdays')).toBe('Python');
    expect(cleanSkillName('Python on LeetCode')).toBe('Python on LeetCode');
    expect(cleanSkillName('daily')).toBe('');
    expect(cleanSkillName(42)).toBe('');
  });

  it('matches duplicates ignoring frequency words, case and punctuation', () => {
    expect(skillNameMatchKey('daily workout')).toBe(skillNameMatchKey('Workout'));
    expect(skillNameMatchKey('Workout daily')).toBe(skillNameMatchKey('workout'));
    expect(skillNameMatchKey('everyday guitar')).toBe(skillNameMatchKey('Guitar'));
    expect(skillNameMatchKey('every day guitar')).toBe(skillNameMatchKey('GUITAR'));
    expect(skillNameMatchKey('leetcode')).toBe(skillNameMatchKey('LeetCode'));
    expect(skillNameMatchKey('Workout')).not.toBe(skillNameMatchKey('Work'));
  });
});
