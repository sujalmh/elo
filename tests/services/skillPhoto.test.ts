// Service-level tests for today's practice photo URL on shelf SkillSummary rows.

import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Profile, Skill } from '@/lib/contracts';
import {
  buildSkillSummaries,
  type SkillSummaryCheckinRow,
  type SkillSummariesPreload,
  type SkillWithPlan,
} from '@/lib/services/profiles';

const USER = 'user-1';
const TODAY = '2026-12-28';
const NOW = new Date('2026-12-28T10:00:00+05:30');
const PLAN = {
  id: 'plan-1',
  daysOfWeek: [true, true, true, true, true, true, true],
  minutesTarget: 20,
  preferredTime: '19:30',
  ifThenText: 'If I sit down, then I will practise 20 min.',
  cueAfter: '',
  cuePlace: '',
};

function shelfEntry(id: string, name: string): SkillWithPlan {
  const ladder = {
    source: 'template' as const,
    starterTask: 'Try one thing.',
    firstWeekPlan: 'Practise daily.',
    cheatSheet: ['One', 'Two', 'Three'] as [string, string, string],
    levels: ([1, 2, 3, 4, 5] as const).map((n) => ({
      n,
      title: `Level ${n}`,
      canDo: [`Level ${n} one.`, `Level ${n} two.`, `Level ${n} three.`] as [string, string, string],
      exampleProof: 'Show it.',
    })),
  };
  const skill: Skill = {
    id,
    name,
    declaredLevel: 'some',
    ladder,
    focusMilestone: 'One small step',
    active: true,
  };
  return {
    skill,
    plan: { ...PLAN, id: `plan-${id}` },
    catalogueId: null,
  };
}

function fakeAdmin(options: { checkins: SkillSummaryCheckinRow[]; signingFails?: boolean }) {
  const selected: string[] = [];
  const signedCalls: Array<{ bucket: string; paths: string[]; ttl: number }> = [];
  const from = (table: string) => {
    const builder = {
      select: (columns: string) => {
        selected.push(`${table}:${columns}`);
        return builder;
      },
      eq: () => builder,
      in: () => builder,
      then: (onFulfilled?: (value: { data: unknown; error: null }) => unknown, onRejected?: (reason: unknown) => unknown) =>
        Promise.resolve({ data: options.checkins, error: null }).then(onFulfilled, onRejected),
    };
    return builder;
  };
  const storage = {
    from: (bucket: string) => ({
      createSignedUrls: async (paths: string[], ttl: number) => {
        signedCalls.push({ bucket, paths, ttl });
        if (options.signingFails) return { data: null, error: { message: 'signing failed' } };
        return {
          data: paths.map((path) => ({ path, signedUrl: `https://signed.test/${path}?token=test` })),
          error: null,
        };
      },
    }),
  };
  return { admin: { from, storage } as unknown as SupabaseClient, selected, signedCalls };
}

function preload(shelf: SkillWithPlan[]): SkillSummariesPreload {
  const profile: Profile = {
    id: USER,
    displayName: 'Riya',
    ollieLang: 'en-IN',
    avatarColor: 'marigold',
    activeSkillId: shelf[0]?.skill.id ?? null,
    onboardedAt: '2026-12-20T10:00:00.000Z',
    createdAt: '2026-12-20T09:00:00.000Z',
  };
  return {
    profile,
    shelf,
    proofs: [],
    catalogueIds: shelf.map(() => null),
    eloByCatalogue: new Map(),
  };
}

function checkin(overrides: Partial<SkillSummaryCheckinRow> & Pick<SkillSummaryCheckinRow, 'id' | 'skill_id' | 'proof_date'>): SkillSummaryCheckinRow {
  return {
    logged_minutes: 20,
    is_bonus: false,
    photo_path: null,
    created_at: `${overrides.proof_date}T09:00:00.000Z`,
    ...overrides,
  };
}

