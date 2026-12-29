// Service-level tests for the Crew overview feed visibility (in-memory fake admin; no network/DB).

import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getCrewOverview } from '@/lib/services/crewOverview';

const VIEWER = 'user-viewer';
const MATE = 'user-mate';
const CREW = 'crew-1';
const NOW = new Date('2026-12-28T10:00:00+05:30');
const PROOF_DATE = '2026-12-28';

type Filters = Array<[string, unknown]>;
type FakeResult = { data: unknown; error: null };

function fakeAdmin(
  options: {
    mateProof?: boolean;
    matePhotoPath?: string | null;
    signingFails?: boolean;
    extraCheckins?: Array<Record<string, unknown>>;
  } = {},
) {
  const includeProof = options.mateProof !== false;
  const signedCalls: Array<{ bucket: string; paths: string[]; ttl: number }> = [];
  const members = [
    { user_id: VIEWER, role: 'member', joined_at: '2026-12-01T09:00:00.000Z', active: true },
    { user_id: MATE, role: 'admin', joined_at: '2026-12-02T09:00:00.000Z', active: true },
  ];
  const profiles = [
    { id: VIEWER, display_name: 'Viewer', avatar_color: 'sky', active_skill_id: 'skill-viewer', season_anchor_date: '2026-12-25' },
    { id: MATE, display_name: 'Mate', avatar_color: 'leaf', active_skill_id: 'skill-mate', season_anchor_date: '2026-12-25' },
  ];
  const plans = {
    days_of_week: [true, true, true, true, true, true, true],
    minutes_target: 20,
  };
  const skills = [
    { id: 'skill-viewer', user_id: VIEWER, name: 'Guitar', habit_plans: { skill_id: 'skill-viewer', ...plans } },
    { id: 'skill-mate', user_id: MATE, name: 'Workout', habit_plans: { skill_id: 'skill-mate', ...plans } },
  ];
  const checkins = [
    ...(includeProof
      ? [
          {
            id: 'checkin-mate',
            user_id: MATE,
            skill_id: 'skill-mate',
            proof_date: PROOF_DATE,
            mode: 'full',
            is_bonus: false,
            logged_minutes: 20,
            log_note: null,
            photo_path: options.matePhotoPath ?? null,
            created_at: `${PROOF_DATE}T05:00:00.000Z`,
          },
        ]
      : []),
    ...(options.extraCheckins ?? []),
  ];
  const proofs = includeProof
    ? [
        {
          id: 'proof-mate',
          checkin_id: 'checkin-mate',
          user_id: MATE,
          crew_id: CREW,
          issue_no: 4,
          proof_date: PROOF_DATE,
          event_type: 'teach_it',
          is_baseline: false,
          is_bonus: false,
          is_rescue: false,
          status: 'needs_witness',
          error_code: null,
          audio_path: null,
          audio_seconds: 20,
          transcript: 'Today I did twenty push-ups and noticed my form.',
          question_audio_path: null,
          question_text: 'What did you notice?',
          answer_audio_path: null,
          answer_transcript: 'My form got better.',
          phase_a_json: null,
          quotes_json: null,
          prism_json: null,
          performance_score: null,
          checks_json: null,
          grid_json: null,
          uncertain_json: null,
          feedback_json: null,
          share_quotes_json: null,
          vouched_by: null,
          flag_count: 0,
          created_at: `${PROOF_DATE}T05:00:00.000Z`,
          scored_at: null,
          source_proof_ids: null,
        },
      ]
    : [];

  const tableData = (table: string, filters: Filters): FakeResult => {
    if (table === 'crew_members') {
      return {
        data: { crew_id: CREW, role: 'member', crews: { id: CREW, name: 'Test Crew', code: 'ABC123', crew_members: members } },
        error: null,
      };
    }
    if (table === 'profiles') {
      const wanted = filters.find(([column]) => column === 'id')?.[1];
      const list = Array.isArray(wanted) ? profiles.filter((row) => wanted.includes(row.id)) : profiles;
      return { data: list, error: null };
    }
    if (table === 'skills') return { data: skills, error: null };
    if (table === 'proofs') return { data: proofs, error: null };
    if (table === 'checkins') return { data: checkins, error: null };
    if (table === 'witnesses' || table === 'reactions') return { data: [], error: null };
    return { data: [], error: null };
  };

  const from = (table: string) => {
    const filters: Filters = [];
    const run = async (): Promise<FakeResult> => tableData(table, filters);
    const builder = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filters.push([column, value]);
        return builder;
      },
      in: (column: string, values: unknown[]) => {
        filters.push([column, values]);
        return builder;
      },
      order: () => builder,
      gte: () => builder,
      lte: () => builder,
      maybeSingle: async () => {
        const result = await run();
        return { data: Array.isArray(result.data) ? result.data[0] ?? null : result.data, error: result.error };
      },
      then: (onFulfilled?: (value: FakeResult) => unknown, onRejected?: (reason: unknown) => unknown) =>
        run().then(onFulfilled, onRejected),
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
  const admin = { from, storage } as unknown as SupabaseClient;
  return { admin, signedCalls };
}

