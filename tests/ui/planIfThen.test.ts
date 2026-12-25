import { describe, expect, it } from 'vitest';
import { adaptIfThenText } from '@/components/skills/planIfThen';

describe('adaptIfThenText', () => {
  it('updates the minutes in the default "If I sit ..." template and keeps cues/title', () => {
    expect(
      adaptIfThenText('If I sit at my study desk after dinner, then I will practise 20 min Guitar.', {
        minutesTarget: 15,
        preferredTime: '07:00',
      }),
    ).toBe('If I sit at my study desk after dinner, then I will practise 15 min Guitar.');
  });

  it('updates time and minutes in the timed template', () => {
    expect(
      adaptIfThenText('If it is 7:00 am, then I will practise 15 min Python.', {
        minutesTarget: 25,
        preferredTime: '06:30',
      }),
    ).toBe('If it is 6:30 am, then I will practise 25 min Python.');
    expect(
      adaptIfThenText('If it is 7:00 am, then I will practise 15 min Python.', {
        minutesTarget: 20,
        preferredTime: '19:30',
      }),
    ).toBe('If it is 7:30 pm, then I will practise 20 min Python.');
  });

  it('never rewrites a custom sentence or an empty value', () => {
    expect(adaptIfThenText('After chai I sit with my guitar for one song.', { minutesTarget: 30, preferredTime: '08:00' })).toBe(
      'After chai I sit with my guitar for one song.',
    );
    expect(adaptIfThenText('', { minutesTarget: 20, preferredTime: '19:30' })).toBe('');
    expect(adaptIfThenText('   ', { minutesTarget: 20, preferredTime: '19:30' })).toBe('');
  });
});
