import { describe, expect, it } from 'vitest';
import { adaptIfThenText } from '@/lib/domain/planIfThen';

describe('server plan if-then adaptation', () => {
  it('updates the minutes in the default "If I sit …" template when Ollie changes a plan', () => {
    expect(
      adaptIfThenText('If I sit at my study desk after dinner, then I will practise 20 min Guitar.', {
        minutesTarget: 30,
        preferredTime: '19:30',
      }),
    ).toBe('If I sit at my study desk after dinner, then I will practise 30 min Guitar.');
  });

  it('updates both time and minutes in the timed template', () => {
    expect(
      adaptIfThenText('If it is 7:30 pm, then I will practise 20 min Guitar.', {
        minutesTarget: 45,
        preferredTime: '06:00',
      }),
    ).toBe('If it is 6:00 am, then I will practise 45 min Guitar.');
  });

  it('leaves a learner-written sentence alone', () => {
    expect(
      adaptIfThenText('After chai I sit with my guitar for one song.', {
        minutesTarget: 30,
        preferredTime: '08:00',
      }),
    ).toBe('After chai I sit with my guitar for one song.');
  });
});