describe('getCrewOverview feed visibility', () => {
  it('shows a crewmate update to a viewer who has not posted a proof today', async () => {
    const { admin, signedCalls } = fakeAdmin({ mateProof: true });
    const overview = await getCrewOverview(VIEWER, admin, NOW);
    expect(overview.season.proofDate).toBe(PROOF_DATE);
    expect(overview.feedLocked).toBe(false);
    expect(overview.feed).not.toBeNull();
    expect(overview.feed).toHaveLength(1);
    expect(overview.feed![0]).toMatchObject({
      proofId: 'proof-mate',
      userId: MATE,
      isMe: false,
      status: 'needs_witness',
      canVouch: true,
      canFlag: true,
      canCheer: true,
      photoUrl: null,
    });
    expect(signedCalls).toEqual([]);
    expect(overview.todayBoard.baselineToday.some((member) => member.userId === VIEWER)).toBe(true);
  });

  it('signs the check-in practice photo for a feed item in one batch call', async () => {
    const path = 'user-mate/2026-12-28/checkin-mate.jpg';
    const { admin, signedCalls } = fakeAdmin({ mateProof: true, matePhotoPath: path });
    const overview = await getCrewOverview(VIEWER, admin, NOW);
    expect(overview.feedLocked).toBe(false);
    expect(overview.feed).toHaveLength(1);
    expect(overview.feed![0]?.photoUrl).toBe(`https://signed.test/${path}?token=test`);
    expect(signedCalls).toEqual([{ bucket: 'practice-photos', paths: [path], ttl: 3600 }]);
  });

  it('keeps the feed working with photoUrl null when photo signing fails', async () => {
    const path = 'user-mate/2026-12-28/checkin-mate.jpg';
    const { admin } = fakeAdmin({ mateProof: true, matePhotoPath: path, signingFails: true });
    const overview = await getCrewOverview(VIEWER, admin, NOW);
    expect(overview.feedLocked).toBe(false);
    expect(overview.feed).toHaveLength(1);
    expect(overview.feed![0]?.photoUrl).toBeNull();
  });

  it('returns an empty non-null feed and feedLocked false when nobody has posted yet', async () => {
    const { admin } = fakeAdmin({ mateProof: false });
    const overview = await getCrewOverview(VIEWER, admin, NOW);
    expect(overview.feedLocked).toBe(false);
    expect(overview.feed).toEqual([]);
    expect(overview.practiceFeed).toEqual([]);
  });
});

