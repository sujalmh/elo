// Pure unit tests for Ollie's deterministic daily brief (no IO, no AI).

import { describe, expect, it } from 'vitest';
import { API, type OllieLang, type TodayCta } from '@/lib/contracts';
import {
  OLLIE_BRIEF_MAX_CHARS,
  briefStateForCta,
  buildOllieBriefCopy,
  type OllieBriefInput,
  type OllieBriefStateKey,
} from '@/lib/domain/ollieBrief';

const STATE_KEYS: OllieBriefStateKey[] = [
  'setup_crew',
  'setup_skill',
  'ready',
  'continue_checkin',
  'bonus_in_progress',
  'awaiting_answer',
  'scored',
  'scored_bonus',
  'proof_in',
  'needs_witness',
  'rest',
  'retry',
  'technical',
];

const NATIVE_LANGS: Array<[Exclude<OllieLang, 'en-IN'>, RegExp]> = [
  ['hi-IN', /[\u0900-\u097F]/],
  ['mr-IN', /[\u0900-\u097F]/],
  ['bn-IN', /[\u0980-\u09FF]/],
  ['gu-IN', /[\u0A80-\u0AFF]/],
  ['kn-IN', /[\u0C80-\u0CFF]/],
  ['ml-IN', /[\u0D00-\u0D7F]/],
  ['od-IN', /[\u0B00-\u0B7F]/],
  ['pa-IN', /[\u0A00-\u0A7F]/],
  ['ta-IN', /[\u0B80-\u0BFF]/],
  ['te-IN', /[\u0C00-\u0C7F]/],
];

function input(overrides: Partial<OllieBriefInput> = {}): OllieBriefInput {
  return {
    displayName: 'Riya',
    language: 'en-IN',
    seasonNo: 1,
    seasonDay: 3,
    event: 'from_memory',
    skillName: 'Guitar',
    focus: 'Switch chords cleanly',
    streak: 2,
    state: 'ready',
    ...overrides,
  };
}

function codePoints(value: string): number {
  return Array.from(value).length;
}

describe('Ollie brief contract + state mapping', () => {
  it('exposes GET /api/ollie/brief', () => {
    expect(API.ollie.brief).toBe('/api/ollie/brief');
  });

  it('maps every Today CTA to the expected brief state and score', () => {
    const cases: Array<[TodayCta, number | null, OllieBriefStateKey, number | null]> = [
      ['start', null, 'ready', null],
      ['continue_checkin', null, 'continue_checkin', null],
      ['bonus_in_progress', null, 'bonus_in_progress', null],
      ['awaiting_answer', null, 'awaiting_answer', null],
      ['see_card', 8.3, 'scored', 8.3],
      ['see_card', 10, 'scored', 10],
      ['see_card', null, 'proof_in', null],
      ['see_bonus_receipt', 5, 'scored_bonus', 5],
      ['see_bonus_receipt', null, 'proof_in', null],
      ['waiting_for_crewmate', null, 'needs_witness', null],
      ['rest', null, 'rest', null],
      ['retry_rejected', null, 'retry', null],
      ['technical_pending', null, 'technical', null],
      ['practice_logged', null, 'proof_in', null],
    ];
    for (const [cta, score, key, expectedScore] of cases) {
      expect(briefStateForCta(cta, score)).toEqual({ key, score: expectedScore });
    }
  });
});

