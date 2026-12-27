/**
 * Seed the isolated "Hostel Crew" demo on the live Supabase project.
 *
 *   bun scripts/seed-demo.ts              # dry run: prints the plan, validates content, writes NOTHING
 *   bun scripts/seed-demo.ts --apply      # reset only the demo data, then create it fresh
 *   DEMO_SEED_ALLOW=1 bun scripts/seed-demo.ts   # same as --apply
 *
 * What gets created (Season 1 = Issues 1–5 = 2026-12-25..2026-12-29, worked example §6.5):
 *   Riya  (Guitar)  riya.demo@elo.app   admin   5.0, 6.7, 6.7, 5.0, 8.3  → League 69.5
 *   Aisha (Python)  aisha.demo@elo.app  member  5.0, 6.7, 8.3, 8.3, 8.3  → League 85.3 (Most Improved)
 *   Rohan (UPSC)    rohan.demo@elo.app  member  6.7, 8.3, 8.3, 8.3, 8.3  → League 78.5
 *   Tanvi (Tamil)   tanvi.demo@elo.app  member  5.0, 5.0, 5.0, 6.7, 6.7  → League 75.3 once Vouched
 *
 * Tanvi's proof on the CURRENT Proof Day (vouchDate) is seeded as `needs_witness` with real Prism
 * top tiers so the Crewmate Vouch flow can be demoed live; every other proof is scored using the
 * real scoring helpers. Riya's Day-2 proof carries the practice photo + the public Proof Card.
 *
 * Cleanup is strictly limited to the four demo emails (auth users), leftover "Hostel Crew" crews
 * that contain only demo users, and storage objects under those demo user ids. If a "Hostel Crew"
 * (or a candidate code) belongs to anyone else, the script ABORTS before deleting anything.
 *
 * Never prints Supabase/Sarvam keys. Demo credentials are intentionally printed (public demo login).
 */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  PAGES,
  type AvatarColor,
  type DeclaredLevel,
  type EventType,
  type Ladder,
  type OllieLang,
  type ProofMode,
  type Tier,
} from '../lib/contracts';
import { getEnv, requireSupabaseAdminEnv } from '../lib/env';
import { buildTemplateLadder } from '../lib/ai/ladder';
import { composeIfThen } from '../lib/domain/skills';
import { defaultFocusFor } from '../lib/services/profiles';
import { buildFeedbackLines } from '../lib/services/feedback';
import { PRACTICE_PHOTO_BUCKET, practicePhotoPath, storePracticePhoto } from '../lib/services/photos';
import { resolveOrCreateCatalogue } from '../lib/services/skillCatalogue';
import { applyProofRating } from '../lib/services/skillRatings';
import { proofScore, scoreForMode, showUpTile } from '../lib/scoring/proofScore';
import { deriveGrowthTiles } from '../lib/scoring/growth';
import { vouchResult } from '../lib/scoring/gates';
import { deriveNotebookEntries } from '../lib/scoring/progression';
import { computeSeasonLeague, type LeagueMemberInput, type LeagueProofInput } from '../lib/scoring/league';
import {
  eventForProofDate,
  issueNoFor,
  proofDateFor,
  seasonProofDatesFor,
} from '../lib/scoring/calendar';
import { getCrewOverview } from '../lib/services/crewOverview';
import { getSkillOverview } from '../lib/services/skillOverview';
import { getBootstrap } from '../lib/services/bootstrap';
import { createShareCard } from '../lib/services/shareCards';
import { getPublicShareCard } from '../lib/services/publicCard';
import { buildInvite } from '../lib/services/crews';

/* ------------------------------------------------------------------ */
/* Config                                                               */
/* ------------------------------------------------------------------ */

const PRODUCTION_APP_URL = 'https://elo-lyart-ten.vercel.app';
// .env.local does not define NEXT_PUBLIC_APP_URL; printed links/cards must be production URLs.
if (!process.env.NEXT_PUBLIC_APP_URL || !process.env.NEXT_PUBLIC_APP_URL.trim()) {
  process.env.NEXT_PUBLIC_APP_URL = PRODUCTION_APP_URL;
}

const APPLY = process.argv.includes('--apply') || process.env.DEMO_SEED_ALLOW === '1';

const CREW_NAME = 'Hostel Crew';
/** Valid 6-char codes over [ABCDEFGHJKMNPQRSTUVWXYZ23456789] (no I/L/O/0/1). */
const CODE_CANDIDATES = ['CREW26', 'HOST26', 'STUDY6', 'CAMPUS', 'CREW27', 'HOST27'] as const;
const CODE_PATTERN = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;
const DEMO_PASSWORD = 'EloDemo!2026';
const OLLIE_LANG: OllieLang = 'en-IN';
const MINUTES_TARGET = 30;
const PREFERRED_TIME = '19:30';
const CUE_PLACE = 'my study desk';
const CUE_AFTER = 'after dinner';
const ALL_DAYS: boolean[] = [true, true, true, true, true, true, true];
const SEASON_START = '2026-12-25';
const SEASON_END = '2026-12-29';
const SEASON_DATES = [SEASON_START, '2026-12-26', '2026-12-27', '2026-12-28', SEASON_END];
const DAY5_NOW = new Date('2026-12-29T06:00:00.000Z');
const PHOTO_RELATIVE_PATH = 'design/assets/elo/practice-placeholder.jpg';
const DEMO_SAFETY = { on_task: 0.94, prompt_injection: 0.01, harassment_nsfw: 0.01 } as const;
const RIYA_PHOTO_DAYS = [1, 4] as const; // Riya Day 2 (share card / receipt) and Day 5
const CLEANUP_BUCKETS = ['practice-photos', 'proof-audio', 'tts-audio'] as const;

type Combo = readonly [Tier, Tier, Tier];

const COMBO_BY_SCORE: Record<string, Combo> = {
  '0': [0, 0, 0],
  '1.7': [1, 0, 0],
  '3.3': [1, 1, 0],
  '5': [1, 1, 1],
  '6.7': [2, 1, 1],
  '8.3': [2, 2, 1],
  '10': [2, 2, 2],
};

function comboForScore(score: number): Combo {
  const combo = COMBO_BY_SCORE[String(score)];
  if (!combo) throw new Error(`No tier combination mapped for Proof Score ${score}`);
  return combo;
}

/* ------------------------------------------------------------------ */
/* Demo content (verbatim quotes must be real substrings)               */
/* ------------------------------------------------------------------ */

interface DayContent {
  transcript: string;
  evidenceQuote: string;
  struggleQuote: string;
  shareQuotes: string[];
  /** Check-in note ("what I worked on"). */
  note: string;
  notebookTitle: string;
  followup: string;
  targetGap: string;
  /** ≤20-word Then → Now note; only on Day 5 (before_after). */
  comparisonNote?: string;
}

interface MemberDef {
  key: 'riya' | 'aisha' | 'rohan' | 'tanvi';
  displayName: string;
  email: string;
  avatarColor: AvatarColor;
  role: 'admin' | 'member';
  joinedAt: string;
  skill: string;
  declaredLevel: DeclaredLevel;
  scores: number[];
  minutes: number[];
  days: DayContent[];
}

