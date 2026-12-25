/**
 * Deterministic client-side starter ladders for onboarding.
 *
 * Used only when POST /api/onboarding/ladder fails (non-OK, timeout or network error)
 * while the route is unavailable. Shapes match the `Ladder` contract exactly so the
 * result passes `onboardingCompleteSchema` (strict) when later saved.
 *
 * No lorem ipsum, no "practise more" filler: every can-do is a specific, checkable action.
 */

import type { DeclaredLevel, Ladder, LadderLevel } from '@/lib/contracts';

/** Level whose first can-do becomes the default "This week's focus". */
export function defaultFocusLevel(level: DeclaredLevel): 1 | 2 | 3 {
  if (level === 'some') return 2;
  if (level === 'comfortable') return 3;
  return 1;
}

/** Zero-based index of the level that contains `focus`, or -1. */
export function levelIndexForFocus(ladder: Ladder, focus: string): number {
  return ladder.levels.findIndex((level) => level.canDo.includes(focus));
}

type TemplateEntry = Omit<Ladder, 'source'>;

export const TEMPLATE_LADDERS: Record<'guitar' | 'python' | 'upsc' | 'cooking' | 'fitness' | 'tamil', TemplateEntry> = {
  guitar: {
    levels: [
      {
        n: 1,
        title: 'First clean chords',
        canDo: [
          'Hold C, G, Am and D shapes without muting a string',
          'Press each string just behind the fret wire',
          'Strum four down-strums in steady time',
        ],
        exampleProof: 'Play C to G three times and say which string buzzes.',
      },
      {
        n: 2,
        title: 'Changes that keep time',
        canDo: [
          'Switch between C and G on the beat at 60 bpm',
          'Keep your thumb behind the neck through the change',
          'Name the one finger that lands late',
        ],
        exampleProof: 'Show your C to G change slowly and explain what your fretting hand does.',
      },
      {
        n: 3,
        title: 'Your first full song',
        canDo: [
          'Play one four-chord song from start to finish',
          'Keep going after a wrong note without stopping',
          'Say where the rhythm slipped and how you recovered',
        ],
        exampleProof: 'Play one verse and point out the bar where you rushed.',
      },
      {
        n: 4,
        title: 'Rhythm and strumming',
        canDo: [
          'Strum a down-down-up pattern for eight bars',
          'Count the pattern out loud while you play',
          'Keep the pulse steady when you add a chord change',
        ],
        exampleProof: 'Strum eight bars of down-down-up and explain how you counted it.',
      },
      {
        n: 5,
        title: 'Play for someone',
        canDo: [
          'Perform one song for a friend without stopping',
          'Play the C to G change at full tempo',
          'Explain the one thing you practised most to get there',
        ],
        exampleProof: 'Play your song for a Crewmate and describe the hardest change.',
      },
    ],
    starterTask: 'Play C to G five slow times and notice where your pinky lands.',
    firstWeekPlan:
      'Days 1 and 2: C and G shapes, one finger at a time. Days 3 and 4: slow changes at 60 bpm. Day 5: add a down-down-up strum.',
    cheatSheet: [
      'Thumb behind the neck gives your fingers room to reach.',
      'Move the finger that changes first, not the whole hand at once.',
      'Slow enough that every string rings clearly.',
    ],
  },

  python: {
    levels: [
      {
        n: 1,
        title: 'First small programs',
        canDo: [
          'Print a greeting and store it in a variable',
          'Read a number with input() and add 10 to it',
          'Run a script from the terminal without an error',
        ],
        exampleProof: 'Show a four-line script that asks for your name and greets you.',
      },
      {
        n: 2,
        title: 'Lists and loops',
        canDo: [
          'Loop over a list and print each item with its position',
          'Add and remove items from a list',
          'Explain what range(3) produces',
        ],
        exampleProof: 'Write a loop that prints your three favourite songs with numbers.',
      },
      {
        n: 3,
        title: 'Functions and decisions',
        canDo: [
          'Write a function that takes two arguments and returns a value',
          'Use if and elif to handle two cases',
          'Explain the difference between print and return',
        ],
        exampleProof: 'Show a function that grades a mark and explain one test case.',
      },
      {
        n: 4,
        title: 'Files and errors',
        canDo: [
          'Read lines from a text file into a list',
          'Catch a ValueError with try and except',
          'Say what happens when the file is missing',
        ],
        exampleProof: 'Read a list of tasks from a file and handle an empty line.',
      },
      {
        n: 5,
        title: 'A small complete tool',
        canDo: [
          'Build a script that saves new entries between runs',
          'Split the code into at least two functions',
          'Explain one bug you fixed and how you found it',
        ],
        exampleProof: 'Demo your to-do or expense script and explain how it stores data.',
      },
    ],
    starterTask: 'Write a script that asks for your name and prints a greeting with today\'s practice minutes.',
    firstWeekPlan:
      'Days 1 and 2: variables, input and print. Days 3 and 4: lists and for loops. Day 5: put them together in one small script.',
    cheatSheet: [
      'Read the last line of the error first; it names the problem.',
      'Change one thing, run the code, then change the next.',
      'Use print() to see what a variable holds before you use it.',
    ],
  },

  upsc: {
    levels: [
      {
        n: 1,
        title: 'Start with the syllabus',
        canDo: [
          'Name the three stages of the exam and what each tests',
          'Read one NCERT chapter and list its five main points',
          'Write a two-line summary without looking at the page',
        ],
        exampleProof: 'Summarise one chapter in 30 seconds and say how it links to a current issue.',
      },
      {
        n: 2,
        title: 'Notes that stick',
        canDo: [
          'Turn a chapter into ten short bullet notes',
          'Make a one-page mind map from memory',
          'Recall three facts the next day without notes',
        ],
        exampleProof: 'Explain one topic from your notes, then recall two facts without looking.',
      },
      {
        n: 3,
        title: 'Current affairs with context',
        canDo: [
          'Link one news item to its syllabus topic',
          'Write a 50-word note on why the news matters',
          'Name one source you trust and why',
        ],
        exampleProof: 'Take today\'s news and explain the syllabus topic behind it.',
      },
      {
        n: 4,
        title: 'Answer writing',
        canDo: [
          'Write a 150-word answer with a clear intro, body and conclusion',
          'Use two facts and one example in the answer',
          'Finish the answer in the time you set',
        ],
        exampleProof: 'Read your 150-word answer aloud and point out one weak sentence.',
      },
      {
        n: 5,
        title: 'A full mock paper',
        canDo: [
          'Finish one sectional test within the time limit',
          'Mark it honestly and list your three weakest areas',
          'Plan one revision block for each weak area',
        ],
        exampleProof: 'Walk through one mock question you got wrong and what you will revise.',
      },
    ],
    starterTask: 'Pick one NCERT chapter and write five bullet points from memory after reading it.',
    firstWeekPlan:
      'Days 1 and 2: read one chapter and make notes. Days 3 and 4: recall it the next morning, then write a 150-word answer. Day 5: link one news item to the topic.',
    cheatSheet: [
      'Recall first, then check the book; the gap is what you learn.',
      'Every answer needs one fact and one example.',
      'Revise yesterday\'s notes for five minutes before new reading.',
    ],
  },

  cooking: {
    levels: [
      {
        n: 1,
        title: 'Kitchen basics',
        canDo: [
          'Hold a knife safely and cut an onion into even pieces',
          'Measure salt and oil without guessing',
          'Keep your workspace clean while you cook',
        ],
        exampleProof: 'Chop half an onion and explain how you held the knife.',
      },
      {
        n: 2,
        title: 'One simple dish',
        canDo: [
          'Cook one dish from start to finish on your own',
          'Follow a recipe in order without skipping steps',
          'Taste and adjust salt before serving',
        ],
        exampleProof: 'Cook a simple dish and name the step that mattered most.',
      },
      {
        n: 3,
        title: 'Heat and timing',
        canDo: [
          'Control the flame so onions brown without burning',
          'Time a dish so everything is ready together',
          'Say what went wrong when a dish overcooks',
        ],
        exampleProof: 'Cook one dish and explain how you judged the heat.',
      },
      {
        n: 4,
        title: 'Plan a full meal',
        canDo: [
          'Plan two dishes that finish at the same time',
          'Prepare every ingredient before turning on the stove',
          'Use leftovers safely within a day',
        ],
        exampleProof: 'Show your prep list and explain the order you cooked in.',
      },
      {
        n: 5,
        title: 'Cook for others',
        canDo: [
          'Cook a full meal for two or more people',
          'Adapt a recipe when one ingredient is missing',
          'Explain one dish\'s method from memory',
        ],
        exampleProof: 'Serve a meal and describe how you changed the recipe for your kitchen.',
      },
    ],
    starterTask: 'Chop one onion evenly and cook it until golden without burning.',
    firstWeekPlan:
      'Days 1 and 2: knife safety and chopping practice. Days 3 and 4: cook one simple dish twice. Day 5: plan and cook a two-dish meal.',
    cheatSheet: [
      'Read the whole recipe before you turn on the stove.',
      'Get every ingredient cut and measured first.',
      'Taste at the end and adjust salt in small pinches.',
    ],
  },

  fitness: {
    levels: [
      {
        n: 1,
        title: 'Move with good form',
        canDo: [
          'Warm up for five minutes before every session',
          'Do ten bodyweight squats with a straight back',
          'Do five push-ups or an easier knee version',
        ],
        exampleProof: 'Demonstrate a slow squat and say what keeps your back straight.',
      },
      {
        n: 2,
        title: 'Build a steady routine',
        canDo: [
          'Complete three short sessions in one week',
          'Do two sets of each exercise without rushing',
          'Rest a full day between hard sessions',
        ],
        exampleProof: 'Describe the three sessions you did and which felt easiest.',
      },
      {
        n: 3,
        title: 'Stronger each week',
        canDo: [
          'Add one repetition or five seconds to each exercise',
          'Hold a 20-second plank with a flat back',
          'Stretch for five minutes after training',
        ],
        exampleProof: 'Compare this week\'s reps with last week and explain the change.',
      },
      {
        n: 4,
        title: 'Diet and recovery',
        canDo: [
          'Drink water and eat a protein-rich meal after training',
          'Sleep seven hours on training nights',
          'Say how your energy felt the next morning',
        ],
        exampleProof: 'Explain one meal you ate after training and why you chose it.',
      },
      {
        n: 5,
        title: 'Your own plan',
        canDo: [
          'Follow a full week of sessions you planned yourself',
          'Pick your next goal and say why it matters to you',
          'Explain how you will know you improved',
        ],
        exampleProof: 'Show your week\'s plan and describe the hardest session.',
      },
    ],
    starterTask: 'Do a five-minute warm-up, then two slow sets of ten squats.',
    firstWeekPlan:
      'Days 1, 3 and 5: 15-minute sessions with squats, push-ups and a plank. Days 2 and 4: a gentle walk and five minutes of stretching.',
    cheatSheet: [
      'Straight back and slow knees on every squat.',
      'Stop two reps before your form breaks.',
      'A short session done beats a long session skipped.',
    ],
  },

  tamil: {
    levels: [
      {
        n: 1,
        title: 'First words and sounds',
        canDo: [
          'Say hello, thank you and sorry in Tamil',
          'Read the 12 vowels aloud',
          'Introduce yourself in three short sentences',
        ],
        exampleProof: 'Introduce yourself in Tamil and name the vowels you practised.',
      },
      {
        n: 2,
        title: 'Everyday sentences',
        canDo: [
          'Order food and ask for the price in Tamil',
          'Use 20 common nouns about home and food',
          'Ask two simple questions with enna and enga',
        ],
        exampleProof: 'Order a meal in Tamil and say one line you found hard.',
      },
      {
        n: 3,
        title: 'Reading short texts',
        canDo: [
          'Read a street sign or short paragraph aloud',
          'Join letters to read one word at a time',
          'Guess a new word\'s meaning from the sentence',
        ],
        exampleProof: 'Read a short paragraph and explain one word you worked out.',
      },
      {
        n: 4,
        title: 'Past and future',
        canDo: [
          'Talk about what you did yesterday in three sentences',
          'Talk about tomorrow with one plan',
          'Use the right verb ending for I and you',
        ],
        exampleProof: 'Say three things you did today and one thing you will do tomorrow.',
      },
      {
        n: 5,
        title: 'A real conversation',
        canDo: [
          'Hold a two-minute conversation with a Tamil speaker',
          'Ask for directions and repeat them back',
          'Say what you will practise next',
        ],
        exampleProof: 'Tell a short story about your day and name the words you lacked.',
      },
    ],
    starterTask: 'Read the 12 Tamil vowels aloud, then say your introduction three times.',
    firstWeekPlan:
      'Days 1 and 2: vowels and ten greeting sentences. Days 3 and 4: twenty nouns and reading a sign aloud. Day 5: order food in Tamil out loud.',
    cheatSheet: [
      'Say each new sound out loud three times.',
      'Learn whole phrases first, grammar later.',
      'Read every sign you pass and sound it out slowly.',
    ],
  },
};

