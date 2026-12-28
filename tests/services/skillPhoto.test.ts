// Service-level tests for latest practice photo URLs on shelf SkillSummary rows.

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
  it('uses the latest practice photo per skill and signs chosen paths in one batch call', async () => {
    const shelf = [shelfEntry('skill-guitar', 'Guitar'), shelfEntry('skill-reading', 'Reading')];
    const latestPath = 'user-1/2026-12-27/checkin-late.jpg';
    const { admin, selected, signedCalls } = fakeAdmin({
      checkins: [
        checkin({ id: 'c1', skill_id: 'skill-guitar', proof_date: '2026-12-25', photo_path: 'user-1/2026-12-25/c1.jpg' }),
        checkin({
          id: 'c2',
          skill_id: 'skill-guitar',
          proof_date: '2026-12-27',
          photo_path: 'user-1/2026-12-27/checkin-early.jpg',
          created_at: '2026-12-27T08:00:00.000Z',
        }),
        checkin({
          id: 'c3',
          skill_id: 'skill-guitar',
          proof_date: '2026-12-27',
          photo_path: latestPath,
          created_at: '2026-12-27T12:00:00.000Z',
        }),
        checkin({ id: 'c4', skill_id: 'skill-reading', proof_date: '2026-12-27', photo_path: null }),
        checkin({ id: 'c5', skill_id: 'skill-reading', proof_date: '2026-12-26', photo_path: '   ' }),
      ],
    });
    const summaries = await buildSkillSummaries(USER, admin, NOW, preload(shelf));
    const guitar = summaries.find((summary) => summary.name === 'Guitar')!;
    const reading = summaries.find((summary) => summary.name === 'Reading')!;
    expect(guitar.photoUrl).toBe(`https://signed.test/${latestPath}?token=test`);
    expect(reading.photoUrl).toBeNull();
    expect(signedCalls).toEqual([{ bucket: 'practice-photos', paths: [latestPath], ttl: 3600 }]);
    expect(selected.some((entry) => entry.startsWith('checkins:') && entry.includes('photo_path') && entry.includes('created_at'))).toBe(true);
  });

  it('returns photoUrl null without failing when signing fails', async () => {
    const shelf = [shelfEntry('skill-guitar', 'Guitar'), shelfEntry('skill-reading', 'Reading')];
    const { admin, signedCalls } = fakeAdmin({
      signingFails: true,
      checkins: [
        checkin({
          id: 'c1',
          skill_id: 'skill-guitar',
          proof_date: '2026-12-27',
          photo_path: 'user-1/2026-12-27/c1.jpg',
        }),
      ],
    });
    const summaries = await buildSkillSummaries(USER, admin, NOW, preload(shelf));
    expect(summaries.find((summary) => summary.name === 'Guitar')?.photoUrl).toBeNull();
    expect(summaries.find((summary) => summary.name === 'Reading')?.photoUrl).toBeNull();
    expect(signedCalls).toHaveLength(1);
  });
});