const MEMBERS: MemberDef[] = [
  {
    key: 'riya',
    displayName: 'Riya',
    email: 'riya.demo@elo.app',
    avatarColor: 'marigold',
    role: 'admin',
    joinedAt: '2026-12-24T09:55:00.000Z',
    skill: 'Guitar',
    declaredLevel: 'some',
    scores: [5.0, 6.7, 6.7, 5.0, 8.3],
    minutes: [30, 30, 30, 15, 15],
    days: [
      {
        transcript:
          'Today I practised holding C and G on my guitar. I can hold the C shape, but switching to G still makes the strings buzz. I will practise the change slowly tomorrow.',
        evidenceQuote: 'I can hold the C shape',
        struggleQuote: 'switching to G still makes the strings buzz',
        shareQuotes: ['I can hold the C shape', 'switching to G still makes the strings buzz'],
        note: 'First proper sit-down with the guitar after dinner.',
        notebookTitle: 'Holding C and G cleanly',
        followup: 'What happens if you slow the C to G change right down?',
        targetGap: 'what to try next',
      },
      {
        transcript:
          'Today I worked on the F chord on my guitar. Clean F chord today. My pinky still drags on the C change. I slowed the change right down and kept my thumb behind the neck to reach.',
        evidenceQuote: 'I slowed the change right down and kept my thumb behind the neck',
        struggleQuote: 'My pinky still drags on the C change',
        shareQuotes: [
          'Clean F chord today. My pinky still drags on the C change.',
          'I slowed the change right down and kept my thumb behind the neck',
          'My pinky still drags on the C change',
        ],
        note: 'Clean C chord, pinky drags on the change',
        notebookTitle: 'Slow the C change with pinky first',
        followup: 'Why does keeping your thumb behind the neck help the change?',
        targetGap: 'the reason it works',
      },
      {
        transcript:
          'Today I tried the C to G change from memory. I found the C shape and then the G shape without looking at my notes. I think I paused because my fingers lift together, so I will count out loud.',
        evidenceQuote: 'I found the C shape and then the G shape without looking at my notes',
        struggleQuote: 'I paused because my fingers lift together',
        shareQuotes: [
          'I found the C shape and then the G shape without looking at my notes',
          'I paused because my fingers lift together',
          'I will count out loud',
        ],
        note: 'Recalled the C to G change without looking at my notes.',
        notebookTitle: 'Playing the C to G change from memory',
        followup: 'What would you check first if the fingers still lift together?',
        targetGap: 'one fix for the lift',
      },
      {
        transcript:
          'For the remix I tried the chord change like a drummer. I tapped my foot on each beat and moved to G on the second tap. It felt steady, but I still slowed down when I reached the C chord.',
        evidenceQuote: 'I tapped my foot on each beat',
        struggleQuote: 'I still slowed down when I reached the C chord',
        shareQuotes: ['I tapped my foot on each beat', 'It felt steady', 'I still slowed down when I reached the C chord'],
        note: 'Tried the chord change while counting like a drummer.',
        notebookTitle: 'Counting the chord change like a drummer',
        followup: 'Where else could you use that beat count while playing?',
        targetGap: 'new situation',
      },
      {
        transcript:
          'Before, I could hold C and G but the change buzzed. Today I played the whole verse and kept my thumb behind the neck through every change. I still rush the last C, so I will count out loud.',
        evidenceQuote: 'I played the whole verse and kept my thumb behind the neck through every change',
        struggleQuote: 'I still rush the last C',
        shareQuotes: [
          'I played the whole verse and kept my thumb behind the neck through every change',
          'I still rush the last C',
          'I will count out loud',
        ],
        note: 'Played the whole verse start to finish.',
        notebookTitle: 'Playing the whole verse in time',
        followup: 'What changed in your fretting hand between day one and today?',
        targetGap: 'the specific change',
        comparisonNote: 'Then I could hold C and G; now I play the whole verse in time.',
      },
    ],
  },
  {
    key: 'aisha',
    displayName: 'Aisha',
    email: 'aisha.demo@elo.app',
    avatarColor: 'leaf',
    role: 'member',
    joinedAt: '2026-12-24T10:00:00.000Z',
    skill: 'Python',
    declaredLevel: 'some',
    scores: [5.0, 6.7, 8.3, 8.3, 8.3],
    minutes: [30, 30, 30, 30, 30],
    days: [
      {
        transcript:
          'Today I opened a CSV file in Python for the first time. I printed each row with a for loop and it worked. I still do not understand why I need to split each line on the comma.',
        evidenceQuote: 'I printed each row with a for loop',
        struggleQuote: 'I still do not understand why I need to split each line on the comma',
        shareQuotes: ['I printed each row with a for loop', 'I still do not understand why I need to split each line on the comma'],
        note: 'Opened my first CSV file and printed each row.',
        notebookTitle: 'Reading a CSV file with a for loop',
        followup: 'Why does each line need to be split before you can use the columns?',
        targetGap: 'the reason for split',
      },
      {
        transcript:
          'Today I counted words in a text file. I opened the file in Python and used split to get a list of words. I think my count is off because blank lines are counted, so I will skip empty lines.',
        evidenceQuote: 'I opened the file in Python and used split to get a list of words',
        struggleQuote: 'my count is off because blank lines are counted',
        shareQuotes: [
          'I opened the file in Python and used split to get a list of words',
          'I think my count is off because blank lines are counted',
          'I will skip empty lines',
        ],
        note: 'Loops still tricky when blank lines show up.',
        notebookTitle: 'Counting words with split in Python',
        followup: 'What is the simplest way to skip an empty line in your loop?',
        targetGap: 'one concrete fix',
      },
      {
        transcript:
          'Today I wrote the word-count loop from memory. I opened the file, skipped blank lines, and updated a dictionary per word. It works because split gives each word and the dictionary keeps a total. I still checked the update twice.',
        evidenceQuote: 'I opened the file, skipped blank lines, and updated a dictionary per word',
        struggleQuote: 'I still checked the update twice',
        shareQuotes: [
          'I opened the file, skipped blank lines, and updated a dictionary per word',
          'It works because split gives each word and the dictionary keeps a total',
          'I still checked the update twice',
        ],
        note: 'Wrote the word-count loop from memory.',
        notebookTitle: 'Word-count loop from memory',
        followup: 'Why is a dictionary a better fit than a list for counting words?',
        targetGap: 'why a dictionary fits',
      },
      {
        transcript:
          'I counted words in chat messages instead of a file. I split each message and updated the dictionary, so repeated words added up. It works because the same word hits the same key. I forgot to strip punctuation.',
        evidenceQuote: 'I split each message and updated the dictionary, so repeated words added up',
        struggleQuote: 'I forgot to strip punctuation',
        shareQuotes: [
          'I split each message and updated the dictionary, so repeated words added up',
          'It works because the same word hits the same key',
          'I forgot to strip punctuation',
        ],
        note: 'Tried the word count on chat messages instead of a file.',
        notebookTitle: 'Counting words in chat messages with a dictionary',
        followup: 'Where else in your day could you reuse that same word count?',
        targetGap: 'another situation',
      },
      {
        transcript:
          'Before, I could only open a file and print rows. Today I loop through every line, skip blanks, and count words in a dictionary. I still forget to strip punctuation, so next time I will clean each word first.',
        evidenceQuote: 'I loop through every line, skip blanks, and count words in a dictionary',
        struggleQuote: 'I still forget to strip punctuation',
        shareQuotes: [
          'I loop through every line, skip blanks, and count words in a dictionary',
          'I still forget to strip punctuation',
          'next time I will clean each word first',
        ],
        note: 'Compared my Day 1 script with today’s clean version.',
        notebookTitle: 'Looping through a file and counting every word',
        followup: 'What else changed in your code between day one and today?',
        targetGap: 'the specific change',
        comparisonNote: 'Then I opened one file by hand; now I loop and count every word.',
      },
    ],
  },
  {
    key: 'rohan',
    displayName: 'Rohan',
    email: 'rohan.demo@elo.app',
    avatarColor: 'indigo',
    role: 'member',
    joinedAt: '2026-12-24T10:05:00.000Z',
    skill: 'UPSC',
    declaredLevel: 'comfortable',
    scores: [6.7, 8.3, 8.3, 8.3, 8.3],
    minutes: [30, 30, 30, 15, 15],
    days: [
      {
        transcript:
          'Today I read about the Indus river system. I drew the map and marked the Jhelum, Chenab, Ravi, Beas and Sutlej. I know the names, but I am not sure why the Indus is called a river of the west.',
        evidenceQuote: 'I drew the map and marked the Jhelum, Chenab, Ravi, Beas and Sutlej',
        struggleQuote: 'I am not sure why the Indus is called a river of the west',
        shareQuotes: ['I drew the map and marked the Jhelum, Chenab, Ravi, Beas and Sutlej', 'I know the names', 'I am not sure why the Indus is called a river of the west'],
        note: 'Read the Indus river system and drew a rough map.',
        notebookTitle: 'Indus river system and its five rivers',
        followup: 'Why is the Indus called a river of the west?',
        targetGap: 'the reason for the name',
      },
      {
        transcript:
          'Today I studied where the Indus tributaries join. The Jhelum and Chenab meet first, then the Ravi and Beas join near the border. I mixed up the order of the last two, so I will redraw that corner from memory.',
        evidenceQuote: 'The Jhelum and Chenab meet first, then the Ravi and Beas join near the border',
        struggleQuote: 'I mixed up the order of the last two',
        shareQuotes: [
          'The Jhelum and Chenab meet first, then the Ravi and Beas join near the border',
          'I mixed up the order of the last two',
          'I will redraw that corner from memory',
        ],
        note: 'Tributaries on the left bank keep slipping.',
        notebookTitle: 'Where the Indus tributaries join',
        followup: 'Which tributary joins last before the Indus reaches the sea?',
        targetGap: 'the order of joining',
      },
      {
        transcript:
          'Today I drew the Indus river map from memory. I marked the Jhelum, Chenab, Ravi and Beas, but I had to check my notes for the Sutlej. It is easier because I picture each river joining from the left bank.',
        evidenceQuote: 'I marked the Jhelum, Chenab, Ravi and Beas',
        struggleQuote: 'I had to check my notes for the Sutlej',
        shareQuotes: [
          'I marked the Jhelum, Chenab, Ravi and Beas',
          'I had to check my notes for the Sutlej',
          'I picture each river joining from the left bank',
        ],
        note: 'Redrew the river map without looking at notes.',
        notebookTitle: 'Drawing the Indus map from memory',
        followup: 'Which river did you check in your notes, and why did it slip?',
        targetGap: 'why one river slipped',
      },
      {
        transcript:
          'I explained the Indus river system to my roommate. I drew the rivers on an envelope and showed how the tributaries join. It helped because he could see the left-bank joins. I still went blank on the Beas location.',
        evidenceQuote: 'I drew the rivers on an envelope and showed how the tributaries join',
        struggleQuote: 'I still went blank on the Beas location',
        shareQuotes: [
          'I drew the rivers on an envelope and showed how the tributaries join',
          'It helped because he could see the left-bank joins',
          'I still went blank on the Beas location',
        ],
        note: 'Explained the rivers to my roommate over chai.',
        notebookTitle: 'Explaining the Indus map to a friend',
        followup: 'What would you check first so the Beas location sticks next time?',
        targetGap: 'one memory fix',
      },
      {
        transcript:
          'Before, I could only name three rivers. Today I drew the full Indus map from memory and marked where each tributary joins from the left bank. I mixed up Beas again, so I will redraw that corner tomorrow.',
        evidenceQuote: 'I drew the full Indus map from memory and marked where each tributary joins from the left bank',
        struggleQuote: 'I mixed up Beas again',
        shareQuotes: [
          'I drew the full Indus map from memory and marked where each tributary joins from the left bank',
          'I mixed up Beas again',
          'I will redraw that corner tomorrow',
        ],
        note: 'Drew the full map again and checked every tributary.',
        notebookTitle: 'Full Indus map from memory',
        followup: 'What is different about how you draw the map now compared with day one?',
        targetGap: 'the specific change',
        comparisonNote: 'Then I named three rivers; now I draw the full Indus map.',
      },
    ],
  },
  {
    key: 'tanvi',
    displayName: 'Tanvi',
    email: 'tanvi.demo@elo.app',
    avatarColor: 'vermilion',
    role: 'member',
    joinedAt: '2026-12-24T10:10:00.000Z',
    skill: 'Tamil',
    declaredLevel: 'some',
    scores: [5.0, 5.0, 5.0, 6.7, 6.7],
    minutes: [30, 30, 30, 30, 30],
    days: [
      {
        transcript:
          'Today I read a short Tamil paragraph aloud. I recognised the words for morning, train and station, and read them slowly. I still stop too long on long words, so I will break them into smaller sounds.',
        evidenceQuote: 'I recognised the words for morning, train and station',
        struggleQuote: 'I still stop too long on long words',
        shareQuotes: [
          'I recognised the words for morning, train and station',
          'I still stop too long on long words',
          'I will break them into smaller sounds',
        ],
        note: 'Read a short Tamil paragraph aloud slowly.',
        notebookTitle: 'Reading a Tamil paragraph aloud',
        followup: 'What is one long Tamil word you want to break into sounds?',
        targetGap: 'a specific word to practise',
      },
      {
        transcript:
          'Today I practised reading a Tamil news headline about local trains. I read the first half clearly, but I slowed down and skipped the long compound word in the middle. I will split that word into two parts next time.',
        evidenceQuote: 'I read the first half clearly',
        struggleQuote: 'skipped the long compound word in the middle',
        shareQuotes: [
          'I read the first half clearly',
          'skipped the long compound word in the middle',
          'I will split that word into two parts next time',
        ],
        note: 'Long words still make me pause.',
        notebookTitle: 'Reading a Tamil headline about local trains',
        followup: 'Which compound word tripped you up, and how can you split it?',
        targetGap: 'the specific word',
      },
      {
        transcript:
          'Today I tried to remember ten Tamil words from yesterday without looking. I got morning and train, and guessed two more from memory. I forgot the rest, so I will review the list before bed and say each word aloud.',
        evidenceQuote: 'I got morning and train, and guessed two more from memory',
        struggleQuote: 'I forgot the rest',
        shareQuotes: ['I got morning and train, and guessed two more from memory', 'guessed two more from memory', 'I forgot the rest'],
        note: 'Read a headline without notes, then said it in my own words.',
        notebookTitle: 'Ten Tamil words from memory',
        followup: 'Which two words did you guess, and what helped you remember them?',
        targetGap: 'memory clue',
      },
      {
        transcript:
          'I read the Tamil headline like a radio news reader. I paused at each comma and kept my voice steady, and I read the long compound word without skipping. I went flat at the end, so I will record once.',
        evidenceQuote: 'I read the long compound word without skipping',
        struggleQuote: 'I went flat at the end',
        shareQuotes: [
          'I read the long compound word without skipping',
          'I paused at each comma and kept my voice steady',
          'I went flat at the end',
        ],
        note: 'Tried the same headline as a radio news reader.',
        notebookTitle: 'Reading a Tamil headline like a news reader',
        followup: 'How did reading it like a news reader change the way it sounded?',
        targetGap: 'the effect of the new approach',
      },
      {
        transcript:
          'Before, I could only read Tamil slowly and skipped long words. Today I read a full headline about morning trains without stopping and explained what it meant. I still read one compound word wrong, so I will practise that word.',
        evidenceQuote: 'I read a full headline about morning trains without stopping and explained what it meant',
        struggleQuote: 'I still read one compound word wrong',
        shareQuotes: [
          'I read a full headline about morning trains without stopping and explained what it meant',
          'I still read one compound word wrong',
          'I will practise that word',
        ],
        note: 'Read a full morning news headline out loud.',
        notebookTitle: 'Reading a full Tamil headline smoothly',
        followup: 'What changed in how you read a full headline compared with day one?',
        targetGap: 'the specific change',
        comparisonNote: 'Then I read slowly and skipped long words; now I finish a full headline.',
      },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Pure plan + validation (runs in dry run too)                         */
/* ------------------------------------------------------------------ */

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function validatePlan(members: MemberDef[], vouchIndex: number): void {
  assert.deepEqual(seasonProofDatesFor(SEASON_START), SEASON_DATES, 'Season 1 dates must match the worked example');
  assert.equal(members.length, 4, 'exactly four demo members');
  for (const m of members) {
    assert.equal(m.days.length, 5, `${m.displayName} needs 5 days`);
    assert.equal(m.scores.length, 5, `${m.displayName} needs 5 scores`);
    assert.equal(m.minutes.length, 5, `${m.displayName} needs 5 minutes`);
    assert.match(m.email, /^[a-z]+\.demo@elo\.app$/);
    for (let d = 0; d < 5; d += 1) {
      const day = m.days[d];
      const event = eventForProofDate(SEASON_DATES[d]);
      const target = m.scores[d];
      const combo = comboForScore(target);
      assert.equal(proofScore(combo[0], combo[1], combo[2]), target, `${m.displayName} D${d + 1} combo must produce ${target}`);
      assert.equal(scoreForMode(combo, 'full'), target);
      assert.equal(issueNoFor(SEASON_DATES[d]), d + 1);

      const words = wordCount(day.transcript);
      assert.ok(words >= 20 && words <= 40, `${m.displayName} D${d + 1} transcript has ${words} words (need 20–40)`);
      assert.ok(day.transcript.includes(day.evidenceQuote), `${m.displayName} D${d + 1} evidence quote must be verbatim`);
      assert.ok(day.transcript.includes(day.struggleQuote), `${m.displayName} D${d + 1} struggle quote must be verbatim`);
      assert.ok(day.shareQuotes.length >= 2 && day.shareQuotes.length <= 3, `${m.displayName} D${d + 1} needs 2–3 share quotes`);
      assert.equal(new Set(day.shareQuotes).size, day.shareQuotes.length, `${m.displayName} D${d + 1} share quotes must be unique`);
      for (const quote of day.shareQuotes) {
        assert.ok(quote.trim().length > 0 && day.transcript.includes(quote), `${m.displayName} D${d + 1} share quote must be verbatim: ${quote}`);
      }
      assert.ok(day.evidenceQuote.length <= 105 && day.struggleQuote.length <= 105, 'quotes stay short');
      assert.ok(day.notebookTitle.length >= 1 && day.notebookTitle.length <= 60, `${m.displayName} D${d + 1} notebook title ≤ 60 chars`);
      assert.ok(day.followup.trim().length > 0 && day.targetGap.trim().length > 0);
      if (event === 'before_after') {
        assert.ok(day.comparisonNote && day.comparisonNote.trim().length > 0, `${m.displayName} D5 needs a comparison note`);
        assert.ok(wordCount(day.comparisonNote) <= 20, `${m.displayName} D5 comparison note must be ≤ 20 words`);
      } else {
        assert.equal(day.comparisonNote, undefined, `${m.displayName} D${d + 1} must not have a comparison note`);
      }
      assert.ok(m.minutes[d] >= 2 && m.minutes[d] <= 240);
    }
    assert.equal(m.days[4].shareQuotes.length >= 2, true);
  }
  assert.ok(vouchIndex >= 0 && vouchIndex < 5, 'vouch index must be within Season 1');

  // Riya's public card quote must be the nice verbatim line from her Day-2 transcript.
  const riyaDay2Quote = members.find((m) => m.key === 'riya')!.days[1].shareQuotes[0];
  assert.equal(riyaDay2Quote, 'Clean F chord today. My pinky still drags on the C change.');
  assert.ok(members.find((m) => m.key === 'riya')!.days[1].transcript.includes(riyaDay2Quote));
}

function tierDistribution(top: Tier) {
  const pTop = 0.9;
  const other = (1 - pTop) / 2;
  const probs: Record<string, number> = { '0': other, '1': other, '2': other };
  probs[String(top)] = pTop;
  return { top, pTop, probs };
}

function tiersForCombo(combo: Combo) {
  return {
    evidence: tierDistribution(combo[0]),
    explain: tierDistribution(combo[1]),
    struggle: tierDistribution(combo[2]),
  };
}

/** Pure full-season worked-example check (Tanvi's needs_witness proof treated as scored via vouchResult). */
function expectedFullSeasonLeague(members: MemberDef[], vouchIndex: number) {
  const leagueMembers: LeagueMemberInput[] = members.map((m) => {
    const proofs: LeagueProofInput[] = SEASON_DATES.map((date, d) => {
      const target = m.scores[d];
      let checks = comboForScore(target);
      let score = target;
      if (m.key === 'tanvi' && d === vouchIndex) {
        const vouched = vouchResult({ rescue: false, tiers: tiersForCombo(checks) });
        assert.ok(vouched, 'vouchResult must resolve seeded Prism tiers');
        checks = vouched.values;
        score = vouched.score;
      }
      return {
        id: `${m.key}-d${d + 1}`,
        proofDate: date,
        sequence: Date.parse(`${date}T13:30:00.000Z`),
        status: 'scored' as const,
        mode: 'full' as const,
        score,
        checks,
        minutes: m.minutes[d],
      };
    });
    return { id: m.key, plan: { daysOfWeek: ALL_DAYS, minutesTarget: MINUTES_TARGET }, proofs };
  });
  return computeSeasonLeague({ asOf: SEASON_END, includeAsOfDay: true, members: leagueMembers });
}

const EXPECTED_LEAGUE: Record<string, number> = { Aisha: 85.3, Rohan: 78.5, Tanvi: 75.3, Riya: 69.5 };

function assertWorkedExample(result: ReturnType<typeof computeSeasonLeague>, label: string): void {
  const byName = new Map(result.members.map((m) => [m.memberId, m]));
  assert.equal(result.members.length, 4, `${label}: four members`);
  for (const m of MEMBERS) {
    const row = byName.get(m.key);
    assert.ok(row, `${label}: missing row for ${m.displayName}`);
    assert.equal(row!.eligible, true, `${label}: ${m.displayName} must be League-eligible`);
    assert.equal(row!.leagueScore, EXPECTED_LEAGUE[m.displayName], `${label}: ${m.displayName} League Score must be ${EXPECTED_LEAGUE[m.displayName]}`);
    assert.equal(row!.rank, { Aisha: 1, Rohan: 2, Tanvi: 3, Riya: 4 }[m.displayName], `${label}: ${m.displayName} rank`);
  }
  assert.deepEqual(result.mostImprovedUserIds, ['aisha'], `${label}: Most Improved is Aisha`);
}

function resolveVouchDate(now: Date): { vouchDate: string; vouchIndex: number; note: string | null } {
  const current = proofDateFor(now);
  if (SEASON_DATES.includes(current)) {
    return { vouchDate: current, vouchIndex: SEASON_DATES.indexOf(current), note: null };
  }
  return {
    vouchDate: SEASON_END,
    vouchIndex: SEASON_DATES.indexOf(SEASON_END),
    note: `Today's Proof Day ${current} is outside Season 1 (${SEASON_START}..${SEASON_END}); clamped the Vouch demo proof to ${SEASON_END}.`,
  };
}

/* ------------------------------------------------------------------ */
/* Small DB helpers                                                     */
/* ------------------------------------------------------------------ */

interface AuthUserLite {
  id: string;
  email: string;
}

async function listAllAuthUsers(admin: SupabaseClient): Promise<AuthUserLite[]> {
  const out: AuthUserLite[] = [];
  const perPage = 1000;
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    const users = data.users ?? [];
    for (const user of users) out.push({ id: user.id, email: (user.email ?? '').trim().toLowerCase() });
    if (users.length < perPage) break;
  }
  return out;
}

type DbError = { code?: string; message?: string } | null;

async function must<T = unknown>(label: string, query: PromiseLike<{ data: T | null; error: DbError }>): Promise<T | null> {
  const { data, error } = await query;
  if (error) throw new Error(`${label} failed: ${error.code ?? 'db_error'} ${error.message ?? ''}`.trim());
  return data ?? null;
}

async function listObjectsRecursive(admin: SupabaseClient, bucket: string, prefix: string): Promise<string[]> {
  const files: string[] = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 3) return;
    const { data, error } = await admin.storage.from(bucket).list(dir, { limit: 1000 });
    if (error || !data) return;
    for (const entry of data) {
      const full = `${dir}/${entry.name}`;
      if (!entry.id) await walk(full, depth + 1);
      else files.push(full);
    }
  };
  await walk(prefix, 0);
  return files;
}