const CUSTOM_FOCUS: Record<DeclaredLevel, string> = {
  new: '10 minutes',
  some: '15 minutes',
  comfortable: '20 minutes',
};

function buildCustomTemplate(skill: string, level: DeclaredLevel): TemplateEntry {
  const levels: LadderLevel[] = [
    {
      n: 1,
      title: `Start with the basics of ${skill}`,
      canDo: [
        `Name the three core skills behind ${skill}`,
        `Try the simplest version of ${skill} once without stopping`,
        `Say which part felt hardest`,
      ],
      exampleProof: `Show one small thing you can already do in ${skill} and name what was hard.`,
    },
    {
      n: 2,
      title: 'Build a short routine',
      canDo: [
        `Practise one core step of ${skill} for 10 minutes`,
        'Repeat that step on three days in a row',
        'Name one thing that improved and one thing that still slips',
      ],
      exampleProof: `Walk through one step of ${skill} and explain what you changed on the second try.`,
    },
    {
      n: 3,
      title: 'Fix one weak spot',
      canDo: [
        `Pick your weakest step in ${skill} and practise it alone`,
        'Explain what the mistake looks like and how you correct it',
        'Do a full run and notice the difference',
      ],
      exampleProof: `Show the step you find hardest in ${skill} and explain one fix you tried.`,
    },
    {
      n: 4,
      title: 'Put it together',
      canDo: [
        `Complete a full piece of ${skill} from start to finish`,
        'Keep going after one mistake without restarting',
        'Explain the order of the steps in your own words',
      ],
      exampleProof: `Perform a full run of ${skill} and point out where you slowed down.`,
    },
    {
      n: 5,
      title: 'Show someone else',
      canDo: [
        `Demonstrate a finished piece of ${skill} to a friend`,
        'Answer one question about how you did it',
        'Say what you would practise next',
      ],
      exampleProof: `Teach a friend one step of ${skill} and explain why it matters.`,
    },
  ];

  return {
    levels,
    starterTask: `Spend ${CUSTOM_FOCUS[level]} on the first basic step of ${skill} and note one thing that felt hard.`,
    firstWeekPlan:
      'Days 1 and 2: learn the basics. Days 3 and 4: repeat one core step and fix one mistake. Day 5: put the steps together for a full run.',
    cheatSheet: [
      `Focus on one step of ${skill} per session.`,
      'Repeat the tricky part slowly before a full run.',
      'Say out loud what you did so it sticks.',
    ],
  };
}

