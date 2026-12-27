/**
 * Keep the default if-then sentence in step with a skill's schedule edits.
 * Only rewrites the two app-generated templates; a learner's own sentence is never touched.
 * Shared by the web editor, mobile editor and the server plan update (Ollie chat actions).
 */

function time12(hhmm: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? '');
  if (!match) return hhmm ?? '';
  const hour24 = Number(match[1]);
  const suffix = hour24 >= 12 ? 'pm' : 'am';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${match[2]} ${suffix}`;
}

export function adaptIfThenText(
  current: string,
  next: { minutesTarget: number; preferredTime: string },
): string {
  const text = (current ?? '').trim();
  if (!text) return text;

  const sit = /^If I sit (.+?), then I will practise (\d+) min (.+)\.$/.exec(text);
  if (sit) {
    return `If I sit ${sit[1]}, then I will practise ${next.minutesTarget} min ${sit[3]}.`.slice(0, 200);
  }

  const timed = /^If it is ([^,]+), then I will practise (\d+) min (.+)\.$/i.exec(text);
  if (timed) {
    return `If it is ${time12(next.preferredTime)}, then I will practise ${next.minutesTarget} min ${timed[3]}.`.slice(
      0,
      200,
    );
  }

  return text;
}