describe('getCrewOverview practiceFeed', () => {
  it('shows today practice logs not already in the proof feed, newest first', async () => {
    const { admin } = fakeAdmin({
      mateProof: true,
      extraCheckins: [
        {
          id: 'checkin-viewer-new',
          user_id: VIEWER,
          skill_id: 'skill-viewer',
          proof_date: PROOF_DATE,
          mode: 'rescue',
          is_bonus: true,
          logged_minutes: 15,
          log_note: 'Slow chord changes',
          photo_path: null,
          created_at: `${PROOF_DATE}T06:30:00.000Z`,
        },
        {
          id: 'checkin-viewer-old',
          user_id: VIEWER,
          skill_id: 'skill-viewer',
          proof_date: PROOF_DATE,
          mode: 'full',
          is_bonus: false,
          logged_minutes: 25,
          log_note: null,
          photo_path: null,
          created_at: `${PROOF_DATE}T05:30:00.000Z`,
        },
        {
          id: 'checkin-yesterday',
          user_id: VIEWER,
          skill_id: 'skill-viewer',
          proof_date: '2026-12-27',
          mode: 'full',
          is_bonus: false,
          logged_minutes: 30,
          log_note: 'Old log',
          photo_path: null,
          created_at: '2026-12-27T05:00:00.000Z',
        },
      ],
    });
    const overview = await getCrewOverview(VIEWER, admin, NOW);
    expect(overview.feed).toHaveLength(1);
    expect(overview.practiceFeed).toHaveLength(2);
    expect(overview.practiceFeed!.map((item) => item.checkinId)).toEqual([
      'checkin-viewer-new',
      'checkin-viewer-old',
    ]);
    expect(overview.practiceFeed![0]).toEqual({
      checkinId: 'checkin-viewer-new',
      userId: VIEWER,
      displayName: 'Viewer',
      avatarColor: 'sky',
      skillName: 'Guitar',
      isMe: true,
      proofDate: PROOF_DATE,
      minutes: 15,
      note: 'Slow chord changes',
      photoUrl: null,
      mode: 'rescue',
      isBonus: true,
      createdAt: `${PROOF_DATE}T06:30:00.000Z`,
    });
  });

  it('excludes checkins for users outside the active crew', async () => {
    const { admin } = fakeAdmin({
      mateProof: false,
      extraCheckins: [
        {
          id: 'checkin-outsider',
          user_id: 'user-outsider',
          skill_id: 'skill-viewer',
          proof_date: PROOF_DATE,
          mode: 'full',
          is_bonus: false,
          logged_minutes: 20,
          log_note: 'Not in this crew',
          photo_path: null,
          created_at: `${PROOF_DATE}T06:00:00.000Z`,
        },
      ],
    });
    const overview = await getCrewOverview(VIEWER, admin, NOW);
    expect(overview.practiceFeed).toEqual([]);
  });

  it('signs feed and practice photos in one batch and carries minutes/note/photo', async () => {
    const feedPath = 'user-mate/2026-12-28/checkin-mate.jpg';
    const practicePath = 'user-viewer/2026-12-28/checkin-viewer.jpg';
    const { admin, signedCalls } = fakeAdmin({
      mateProof: true,
      matePhotoPath: feedPath,
      extraCheckins: [
        {
          id: 'checkin-viewer',
          user_id: VIEWER,
          skill_id: 'skill-viewer',
          proof_date: PROOF_DATE,
          mode: 'full',
          is_bonus: false,
          logged_minutes: 35,
          log_note: 'Scales then chords',
          photo_path: practicePath,
          created_at: `${PROOF_DATE}T06:00:00.000Z`,
        },
      ],
    });
    const overview = await getCrewOverview(VIEWER, admin, NOW);
    expect(overview.feed![0]?.photoUrl).toBe(`https://signed.test/${feedPath}?token=test`);
    expect(overview.practiceFeed).toHaveLength(1);
    expect(overview.practiceFeed![0]).toMatchObject({
      checkinId: 'checkin-viewer',
      minutes: 35,
      note: 'Scales then chords',
      photoUrl: `https://signed.test/${practicePath}?token=test`,
    });
    expect(signedCalls).toEqual([
      { bucket: 'practice-photos', paths: [feedPath, practicePath], ttl: 3600 },
    ]);
  });
});