describe('English daily brief', () => {
  it('includes name, skill + focus, event label/prompt, season day, streak and state', () => {
    const copy = buildOllieBriefCopy(input());
    expect(copy.languageCode).toBe('en-IN');
    expect(copy.textNative).toBeUndefined();
    expect(copy.text).toContain('Riya');
    expect(copy.text).toContain('Season 1, day 3');
    expect(copy.text).toContain('From memory');
    expect(copy.text).toContain('Let Ollie quiz you on something you practised earlier.');
    expect(copy.text).toContain('Today: Guitar — Switch chords cleanly.');
    expect(copy.text).toContain('2-day streak.');
    expect(copy.text).toContain('Ready — log practice and tell me about it.');
    expect(codePoints(copy.text)).toBeLessThanOrEqual(OLLIE_BRIEF_MAX_CHARS);
  });

  it('is deterministic for the same input', () => {
    const a = buildOllieBriefCopy(input());
    const b = buildOllieBriefCopy(input());
    expect(a).toEqual(b);
  });

  it('uses each event label + prompt and season day', () => {
    const events: Array<OllieBriefInput['event']> = ['teach_it', 'tricky_bit', 'from_memory', 'remix', 'before_after'];
    const labels = ['Practice update', 'Tricky bit', 'From memory', 'Try it another way', 'Then and now'];
    events.forEach((event, index) => {
      const copy = buildOllieBriefCopy(input({ event, seasonDay: ((index % 5) + 1) as 1 | 2 | 3 | 4 | 5 }));
      expect(copy.text).toContain(labels[index]);
      expect(copy.text).toContain(`Season 1, day ${(index % 5) + 1}`);
      expect(copy.text).toMatch(/Ollie/);
      expect(codePoints(copy.text)).toBeLessThanOrEqual(OLLIE_BRIEF_MAX_CHARS);
    });
  });

  it('covers every proof state with a distinct, spoken-friendly line', () => {
    for (const state of STATE_KEYS) {
      const copy = buildOllieBriefCopy(input({ state, proofScore: state.startsWith('scored') ? 8.3 : null }));
      expect(copy.text.length).toBeGreaterThan(20);
      expect(codePoints(copy.text)).toBeLessThanOrEqual(OLLIE_BRIEF_MAX_CHARS);
      if (state === 'scored' || state === 'scored_bonus') expect(copy.text).toContain('8.3/10');
      if (state === 'needs_witness') expect(copy.text).toContain('Vouch');
      if (state === 'rest') expect(copy.text).toContain('Rest day');
      if (state === 'ready') expect(copy.text).toMatch(/ready/i);
      if (state === 'awaiting_answer') expect(copy.text).toContain('question');
      if (state === 'setup_crew') expect(copy.text).toContain('Crew');
      if (state === 'setup_skill') expect(copy.text).toContain('first skill');
    }
  });

  it('turns a 0 streak into fresh-start copy instead of "0-day streak"', () => {
    const copy = buildOllieBriefCopy(input({ streak: 0 }));
    expect(copy.text).toContain('Fresh start today.');
    expect(copy.text).not.toContain('0-day streak');
  });

  it('keeps a meaningful focus excerpt (prioritised over full prompt) in a full-length ready brief', () => {
    const copy = buildOllieBriefCopy(
      input({
        displayName: 'QA Ollie',
        focus: 'I can switch between two basic open chords smoothly within four beats',
        streak: 0,
        state: 'ready',
      }),
    );
    expect(codePoints(copy.text)).toBeLessThanOrEqual(OLLIE_BRIEF_MAX_CHARS);
    expect(copy.text).toContain('Today: Guitar — I can switch between two basic');
    expect(copy.text).toContain('From memory');
    expect(copy.text).toContain('Fresh start today.');
    expect(copy.text).toMatch(/Ready/);
  });

  it('keeps the full can-do statement instead of clipping it mid-sentence with "…."', () => {
    const shortCanDo = 'I can hold down the E minor chord and switch cleanly to G';
    const shortCopy = buildOllieBriefCopy(input({ focus: shortCanDo, state: 'ready' }));
    expect(codePoints(shortCopy.text)).toBeLessThanOrEqual(OLLIE_BRIEF_MAX_CHARS);
    expect(shortCopy.text).toContain(`Today: Guitar — ${shortCanDo}.`);
    expect(shortCopy.text).not.toContain('….');

    const longCanDo = 'I can switch between two basic open chords smoothly within four beats';
    const longCopy = buildOllieBriefCopy(
      input({ displayName: 'QA Ollie', focus: longCanDo, streak: 0, state: 'ready' }),
    );
    expect(codePoints(longCopy.text)).toBeLessThanOrEqual(OLLIE_BRIEF_MAX_CHARS);
    expect(longCopy.text).toContain(`Today: Guitar — ${longCanDo}.`);
    expect(longCopy.text).toContain('From memory');
    expect(longCopy.text).toContain('Fresh start today.');
    expect(longCopy.text).toMatch(/Ready/);
    expect(longCopy.text).not.toContain('….');
  });

  it('never doubles sentence punctuation when the focus already ends with punctuation', () => {
    const custom = 'I can play open strings with a steady downstroke. Practice it slowly every day.';
    const original = input({ focus: custom, streak: 0, state: 'ready' });
    const copy = buildOllieBriefCopy(original);
    expect(copy.text).toContain('Today: Guitar — I can play open strings with a steady downstroke. Practice it slowly every day.');
    expect(copy.text).not.toContain('day..');
    expect(original.focus).toBe(custom);

    for (const raw of ['Name every string!', 'Hold the barre chord?', 'Play it slowly…', 'स्ट्रुम धीरे-धीरे करें।']) {
      const clean = raw.replace(/[\s.!?…।]+$/u, '');
      const joined = buildOllieBriefCopy(input({ focus: raw, streak: 0, state: 'ready' }));
      expect(joined.text).toContain(`Today: Guitar — ${clean}.`);
      expect(joined.text).not.toContain(`${clean}..`);
    }

    /* Native-language briefs use their own sentence end (danda for Indic locales). */
    const hindi = buildOllieBriefCopy(
      input({ language: 'hi-IN', focus: 'रोज़ 10 मिनट अभ्यास कीजिए।', streak: 0, state: 'ready' }),
    );
    expect(hindi.textNative).toBeTruthy();
    expect(hindi.textNative).not.toContain('कीजिए।।');
  });

  it('omits the focus clause when there is no focus milestone', () => {
    const copy = buildOllieBriefCopy(input({ focus: null }));
    expect(copy.text).toContain('Today: Guitar.');
    expect(copy.text).not.toContain('Today: Guitar —');
  });

  it('stays within 220 characters for very long names, skills, focus and prompts', () => {
    const stress = input({
      displayName: 'A'.repeat(24),
      skillName: 'Extremely Long Skill Name For Testing Brief Length',
      focus: 'Practise the hardest possible transition slowly and carefully every single day '.repeat(3),
      event: 'before_after',
      streak: 365,
      state: 'needs_witness',
    });
    for (const state of STATE_KEYS) {
      const copy = buildOllieBriefCopy({ ...stress, state, proofScore: state === 'scored' ? 10 : null });
      expect(codePoints(copy.text)).toBeLessThanOrEqual(OLLIE_BRIEF_MAX_CHARS);
      expect(copy.text.length).toBeGreaterThan(0);
    }
  });

  it('handles setup states without a skill', () => {
    const crew = buildOllieBriefCopy(input({ state: 'setup_crew', skillName: null, focus: null, streak: 0 }));
    const skill = buildOllieBriefCopy(input({ state: 'setup_skill', skillName: null, focus: null, streak: 0 }));
    expect(crew.text).toContain('Join a Crew');
    expect(skill.text).toContain('first skill');
    expect(crew.text).not.toContain('Today:');
  });
});

