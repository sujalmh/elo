/**
 * Seed the isolated "Hostel Crew" demo on the live Supabase project.
 *
 *   bun scripts/seed-demo.ts              # dry run: prints the plan, validates content, writes NOTHING
 *   bun scripts/seed-demo.ts --apply      # reset only the demo data, then create it fresh
 *   DEMO_SEED_ALLOW=1 bun scripts/seed-demo.ts   # same as --apply
 *
 * What gets created:
 *   8 members (MAX_CREW_MEMBERS) in one recreated "Hostel Crew" (code CREW26, Riya admin):
 *   Riya  (Guitar, marigold, some, admin)       riya.demo@elo.app
 *   Aisha (Python, leaf, some, member)          aisha.demo@elo.app
 *   Rohan (UPSC, indigo, some, member)          rohan.demo@elo.app
 *   Tanvi (Tamil, vermilion, some, member)      tanvi.demo@elo.app
 *   Kabir (Cooking, sky, some, member)          kabir.demo@elo.app
 *   Meera (Workout, rose, some, member)         meera.demo@elo.app
 *   Arjun (Sketching, marigold, some, member)   arjun.demo@elo.app
 *   Isha  (Reading, indigo, new, member)        isha.demo@elo.app
 *   All use password EloDemo!2026; plans are all 7 days, 30 min, 19:30; Season anchor 2026-12-25.
 *
 *   7 Proof Days per member: 2 pre-Season history days (2026-12-23, 24) + Season 1 (Issues 1–5 =
 *   2026-12-25..2026-12-29). History days are teach_it, issue_no 1, is_baseline false, score 5.0,
 *   30 min, and stay outside the Season League. Season 1 scores keep the worked example intact:
 *   Riya 69.5 (#4), Aisha 85.3 (#1, Most Improved), Rohan 78.5 (#2), Tanvi 75.3 once Vouched (#3);
 *   new members finish below Riya at #5–#8. 56 check-ins + 56 proofs (55 scored + 1 needs_witness),
 *   55 Notebook entries and 55 applied Elo ratings.
 *
 *   Tanvi's proof on the CURRENT Proof Day (vouchDate) is seeded as `needs_witness` with real Prism
 *   top tiers so the Crewmate Vouch flow can be demoed live; every other proof is scored using the
 *   real scoring helpers.
 *
 *   Photos: 18 practice-photo uploads using the member images in design/assets/elo/demo/
 *   (credits: design/assets/elo/demo/CREDITS.md): every member gets their own photo on 2026-12-24
 *   (history Day 2) and 2026-12-29 (Season Day 5); Riya + Aisha also get 2026-12-26 (Season Day 2).
 *   Two public Proof Cards are created via createShareCard: Riya + Aisha Season Day 2 (2026-12-26).
 *
 *   History-day grid growth tiles use deriveGrowthTiles over all scored days (history days both
 *   score 5.0 => tile 1); Season grid growth tiles keep the existing Season-only derivation so the
 *   worked example stays unchanged.
 *
 * Cleanup is strictly limited to the eight demo emails (auth users), leftover "Hostel Crew" crews
 * whose members are only demo users, and storage objects under those demo user ids. For candidate
 * Hostel Crews it first removes stale crew_members rows whose user_id is no longer in auth.users
 * (orphans from deleted users), then aborts if any remaining member is outside the eight demo
 * emails. Other crews/users are never touched.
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
const HISTORY_DATES = ['2026-12-23', '2026-12-24'] as const;
const ALL_DATES = [...HISTORY_DATES, ...SEASON_DATES];
const HISTORY_OFFSET = HISTORY_DATES.length;
const DAY5_NOW = new Date('2026-12-29T06:00:00.000Z');
const PHOTO_DIR_RELATIVE = 'design/assets/elo/demo';
const PHOTO_CREDITS_RELATIVE = 'design/assets/elo/demo/CREDITS.md';
const HISTORY_SCORE = 5.0;
const HISTORY_MINUTES = 30;
const DEMO_SAFETY = { on_task: 0.94, prompt_injection: 0.01, harassment_nsfw: 0.01 } as const;
const CLEANUP_BUCKETS = ['practice-photos', 'proof-audio', 'tts-audio'] as const;

function photoRelativePath(key: MemberDef['key']): string {
  return `${PHOTO_DIR_RELATIVE}/${key}.jpg`;
}

/** Photo dates per member: 2026-12-24 + 2026-12-29 for all, 2026-12-26 for Riya + Aisha cards. */
function photoDatesFor(key: MemberDef['key']): string[] {
  const dates = ['2026-12-24', '2026-12-29'];
  if (key === 'riya' || key === 'aisha') dates.push('2026-12-26');
  return dates;
}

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
  key: 'riya' | 'aisha' | 'rohan' | 'tanvi' | 'kabir' | 'meera' | 'arjun' | 'isha';
  displayName: string;
  email: string;
  avatarColor: AvatarColor;
  role: 'admin' | 'member';
  joinedAt: string;
  skill: string;
  declaredLevel: DeclaredLevel;
  /** 7 values in ALL_DATES order: 2 history days (5.0) + 5 Season days. */
  scores: number[];
  /** 7 values in ALL_DATES order: 2 history days (30) + 5 Season days. */
  minutes: number[];
  /** 7 DayContent entries in ALL_DATES order. */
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
    scores: [5.0, 5.0, 5.0, 6.7, 6.7, 5.0, 8.3],
    minutes: [30, 30, 30, 30, 30, 15, 15],
    days: [
      {
        transcript:
          'Before the Season I picked up my guitar and practised open chords. I held C and G for a few beats each. My fingers felt slow, so I stopped after a short session.',
        evidenceQuote: 'I held C and G for a few beats each',
        struggleQuote: 'My fingers felt slow',
        shareQuotes: [
          'I held C and G for a few beats each',
          'My fingers felt slow',
          'I stopped after a short session',
        ],
        note: 'Early open-chord practice before the Season started.',
        notebookTitle: 'First open-chord session before the Season',
        followup: 'What felt slow when you held C and G?',
        targetGap: 'which chord felt slow',
      },
      {
        transcript:
          'Today I worked on changing between C and G without stopping. The change is still uneven, but I kept my thumb behind the neck. I will try the same change again tomorrow after dinner.',
        evidenceQuote: 'I kept my thumb behind the neck',
        struggleQuote: 'The change is still uneven',
        shareQuotes: [
          'I kept my thumb behind the neck',
          'The change is still uneven',
          'I will try the same change again tomorrow',
        ],
        note: 'Worked on the C to G change before the Season.',
        notebookTitle: 'Keeping the thumb behind the neck on C to G',
        followup: 'What happens to the change when your thumb stays behind the neck?',
        targetGap: 'why the thumb helps',
      },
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
    scores: [5.0, 5.0, 5.0, 6.7, 8.3, 8.3, 8.3],
    minutes: [30, 30, 30, 30, 30, 30, 30],
    days: [
      {
        transcript:
          'Before the Season I opened Python and I printed a few lines of text. I typed each line by hand and checked the output. Printing felt simple, but I still forgot how to join strings cleanly.',
        evidenceQuote: 'I printed a few lines of text',
        struggleQuote: 'I still forgot how to join strings cleanly',
        shareQuotes: [
          'I printed a few lines of text',
          'Printing felt simple',
          'I still forgot how to join strings cleanly',
        ],
        note: 'Warmed up with printing lines in Python.',
        notebookTitle: 'Printing lines in Python before the Season',
        followup: 'What is one way to join strings cleanly in Python?',
        targetGap: 'a simple string join',
      },
      {
        transcript:
          'Today I wrote a short Python loop that printed each item in a list. The loop ran without errors, and I added a counter to see how many items appeared. I want to make the output easier to read.',
        evidenceQuote: 'I wrote a short Python loop that printed each item in a list',
        struggleQuote: 'I want to make the output easier to read',
        shareQuotes: [
          'I wrote a short Python loop that printed each item in a list',
          'I added a counter to see how many items appeared',
          'I want to make the output easier to read',
        ],
        note: 'Wrote a short loop and counted items before the Season.',
        notebookTitle: 'Looping over a list and counting items',
        followup: 'How could you format the loop output more clearly?',
        targetGap: 'one formatting idea',
      },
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
    declaredLevel: 'some',
    scores: [5.0, 5.0, 6.7, 8.3, 8.3, 8.3, 8.3],
    minutes: [30, 30, 30, 30, 30, 15, 15],
    days: [
      {
        transcript:
          'Before the Season I read a short passage about the Mughal administration. I underlined the terms mansabdar and jagir and wrote a quick summary. The summary was rough, so I want to revise the terms.',
        evidenceQuote: 'I underlined the terms mansabdar and jagir and wrote a quick summary',
        struggleQuote: 'The summary was rough',
        shareQuotes: [
          'I underlined the terms mansabdar and jagir and wrote a quick summary',
          'The summary was rough',
          'I want to revise the terms',
        ],
        note: 'Read a short UPSC passage and highlighted key terms.',
        notebookTitle: 'Mughal administration terms and a rough summary',
        followup: 'Which term from the Mughal administration passage needs another look?',
        targetGap: 'one term to revise',
      },
      {
        transcript:
          'Today I revised the difference between mansabdari and jagirdari. I drew a small table with the ruler, the noble and the land revenue. My table helped, but I still mixed up the rank categories.',
        evidenceQuote: 'I drew a small table with the ruler, the noble and the land revenue',
        struggleQuote: 'I still mixed up the rank categories',
        shareQuotes: [
          'I drew a small table with the ruler, the noble and the land revenue',
          'My table helped',
          'I still mixed up the rank categories',
        ],
        note: 'Made a comparison table for UPSC terms.',
        notebookTitle: 'Comparing mansabdari and jagirdari in a table',
        followup: 'What would make the rank categories easier to remember?',
        targetGap: 'one memory rule',
      },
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
    scores: [5.0, 5.0, 5.0, 5.0, 5.0, 6.7, 6.7],
    minutes: [30, 30, 30, 30, 30, 30, 30],
    days: [
      {
        transcript:
          'Before the Season I read a short Tamil signboard aloud. I recognised the words for bus stand and platform without help. One long word at the end slowed me down, so I read it twice.',
        evidenceQuote: 'I recognised the words for bus stand and platform without help',
        struggleQuote: 'One long word at the end slowed me down',
        shareQuotes: [
          'I recognised the words for bus stand and platform without help',
          'One long word at the end slowed me down',
          'I read it twice',
        ],
        note: 'Read a Tamil signboard aloud before the Season.',
        notebookTitle: 'Reading a Tamil signboard before the Season',
        followup: 'Which long word at the end of the signboard slowed you down?',
        targetGap: 'one word to sound out',
      },
      {
        transcript:
          'Today I practised reading a short Tamil sentence about a morning train. I read the first words clearly. I paused at the longer word. I will say that word slowly three times tomorrow.',
        evidenceQuote: 'I read the first words clearly',
        struggleQuote: 'paused at the longer word',
        shareQuotes: [
          'I read the first words clearly',
          'I paused at the longer word',
          'I will say that word slowly three times tomorrow',
        ],
        note: 'Practised a Tamil train sentence aloud.',
        notebookTitle: 'Practising a Tamil sentence about a morning train',
        followup: 'How did pausing at the longer word change the sentence?',
        targetGap: 'a slow reading strategy',
      },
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
  {
    key: 'kabir',
    displayName: 'Kabir',
    email: 'kabir.demo@elo.app',
    avatarColor: 'sky',
    role: 'member',
    joinedAt: '2026-12-24T10:15:00.000Z',
    skill: 'Cooking',
    declaredLevel: 'some',
    scores: [5.0, 5.0, 5.0, 5.0, 3.3, 5.0, 5.0],
    minutes: [30, 30, 30, 30, 30, 30, 30],
    days: [
      {
        transcript:
          'Before the Season I made a simple tomato rice in the kitchen. I chopped the onions and tomatoes first, then let the rice simmer. The rice came out soft, but I added too much salt.',
        evidenceQuote: 'I chopped the onions and tomatoes first',
        struggleQuote: 'I added too much salt',
        shareQuotes: ['I chopped the onions and tomatoes first', 'The rice came out soft', 'I added too much salt'],
        note: 'First tomato rice cook before the Season.',
        notebookTitle: 'Cooking tomato rice and measuring salt',
        followup: 'How could you check the salt before the rice finishes?',
        targetGap: 'one way to balance salt',
      },
      {
        transcript:
          'Today I cooked a small pan of vegetable soup. I sauteed the onions until they smelled sweet and then added carrots and beans. The soup tasted better, but the carrots were still a little firm.',
        evidenceQuote: 'I sauteed the onions until they smelled sweet',
        struggleQuote: 'the carrots were still a little firm',
        shareQuotes: [
          'I sauteed the onions until they smelled sweet',
          'The soup tasted better',
          'the carrots were still a little firm',
        ],
        note: 'Cooked vegetable soup and watched the onion color.',
        notebookTitle: 'Sauteing onions for vegetable soup',
        followup: 'What would you change next time so the carrots soften?',
        targetGap: 'one cooking adjustment',
      },
      {
        transcript:
          'Today I made a simple vegetable soup from scratch. I sauteed onions until they turned golden and then added carrots, beans and water. The soup was fine, but I need to taste before adding salt.',
        evidenceQuote: 'I sauteed onions until they turned golden',
        struggleQuote: 'I need to taste before adding salt',
        shareQuotes: [
          'I sauteed onions until they turned golden',
          'The soup was fine',
          'I need to taste before adding salt',
        ],
        note: 'Made vegetable soup and watched the onions turn golden.',
        notebookTitle: 'Vegetable soup and golden onions',
        followup: 'Why does tasting before adding salt help the soup?',
        targetGap: 'the reason for tasting early',
      },
      {
        transcript:
          'Today I tried making a quick tomato pasta sauce. I cooked the garlic too fast and it turned brown at the edges. The sauce still tasted okay, but I should lower the heat next time.',
        evidenceQuote: 'I cooked the garlic too fast and it turned brown at the edges',
        struggleQuote: 'I should lower the heat next time',
        shareQuotes: [
          'I cooked the garlic too fast and it turned brown at the edges',
          'The sauce still tasted okay',
          'I should lower the heat next time',
        ],
        note: 'Garlic caught too fast while making pasta sauce.',
        notebookTitle: 'Keeping garlic from browning in pasta sauce',
        followup: 'What heat level keeps the garlic sweet instead of brown?',
        targetGap: 'the right heat level',
      },
      {
        transcript:
          'Today I made tomato pasta sauce from memory without looking at the recipe. I remembered the garlic, tomatoes and herbs, but I forgot to add the onion at the start. The sauce was thin.',
        evidenceQuote: 'I remembered the garlic, tomatoes and herbs',
        struggleQuote: 'I forgot to add the onion at the start',
        shareQuotes: [
          'I remembered the garlic, tomatoes and herbs',
          'I forgot to add the onion at the start',
          'The sauce was thin',
        ],
        note: 'Recalled pasta sauce without the recipe.',
        notebookTitle: 'Tomato pasta sauce from memory',
        followup: 'How would adding the onion early change the sauce?',
        targetGap: 'one missing step',
      },
      {
        transcript:
          'Today I tried the same soup recipe in a rice cooker instead of a pot. I added the onions, carrots and beans with the rice and let it cook. It worked well, but the vegetables were softer than usual.',
        evidenceQuote: 'I added the onions, carrots and beans with the rice and let it cook',
        struggleQuote: 'the vegetables were softer than usual',
        shareQuotes: [
          'I added the onions, carrots and beans with the rice and let it cook',
          'It worked well',
          'the vegetables were softer than usual',
        ],
        note: 'Tried the soup vegetables in a rice cooker.',
        notebookTitle: 'Rice cooker soup vegetables experiment',
        followup: 'What would you adjust if you cooked the soup in a rice cooker again?',
        targetGap: 'one new-method adjustment',
      },
      {
        transcript:
          'Before, I added salt without tasting and burned my garlic. Today I tasted the soup first and cooked the garlic slowly until it smelled sweet. I still need to chop the vegetables smaller, so I will practise that next.',
        evidenceQuote: 'I tasted the soup first and cooked the garlic slowly until it smelled sweet',
        struggleQuote: 'I still need to chop the vegetables smaller',
        shareQuotes: [
          'I tasted the soup first and cooked the garlic slowly until it smelled sweet',
          'I still need to chop the vegetables smaller',
          'I will practise that next',
        ],
        note: "Compared my first soup with today's careful version.",
        notebookTitle: 'Tasting first and cooking garlic slowly',
        followup: 'What changed in the kitchen between your first soup and today?',
        targetGap: 'the specific change',
        comparisonNote: 'Then I rushed the garlic and salt; now I taste first and cook slowly.',
      },
    ],
  },
  {
    key: 'meera',
    displayName: 'Meera',
    email: 'meera.demo@elo.app',
    avatarColor: 'rose',
    role: 'member',
    joinedAt: '2026-12-24T10:20:00.000Z',
    skill: 'Workout',
    declaredLevel: 'some',
    scores: [5.0, 5.0, 5.0, 3.3, 3.3, 5.0, 5.0],
    minutes: [30, 30, 30, 30, 30, 30, 30],
    days: [
      {
        transcript:
          'Before the Season I did a short workout in my room. I started with ten squats and then held a plank for twenty seconds. My legs felt shaky, but I finished the whole set.',
        evidenceQuote: 'I started with ten squats and then held a plank for twenty seconds',
        struggleQuote: 'My legs felt shaky',
        shareQuotes: [
          'I started with ten squats and then held a plank for twenty seconds',
          'My legs felt shaky',
          'I finished the whole set',
        ],
        note: 'First short home workout before the Season.',
        notebookTitle: 'Squats and a short plank before the Season',
        followup: 'What could you do to steady your legs during the plank?',
        targetGap: 'one steadying cue',
      },
      {
        transcript:
          'Today I practised lunges across my room and a slow wall sit. I kept my back straight and breathed out on each lunge. My knees felt fine, but my balance wobbled when I switched sides.',
        evidenceQuote: 'I kept my back straight and breathed out on each lunge',
        struggleQuote: 'my balance wobbled when I switched sides',
        shareQuotes: [
          'I kept my back straight and breathed out on each lunge',
          'My knees felt fine',
          'my balance wobbled when I switched sides',
        ],
        note: 'Worked on lunges and balance before the Season.',
        notebookTitle: 'Lunges, breathing and balance at home',
        followup: 'What helps your balance when you switch sides in a lunge?',
        targetGap: 'a balance fix',
      },
      {
        transcript:
          'Today I did a full body workout with squats and push-ups. I finished three sets and rested between each one. My arms felt tired on the last push-up, but I kept my form steady.',
        evidenceQuote: 'I finished three sets and rested between each one',
        struggleQuote: 'My arms felt tired on the last push-up',
        shareQuotes: [
          'I did a full body workout with squats and push-ups',
          'I finished three sets and rested between each one',
          'My arms felt tired on the last push-up',
        ],
        note: 'Did three sets of squats and push-ups.',
        notebookTitle: 'Three sets of squats and push-ups',
        followup: 'How did resting between sets affect your last push-up?',
        targetGap: 'the effect of rest',
      },
      {
        transcript:
          'Today I tried a plank with shoulder taps. My hips kept lifting when I lifted each hand, so I slowed the movement down. I completed fewer taps than planned, but the last few felt steadier.',
        evidenceQuote: 'My hips kept lifting when I lifted each hand',
        struggleQuote: 'I completed fewer taps than planned',
        shareQuotes: [
          'My hips kept lifting when I lifted each hand',
          'I slowed the movement down',
          'the last few felt steadier',
        ],
        note: 'Shoulder taps made the plank much harder.',
        notebookTitle: 'Keeping hips still during plank shoulder taps',
        followup: 'What would keep your hips still during shoulder taps?',
        targetGap: 'one core cue',
      },
      {
        transcript:
          'Today I did the same workout from memory without checking my list. I remembered the squats and push-ups, but I forgot the cool-down stretch at the end. My shoulders felt tight afterwards.',
        evidenceQuote: 'I remembered the squats and push-ups',
        struggleQuote: 'I forgot the cool-down stretch at the end',
        shareQuotes: [
          'I remembered the squats and push-ups',
          'I forgot the cool-down stretch at the end',
          'My shoulders felt tight afterwards',
        ],
        note: 'Recalled the workout without my list.',
        notebookTitle: 'Workout moves from memory',
        followup: 'Why does skipping the cool-down leave your shoulders tight?',
        targetGap: 'the reason for cooling down',
      },
      {
        transcript:
          'Today I tried the workout outside on the terrace. I did squats, lunges and a short plank while counting the beats of a song. The music kept me moving, but I lost count once during the chorus.',
        evidenceQuote: 'I did squats, lunges and a short plank while counting the beats of a song',
        struggleQuote: 'I lost count once during the chorus',
        shareQuotes: [
          'I did squats, lunges and a short plank while counting the beats of a song',
          'The music kept me moving',
          'I lost count once during the chorus',
        ],
        note: 'Tried the workout outside with music.',
        notebookTitle: 'Terrace workout with music',
        followup: 'How could you keep count during the chorus next time?',
        targetGap: 'one counting fix',
      },
      {
        transcript:
          'Before, I could only do a few push-ups and my plank form broke. Today I finished three full rounds and kept my hips steady. I still get tired on the last round, so I will rest longer.',
        evidenceQuote: 'Today I finished three full rounds and kept my hips steady',
        struggleQuote: 'I still get tired on the last round',
        shareQuotes: [
          'Today I finished three full rounds and kept my hips steady',
          'I still get tired on the last round',
          'I will rest longer',
        ],
        note: "Compared my first shaky workout with today's steady rounds.",
        notebookTitle: 'Three steady full-body rounds',
        followup: 'What changed in your form between your first workout and today?',
        targetGap: 'the specific change',
        comparisonNote: 'Then I managed a few push-ups; now I finish three steady rounds.',
      },
    ],
  },
  {
    key: 'arjun',
    displayName: 'Arjun',
    email: 'arjun.demo@elo.app',
    avatarColor: 'marigold',
    role: 'member',
    joinedAt: '2026-12-24T10:25:00.000Z',
    skill: 'Sketching',
    declaredLevel: 'some',
    scores: [5.0, 5.0, 5.0, 3.3, 5.0, 3.3, 5.0],
    minutes: [30, 30, 30, 30, 30, 30, 30],
    days: [
      {
        transcript:
          'Before the Season I sketched a small cup on my desk. I drew the outline first and then added a shadow on one side. The shape looked a little crooked, but I liked the shading.',
        evidenceQuote: 'I drew the outline first and then added a shadow on one side',
        struggleQuote: 'The shape looked a little crooked',
        shareQuotes: [
          'I drew the outline first and then added a shadow on one side',
          'The shape looked a little crooked',
          'I liked the shading',
        ],
        note: 'First cup sketch before the Season.',
        notebookTitle: 'Sketching a cup with a simple shadow',
        followup: 'What could help you keep the cup outline straight?',
        targetGap: 'one line-drawing tip',
      },
      {
        transcript:
          'Today I sketched my window and the plants beside it. I used light lines to place the frame before darkening the leaves. The leaves overlap too much, so I will simplify them in the next sketch.',
        evidenceQuote: 'I used light lines to place the frame before darkening the leaves',
        struggleQuote: 'The leaves overlap too much',
        shareQuotes: [
          'I used light lines to place the frame before darkening the leaves',
          'The leaves overlap too much',
          'I will simplify them in the next sketch',
        ],
        note: 'Sketching the window plants before the Season.',
        notebookTitle: 'Window plants with light construction lines',
        followup: 'How can you simplify overlapping leaves when you sketch them?',
        targetGap: 'one simplification idea',
      },
      {
        transcript:
          'Today I sketched a pair of shoes by my bed. I started with simple shapes and then added the laces and the sole. The left shoe looks narrower, but the overall outline is clearer.',
        evidenceQuote: 'I started with simple shapes and then added the laces and the sole',
        struggleQuote: 'The left shoe looks narrower',
        shareQuotes: [
          'I started with simple shapes and then added the laces and the sole',
          'The left shoe looks narrower',
          'the overall outline is clearer',
        ],
        note: 'Sketched shoes starting from simple shapes.',
        notebookTitle: 'Sketching shoes from simple shapes',
        followup: 'What would make the two shoes match better in your sketch?',
        targetGap: 'one proportion check',
      },
      {
        transcript:
          'Today I tried sketching my own hand holding a pencil. I drew the thumb too short and the knuckles too round. I erased and tried again, but the fingers still look uneven.',
        evidenceQuote: 'I drew the thumb too short and the knuckles too round',
        struggleQuote: 'the fingers still look uneven',
        shareQuotes: [
          'I drew the thumb too short and the knuckles too round',
          'I erased and tried again',
          'the fingers still look uneven',
        ],
        note: 'Hand sketch proportions went wrong today.',
        notebookTitle: 'Fixing thumb and finger proportions in a hand sketch',
        followup: 'Which part of the hand should you measure first next time?',
        targetGap: 'one measuring step',
      },
      {
        transcript:
          'Today I sketched a mug from memory without looking at the one on my desk. I remembered the handle and the rim, and I drew the shadow underneath. The handle is too small, but the shape reads clearly.',
        evidenceQuote: 'I remembered the handle and the rim, and I drew the shadow underneath',
        struggleQuote: 'The handle is too small',
        shareQuotes: [
          'I remembered the handle and the rim, and I drew the shadow underneath',
          'The handle is too small',
          'the shape reads clearly',
        ],
        note: 'Sketched a mug from memory.',
        notebookTitle: 'Mug sketch from memory',
        followup: 'How would you check the handle size before shading a mug?',
        targetGap: 'one size check',
      },
      {
        transcript:
          'Today I tried sketching with my left hand instead of my right. The lines came out shaky and the cup looked lopsided. It was frustrating, but I noticed I pressed too hard on the pencil.',
        evidenceQuote: 'The lines came out shaky and the cup looked lopsided',
        struggleQuote: 'I pressed too hard on the pencil',
        shareQuotes: [
          'I tried sketching with my left hand instead of my right',
          'The lines came out shaky and the cup looked lopsided',
          'I pressed too hard on the pencil',
        ],
        note: 'Tried sketching with my other hand.',
        notebookTitle: 'Sketching with my left hand',
        followup: 'What changed in your pencil pressure with the other hand?',
        targetGap: 'the effect of pressure',
      },
      {
        transcript:
          'Before, my cup outlines were crooked and my hand sketches looked uneven. Today I drew a cup and a hand using light shapes first and measured the thumb. The lines are still loose, but the proportions are much closer.',
        evidenceQuote: 'I drew a cup and a hand using light shapes first and measured the thumb',
        struggleQuote: 'The lines are still loose',
        shareQuotes: [
          'I drew a cup and a hand using light shapes first and measured the thumb',
          'The lines are still loose',
          'the proportions are much closer',
        ],
        note: "Compared my first sketches with today's measured drawing.",
        notebookTitle: 'Measuring proportions for a cup and hand',
        followup: 'What changed in how you start a sketch compared with your first day?',
        targetGap: 'the specific change',
        comparisonNote: 'Then my outlines were crooked; now I measure shapes first and proportions improve.',
      },
    ],
  },
  {
    key: 'isha',
    displayName: 'Isha',
    email: 'isha.demo@elo.app',
    avatarColor: 'indigo',
    role: 'member',
    joinedAt: '2026-12-24T10:30:00.000Z',
    skill: 'Reading',
    declaredLevel: 'new',
    scores: [5.0, 5.0, 5.0, 5.0, 3.3, 3.3, 3.3],
    minutes: [30, 30, 30, 30, 30, 30, 30],
    days: [
      {
        transcript:
          'Before the Season I read one page of a short story before bed. I followed the main character and the rainy street setting. I read slowly, but I did not skip any sentences.',
        evidenceQuote: 'I followed the main character and the rainy street setting',
        struggleQuote: 'I read slowly',
        shareQuotes: [
          'I read one page of a short story before bed',
          'I followed the main character and the rainy street setting',
          'I read slowly',
        ],
        note: 'First quiet reading session before the Season.',
        notebookTitle: 'Reading a short story before bed',
        followup: 'What helped you follow the story on your first page?',
        targetGap: 'one reading habit',
      },
      {
        transcript:
          'Today I read a short chapter and wrote two lines about it. I noted the problem the main character faced and how she solved it. I still need to look up two new words.',
        evidenceQuote: 'I noted the problem the main character faced and how she solved it',
        struggleQuote: 'I still need to look up two new words',
        shareQuotes: [
          'I noted the problem the main character faced and how she solved it',
          'wrote two lines about it',
          'I still need to look up two new words',
        ],
        note: 'Read a chapter and wrote a short response.',
        notebookTitle: 'Reading a chapter and noting the problem',
        followup: 'Which two words do you want to look up from the chapter?',
        targetGap: 'two vocabulary words',
      },
      {
        transcript:
          'Today I read the first chapter of a short novel. I noted the main character and the place where the story begins. I read slowly, but I understood the opening scene.',
        evidenceQuote: 'I noted the main character and the place where the story begins',
        struggleQuote: 'I read slowly',
        shareQuotes: [
          'I read the first chapter of a short novel',
          'I noted the main character and the place where the story begins',
          'I understood the opening scene',
        ],
        note: 'Started a short novel and noted the opening scene.',
        notebookTitle: 'First chapter: character and setting',
        followup: 'What do you want to watch for in the next chapter?',
        targetGap: 'one thing to notice',
      },
      {
        transcript:
          'Today I read a chapter with a long conversation between two characters. I kept losing track of who was speaking, so I slowed down. It got clearer, but the names still confused me.',
        evidenceQuote: 'I kept losing track of who was speaking',
        struggleQuote: 'the names still confused me',
        shareQuotes: [
          'I read a chapter with a long conversation between two characters',
          'I kept losing track of who was speaking',
          'the names still confused me',
        ],
        note: 'A long dialogue made the chapter harder to follow.',
        notebookTitle: 'Tracking speakers in a long dialogue',
        followup: 'What could help you remember who is speaking in a dialogue?',
        targetGap: 'one dialogue strategy',
      },
      {
        transcript:
          'Today I tried to retell the first two chapters without looking at the book. I remembered the main character and the rainy town, but I forgot one important event. I will reread that part tomorrow.',
        evidenceQuote: 'I remembered the main character and the rainy town',
        struggleQuote: 'I forgot one important event',
        shareQuotes: [
          'I remembered the main character and the rainy town',
          'I forgot one important event',
          'I will reread that part tomorrow',
        ],
        note: 'Tried to retell the opening chapters from memory.',
        notebookTitle: 'Retelling the opening chapters from memory',
        followup: 'Which event do you want to reread, and why does it matter?',
        targetGap: 'one event to reread',
      },
      {
        transcript:
          'Today I drew a small map of the town from the novel while I read. I marked the street, the school and the river. Drawing helped me follow the walk, but I got two streets mixed up.',
        evidenceQuote: 'I marked the street, the school and the river',
        struggleQuote: 'I got two streets mixed up',
        shareQuotes: [
          'I drew a small map of the town from the novel while I read',
          'Drawing helped me follow the walk',
          'I got two streets mixed up',
        ],
        note: "Mapped the novel's town while reading.",
        notebookTitle: 'Drawing a town map while reading',
        followup: 'How did drawing the map change how you followed the chapter?',
        targetGap: 'the effect of mapping',
      },
      {
        transcript:
          'Before, I read slowly and often forgot who was speaking. Today I finished a full chapter and kept the town clear in my notes. I still need to look up new words, so I will list them first.',
        evidenceQuote: 'I finished a full chapter and kept the town clear in my notes',
        struggleQuote: 'I still need to look up new words',
        shareQuotes: [
          'Today I finished a full chapter and kept the town clear in my notes',
          'I still need to look up new words',
          'I will list them first',
        ],
        note: "Compared my slow first page with today's finished chapter.",
        notebookTitle: 'Finishing a full chapter and keeping notes',
        followup: 'What changed in your reading between the first page and today?',
        targetGap: 'the specific change',
        comparisonNote: 'Then I read one slow page; now I finish a chapter and take notes.',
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
  assert.equal(HISTORY_OFFSET, 2, 'two pre-Season history days');
  assert.equal(ALL_DATES.length, 7, 'seven Proof Days per member (Dec 23-29)');
  assert.equal(members.length, 8, 'exactly eight demo members (MAX_CREW_MEMBERS)');
  let expectedPhotos = 0;
  for (const m of members) {
    assert.equal(m.days.length, ALL_DATES.length, `${m.displayName} needs 7 days`);
    assert.equal(m.scores.length, ALL_DATES.length, `${m.displayName} needs 7 scores`);
    assert.equal(m.minutes.length, ALL_DATES.length, `${m.displayName} needs 7 minutes`);
    assert.match(m.email, /^[a-z]+\.demo@elo\.app$/);
    for (let d = 0; d < ALL_DATES.length; d += 1) {
      const date = ALL_DATES[d];
      const isHistory = d < HISTORY_OFFSET;
      const seasonDay = d - HISTORY_OFFSET + 1;
      const day = m.days[d];
      const event = eventForProofDate(date);
      const target = m.scores[d];
      const combo = comboForScore(target);
      assert.equal(proofScore(combo[0], combo[1], combo[2]), target, `${m.displayName} D${d + 1} combo must produce ${target}`);
      assert.equal(scoreForMode(combo, 'full'), target);
      assert.equal(issueNoFor(date), isHistory ? 1 : seasonDay);
      assert.equal(issueNoFor(SEASON_START, date), isHistory ? 1 : seasonDay);
      if (isHistory) {
        assert.equal(event, 'teach_it', `${m.displayName} history day ${date} must be teach_it`);
        assert.equal(target, HISTORY_SCORE, `${m.displayName} history day ${date} score`);
        assert.equal(m.minutes[d], HISTORY_MINUTES, `${m.displayName} history day ${date} minutes`);
      }

      const words = wordCount(day.transcript);
      assert.ok(words >= 20 && words <= 40, `${m.displayName} D${d + 1} (${date}) transcript has ${words} words (need 20-40)`);
      assert.ok(day.transcript.includes(day.evidenceQuote), `${m.displayName} D${d + 1} evidence quote must be verbatim`);
      assert.ok(day.transcript.includes(day.struggleQuote), `${m.displayName} D${d + 1} struggle quote must be verbatim`);
      assert.ok(day.shareQuotes.length >= 2 && day.shareQuotes.length <= 3, `${m.displayName} D${d + 1} needs 2-3 share quotes`);
      assert.equal(new Set(day.shareQuotes).size, day.shareQuotes.length, `${m.displayName} D${d + 1} share quotes must be unique`);
      for (const quote of day.shareQuotes) {
        assert.ok(quote.trim().length > 0 && day.transcript.includes(quote), `${m.displayName} D${d + 1} share quote must be verbatim: ${quote}`);
      }
      assert.ok(day.evidenceQuote.length <= 105 && day.struggleQuote.length <= 105, 'quotes stay short');
      assert.ok(day.notebookTitle.length >= 1 && day.notebookTitle.length <= 60, `${m.displayName} D${d + 1} notebook title <= 60 chars`);
      assert.ok(day.followup.trim().length > 0 && day.targetGap.trim().length > 0);
      if (event === 'before_after') {
        assert.ok(day.comparisonNote && day.comparisonNote.trim().length > 0, `${m.displayName} D5 needs a comparison note`);
        assert.ok(wordCount(day.comparisonNote) <= 20, `${m.displayName} D5 comparison note must be <= 20 words`);
      } else {
        assert.equal(day.comparisonNote, undefined, `${m.displayName} D${d + 1} must not have a comparison note`);
      }
      assert.ok(m.minutes[d] >= 2 && m.minutes[d] <= 240);
    }
    const seasonScores = m.scores.slice(HISTORY_OFFSET);
    if (['kabir', 'meera', 'arjun', 'isha'].includes(m.key)) {
      assert.ok(
        seasonScores.reduce((a, b) => a + b, 0) / seasonScores.length <= 5.0,
        `${m.displayName} Season average must stay <= 5.0 so they finish below Riya`,
      );
    }
    const photoDates = photoDatesFor(m.key);
    expectedPhotos += photoDates.length;
    const photoFile = path.join(process.cwd(), photoRelativePath(m.key));
    assert.ok(existsSync(photoFile), `member photo missing: ${photoRelativePath(m.key)}`);
    const photoBytes = readFileSync(photoFile);
    assert.ok(photoBytes.length > 1000 && photoBytes[0] === 0xff && photoBytes[1] === 0xd8, `${photoRelativePath(m.key)} must be a JPEG`);
  }
  assert.equal(expectedPhotos, 18, '18 photo uploads expected (8x2 + Riya/Aisha Day 2)');
  assert.ok(existsSync(path.join(process.cwd(), PHOTO_CREDITS_RELATIVE)), `photo credits missing: ${PHOTO_CREDITS_RELATIVE}`);
  assert.ok(vouchIndex >= 0 && vouchIndex < 5, 'vouch index must be within Season 1');

  // Riya + Aisha Season Day 2 public card quotes must be verbatim lines from their Day-2 transcripts.
  const riya = members.find((m) => m.key === 'riya')!;
  const aisha = members.find((m) => m.key === 'aisha')!;
  const riyaDay2Quote = riya.days[HISTORY_OFFSET + 1].shareQuotes[0];
  assert.equal(riyaDay2Quote, 'Clean F chord today. My pinky still drags on the C change.');
  assert.ok(riya.days[HISTORY_OFFSET + 1].transcript.includes(riyaDay2Quote));
  const aishaDay2Quote = aisha.days[HISTORY_OFFSET + 1].shareQuotes[0];
  assert.ok(aisha.days[HISTORY_OFFSET + 1].transcript.includes(aishaDay2Quote));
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
      const fullIndex = HISTORY_OFFSET + d;
      const target = m.scores[fullIndex];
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
        minutes: m.minutes[fullIndex],
      };
    });
    return { id: m.key, plan: { daysOfWeek: ALL_DAYS, minutesTarget: MINUTES_TARGET }, proofs };
  });
  return computeSeasonLeague({ asOf: SEASON_END, includeAsOfDay: true, members: leagueMembers });
}

const EXPECTED_LEAGUE: Record<string, number> = {
  Aisha: 85.3,
  Rohan: 78.5,
  Tanvi: 75.3,
  Riya: 69.5,
  Kabir: 66.9,
  Meera: 66.4,
  Arjun: 65.0,
  Isha: 61.9,
};
const EXPECTED_RANK: Record<string, number> = {
  Aisha: 1,
  Rohan: 2,
  Tanvi: 3,
  Riya: 4,
  Kabir: 5,
  Meera: 6,
  Arjun: 7,
  Isha: 8,
};

function assertWorkedExample(result: ReturnType<typeof computeSeasonLeague>, label: string): void {
  const byName = new Map(result.members.map((m) => [m.memberId, m]));
  assert.equal(result.members.length, 8, `${label}: eight members`);
  for (const m of MEMBERS) {
    const row = byName.get(m.key);
    assert.ok(row, `${label}: missing row for ${m.displayName}`);
    assert.equal(row!.eligible, true, `${label}: ${m.displayName} must be League-eligible`);
    assert.equal(row!.leagueScore, EXPECTED_LEAGUE[m.displayName], `${label}: ${m.displayName} League Score must be ${EXPECTED_LEAGUE[m.displayName]}`);
    assert.equal(row!.rank, EXPECTED_RANK[m.displayName], `${label}: ${m.displayName} rank`);
  }
  const newMembers = result.members.filter((m) => ['kabir', 'meera', 'arjun', 'isha'].includes(m.memberId));
  assert.deepEqual(
    newMembers.map((m) => m.rank).sort((a, b) => Number(a) - Number(b)),
    [5, 6, 7, 8],
    `${label}: new members must occupy ranks 5–8`,
  );
  for (const m of newMembers) assert.ok(Number(m.leagueScore) < 69.5, `${label}: new member ${m.memberId} below Riya 69.5`);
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
  removedOrphanMemberships: number;
  otherUsersBefore: string[];
  otherCrewsBefore: Array<{ id: string; name: string; code: string; created_by: string | null }>;
}

async function cleanupDemoData(admin: SupabaseClient, members: MemberDef[]): Promise<CleanupResult> {
  const demoEmails = new Set(members.map((m) => m.email));
  const usersBefore = await listAllAuthUsers(admin);
  const authUserIds = new Set(usersBefore.map((u) => u.id));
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

  // Safety: for candidate demo Crews, first drop stale crew_members rows whose user_id no longer
  // exists in auth.users (orphans from deleted accounts), then refuse if any remaining member is
  // outside the eight demo emails. Other crews/users are never modified.
  const deletableCrewIds: string[] = [];
  let removedOrphanMemberships = 0;
  for (const crew of candidates) {
    const membersRows = (await must<Array<{ user_id: string }>>(
      'crew members',
      admin.from('crew_members').select('user_id').eq('crew_id', crew.id),
    )) ?? [];
    const orphanRows = membersRows.filter((row) => !authUserIds.has(row.user_id));
    const orphanIds = [...new Set(orphanRows.map((row) => row.user_id))];
    if (orphanIds.length > 0) {
      await must(
        'delete stale orphan crew members',
        admin.from('crew_members').delete().eq('crew_id', crew.id).in('user_id', orphanIds),
      );
      removedOrphanMemberships += orphanRows.length;
      console.log(
        `  cleaned ${orphanRows.length} stale orphan crew_members row(s) from "${crew.name}" (code ${crew.code}) before validation`,
      );
    }
    const remainingRows = membersRows.filter((row) => authUserIds.has(row.user_id));
    const foreign = remainingRows.filter((row) => !demoIds.has(row.user_id));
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

  return {
    chosenCode,
    removedUsers: demoUsers.length,
    removedCrews,
    removedObjects,
    removedOrphanMemberships,
    otherUsersBefore,
    otherCrewsBefore,
  };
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
  assert.equal(rows.length, 8, `${label}: eight League rows`);
  const byName = new Map(rows.map((r) => [r.displayName, r]));
  for (const m of MEMBERS) {
    const row = byName.get(m.displayName);
    assert.ok(row, `${label}: missing row for ${m.displayName}`);
    assert.equal(row!.eligible, true, `${label}: ${m.displayName} eligible`);
    assert.equal(row!.leagueScore, EXPECTED_LEAGUE[m.displayName], `${label}: ${m.displayName} League Score`);
    assert.equal(row!.rank, EXPECTED_RANK[m.displayName], `${label}: ${m.displayName} rank`);
  }
  const newNames = new Set(MEMBERS.filter((m) => ['kabir', 'meera', 'arjun', 'isha'].includes(m.key)).map((m) => m.displayName));
  const newRows = rows.filter((r) => newNames.has(r.displayName));
  assert.deepEqual(
    newRows.map((r) => r.rank).sort((a, b) => Number(a) - Number(b)),
    [5, 6, 7, 8],
    `${label}: new members occupy ranks 5-8`,
  );
  for (const row of newRows) assert.ok(Number(row.leagueScore) < 69.5, `${label}: ${row.displayName} below Riya 69.5`);
  assert.deepEqual(rows.filter((r) => r.mostImproved).map((r) => r.displayName), ['Aisha'], `${label}: Most Improved`);
}

/* ------------------------------------------------------------------ */
/* Dry run                                                              */
/* ------------------------------------------------------------------ */

function printDryRun(vouch: { vouchDate: string; vouchIndex: number; note: string | null }): void {
  console.log('Elo - Hostel Crew demo seed - DRY RUN (no database or storage writes)\n');
  console.log(`Crew: "${CREW_NAME}"  -  code candidates: ${CODE_CANDIDATES.join(', ')} (first free one at --apply)`);
  console.log(`History: ${HISTORY_DATES.join(', ')} (pre-Season, excluded from League)  -  Season 1: ${SEASON_DATES.join(', ')}`);
  console.log(`Plan: all 7 days, ${MINUTES_TARGET} min, ${PREFERRED_TIME} IST  -  anchor ${SEASON_START}  -  proof days per member: ${ALL_DATES.length}`);
  console.log(`Demo login password (all eight): ${DEMO_PASSWORD}`);
  console.log('');
  console.log('Members:');
  for (const m of MEMBERS) {
    const ladder = buildTemplateLadder({ skill: m.skill, declaredLevel: m.declaredLevel, minutes: MINUTES_TARGET, language: OLLIE_LANG });
    const focus = defaultFocusFor(ladder, m.declaredLevel);
    const seasonScores = m.scores.slice(HISTORY_OFFSET);
    const seasonMinutes = m.minutes.slice(HISTORY_OFFSET);
    console.log(
      `  ${m.displayName.padEnd(5)} ${m.role.padEnd(6)} ${m.email.padEnd(20)} ${m.skill.padEnd(9)} level=${m.declaredLevel.padEnd(11)} ` +
        `joined=${m.joinedAt} history=[${m.scores.slice(0, HISTORY_OFFSET).join(', ')}] ` +
        `seasonScores=[${seasonScores.join(', ')}] seasonMinutes=[${seasonMinutes.join(', ')}]`,
    );
    console.log(`        days=${m.days.length} - ladder=${ladder.source} (${ladder.levels.length} levels) - focus="${focus}"`);
    console.log(`        if-then="${composeIfThen(CUE_PLACE, CUE_AFTER, MINUTES_TARGET, m.skill)}"`);
  }
  console.log('');
  const tanvi = MEMBERS.find((m) => m.key === 'tanvi')!;
  const tanviVouchScore = tanvi.scores[HISTORY_OFFSET + vouch.vouchIndex];
  console.log(
    `Needs a Crewmate (Vouch demo): Tanvi - ${vouch.vouchDate} (${eventForProofDate(vouch.vouchDate)}) - target ${tanviVouchScore} ` +
      `- Prism top tiers [${comboForScore(tanviVouchScore).join(', ')}]`,
  );
  if (vouch.note) console.log(`  Note: ${vouch.note}`);
  console.log('  No Notebook entry, no scored fields, no witness rows until a Crewmate Vouches.');
  console.log('');
  const riya = MEMBERS.find((m) => m.key === 'riya')!;
  const aisha = MEMBERS.find((m) => m.key === 'aisha')!;
  console.log(
    `Share card targets (2): Riya Day 2 2026-12-26 quote "${riya.days[HISTORY_OFFSET + 1].shareQuotes[0]}" + ` +
      `Aisha Day 2 2026-12-26 quote "${aisha.days[HISTORY_OFFSET + 1].shareQuotes[0]}"`,
  );
  console.log(
    `  Photos: 18 uploads from ${PHOTO_DIR_RELATIVE}/<member>.jpg (credits: ${PHOTO_CREDITS_RELATIVE}) - ` +
      'every member 2026-12-24 + 2026-12-29; Riya + Aisha also 2026-12-26',
  );
  console.log('');

  const expected = expectedFullSeasonLeague(MEMBERS, vouch.vouchIndex);
  assertWorkedExample(expected, 'dry-run worked example');
  console.log('Full-season worked example (pure computeSeasonLeague, Tanvi as Vouched, asOf 2026-12-29, includeAsOfDay=true):');
  for (const m of MEMBERS) {
    const row = expected.members.find((r) => r.memberId === m.key)!;
    console.log(
      `  ${m.displayName.padEnd(5)} rank ${row.rank} - League ${row.leagueScore?.toFixed(1)} - growth ${row.growthIndex.toFixed(4)} - ` +
        `quality ${row.quality.toFixed(4)} - consistency ${row.consistency.toFixed(4)}${row.mostImproved ? ' - Most Improved' : ''}`,
    );
  }
  console.log('');
  console.log('Validated locally: 8 members, 7 days each = 56 proofs (55 scored + 1 needs_witness), 56 check-ins, 55 Notebook entries, 55 Elo ratings, 18 photos, 2 share cards.');
  console.log('Transcripts and quotes validated locally (verbatim substrings, 20-40 words, valid scores, no comparison note outside Day 5).');
  console.log('Dry run only. Re-run with `--apply` (or DEMO_SEED_ALLOW=1) to reset the demo data and seed.');
}
/* ------------------------------------------------------------------ */
/* Apply                                                                */
/* ------------------------------------------------------------------ */

function loadPhotoBytes(key: MemberDef['key']): Uint8Array {
  const rel = photoRelativePath(key);
  const photoPath = path.join(process.cwd(), rel);
  if (!existsSync(photoPath)) throw new Error(`Practice photo not found: ${photoPath}`);
  const bytes = readFileSync(photoPath);
  if (bytes.length < 3 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error(`${rel} is not a JPEG`);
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
  const photoBytesByKey = new Map(MEMBERS.map((m) => [m.key, loadPhotoBytes(m.key)]));
  const appUrl = getEnv().appUrl;

  console.log(`Elo - Hostel Crew demo seed - APPLY (${nowIso})\n`);

  /* ---------- 1. Reset only demo data ---------- */
  console.log('1) Resetting demo data (eight demo emails + leftover Hostel Crew only)...');
  const cleanup = await cleanupDemoData(admin, MEMBERS);
  console.log(
    `   removed users=${cleanup.removedUsers}, crews=${cleanup.removedCrews}, storage objects=${cleanup.removedObjects}, ` +
      `stale orphan memberships=${cleanup.removedOrphanMemberships} - crew code=${cleanup.chosenCode} - ` +
      `other users=${cleanup.otherUsersBefore.length}, other crews=${cleanup.otherCrewsBefore.length} (untouched)`,
  );

  /* ---------- 2. Auth users + profiles ---------- */
  console.log('2) Creating 8 demo auth users + profiles...');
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
  console.log(`3) Creating Crew "${CREW_NAME}" (code ${cleanup.chosenCode}) with 8 active members (Riya admin)...`);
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
  console.log('4) Creating 8 skills (template ladders) + 8 habit plans (7 days, 30 min, 19:30)...');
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
      checkinIds: ALL_DATES.map(() => randomUUID()),
      proofIds: ALL_DATES.map(() => randomUUID()),
    });
  }

  /* ---------- 5. Build rows (check-ins, proofs, notebook) ---------- */
  const checkinRows: Array<Record<string, unknown>> = [];
  const proofRows: Array<Record<string, unknown>> = [];
  const notebookRows: Array<Record<string, unknown>> = [];
  const photoTargets: Array<{ runtime: RuntimeMember; date: string; checkinId: string; path: string }> = [];

  for (const runtime of runtimes) {
    const m = runtime.def;
    const isTanvi = m.key === 'tanvi';
    const scoredDays = ALL_DATES.map((_, d) => d).filter((d) => !(isTanvi && ALL_DATES[d] === vouch.vouchDate));
    const seasonScoredDays = scoredDays.filter((d) => d >= HISTORY_OFFSET);
    const firstSeasonScoredIndex = seasonScoredDays[0];
    const createdFor = (d: number) => `${ALL_DATES[d]}T13:30:00.000Z`;

    // Season grid growth stays derived from Season scored proofs only (worked example preserved).
    const seasonGrowthInputs = seasonScoredDays.map((d) => ({
      id: runtime.proofIds[d],
      proofDate: ALL_DATES[d],
      sequence: Date.parse(createdFor(d)),
      status: 'scored' as const,
      mode: 'full' as const,
      score: m.scores[d],
    }));
    const seasonGrowthTiles = deriveGrowthTiles(seasonGrowthInputs);
    assert.equal(seasonGrowthTiles.length, seasonScoredDays.length, `${m.displayName}: one Season growth tile per scored proof`);
    const seasonGrowthById = new Map(seasonGrowthTiles.map((g) => [g.proofId, g.growthTile]));

    // History-day grid growth is documented as deriveGrowthTiles over all scored days (tile 1 for 5.0/5.0).
    const allGrowthInputs = scoredDays.map((d) => ({
      id: runtime.proofIds[d],
      proofDate: ALL_DATES[d],
      sequence: Date.parse(createdFor(d)),
      status: 'scored' as const,
      mode: 'full' as const,
      score: m.scores[d],
    }));
    const allGrowthTiles = deriveGrowthTiles(allGrowthInputs);
    assert.equal(allGrowthTiles.length, scoredDays.length, `${m.displayName}: one all-days growth tile per scored proof`);
    const allGrowthById = new Map(allGrowthTiles.map((g) => [g.proofId, g.growthTile]));

    const sourceByDay = new Map<number, string[]>();
    for (let d = 0; d < ALL_DATES.length; d += 1) {
      const date = ALL_DATES[d];
      const isHistory = d < HISTORY_OFFSET;
      const event: EventType = eventForProofDate(date);
      const day = m.days[d];
      const combo = comboForScore(m.scores[d]);
      const needWitness = isTanvi && date === vouch.vouchDate;
      const scored = !needWitness;
      const isBaseline = scored && !isHistory && d === firstSeasonScoredIndex;

      const sourceIndices = isHistory
        ? []
        : event === 'from_memory'
          ? scoredDays.filter((j) => j >= HISTORY_OFFSET && j < d)
          : event === 'before_after'
            ? [HISTORY_OFFSET]
            : [];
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
      const growthTile = isHistory
        ? allGrowthById.get(runtime.proofIds[d]) ?? 1
        : seasonGrowthById.get(runtime.proofIds[d]) ?? 1;
      const grid = scored
        ? {
            showUp: showUpTile('full', m.minutes[d], MINUTES_TARGET),
            evidence: combo[0],
            explain: combo[1],
            struggle: combo[2],
            growth: growthTile,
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

      if (photoDatesFor(m.key).includes(date)) {
        photoTargets.push({
          runtime,
          date,
          checkinId: runtime.checkinIds[d],
          path: practicePhotoPath(runtime.userId, date, runtime.checkinIds[d], 'jpg'),
        });
      }
    }

    // Ollie's Notebook: one entry per scored proof (history + Season); statuses follow the real rule.
    const entryInputs = scoredDays.map((d) => ({
      proofId: runtime.proofIds[d],
      proofDate: ALL_DATES[d],
      sequence: Date.parse(createdFor(d)),
      event: eventForProofDate(ALL_DATES[d]),
      title: m.days[d].notebookTitle,
    }));
    const transitionProofs = scoredDays.map((d) => ({
      id: runtime.proofIds[d],
      proofDate: ALL_DATES[d],
      sequence: Date.parse(createdFor(d)),
      event: eventForProofDate(ALL_DATES[d]),
      explain: comboForScore(m.scores[d])[1],
      sourceProofIds: sourceByDay.get(d) ?? [],
    }));
    const entries = deriveNotebookEntries(entryInputs, transitionProofs);
    assert.equal(entries.length, scoredDays.length, `${m.displayName}: notebook entry per scored proof`);
    for (const entry of entries) {
      assert.ok(entry.title.length >= 1 && entry.title.length <= 60, `${m.displayName}: notebook title <= 60 chars`);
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

  assert.equal(checkinRows.length, 56, '56 check-ins (8 members x 7 days)');
  assert.equal(proofRows.length, 56, '56 proofs (8 members x 7 days)');
  assert.equal(notebookRows.length, 55, '55 Notebook entries (56 proofs - 1 needs_witness)');
  assert.equal(photoTargets.length, 18, '18 practice photo uploads (8x2 + Riya/Aisha Day 2)');

  /* ---------- 6. Insert check-ins, upload photos, insert proofs, notebook ---------- */
  console.log('5) Inserting 56 check-ins...');
  await must('checkins insert', admin.from('checkins').insert(checkinRows));

  console.log(`6) Uploading 18 member practice photos to ${PRACTICE_PHOTO_BUCKET}...`);
  for (const target of photoTargets) {
    const bytes = photoBytesByKey.get(target.runtime.def.key);
    if (!bytes) throw new Error(`Missing photo bytes for ${target.runtime.def.displayName}`);
    const stored = await storePracticePhoto(admin, {
      userId: target.runtime.userId,
      proofDate: target.date,
      checkinId: target.checkinId,
      photo: { bytes, mime: 'image/jpeg' },
    });
    if (!stored) throw new Error(`Practice photo upload failed for check-in ${target.checkinId}`);
    assert.equal(stored.path, target.path, 'stored photo path must match checkins.photo_path convention');
    await must('photo_path update', admin.from('checkins').update({ photo_path: stored.path }).eq('id', target.checkinId));
  }

  console.log('7) Inserting 56 proofs (55 scored + 1 needs_witness)...');
  await must('proofs insert', admin.from('proofs').insert(proofRows));

  // Real Elo ledger: replay all 55 scored non-Bonus proofs chronologically.
  const eloProofs = [...proofRows]
    .filter((row) => row.status === 'scored' && row.is_bonus !== true)
    .sort(
      (a, b) =>
        String(a.proof_date).localeCompare(String(b.proof_date)) ||
        String(a.created_at).localeCompare(String(b.created_at)) ||
        String(a.user_id).localeCompare(String(b.user_id)),
    );
  let ratingsApplied = 0;
  for (const row of eloProofs) {
    const result = await applyProofRating(admin, String(row.id));
    if (result.applied) ratingsApplied += 1;
  }
  assert.equal(ratingsApplied, 55, 'all 55 scored demo proofs rated through the Elo ledger');
  console.log('   Elo ledger: 55 scored proofs rated (8 skill ratings)');

  console.log('8) Inserting 55 Notebook entries...');
  await must('notebook insert', admin.from('notebook_entries').insert(notebookRows));

  /* ---------- 7. Share cards + public snapshots (real createShareCard) ---------- */
  console.log('9) Creating Riya + Aisha Season Day-2 Proof Cards via createShareCard...');
  const riya = runtimes.find((r) => r.def.key === 'riya')!;
  const aisha = runtimes.find((r) => r.def.key === 'aisha')!;
  const tanvi = runtimes.find((r) => r.def.key === 'tanvi')!;
  const seasonDay2Index = HISTORY_OFFSET + 1;

  const riyaDay2ProofId = riya.proofIds[seasonDay2Index];
  const riyaDay2Quote = riya.def.days[seasonDay2Index].shareQuotes[0];
  const riyaCard = await createShareCard(riya.userId, riyaDay2ProofId, { quote: riyaDay2Quote, skillVisible: true }, admin);
  const riyaPublicCard = await getPublicShareCard(riyaCard.cardId, admin);
  assert.ok(riyaPublicCard, 'Riya public share card must resolve');
  assert.equal(riyaPublicCard!.skillName, 'Guitar');
  assert.equal(riyaPublicCard!.quote, riyaDay2Quote);
  assert.ok(riyaPublicCard!.practicePhotoUrl, 'Riya share card must expose the signed practice photo');
  assert.ok(riyaCard.url.startsWith(PRODUCTION_APP_URL), `Riya card URL must use the production app URL (got ${riyaCard.url})`);

  const aishaDay2ProofId = aisha.proofIds[seasonDay2Index];
  const aishaDay2Quote = aisha.def.days[seasonDay2Index].shareQuotes[0];
  const aishaCard = await createShareCard(aisha.userId, aishaDay2ProofId, { quote: aishaDay2Quote, skillVisible: true }, admin);
  const aishaPublicCard = await getPublicShareCard(aishaCard.cardId, admin);
  assert.ok(aishaPublicCard, 'Aisha public share card must resolve');
  assert.equal(aishaPublicCard!.skillName, 'Python');
  assert.equal(aishaPublicCard!.quote, aishaDay2Quote);
  assert.ok(aishaPublicCard!.practicePhotoUrl, 'Aisha share card must expose the signed practice photo');
  assert.ok(aishaCard.url.startsWith(PRODUCTION_APP_URL), `Aisha card URL must use the production app URL (got ${aishaCard.url})`);

  /* ---------- 8. Verify: queries + live service reads ---------- */
  console.log('10) Verifying counts, reads and the worked example...\n');
  const demoIds = runtimes.map((r) => r.userId);
  const proofDb = (await must<Array<{ id: string; user_id: string; status: string; proof_date: string; performance_score: number | string | null }>>(
    'proofs verify',
    admin.from('proofs').select('id, user_id, status, proof_date, performance_score').in('user_id', demoIds),
  ))!;
  const scoredProofs = proofDb.filter((p) => p.status === 'scored');
  const needsProofs = proofDb.filter((p) => p.status === 'needs_witness');
  assert.equal(proofDb.length, 56);
  assert.equal(scoredProofs.length, 55);
  assert.equal(needsProofs.length, 1);
  assert.equal(needsProofs[0].user_id, tanviId);
  assert.equal(needsProofs[0].proof_date, vouch.vouchDate);
  assert.equal(needsProofs[0].performance_score, null);

  const checkinCount = (await must<Array<{ id: string }>>('checkins verify', admin.from('checkins').select('id').in('user_id', demoIds)))!.length;
  assert.equal(checkinCount, 56);
  const notebookCount = (await must<Array<{ id: string }>>('notebook verify', admin.from('notebook_entries').select('id').in('user_id', demoIds)))!.length;
  assert.equal(notebookCount, 55);
  const witnessCount = (await must<Array<{ proof_id: string }>>('witnesses verify', admin.from('witnesses').select('proof_id').in('user_id', demoIds)))!.length;
  assert.equal(witnessCount, 0);
  const cards = (await must<Array<{ id: string }>>('cards verify', admin.from('share_cards').select('id').in('user_id', demoIds)))!;
  assert.equal(cards.length, 2);
  assert.deepEqual(new Set(cards.map((c) => c.id)), new Set([riyaCard.cardId, aishaCard.cardId]));
  const audioCount = (await must<Array<{ id: string }>>(
    'audio verify',
    admin.from('proofs').select('id').in('user_id', demoIds).not('audio_path', 'is', null),
  ))!.length;
  assert.equal(audioCount, 0);
  const counterCount = (await must<Array<{ user_id: string }>>('counters verify', admin.from('upload_counters').select('user_id').in('user_id', demoIds)))!.length;
  assert.equal(counterCount, 0);

  // Storage objects: exactly the 18 expected practice photos across the 8 members; no audio objects.
  let totalPhotoObjects = 0;
  for (const runtime of runtimes) {
    const expectedPaths = photoTargets.filter((t) => t.runtime.userId === runtime.userId).map((t) => t.path);
    const objects = await listObjectsRecursive(admin, PRACTICE_PHOTO_BUCKET, runtime.userId);
    assert.equal(objects.length, expectedPaths.length, `${runtime.def.displayName} must have exactly ${expectedPaths.length} practice photo object(s)`);
    for (const targetPath of expectedPaths) assert.ok(objects.includes(targetPath), `missing photo object ${targetPath}`);
    totalPhotoObjects += objects.length;
  }
  assert.equal(totalPhotoObjects, 18, '18 practice photo objects total');
  for (const bucket of ['proof-audio', 'tts-audio']) {
    for (const id of demoIds) {
      assert.equal((await listObjectsRecursive(admin, bucket, id)).length, 0, `${bucket} must be empty for demo users`);
    }
  }

  // Live reads.
  const overview = await getCrewOverview(riyaId, admin, now);
  assert.equal(overview.crew.name, CREW_NAME);
  assert.equal(overview.crew.memberCount, 8);
  assert.equal(overview.crew.role, 'admin');
  assert.equal(overview.members.length, 8);
  assert.equal(overview.feedLocked, false, 'Riya has a proof on the current Proof Day, so the feed is unlocked');
  assert.equal(overview.feed?.length, 8, 'feed shows all eight current-day proofs');
  const tanviFeed = overview.feed?.find((f) => f.userId === tanviId);
  const currentProofDate = proofDateFor(now);
  if (currentProofDate === vouch.vouchDate) {
    assert.ok(tanviFeed, 'Tanvi needs a proof on the current Proof Day for the Vouch demo');
    assert.equal(tanviFeed!.status, 'needs_witness');
    assert.equal(tanviFeed!.canVouch, true, 'Riya can Vouch for Tanvi');
    assert.equal(tanviFeed!.canCheer, true);
    assert.equal(tanviFeed!.canFlag, true);
    assert.ok(overview.feed!.every((item) => item.photoUrl), 'every current-day feed proof carries the signed Day-5 practice photo');
  }

  const skillNow = await getSkillOverview(riyaId, admin, now);
  assert.equal(skillNow.skill.name, 'Guitar');
  const skillDay5 = await getSkillOverview(riyaId, admin, DAY5_NOW);
  assert.equal(skillDay5.stats.proofQuality, 6.34);
  assert.equal(skillDay5.stats.proofsFull, 5);
  assert.equal(skillDay5.stats.totalMinutes, 120);
  assert.equal(skillDay5.stats.currentStreak, 7);
  assert.equal(skillDay5.stats.growthIndex, 0.5167);
  assert.equal(skillDay5.stats.consistency, 0.875);
  assert.equal(skillDay5.practiceLog.length, 5);
  assert.equal(skillDay5.notebook.length, 7);
  const signedPhotos = skillDay5.practiceLog.filter((entry) => entry.photoUrl);
  assert.equal(signedPhotos.length, 2, 'Riya Season Day-2 and Day-5 logs carry signed photos');
  assert.equal(skillDay5.practiceLog.sort((a, b) => a.proofDate.localeCompare(b.proofDate))[1].photoUrl !== null, true, 'Day-2 photo signs');

  const boot = await getBootstrap(riyaId, now, admin);
  assert.equal(boot.profile.displayName, 'Riya');
  assert.equal(boot.needsOnboarding, false);
  assert.ok(boot.today, 'bootstrap returns Today for Riya');
  assert.equal(boot.crew?.memberCount, 8);
  assert.equal(boot.skills?.length, 1);

  // Full-season worked example from the rows we just wrote (Tanvi's needs_witness proof treated as Vouched).
  {
    const rows = await fullSeasonLeagueFromDb(admin, crewId, MEMBERS);
    assertWorkedExampleDb(rows, 'post-seed full-season League');
  }

  // Other users / crews untouched.
  const usersAfter = await listAllAuthUsers(admin);
  const demoAfter = usersAfter.filter((u) => MEMBERS.some((m) => m.email === u.email)).map((u) => u.id).sort();
  assert.deepEqual(demoAfter, [...demoIds].sort(), 'exactly the eight demo users exist');
  const otherUsersAfter = usersAfter.filter((u) => !demoAfter.includes(u.id)).map((u) => u.id).sort();
  const missingOtherUsers = cleanup.otherUsersBefore.filter((id) => !otherUsersAfter.includes(id));
  assert.deepEqual(missingOtherUsers, [], 'pre-existing non-demo auth users must be untouched (new external signups may appear during seed)');
  const crewsAfter = (await must<Array<{ id: string; name: string; code: string; created_by: string | null }>>(
    'crews after',
    admin.from('crews').select('id, name, code, created_by'),
  ))!;
  const otherCrewsAfter = crewsAfter
    .filter((c) => c.id !== crewId)
    .map((c) => ({ id: c.id, name: c.name, code: c.code, created_by: c.created_by ?? null }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const otherCrewsBeforeSorted = [...cleanup.otherCrewsBefore].sort((a, b) => a.id.localeCompare(b.id));
  const otherCrewsAfterById = new Map(otherCrewsAfter.map((c) => [c.id, c]));
  for (const crewBefore of otherCrewsBeforeSorted) {
    assert.deepEqual(otherCrewsAfterById.get(crewBefore.id), crewBefore, `pre-existing non-demo crew ${crewBefore.id} must be untouched`);
  }
  assert.equal(crewsAfter.filter((c) => c.name === CREW_NAME).length, 1, 'exactly one Hostel Crew');

  /* ---------- 9. Summary ---------- */
  const invite = buildInvite(cleanup.chosenCode);
  const tanviVouchFullIndex = HISTORY_OFFSET + vouch.vouchIndex;
  const needsProofId = tanvi.proofIds[tanviVouchFullIndex];
  const tanviVouchScore = tanvi.def.scores[tanviVouchFullIndex];
  console.log('=== DEMO SEEDED (clean, unvouched) ===');
  console.log(`Crew:        ${CREW_NAME} - id ${crewId} - code ${cleanup.chosenCode}`);
  console.log(`Invite:      ${invite.url}`);
  console.log(`Login:       riya.demo@elo.app  (admin, primary)  - shared password: ${DEMO_PASSWORD}`);
  console.log('Accounts:    aisha.demo@elo.app - rohan.demo@elo.app - tanvi.demo@elo.app - kabir.demo@elo.app - meera.demo@elo.app - arjun.demo@elo.app - isha.demo@elo.app');
  for (const r of runtimes) {
    const scores = r.def.scores.join(', ');
    console.log(`  ${r.def.displayName.padEnd(5)} ${r.def.email.padEnd(20)} id=${r.userId} - ${r.def.skill} - scores [${scores}] - minutes [${r.def.minutes.join(', ')}]`);
  }
  console.log(`Vouch proof: Tanvi - ${vouch.vouchDate} (${eventForProofDate(vouch.vouchDate)}) - id ${needsProofId}`);
  console.log(`             ${appUrl}${PAGES.vouch(needsProofId)}`);
  console.log(`  Prism top tiers: [${comboForScore(tanviVouchScore).join(', ')}] -> Vouch scores ${tanviVouchScore} (${scoredProofs.length} scored + 1 needs_witness now)`);
  console.log(`Share card 1 (Riya):  ${riyaCard.url}`);
  console.log(`  cardId ${riyaCard.cardId} - quote "${riyaPublicCard!.quote}" - skill ${riyaPublicCard!.skillName} - photo signed: yes`);
  console.log(`Share card 2 (Aisha): ${aishaCard.url}`);
  console.log(`  cardId ${aishaCard.cardId} - quote "${aishaPublicCard!.quote}" - skill ${aishaPublicCard!.skillName} - photo signed: yes`);
  console.log(`  Riya text: ${riyaCard.text.replace(/\n/g, ' | ')}`);
  console.log(`  Aisha text: ${aishaCard.text.replace(/\n/g, ' | ')}`);
  console.log(`Riya Day-2 receipt: ${appUrl}${PAGES.receipt(riyaDay2ProofId)}`);
  console.log('');
  console.log(`Counts: users=8 - crew=1 (8 active members) - skills=8 - plans=8 - checkins=56 - proofs=56 (${scoredProofs.length} scored + ${needsProofs.length} needs_witness) - notebook=${notebookCount} - share_cards=2 - witnesses=0`);
  console.log(`Storage: ${PRACTICE_PHOTO_BUCKET} objects=${totalPhotoObjects} across 8 members (24th+29th all; 26th Riya+Aisha); proof-audio/tts-audio objects=0`);
  console.log(`Other data untouched: users=${otherUsersAfter.length}, crews=${otherCrewsAfter.length}`);
  console.log('');
  const rows = await fullSeasonLeagueFromDb(admin, crewId, MEMBERS);
  console.log('Full-season worked example (DB rows, Tanvi treated as Vouched; asOf 2026-12-29, includeAsOfDay=true):');
  for (const row of [...rows].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))) {
    console.log(
      `  #${row.rank} ${row.displayName.padEnd(5)} League ${row.leagueScore?.toFixed(1)} - growth ${row.growthIndex?.toFixed(4)} - quality ${row.quality?.toFixed(4)} - ` +
        `consistency ${row.consistency?.toFixed(4)}${row.mostImproved ? ' - Most Improved' : ''}`,
    );
  }
  console.log('');
  console.log(`Live getCrewOverview(Riya, now=${nowIso}; Proof Day ${overview.season.proofDate}, day ${overview.season.day}, ${overview.season.event}):`);
  console.log(`  League shown today: ${overview.league.rows.map((r) => `${r.displayName}=${r.leagueScore === null ? `${r.status}${r.eligible ? '' : ' (not eligible)'}` : r.leagueScore}`).join(', ')}`);
  console.log(`  League Most Improved: ${overview.league.mostImprovedUserIds.join(', ') || '(none yet)'}`);
  console.log(
    `  Today board: ranked=[${overview.todayBoard.ranked.map((e) => `#${e.rank} ${e.displayName} ${e.proofScore}`).join(', ')}] - ` +
      `baseline=[${overview.todayBoard.baselineToday.map((b) => `${b.displayName}${b.proofScore === null ? ' pending' : ` ${b.proofScore}`}`).join(', ')}] - ` +
      `pending=[${overview.todayBoard.pending.map((p) => p.displayName).join(', ')}] - rest=[${overview.todayBoard.rest.map((p) => p.displayName).join(', ')}]`,
  );
  console.log(`  Crew streak: ${overview.crewStreak.current} - today ${overview.crewStreak.todayState} (${overview.crewStreak.todaySubmitted}/${overview.crewStreak.todayScheduled}, need ${overview.crewStreak.todayRequired})`);
  console.log(`  Feed: ${overview.feedLocked ? 'locked' : `${overview.feed?.length ?? 0} item(s)`}${tanviFeed ? ` - Tanvi status=${tanviFeed.status} canVouch=${tanviFeed.canVouch}` : ''}`);
  console.log('');
  console.log(`Live getSkillOverview(Riya, now): ${skillNow.stats.proofsFull} proof(s) so far - total ${skillNow.stats.totalMinutes} min - ${skillNow.practiceLog.filter((e) => e.photoUrl).length} signed photo(s) visible today`);
  console.log(`Live getSkillOverview(Riya, as of 2026-12-29): quality ${skillDay5.stats.proofQuality} - growth ${skillDay5.stats.growthIndex} - consistency ${skillDay5.stats.consistency} - logs ${skillDay5.practiceLog.length} - notebook ${skillDay5.notebook.length} (${skillDay5.notebook.map((n) => n.status).join(', ')}) - photos ${signedPhotos.length}`);
  console.log(`Live getBootstrap(Riya, now): crew=${boot.crew?.name} (${boot.crew?.memberCount}) - needsOnboarding=${boot.needsOnboarding} - today.cta=${boot.today?.cta} - proof=${boot.today?.proof?.status ?? 'none'} - skills=${boot.skills?.length}`);
  console.log('');
  console.log(`Vouch demo proof id: ${needsProofId}`);
  console.log(`Next: bun scripts/verify-demo-seed.ts --vouch   (live Vouch as Riya, asserts 75.3 and all eight League rows)`);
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