function presetKey(skill: string): keyof typeof TEMPLATE_LADDERS | null {
  const normalized = skill.trim().toLowerCase();
  if (normalized === 'guitar') return 'guitar';
  if (normalized === 'python') return 'python';
  if (normalized === 'upsc') return 'upsc';
  if (normalized === 'cooking') return 'cooking';
  if (normalized === 'fitness') return 'fitness';
  if (normalized === 'tamil') return 'tamil';
  return null;
}

/** Deterministic starter ladder for the six starter skills and any custom skill. */
export function buildTemplateLadder(skill: string, level: DeclaredLevel): Ladder {
  const trimmed = skill.trim().slice(0, 40) || 'your skill';
  const key = presetKey(trimmed);
  const template = key ? TEMPLATE_LADDERS[key] : buildCustomTemplate(trimmed, level);
  return {
    levels: template.levels.map((entry) => ({
      n: entry.n,
      title: entry.title,
      canDo: [entry.canDo[0], entry.canDo[1], entry.canDo[2]],
      exampleProof: entry.exampleProof,
    })),
    starterTask: template.starterTask,
    firstWeekPlan: template.firstWeekPlan,
    cheatSheet: [template.cheatSheet[0], template.cheatSheet[1], template.cheatSheet[2]],
    source: 'template',
  };
}