describe('native-script daily brief', () => {
  it('returns English text + native-script textNative for all 10 Indic Ollie languages', () => {
    for (const [language, script] of NATIVE_LANGS) {
      const copy = buildOllieBriefCopy(input({ language, displayName: 'Asha' }));
      expect(copy.languageCode).toBe(language);
      expect(copy.text).toContain('Asha');
      expect(copy.textNative).toBeTruthy();
      expect(copy.textNative).not.toBe(copy.text);
      expect(script.test(copy.textNative ?? '')).toBe(true);
      expect(copy.textNative).toContain('Asha');
      expect(codePoints(copy.text)).toBeLessThanOrEqual(OLLIE_BRIEF_MAX_CHARS);
      expect(codePoints(copy.textNative ?? '')).toBeLessThanOrEqual(OLLIE_BRIEF_MAX_CHARS);
    }
  });

  it('keeps native briefs within 220 characters across long inputs and every state', () => {
    for (const [language] of NATIVE_LANGS) {
      for (const state of STATE_KEYS) {
        const copy = buildOllieBriefCopy(
          input({
            language,
            displayName: 'A'.repeat(24),
            skillName: 'Extremely Long Skill Name For Testing Brief Length',
            focus: 'Practise the hardest possible transition slowly and carefully '.repeat(3),
            event: 'before_after',
            streak: 123,
            state,
            proofScore: state.startsWith('scored') ? 10 : null,
          }),
        );
        expect(scriptIn(copy.textNative ?? '', language)).toBe(true);
        expect(copy.textNative).toBeTruthy();
        expect(codePoints(copy.textNative ?? '')).toBeLessThanOrEqual(OLLIE_BRIEF_MAX_CHARS);
        expect(codePoints(copy.text)).toBeLessThanOrEqual(OLLIE_BRIEF_MAX_CHARS);
      }
    }
  });

  it('speaks the native text in the learner language (scored brief includes the score)', () => {
    const copy = buildOllieBriefCopy(input({ language: 'hi-IN', state: 'scored', proofScore: 8.3 }));
    expect(copy.languageCode).toBe('hi-IN');
    expect(copy.textNative).toContain('8.3/10');
    expect(copy.text).toContain('8.3/10');
  });
});

function scriptIn(text: string, language: Exclude<OllieLang, 'en-IN'>): boolean {
  const match = NATIVE_LANGS.find(([code]) => code === language);
  return match ? match[1].test(text) : false;
}