describe('buildSkillSummaries practice photos', () => {
  it("uses today's latest same-day photo per skill and ignores older days", async () => {
    const shelf = [
      shelfEntry('skill-guitar', 'Guitar'),
      shelfEntry('skill-reading', 'Reading'),
      shelfEntry('skill-python', 'Python'),
    ];
    const todayLatePath = `user-1/${TODAY}/checkin-late.jpg`;
    const { admin, selected, signedCalls } = fakeAdmin({
      checkins: [
        checkin({ id: 'c1', skill_id: 'skill-guitar', proof_date: '2026-12-25', photo_path: 'user-1/2026-12-25/c1.jpg' }),
        checkin({
          id: 'c2',
          skill_id: 'skill-guitar',
          proof_date: '2026-12-27',
          photo_path: 'user-1/2026-12-27/yesterday.jpg',
          created_at: '2026-12-27T12:00:00.000Z',
        }),
        checkin({
          id: 'c3',
          skill_id: 'skill-guitar',
          proof_date: TODAY,
          photo_path: `user-1/${TODAY}/checkin-early.jpg`,
          created_at: `${TODAY}T08:00:00.000Z`,
        }),
        checkin({
          id: 'c4',
          skill_id: 'skill-guitar',
          proof_date: TODAY,
          photo_path: todayLatePath,
          created_at: `${TODAY}T12:00:00.000Z`,
        }),
        // Reading has a photo only from an earlier day -> null today.
        checkin({
          id: 'c5',
          skill_id: 'skill-reading',
          proof_date: '2026-12-27',
          photo_path: 'user-1/2026-12-27/reading.jpg',
        }),
        // Python has a check-in today but no photo -> null.
        checkin({ id: 'c6', skill_id: 'skill-python', proof_date: TODAY, photo_path: null }),
        checkin({ id: 'c7', skill_id: 'skill-python', proof_date: TODAY, photo_path: '   ' }),
      ],
    });
    const summaries = await buildSkillSummaries(USER, admin, NOW, preload(shelf));
    const guitar = summaries.find((summary) => summary.name === 'Guitar')!;
    const reading = summaries.find((summary) => summary.name === 'Reading')!;
    const python = summaries.find((summary) => summary.name === 'Python')!;
    expect(guitar.photoUrl).toBe(`https://signed.test/${todayLatePath}?token=test`);
    expect(reading.photoUrl).toBeNull();
    expect(python.photoUrl).toBeNull();
    expect(signedCalls).toEqual([{ bucket: 'practice-photos', paths: [todayLatePath], ttl: 3600 }]);
    expect(selected.some((entry) => entry.startsWith('checkins:') && entry.includes('photo_path') && entry.includes('created_at'))).toBe(true);
  });

  it('returns photoUrl null without failing when signing fails or no photo exists today', async () => {
    const shelf = [
      shelfEntry('skill-guitar', 'Guitar'),
      shelfEntry('skill-reading', 'Reading'),
      shelfEntry('skill-python', 'Python'),
    ];
    const todayPath = `user-1/${TODAY}/checkin-guitar.jpg`;
    const { admin, signedCalls } = fakeAdmin({
      signingFails: true,
      checkins: [
        checkin({ id: 'c1', skill_id: 'skill-guitar', proof_date: TODAY, photo_path: todayPath }),
        checkin({
          id: 'c2',
          skill_id: 'skill-reading',
          proof_date: '2026-12-27',
          photo_path: 'user-1/2026-12-27/reading.jpg',
        }),
        checkin({ id: 'c3', skill_id: 'skill-python', proof_date: TODAY, photo_path: null }),
      ],
    });
    const summaries = await buildSkillSummaries(USER, admin, NOW, preload(shelf));
    expect(summaries.find((summary) => summary.name === 'Guitar')?.photoUrl).toBeNull();
    expect(summaries.find((summary) => summary.name === 'Reading')?.photoUrl).toBeNull();
    expect(summaries.find((summary) => summary.name === 'Python')?.photoUrl).toBeNull();
    expect(signedCalls).toEqual([{ bucket: 'practice-photos', paths: [todayPath], ttl: 3600 }]);
  });
});