async function removeUserStorage(admin: SupabaseClient, bucket: string, userId: string): Promise<number> {
  const files = await listObjectsRecursive(admin, bucket, userId);
  if (files.length === 0) return 0;
  const { data, error } = await admin.storage.from(bucket).remove(files);
  if (error) {
    console.warn(`  ! could not remove ${files.length} object(s) from ${bucket} for ${userId}: ${error.message}`);
    return 0;
  }
  return data?.length ?? files.length;
}

/* ------------------------------------------------------------------ */
/* Cleanup (strictly demo-scoped)                                       */
/* ------------------------------------------------------------------ */

interface CleanupResult {
  chosenCode: string;
  removedUsers: number;
  removedCrews: number;
  removedObjects: number;
  otherUsersBefore: string[];
  otherCrewsBefore: Array<{ id: string; name: string; code: string; created_by: string | null }>;
}

async function cleanupDemoData(admin: SupabaseClient, members: MemberDef[]): Promise<CleanupResult> {
  const demoEmails = new Set(members.map((m) => m.email));
  const usersBefore = await listAllAuthUsers(admin);
  const demoUsers = usersBefore.filter((u) => demoEmails.has(u.email));
  const demoIds = new Set(demoUsers.map((u) => u.id));
  const otherUsersBefore = usersBefore.filter((u) => !demoIds.has(u.id)).map((u) => u.id).sort();

  // Candidate leftover crews: any crew named "Hostel Crew" or using one of our deterministic codes.
  const byName = (await must<Array<{ id: string; name: string; code: string; created_by: string | null }>>(
    'crews by name',
    admin.from('crews').select('id, name, code, created_by').eq('name', CREW_NAME),
  )) ?? [];
  const byCode = (await must<Array<{ id: string; name: string; code: string; created_by: string | null }>>(
    'crews by code',
    admin.from('crews').select('id, name, code, created_by').in('code', [...CODE_CANDIDATES]),
  )) ?? [];
  const candidateMap = new Map<string, { id: string; name: string; code: string; created_by: string | null }>();
  for (const crew of [...byName, ...byCode]) candidateMap.set(crew.id, crew);
  const candidates = [...candidateMap.values()];

  // Safety: never delete a Crew that has a member outside the four demo emails.
  const deletableCrewIds: string[] = [];
  for (const crew of candidates) {
    const membersRows = (await must<Array<{ user_id: string }>>(
      'crew members',
      admin.from('crew_members').select('user_id').eq('crew_id', crew.id),
    )) ?? [];
    const foreign = membersRows.filter((row) => !demoIds.has(row.user_id));
    if (foreign.length > 0) {
      throw new Error(
        `Refusing to reset: Crew "${crew.name}" (code ${crew.code}, id ${crew.id}) has ${foreign.length} member(s) that are not demo users. ` +
          'Remove them manually or pick another demo Crew; nothing was deleted.',
      );
    }
    deletableCrewIds.push(crew.id);
  }
  const deletableSet = new Set(deletableCrewIds);

  // Pick a deterministic unused code (a code held by another non-deletable Crew is skipped).
  const usedByOther = new Set(candidates.filter((c) => !deletableSet.has(c.id)).map((c) => c.code));
  const chosenCode = CODE_CANDIDATES.find((code) => !usedByOther.has(code));
  if (!chosenCode) {
    throw new Error(`All deterministic demo codes (${CODE_CANDIDATES.join(', ')}) are held by other Crews; nothing was deleted.`);
  }
  assert.match(chosenCode, CODE_PATTERN);

  const allCrewsBefore = (await must<Array<{ id: string; name: string; code: string; created_by: string | null }>>(
    'all crews',
    admin.from('crews').select('id, name, code, created_by'),
  )) ?? [];
  const otherCrewsBefore = allCrewsBefore
    .filter((c) => !deletableSet.has(c.id))
    .map((c) => ({ id: c.id, name: c.name, code: c.code, created_by: c.created_by ?? null }));

  // 1) Storage objects under demo user ids only (practice photos + any stray audio).
  let removedObjects = 0;
  for (const user of demoUsers) {
    for (const bucket of CLEANUP_BUCKETS) {
      removedObjects += await removeUserStorage(admin, bucket, user.id);
    }
  }

  // 2) Leftover demo Crews (cascades crew_members).
  let removedCrews = 0;
  if (deletableCrewIds.length > 0) {
    await must('delete leftover demo crews', admin.from('crews').delete().in('id', deletableCrewIds));
    removedCrews = deletableCrewIds.length;
  }

  // 3) Demo auth users (cascades profiles, skills, plans, checkins, proofs, notebook, cards, memberships).
  for (const user of demoUsers) {
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw new Error(`Could not delete demo user ${user.email}: ${error.message}`);
  }
  if (demoUsers.length > 0) {
    const after = await listAllAuthUsers(admin);
    const leftover = after.filter((u) => demoEmails.has(u.email));
    if (leftover.length > 0) {
      throw new Error(`Demo users still present after delete: ${leftover.map((u) => u.email).join(', ')}`);
    }
  }

  return { chosenCode, removedUsers: demoUsers.length, removedCrews, removedObjects, otherUsersBefore, otherCrewsBefore };
}