/** Client-side mirror of the server ladder schema; rejects anything we could not save. */
export function isValidLadder(value: unknown): value is Ladder {
  if (!value || typeof value !== 'object') return false;
  const ladder = value as Partial<Ladder>;
  if (ladder.source !== 'ai' && ladder.source !== 'template') return false;
  if (!Array.isArray(ladder.levels) || ladder.levels.length !== 5) return false;

  for (let i = 0; i < 5; i += 1) {
    const level = ladder.levels[i] as Partial<LadderLevel> | null | undefined;
    if (!level || typeof level !== 'object') return false;
    if (level.n !== i + 1) return false;
    if (typeof level.title !== 'string' || level.title.trim().length < 1 || level.title.length > 160) {
      return false;
    }
    if (!Array.isArray(level.canDo) || level.canDo.length !== 3) return false;
    for (const item of level.canDo) {
      if (typeof item !== 'string' || item.trim().length < 1 || item.length > 300) return false;
    }
    if (
      typeof level.exampleProof !== 'string' ||
      level.exampleProof.trim().length < 1 ||
      level.exampleProof.length > 500
    ) {
      return false;
    }
  }

  if (typeof ladder.starterTask !== 'string' || ladder.starterTask.trim().length < 1 || ladder.starterTask.length > 500) {
    return false;
  }
  if (
    typeof ladder.firstWeekPlan !== 'string' ||
    ladder.firstWeekPlan.trim().length < 1 ||
    ladder.firstWeekPlan.length > 800
  ) {
    return false;
  }
  if (!Array.isArray(ladder.cheatSheet) || ladder.cheatSheet.length !== 3) return false;
  for (const tip of ladder.cheatSheet) {
    if (typeof tip !== 'string' || tip.trim().length < 1 || tip.length > 300) return false;
  }
  return true;
}
