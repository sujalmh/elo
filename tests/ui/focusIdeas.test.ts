import { describe, expect, it } from 'vitest';
import {
  extractFocusIdeas,
  focusIdeasPrompt,
} from '../../mobile/src/lib/ollie';

const LADDER = [
  'I can hold the guitar correctly and name its parts.',
  'Play open strings with a steady downstroke.',
  'Tune your guitar with a tuner or reference pitch.',
  'Strum four downstrokes on each open string.',
  'Change chords cleanly without looking.',
];

const CURRENT = 'I can hold the guitar correctly and name its parts.';

describe('focusIdeasPrompt', () => {
  const prompt = focusIdeasPrompt('Guitar');

  it('asks for three genuinely different short imperative ideas', () => {
    expect(prompt).toContain('3 genuinely different focus ideas for Guitar');
    expect(prompt).toContain('70 characters or fewer');
    expect(prompt).toContain('Vary the angle');
  });

  it('forbids echoing the current focus, ladder can-dos and meta phrases', () => {
    expect(prompt).toContain('Do not repeat, quote or paraphrase my current focus');
    expect(prompt).toContain('do not copy can-do statements from my ladder');
    expect(prompt).toContain('just like your current focus');
    expect(prompt).toContain('exactly 3 numbered lines');
  });
});

describe('extractFocusIdeas quality filters', () => {
  it('drops meta phrases like "just like your current focus" and near-duplicates of the current focus', () => {
    const reply = [
      '1. Hold the guitar right and name its parts, just like your current focus.',
      '2. Hold the guitar correctly and name its parts.',
      '3. Play open strings with a steady downstroke.',
      '4. Play open strings with a steady downstroke.',
      '5. Record a 15-second riff for a friend.',
    ].join('\n');
    const ideas = extractFocusIdeas(reply, [], LADDER, CURRENT);
    expect(ideas).toHaveLength(3);
    expect(ideas.join(' ')).not.toMatch(/current focus/i);
    expect(ideas.some((idea) => /name its parts|parts/i.test(idea))).toBe(false);
    expect(ideas.filter((idea) => /open strings/i.test(idea))).toHaveLength(1);
    expect(ideas).toContain('Record a 15-second riff for a friend.');
  });

  it('splits inline numbered replies into three ideas', () => {
    const reply =
      '1. Play a barre chord slowly 2. Record a 15-second riff for a friend 3. Perform one verse for someone';
    const ideas = extractFocusIdeas(reply, [], LADDER, CURRENT);
    expect(ideas).toEqual([
      'Play a barre chord slowly',
      'Record a 15-second riff for a friend',
      'Perform one verse for someone',
    ]);
  });

  it('fills missing ideas from the ladder without offering the current focus back', () => {
    const ideas = extractFocusIdeas('', [], LADDER, CURRENT);
    expect(ideas).toHaveLength(3);
    expect(ideas.some((idea) => /name its parts/i.test(idea))).toBe(false);
  });

  it('strips "Idea 1:" style labels', () => {
    const ideas = extractFocusIdeas('Idea 1: Hum the melody before you play it', [], LADDER, CURRENT);
    expect(ideas[0]).toBe('Hum the melody before you play it');
  });
});