/* ------------------------------------------------------------------ */
/* DB-side full-season League (needs_witness treated as Vouched)        */
/* ------------------------------------------------------------------ */

interface FullSeasonRow {
  userId: string;
  displayName: string;
  eligible: boolean;
  status: string;
  rank: number | null;
  leagueScore: number | null;
  growthIndex: number | null;
  quality: number | null;
  consistency: number | null;
  anchor: number | null;
  proofsCounted: number;
  mostImproved: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function tierValue(value: unknown): Tier {
  return value === 0 || value === 1 || value === 2 ? value : 0;
}

async function fullSeasonLeagueFromDb(admin: SupabaseClient, crewId: string, members: MemberDef[]): Promise<FullSeasonRow[]> {
  const userIdByKey = new Map<string, string>();
  const keyByUserId = new Map<string, string>();
  const nameByUserId = new Map<string, string>();
  const userIds: string[] = [];
  // Resolve demo users by email via auth (authoritative) and profiles by id.
  const authUsers = await listAllAuthUsers(admin);
  const byEmail = new Map(authUsers.map((u) => [u.email, u.id]));
  for (const m of members) {
    const id = byEmail.get(m.email);
    if (!id) throw new Error(`Demo user ${m.email} is missing`);
    userIdByKey.set(m.key, id);
    keyByUserId.set(id, m.key);
    nameByUserId.set(m.displayName, id);
    userIds.push(id);
  }
  const displayByUserId = new Map<string, string>();
  const profiles = (await must<Array<{ id: string; display_name: string }>>(
    'profiles read',
    admin.from('profiles').select('id, display_name').in('id', userIds),
  )) ?? [];
  for (const p of profiles) displayByUserId.set(p.id, p.display_name);

  const skills = (await must<Array<{ id: string; user_id: string }>>(
    'skills read',
    admin.from('skills').select('id, user_id').in('user_id', userIds).eq('active', true),
  )) ?? [];
  const skillUser = new Map(skills.map((s) => [s.id, s.user_id]));
  const plans = skills.length
    ? (await must<Array<{ skill_id: string; days_of_week: boolean[]; minutes_target: number }>>(
        'plans read',
        admin.from('habit_plans').select('skill_id, days_of_week, minutes_target').in('skill_id', skills.map((s) => s.id)),
      )) ?? []
    : [];

  const plansByUser = new Map<string, { daysOfWeek: boolean[]; minutesTarget: number }>();
  for (const userId of userIds) plansByUser.set(userId, { daysOfWeek: Array.from({ length: 7 }, () => false), minutesTarget: 0 });
  for (const plan of plans) {
    const userId = skillUser.get(plan.skill_id);
    if (!userId) continue;
    const agg = plansByUser.get(userId)!;
    for (let i = 0; i < 7; i += 1) agg.daysOfWeek[i] = agg.daysOfWeek[i] || Boolean(plan.days_of_week?.[i]);
    agg.minutesTarget = Math.max(agg.minutesTarget, Number(plan.minutes_target) || 0);
  }

  const proofRows = (await must<
    Array<{
      id: string;
      checkin_id: string;
      user_id: string;
      proof_date: string;
      is_bonus: boolean | null;
      is_rescue: boolean | null;
      status: string;
      performance_score: number | string | null;
      checks_json: unknown;
      prism_json: unknown;
      created_at: string;
    }>
  >(
    'proofs read',
    admin
      .from('proofs')
      .select('id, checkin_id, user_id, proof_date, is_bonus, is_rescue, status, performance_score, checks_json, prism_json, created_at')
      .eq('crew_id', crewId)
      .in('user_id', userIds)
      .gte('proof_date', SEASON_START)
      .lte('proof_date', SEASON_END),
  )) ?? [];
  const checkinIds = [...new Set(proofRows.map((p) => p.checkin_id))];
  const checkins = checkinIds.length
    ? (await must<Array<{ id: string; mode: string; is_bonus: boolean; logged_minutes: number }>>(
        'checkins read',
        admin.from('checkins').select('id, mode, is_bonus, logged_minutes').in('id', checkinIds),
      )) ?? []
    : [];
  const checkinById = new Map(checkins.map((c) => [c.id, c]));

  const proofsByUser = new Map<string, LeagueProofInput[]>();
  for (const userId of userIds) proofsByUser.set(userId, []);
  for (const row of proofRows) {
    const checkin = checkinById.get(row.checkin_id) ?? null;
    const mode: ProofMode = row.is_bonus || checkin?.is_bonus ? 'bonus' : row.is_rescue || checkin?.mode === 'rescue' ? 'rescue' : 'full';
    let status = row.status;
    let score = Number(row.performance_score) || 0;
    let checks: [Tier, Tier, Tier] = [0, 0, 0];
    if (status === 'scored') {
      const rec = asRecord(row.checks_json);
      checks = [
        tierValue(asRecord(rec?.evidence)?.value),
        tierValue(asRecord(rec?.explain)?.value),
        tierValue(asRecord(rec?.struggle)?.value),
      ];
    } else if (status === 'needs_witness') {
      // Simulate one-tap Vouch: stored Prism top tiers for every check.
      const tiers = asRecord(asRecord(row.prism_json)?.tiers);
      const resolved = tiers
        ? vouchResult({
            rescue: mode === 'rescue',
            tiers: tiers as unknown as Parameters<typeof vouchResult>[0]['tiers'],
          })
        : null;
      if (!resolved) continue; // cannot be vouched → stays excluded
      status = 'scored';
      score = resolved.score;
      checks = resolved.values;
    } else {
      continue; // not a scored/needs_witness proof
    }
    proofsByUser.get(row.user_id)!.push({
      id: row.id,
      proofDate: row.proof_date,
      sequence: Date.parse(row.created_at) || 0,
      status: status as LeagueProofInput['status'],
      mode,
      score,
      checks,
      minutes: Number(checkin?.logged_minutes ?? 0),
    });
  }

  const leagueMembers: LeagueMemberInput[] = userIds.map((userId) => ({
    id: userId,
    plan: plansByUser.get(userId)!,
    proofs: proofsByUser.get(userId)!,
  }));
  const result = computeSeasonLeague({ asOf: SEASON_END, includeAsOfDay: true, members: leagueMembers });
  return result.members.map((m) => ({
    userId: m.memberId,
    displayName: displayByUserId.get(m.memberId) ?? 'Crewmate',
    eligible: m.eligible,
    status: m.status,
    rank: m.rank,
    leagueScore: m.eligible ? m.leagueScore : null,
    growthIndex: m.eligible ? m.growthIndex : null,
    quality: m.eligible ? m.quality : null,
    consistency: m.eligible ? m.consistency : null,
    anchor: m.eligible ? m.anchor : null,
    proofsCounted: m.proofCount,
    mostImproved: m.mostImproved,
  }));
}

function assertWorkedExampleDb(rows: FullSeasonRow[], label: string): void {
  assert.equal(rows.length, 4, `${label}: four League rows`);
  const byName = new Map(rows.map((r) => [r.displayName, r]));
  for (const m of MEMBERS) {
    const row = byName.get(m.displayName);
    assert.ok(row, `${label}: missing row for ${m.displayName}`);
    assert.equal(row!.eligible, true, `${label}: ${m.displayName} eligible`);
    assert.equal(row!.leagueScore, EXPECTED_LEAGUE[m.displayName], `${label}: ${m.displayName} League Score`);
    assert.equal(row!.rank, { Aisha: 1, Rohan: 2, Tanvi: 3, Riya: 4 }[m.displayName], `${label}: ${m.displayName} rank`);
  }
  assert.deepEqual(rows.filter((r) => r.mostImproved).map((r) => r.displayName), ['Aisha'], `${label}: Most Improved`);
}

/* ------------------------------------------------------------------ */
/* Dry run                                                              */
/* ------------------------------------------------------------------ */

function printDryRun(vouch: { vouchDate: string; vouchIndex: number; note: string | null }): void {
  console.log('Elo · Hostel Crew demo seed — DRY RUN (no database or storage writes)\n');
  console.log(`Crew: "${CREW_NAME}"  ·  code candidates: ${CODE_CANDIDATES.join(', ')} (first free one at --apply)`);
  console.log(`Season 1: ${SEASON_DATES.join(', ')}  ·  plan: all 7 days, ${MINUTES_TARGET} min, ${PREFERRED_TIME} IST`);
  console.log(`Demo login password (all four): ${DEMO_PASSWORD}`);
  console.log('');
  console.log('Members:');
  for (const m of MEMBERS) {
    const ladder = buildTemplateLadder({ skill: m.skill, declaredLevel: m.declaredLevel, minutes: MINUTES_TARGET, language: OLLIE_LANG });
    const focus = defaultFocusFor(ladder, m.declaredLevel);
    console.log(
      `  ${m.displayName.padEnd(5)} ${m.role.padEnd(6)} ${m.email.padEnd(20)} ${m.skill.padEnd(7)} level=${m.declaredLevel.padEnd(11)} ` +
        `scores=[${m.scores.join(', ')}] minutes=[${m.minutes.join(', ')}]`,
    );
    console.log(`        ladder=${ladder.source} (${ladder.levels.length} levels) · focus="${focus}"`);
    console.log(`        if-then="${composeIfThen(CUE_PLACE, CUE_AFTER, MINUTES_TARGET, m.skill)}"`);
  }
  console.log('');
  const tanvi = MEMBERS.find((m) => m.key === 'tanvi')!;
  console.log(
    `Needs a Crewmate (Vouch demo): Tanvi · ${vouch.vouchDate} (${eventForProofDate(vouch.vouchDate)}) · target ${tanvi.scores[vouch.vouchIndex]} ` +
      `· Prism top tiers [${comboForScore(tanvi.scores[vouch.vouchIndex]).join(', ')}]`,
  );
  if (vouch.note) console.log(`  Note: ${vouch.note}`);
  console.log('  No Notebook entry, no scored fields, no witness rows until a Crewmate Vouches.');
  console.log('');
  console.log(`Share card target: Riya Day 2 (2026-12-26, tricky_bit, 6.7) · quote "${MEMBERS[0].days[1].shareQuotes[0]}" · photo ${PHOTO_RELATIVE_PATH}`);
  console.log(`  Photo attached to Riya check-ins on Day ${RIYA_PHOTO_DAYS.map((d) => d + 1).join(' and Day ')}.`);
  console.log('');

  const expected = expectedFullSeasonLeague(MEMBERS, vouch.vouchIndex);
  assertWorkedExample(expected, 'dry-run worked example');
  console.log('Full-season worked example (pure computeSeasonLeague, Tanvi as Vouched, asOf 2026-12-29, includeAsOfDay=true):');
  for (const m of MEMBERS) {
    const row = expected.members.find((r) => r.memberId === m.key)!;
    console.log(
      `  ${m.displayName.padEnd(5)} rank ${row.rank} · League ${row.leagueScore?.toFixed(1)} · growth ${row.growthIndex.toFixed(4)} · ` +
        `quality ${row.quality.toFixed(4)} · consistency ${row.consistency.toFixed(4)}${row.mostImproved ? ' · Most Improved' : ''}`,
    );
  }
  console.log('');
  console.log('Transcripts and quotes validated locally (verbatim substrings, 20–40 words, valid scores).');
  console.log('Dry run only. Re-run with `--apply` (or DEMO_SEED_ALLOW=1) to reset the demo data and seed.');
}

/* ------------------------------------------------------------------ */
/* Apply                                                                */
/* ------------------------------------------------------------------ */

function loadPhotoBytes(): Uint8Array {
  const photoPath = path.join(process.cwd(), PHOTO_RELATIVE_PATH);
  if (!existsSync(photoPath)) throw new Error(`Practice photo not found: ${photoPath}`);
  const bytes = readFileSync(photoPath);
  if (bytes.length < 3 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error(`${PHOTO_RELATIVE_PATH} is not a JPEG`);
  return new Uint8Array(bytes);
}

interface RuntimeMember {
  def: MemberDef;
  userId: string;
  skillId: string;
  planId: string;
  ladder: Ladder;
  focusMilestone: string;
  checkinIds: string[];
  proofIds: string[];
}

async function applySeed(admin: SupabaseClient, vouch: { vouchDate: string; vouchIndex: number; note: string | null }): Promise<void> {
  const now = new Date();
  const nowIso = now.toISOString();
  const checkedAt = `${vouch.vouchDate}T13:30:00.000Z`;
  const photoBytes = loadPhotoBytes();
  const appUrl = getEnv().appUrl;

  console.log(`Elo · Hostel Crew demo seed — APPLY (${nowIso})\n`);

  /* ---------- 1. Reset only demo data ---------- */
  console.log('1) Resetting demo data (four demo emails + leftover Hostel Crew only)…');
  const cleanup = await cleanupDemoData(admin, MEMBERS);
  console.log(
    `   removed users=${cleanup.removedUsers}, crews=${cleanup.removedCrews}, storage objects=${cleanup.removedObjects} · ` +
      `crew code=${cleanup.chosenCode} · other users=${cleanup.otherUsersBefore.length}, other crews=${cleanup.otherCrewsBefore.length} (untouched)`,
  );

  /* ---------- 2. Auth users + profiles ---------- */
  console.log('2) Creating demo auth users + profiles…');
  const userIds: Record<string, string> = {};
  for (const m of MEMBERS) {
    const { data, error } = await admin.auth.admin.createUser({
      email: m.email,
      password: DEMO_PASSWORD,
      email_confirm: true,
      user_metadata: { display_name: m.displayName, avatar_color: m.avatarColor, consent_at: nowIso },
    });
    if (error || !data.user) throw new Error(`createUser failed for ${m.email}: ${error?.message ?? 'missing user'}`);
    userIds[m.key] = data.user.id;
    await must(
      'profile upsert',
      admin.from('profiles').upsert(
        {
          id: data.user.id,
          display_name: m.displayName,
          avatar_color: m.avatarColor,
          ollie_lang: OLLIE_LANG,
          consent_at: nowIso,
          onboarded_at: nowIso,
          season_anchor_date: SEASON_START,
        },
        { onConflict: 'id' },
      ),
    );
  }
  const riyaId = userIds.riya;
  const tanviId = userIds.tanvi;

  /* ---------- 3. Crew + members ---------- */
  console.log(`3) Creating Crew "${CREW_NAME}" (code ${cleanup.chosenCode}) with 4 active members (Riya admin)…`);
  const crewId = randomUUID();
  await must(
    'crew insert',
    admin.from('crews').insert({ id: crewId, name: CREW_NAME, code: cleanup.chosenCode, created_by: riyaId, created_at: nowIso }),
  );
  await must(
    'crew members insert',
    admin.from('crew_members').insert(
      MEMBERS.map((m) => ({ crew_id: crewId, user_id: userIds[m.key], role: m.role, active: true, joined_at: m.joinedAt })),
    ),
  );

  /* ---------- 4. Skills + habit plans + active_skill_id ---------- */
  console.log('4) Creating 4 skills (template ladders) + 4 habit plans (7 days, 30 min, 19:30)…');
  const runtimes: RuntimeMember[] = [];
  for (const m of MEMBERS) {
    const ladder = buildTemplateLadder({ skill: m.skill, declaredLevel: m.declaredLevel, minutes: MINUTES_TARGET, language: OLLIE_LANG });
    const focusMilestone = defaultFocusFor(ladder, m.declaredLevel);
    const skillId = randomUUID();
    const planId = randomUUID();
    const catalogue = await resolveOrCreateCatalogue(admin, m.skill, userIds[m.key]);
    await must(
      'skill insert',
      admin.from('skills').insert({
        id: skillId,
        user_id: userIds[m.key],
        name: m.skill,
        declared_level: m.declaredLevel,
        ladder_json: ladder,
        focus_milestone: focusMilestone,
        active: true,
        catalogue_id: catalogue.id,
        created_at: nowIso,
      }),
    );
    await must(
      'habit plan insert',
      admin.from('habit_plans').insert({
        id: planId,
        skill_id: skillId,
        user_id: userIds[m.key],
        days_of_week: ALL_DAYS,
        minutes_target: MINUTES_TARGET,
        preferred_time: PREFERRED_TIME,
        if_then_text: composeIfThen(CUE_PLACE, CUE_AFTER, MINUTES_TARGET, m.skill),
        cue_after: CUE_AFTER,
        cue_place: CUE_PLACE,
      }),
    );
    await must(
      'profile active skill',
      admin.from('profiles').update({ active_skill_id: skillId, onboarded_at: nowIso, ollie_lang: OLLIE_LANG }).eq('id', userIds[m.key]),
    );
    runtimes.push({
      def: m,
      userId: userIds[m.key],
      skillId,
      planId,
      ladder,
      focusMilestone,
      checkinIds: SEASON_DATES.map(() => randomUUID()),
      proofIds: SEASON_DATES.map(() => randomUUID()),
    });
  }

  /* ---------- 5. Build rows (check-ins, proofs, notebook) ---------- */
  const checkinRows: Array<Record<string, unknown>> = [];
  const proofRows: Array<Record<string, unknown>> = [];
  const notebookRows: Array<Record<string, unknown>> = [];
  const photoTargets: Array<{ runtime: RuntimeMember; dayIndex: number; checkinId: string; path: string }> = [];

  for (const runtime of runtimes) {
    const m = runtime.def;
    const isTanvi = m.key === 'tanvi';
    const scoredDays = SEASON_DATES.map((_, d) => d).filter((d) => !(isTanvi && d === vouch.vouchIndex));
    const firstScoredIndex = scoredDays[0];
    const createdFor = (d: number) => `${SEASON_DATES[d]}T13:30:00.000Z`;

    const growthInputs = scoredDays.map((d) => ({
      id: runtime.proofIds[d],
      proofDate: SEASON_DATES[d],
      sequence: Date.parse(createdFor(d)),
      status: 'scored' as const,
      mode: 'full' as const,
      score: m.scores[d],
    }));
    const growthTiles = deriveGrowthTiles(growthInputs);
    assert.equal(growthTiles.length, scoredDays.length, `${m.displayName}: one growth tile per scored proof`);
    const growthById = new Map(growthTiles.map((g) => [g.proofId, g.growthTile]));

    const sourceByDay = new Map<number, string[]>();
    for (let d = 0; d < SEASON_DATES.length; d += 1) {
      const date = SEASON_DATES[d];
      const event: EventType = eventForProofDate(date);
      const day = m.days[d];
      const combo = comboForScore(m.scores[d]);
      const needWitness = isTanvi && d === vouch.vouchIndex;
      const scored = !needWitness;
      const isBaseline = scored && d === firstScoredIndex;

      const sourceIndices =
        event === 'from_memory' ? scoredDays.filter((j) => j < d) : event === 'before_after' ? [0] : [];
      const sourceProofIds = sourceIndices.map((j) => runtime.proofIds[j]);
      sourceByDay.set(d, sourceProofIds);

      checkinRows.push({
        id: runtime.checkinIds[d],
        user_id: runtime.userId,
        skill_id: runtime.skillId,
        proof_date: date,
        mode: 'full',
        is_bonus: false,
        logged_minutes: m.minutes[d],
        log_note: day.note,
        re_record_used: false,
        photo_path: null,
        created_at: `${date}T13:00:00.000Z`,
      });

      const comparisonNote = event === 'before_after' ? day.comparisonNote ?? null : null;
      const feedback = scored
        ? buildFeedbackLines({
            event,
            mode: 'full',
            values: combo,
            displayName: m.displayName,
            skillName: m.skill,
            focusMilestone: runtime.focusMilestone,
            quotes: { evidence: day.evidenceQuote, struggle: day.struggleQuote },
            comparisonNote,
          })
        : null;
      const checks = scored
        ? {
            evidence: { value: combo[0], uncertain: false, quote: day.evidenceQuote },
            explain: { value: combo[1], uncertain: false, quote: null },
            struggle: { value: combo[2], uncertain: false, quote: day.struggleQuote },
          }
        : null;
      const grid = scored
        ? {
            showUp: showUpTile('full', m.minutes[d], MINUTES_TARGET),
            evidence: combo[0],
            explain: combo[1],
            struggle: combo[2],
            growth: growthById.get(runtime.proofIds[d]) ?? 1,
          }
        : null;
      const prismJson = scored
        ? { safety: DEMO_SAFETY, tiers: null, generation: 'prism', prompt_version: 'demo-seed' }
        : { safety: DEMO_SAFETY, tiers: tiersForCombo(combo), generation: 'prism', prompt_version: 'demo-seed' };

      proofRows.push({
        id: runtime.proofIds[d],
        checkin_id: runtime.checkinIds[d],
        user_id: runtime.userId,
        crew_id: crewId,
        issue_no: issueNoFor(date),
        proof_date: date,
        event_type: event,
        is_baseline: isBaseline,
        is_bonus: false,
        is_rescue: false,
        attempt_no: 1,
        re_record_used: false,
        status: scored ? 'scored' : 'needs_witness',
        error_code: null,
        audio_path: null,
        audio_seconds: null,
        audio_sha256: null,
        transcript: day.transcript,
        transcript_lang: OLLIE_LANG,
        recall_questions_json: null,
        source_proof_ids: sourceProofIds,
        question_text: null,
        question_native: null,
        question_audio_path: null,
        answer_transcript: null,
        answer_audio_path: null,
        phase_a_json: {
          prompt_version: 'demo-seed',
          followup: { text_en: day.followup, text_native: day.followup, target_gap: day.targetGap },
          comparison_note: comparisonNote,
          notebook_title: day.notebookTitle,
        },
        quotes_json: { evidence: day.evidenceQuote, struggle: day.struggleQuote },
        prism_json: prismJson,
        performance_score: scored ? scoreForMode(combo, 'full') : null,
        checks_json: checks,
        grid_json: grid,
        uncertain_json: scored ? { evidence: false, explain: false, struggle: false } : null,
        feedback_json: feedback,
        share_quotes_json: day.shareQuotes,
        vouched_by: null,
        flag_count: 0,
        model_ids: ['demo-seed'],
        request_ids: [],
        created_at: createdFor(d),
        scored_at: scored ? createdFor(d) : null,
      });

      if (m.key === 'riya' && (RIYA_PHOTO_DAYS as readonly number[]).includes(d)) {
        photoTargets.push({
          runtime,
          dayIndex: d,
          checkinId: runtime.checkinIds[d],
          path: practicePhotoPath(runtime.userId, date, runtime.checkinIds[d], 'jpg'),
        });
      }
    }

    // Ollie's Notebook: one entry per scored proof; statuses follow the real progression rule.
    const entryInputs = scoredDays.map((d) => ({
      proofId: runtime.proofIds[d],
      proofDate: SEASON_DATES[d],
      sequence: Date.parse(createdFor(d)),
      event: eventForProofDate(SEASON_DATES[d]),
      title: m.days[d].notebookTitle,
    }));
    const transitionProofs = scoredDays.map((d) => ({
      id: runtime.proofIds[d],
      proofDate: SEASON_DATES[d],
      sequence: Date.parse(createdFor(d)),
      event: eventForProofDate(SEASON_DATES[d]),
      explain: comboForScore(m.scores[d])[1],
      sourceProofIds: sourceByDay.get(d) ?? [],
    }));
    const entries = deriveNotebookEntries(entryInputs, transitionProofs);
    assert.equal(entries.length, scoredDays.length, `${m.displayName}: notebook entry per scored proof`);
    for (const entry of entries) {
      assert.ok(entry.title.length >= 1 && entry.title.length <= 60, `${m.displayName}: notebook title ≤ 60 chars`);
      notebookRows.push({
        user_id: runtime.userId,
        proof_id: entry.proofId,
        title: entry.title,
        status: entry.status,
        created_at: `${entry.proofDate}T13:35:00.000Z`,
        updated_at: `${entry.proofDate}T13:35:00.000Z`,
      });
    }
  }

  assert.equal(checkinRows.length, 20);
  assert.equal(proofRows.length, 20);
  assert.equal(notebookRows.length, 19);
  assert.equal(photoTargets.length, RIYA_PHOTO_DAYS.length);

  /* ---------- 6. Insert check-ins, upload photos, insert proofs, notebook ---------- */
  console.log('5) Inserting 20 check-ins…');
  await must('checkins insert', admin.from('checkins').insert(checkinRows));

  console.log(`6) Uploading Riya practice photo(s) to ${PRACTICE_PHOTO_BUCKET}…`);
  for (const target of photoTargets) {
    const stored = await storePracticePhoto(admin, {
      userId: target.runtime.userId,
      proofDate: SEASON_DATES[target.dayIndex],
      checkinId: target.checkinId,
      photo: { bytes: photoBytes, mime: 'image/jpeg' },
    });
    if (!stored) throw new Error(`Practice photo upload failed for check-in ${target.checkinId}`);
    assert.equal(stored.path, target.path, 'stored photo path must match checkins.photo_path convention');
    await must('photo_path update', admin.from('checkins').update({ photo_path: stored.path }).eq('id', target.checkinId));
  }

  console.log('7) Inserting 20 proofs (19 scored + 1 needs_witness)…');
  await must('proofs insert', admin.from('proofs').insert(proofRows));

  // Real Elo ledger: replay the 19 scored non-Bonus proofs chronologically (same idempotent
  // service/RPC the live scoring + Vouch paths use). The needs_witness proof is rated on Vouch.
  const eloProofs = [...proofRows]
    .filter((row) => row.status === 'scored' && row.is_bonus !== true)
    .sort((a, b) => String(a.proof_date).localeCompare(String(b.proof_date)));
  let ratingsApplied = 0;
  for (const row of eloProofs) {
    const result = await applyProofRating(admin, String(row.id));
    if (result.applied) ratingsApplied += 1;
  }
  assert.equal(ratingsApplied, 19, 'all 19 scored demo proofs rated through the Elo ledger');
  console.log('   Elo ledger: 19 scored proofs rated (4 skill ratings)');

  console.log('8) Inserting 19 Notebook entries…');
  await must('notebook insert', admin.from('notebook_entries').insert(notebookRows));

  /* ---------- 7. Share card + public snapshot (real createShareCard) ---------- */
  console.log('9) Creating Riya Day-2 Proof Card via createShareCard…');
  const riya = runtimes.find((r) => r.def.key === 'riya')!;
  const tanvi = runtimes.find((r) => r.def.key === 'tanvi')!;
  const riyaDay2ProofId = riya.proofIds[1];
  const riyaDay2Quote = riya.def.days[1].shareQuotes[0];
  const card = await createShareCard(riya.userId, riyaDay2ProofId, { quote: riyaDay2Quote, skillVisible: true }, admin);
  const publicCard = await getPublicShareCard(card.cardId, admin);
  assert.ok(publicCard, 'public share card must resolve');
  assert.equal(publicCard!.skillName, 'Guitar');
  assert.equal(publicCard!.quote, riyaDay2Quote);
  assert.ok(publicCard!.practicePhotoUrl, 'share card must expose the signed practice photo');
  assert.ok(card.url.startsWith(PRODUCTION_APP_URL), `card URL must use the production app URL (got ${card.url})`);

  /* ---------- 8. Verify: queries + live service reads ---------- */
  console.log('10) Verifying counts, reads and the worked example…\n');
  const demoIds = runtimes.map((r) => r.userId);
  const proofDb = (await must<Array<{ id: string; user_id: string; status: string; proof_date: string; performance_score: number | string | null }>>(
    'proofs verify',
    admin.from('proofs').select('id, user_id, status, proof_date, performance_score').in('user_id', demoIds),
  ))!;
  const scoredProofs = proofDb.filter((p) => p.status === 'scored');
  const needsProofs = proofDb.filter((p) => p.status === 'needs_witness');
  assert.equal(proofDb.length, 20);
  assert.equal(scoredProofs.length, 19);
  assert.equal(needsProofs.length, 1);
  assert.equal(needsProofs[0].user_id, tanviId);
  assert.equal(needsProofs[0].proof_date, vouch.vouchDate);
  assert.equal(needsProofs[0].performance_score, null);

  const checkinCount = (await must<Array<{ id: string }>>('checkins verify', admin.from('checkins').select('id').in('user_id', demoIds)))!.length;
  assert.equal(checkinCount, 20);
  const notebookCount = (await must<Array<{ id: string }>>('notebook verify', admin.from('notebook_entries').select('id').in('user_id', demoIds)))!.length;
  assert.equal(notebookCount, 19);
  const witnessCount = (await must<Array<{ proof_id: string }>>('witnesses verify', admin.from('witnesses').select('proof_id').in('user_id', demoIds)))!.length;
  assert.equal(witnessCount, 0);
  const cards = (await must<Array<{ id: string }>>('cards verify', admin.from('share_cards').select('id').in('user_id', demoIds)))!;
  assert.equal(cards.length, 1);
  assert.equal(cards[0].id, card.cardId);
  const audioCount = (await must<Array<{ id: string }>>(
    'audio verify',
    admin.from('proofs').select('id').in('user_id', demoIds).not('audio_path', 'is', null),
  ))!.length;
  assert.equal(audioCount, 0);
  const counterCount = (await must<Array<{ user_id: string }>>('counters verify', admin.from('upload_counters').select('user_id').in('user_id', demoIds)))!.length;
  assert.equal(counterCount, 0);

  // Storage objects: exactly Riya's practice photos; no audio objects for any demo user.
  const photoObjects = await listObjectsRecursive(admin, PRACTICE_PHOTO_BUCKET, riyaId);
  assert.equal(photoObjects.length, RIYA_PHOTO_DAYS.length, 'Riya must have exactly her practice photo objects');
  for (const target of photoTargets) assert.ok(photoObjects.includes(target.path), `missing photo object ${target.path}`);
  for (const other of runtimes.filter((r) => r.def.key !== 'riya')) {
    assert.equal((await listObjectsRecursive(admin, PRACTICE_PHOTO_BUCKET, other.userId)).length, 0, `${other.def.displayName} should have no photos`);
  }
  for (const bucket of ['proof-audio', 'tts-audio']) {
    for (const id of demoIds) {
      assert.equal((await listObjectsRecursive(admin, bucket, id)).length, 0, `${bucket} must be empty for demo users`);
    }
  }

  // Live reads.
  const overview = await getCrewOverview(riyaId, admin, now);
  assert.equal(overview.crew.name, CREW_NAME);
  assert.equal(overview.crew.memberCount, 4);
  assert.equal(overview.crew.role, 'admin');
  assert.equal(overview.members.length, 4);
  assert.equal(overview.feedLocked, false, 'Riya has a proof on the current Proof Day, so the feed is unlocked');
  assert.equal(overview.feed?.length, 4, 'feed shows all four current-day proofs');
  const tanviFeed = overview.feed?.find((f) => f.userId === tanviId);
  const currentProofDate = proofDateFor(now);
  if (currentProofDate === vouch.vouchDate) {
    assert.ok(tanviFeed, 'Tanvi needs a proof on the current Proof Day for the Vouch demo');
    assert.equal(tanviFeed!.status, 'needs_witness');
    assert.equal(tanviFeed!.canVouch, true, 'Riya can Vouch for Tanvi');
    assert.equal(tanviFeed!.canCheer, true);
    assert.equal(tanviFeed!.canFlag, true);
  }

  const skillNow = await getSkillOverview(riyaId, admin, now);
  assert.equal(skillNow.skill.name, 'Guitar');
  const skillDay5 = await getSkillOverview(riyaId, admin, DAY5_NOW);
  assert.equal(skillDay5.stats.proofQuality, 6.34);
  assert.equal(skillDay5.stats.proofsFull, 5);
  assert.equal(skillDay5.stats.totalMinutes, 120);
  assert.equal(skillDay5.stats.currentStreak, 5);
  assert.equal(skillDay5.practiceLog.length, 5);
  assert.equal(skillDay5.notebook.length, 5);
  const signedPhotos = skillDay5.practiceLog.filter((entry) => entry.photoUrl);
  assert.equal(signedPhotos.length, RIYA_PHOTO_DAYS.length, 'Riya Day-2 and Day-5 logs must carry signed photos');
  assert.equal(skillDay5.practiceLog.sort((a, b) => a.proofDate.localeCompare(b.proofDate))[1].photoUrl !== null, true, 'Day-2 photo signs');

  const boot = await getBootstrap(riyaId, now, admin);
  assert.equal(boot.profile.displayName, 'Riya');
  assert.equal(boot.needsOnboarding, false);
  assert.ok(boot.today, 'bootstrap returns Today for Riya');
  assert.equal(boot.crew?.memberCount, 4);
  assert.equal(boot.skills?.length, 1);

  // Full-season worked example from the rows we just wrote (Tanvi's needs_witness proof treated as Vouched).
  {
    const rows = await fullSeasonLeagueFromDb(admin, crewId, MEMBERS);
    assertWorkedExampleDb(rows, 'post-seed full-season League');
  }

  // Other users / crews untouched.
  const usersAfter = await listAllAuthUsers(admin);
  const demoAfter = usersAfter.filter((u) => MEMBERS.some((m) => m.email === u.email)).map((u) => u.id).sort();
  assert.deepEqual(demoAfter, [...demoIds].sort(), 'exactly the four demo users exist');
  const otherUsersAfter = usersAfter.filter((u) => !demoAfter.includes(u.id)).map((u) => u.id).sort();
  assert.deepEqual(otherUsersAfter, cleanup.otherUsersBefore, 'non-demo auth users must be untouched');
  const crewsAfter = (await must<Array<{ id: string; name: string; code: string; created_by: string | null }>>(
    'crews after',
    admin.from('crews').select('id, name, code, created_by'),
  ))!;
  const otherCrewsAfter = crewsAfter
    .filter((c) => c.id !== crewId)
    .map((c) => ({ id: c.id, name: c.name, code: c.code, created_by: c.created_by ?? null }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const otherCrewsBeforeSorted = [...cleanup.otherCrewsBefore].sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(otherCrewsAfter, otherCrewsBeforeSorted, 'non-demo crews must be untouched');
  assert.equal(crewsAfter.filter((c) => c.name === CREW_NAME).length, 1, 'exactly one Hostel Crew');

  /* ---------- 9. Summary ---------- */
  const invite = buildInvite(cleanup.chosenCode);
  const needsProofId = tanvi.proofIds[vouch.vouchIndex];
  console.log('=== DEMO SEEDED (clean, unvouched) ===');
  console.log(`Crew:        ${CREW_NAME} · id ${crewId} · code ${cleanup.chosenCode}`);
  console.log(`Invite:      ${invite.url}`);
  console.log(`Login:       riya.demo@elo.app  (admin, primary)  · shared password: ${DEMO_PASSWORD}`);
  console.log('Accounts:    aisha.demo@elo.app · rohan.demo@elo.app · tanvi.demo@elo.app');
  for (const r of runtimes) {
    const scores = r.def.scores.join(', ');
    console.log(`  ${r.def.displayName.padEnd(5)} ${r.def.email.padEnd(20)} id=${r.userId} · ${r.def.skill} · scores [${scores}] · minutes [${r.def.minutes.join(', ')}]`);
  }
  console.log(`Vouch proof: Tanvi · ${vouch.vouchDate} (${eventForProofDate(vouch.vouchDate)}) · id ${needsProofId}`);
  console.log(`             ${appUrl}${PAGES.vouch(needsProofId)}`);
  console.log(`  Prism top tiers: [${comboForScore(tanvi.def.scores[vouch.vouchIndex]).join(', ')}] → Vouch scores ${tanvi.def.scores[vouch.vouchIndex]} (${scoredProofs.length} scored + 1 needs_witness now)`);
  console.log(`Share card:  ${card.url}`);
  console.log(`  cardId ${card.cardId} · quote "${publicCard!.quote}" · skill ${publicCard!.skillName} · photo signed: yes`);
  console.log(`  text: ${card.text.replace(/\n/g, ' | ')}`);
  console.log(`Riya Day-2 receipt: ${appUrl}${PAGES.receipt(riyaDay2ProofId)}`);
  console.log('');
  console.log(`Counts: users=4 · crew=1 (4 active members) · skills=4 · plans=4 · checkins=20 · proofs=20 (${scoredProofs.length} scored + ${needsProofs.length} needs_witness) · notebook=${notebookCount} · share_cards=1 · witnesses=0`);
  console.log(`Storage: ${PRACTICE_PHOTO_BUCKET} objects for Riya=${photoObjects.length}; proof-audio/tts-audio objects=0`);
  console.log(`Other data untouched: users=${otherUsersAfter.length}, crews=${otherCrewsAfter.length}`);
  console.log('');
  const rows = await fullSeasonLeagueFromDb(admin, crewId, MEMBERS);
  console.log('Full-season worked example (DB rows, Tanvi treated as Vouched; asOf 2026-12-29, includeAsOfDay=true):');
  for (const row of [...rows].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))) {
    console.log(
      `  #${row.rank} ${row.displayName.padEnd(5)} League ${row.leagueScore?.toFixed(1)} · growth ${row.growthIndex?.toFixed(4)} · quality ${row.quality?.toFixed(4)} · ` +
        `consistency ${row.consistency?.toFixed(4)}${row.mostImproved ? ' · Most Improved' : ''}`,
    );
  }
  console.log('');
  console.log(`Live getCrewOverview(Riya, now=${nowIso}; Proof Day ${overview.season.proofDate}, day ${overview.season.day}, ${overview.season.event}):`);
  console.log(`  League shown today: ${overview.league.rows.map((r) => `${r.displayName}=${r.leagueScore === null ? `${r.status}${r.eligible ? '' : ' (not eligible)'}` : r.leagueScore}`).join(', ')}`);
  console.log(`  League Most Improved: ${overview.league.mostImprovedUserIds.join(', ') || '(none yet)'}`);
  console.log(
    `  Today board: ranked=[${overview.todayBoard.ranked.map((e) => `#${e.rank} ${e.displayName} ${e.proofScore}`).join(', ')}] · ` +
      `baseline=[${overview.todayBoard.baselineToday.map((b) => `${b.displayName}${b.proofScore === null ? ' pending' : ` ${b.proofScore}`}`).join(', ')}] · ` +
      `pending=[${overview.todayBoard.pending.map((p) => p.displayName).join(', ')}] · rest=[${overview.todayBoard.rest.map((p) => p.displayName).join(', ')}]`,
  );
  console.log(`  Crew streak: ${overview.crewStreak.current} · today ${overview.crewStreak.todayState} (${overview.crewStreak.todaySubmitted}/${overview.crewStreak.todayScheduled}, need ${overview.crewStreak.todayRequired})`);
  console.log(`  Feed: ${overview.feedLocked ? 'locked' : `${overview.feed?.length ?? 0} item(s)`}${tanviFeed ? ` · Tanvi status=${tanviFeed.status} canVouch=${tanviFeed.canVouch}` : ''}`);
  console.log('');
  console.log(`Live getSkillOverview(Riya, now): ${skillNow.stats.proofsFull} proof(s) so far · total ${skillNow.stats.totalMinutes} min · ${skillNow.practiceLog.filter((e) => e.photoUrl).length} signed photo(s) visible today`);
  console.log(`Live getSkillOverview(Riya, as of 2026-12-29): quality ${skillDay5.stats.proofQuality} · growth ${skillDay5.stats.growthIndex} · consistency ${skillDay5.stats.consistency} · logs ${skillDay5.practiceLog.length} · notebook ${skillDay5.notebook.length} (${skillDay5.notebook.map((n) => n.status).join(', ')}) · photos ${signedPhotos.length}`);
  console.log(`Live getBootstrap(Riya, now): crew=${boot.crew?.name} (${boot.crew?.memberCount}) · needsOnboarding=${boot.needsOnboarding} · today.cta=${boot.today?.cta} · proof=${boot.today?.proof?.status ?? 'none'} · skills=${boot.skills?.length}`);
  console.log('');
  console.log(`Vouch demo proof id: ${needsProofId}`);
  console.log(`Next: bun scripts/verify-demo-seed.ts --vouch   (live Vouch as Riya, asserts 75.3 and 85.3/78.5/75.3/69.5)`);
  console.log('      bun scripts/seed-demo.ts --apply          (re-run afterwards to restore this clean unvouched state)');
}

/* ------------------------------------------------------------------ */
/* Main                                                                 */
/* ------------------------------------------------------------------ */

async function main(): Promise<void> {
  const now = new Date();
  const vouch = resolveVouchDate(now);
  validatePlan(MEMBERS, vouch.vouchIndex);

  if (!APPLY) {
    printDryRun(vouch);
    return;
  }

  const { url, serviceRoleKey } = requireSupabaseAdminEnv();
  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  if (vouch.note) console.log(`Note: ${vouch.note}`);
  await applySeed(admin, vouch);
}

main().catch((error) => {
  console.error('DEMO SEED FAILED:', error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
