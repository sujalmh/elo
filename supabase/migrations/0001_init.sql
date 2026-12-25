-- Elo / Proofday — 0001 initial schema
-- Apply order: 0001_init.sql -> 0002_rls.sql -> 0003_functions.sql
--
-- Conventions
--   * All application state lives in schema `public`, keyed to auth.users(id).
--   * Timestamps are timestamptz (UTC). `proof_date` is a date in Asia/Kolkata with the 04:00 cutoff.
--   * Enums are text + CHECK constraints, mirrored from lib/domain/types.ts.
--   * Derived values (show-up, credit, streaks, boards, growth tile) are NOT stored; they are
--     recomputed in TypeScript on read from checkins / proofs / witnesses.
--   * gen_random_uuid() is core Postgres (>=13) on Supabase; no extension is installed here.
--   * No table has permissive RLS policies (see 0002_rls.sql). Access is service_role only.

-- ---------------------------------------------------------------------------
-- Shared trigger: keep updated_at fresh
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles (logical entity "users": identity profile, 1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null
    constraint profiles_display_name_len check (char_length(btrim(display_name)) between 2 and 24),
  ollie_lang text not null default 'en-IN'
    constraint profiles_ollie_lang_check check (
      ollie_lang in (
        'en-IN', 'hi-IN', 'bn-IN', 'gu-IN', 'kn-IN', 'ml-IN',
        'mr-IN', 'od-IN', 'pa-IN', 'ta-IN', 'te-IN'
      )
    ),
  -- Medallion colour token (lib/contracts.ts AvatarColor).
  avatar_color text not null default 'marigold'
    constraint profiles_avatar_color_check check (
      avatar_color in ('marigold', 'leaf', 'indigo', 'vermilion', 'sky', 'rose')
    ),
  timezone text not null default 'Asia/Kolkata'
    constraint profiles_timezone_len check (char_length(timezone) between 1 and 64),
  consent_at timestamptz,
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on column public.profiles.ollie_lang is 'One of the 11 Ollie language codes in lib/domain/types.ts (OLLIE_LANGUAGES).';
comment on column public.profiles.avatar_color is 'Medallion colour token in lib/contracts.ts AvatarColor; chosen/is set when the profile row is created.';
-- Practice photo upload is deferred (not P0): no photo columns on profiles, no photo on share_cards.

-- ---------------------------------------------------------------------------
-- crews + crew_members
-- ---------------------------------------------------------------------------
create table public.crews (
  id uuid primary key default gen_random_uuid(),
  name text not null
    constraint crews_name_len check (char_length(btrim(name)) between 2 and 24),
  -- 6 chars from the unambiguous uppercase alphabet (no 0/O, 1/I/L).
  code text not null unique
    constraint crews_code_format check (code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$'),
  timezone text not null default 'Asia/Kolkata'
    constraint crews_timezone_len check (char_length(timezone) between 1 and 64),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.crew_members (
  crew_id uuid not null references public.crews (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member'
    constraint crew_members_role_check check (role in ('admin', 'member')),
  active boolean not null default true,
  joined_at timestamptz not null default now(),
  constraint crew_members_pkey primary key (crew_id, user_id)
);

-- One active Crew per user. Inactive rows remain as history and allow re-joining a previous Crew.
create unique index crew_members_one_active on public.crew_members (user_id) where active;
-- Active roster / capacity count / admin-promotion ordering (earliest joined first).
create index crew_members_crew_active on public.crew_members (crew_id, joined_at) where active;
-- At most one admin per Crew, enforced by the RPCs (leave_crew promotes, create makes the creator admin).
create index crew_members_crew_admin on public.crew_members (crew_id) where active and role = 'admin';
-- Cascade lookup for account deletion (partial index above only covers active rows).
create index crew_members_user on public.crew_members (user_id);

-- ---------------------------------------------------------------------------
-- skills + habit_plans
-- ---------------------------------------------------------------------------
create table public.skills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null
    constraint skills_name_len check (char_length(btrim(name)) between 1 and 60),
  declared_level text not null
    constraint skills_declared_level_check check (declared_level in ('new', 'some', 'comfortable')),
  -- Shape = the `Ladder` object from lib/contracts.ts (camelCase keys, stored as-is):
  --   { "levels": [{ "n": 1..5, "title": "...", "canDo": ["...", "...", "..."], "exampleProof": "..." }],
  --     "starterTask": "...", "firstWeekPlan": "...", "cheatSheet": ["...", "...", "..."],
  --     "source": "ai" | "template" }
  -- 5 levels x 3 can-do statements per product spec §3.2.
  ladder_json jsonb not null
    constraint skills_ladder_is_object check (jsonb_typeof(ladder_json) = 'object'),
  focus_milestone text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

comment on column public.skills.ladder_json is 'Ollie ladder JSON, same shape as lib/contracts.ts Ladder: {levels:[{n,title,canDo[3],exampleProof}], starterTask, firstWeekPlan, cheatSheet[3], source}.';

-- One active skill per user.
create unique index skills_one_active on public.skills (user_id) where active;
create index skills_user on public.skills (user_id);

create table public.habit_plans (
  id uuid primary key default gen_random_uuid(),
  skill_id uuid not null references public.skills (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Postgres subscripts 1..7 = Sunday..Saturday, matching lib/contracts.ts `daysOfWeek[0..6]`
  -- where 0 = Sunday (JS Date#getDay() order). Exactly 7 entries, at least 2 true.
  -- Default Mon–Fri in JS order is [false,true,true,true,true,true,false].
  days_of_week boolean[] not null
    constraint habit_plans_days_shape check (
      array_ndims(days_of_week) = 1
      and array_length(days_of_week, 1) = 7
      and (
        coalesce(days_of_week[1], false)::int + coalesce(days_of_week[2], false)::int
        + coalesce(days_of_week[3], false)::int + coalesce(days_of_week[4], false)::int
        + coalesce(days_of_week[5], false)::int + coalesce(days_of_week[6], false)::int
        + coalesce(days_of_week[7], false)::int
      ) >= 2
    ),
  minutes_target int not null
    constraint habit_plans_minutes_target_check check (minutes_target between 5 and 120),
  -- 24h HH:MM in the 06:00–21:59 window (06:00..21:59 => hour 06..21).
  preferred_time text not null
    constraint habit_plans_preferred_time_format check (
      preferred_time ~ '^((0[6-9])|(1[0-9])|(2[0-1])):[0-5][0-9]$'
    ),
  if_then_text text not null
    constraint habit_plans_if_then_len check (char_length(btrim(if_then_text)) between 1 and 200),
  cue_after text,
  cue_place text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One plan per skill; changing the plan updates this row, replacing a skill creates a new skill.
  constraint habit_plans_skill_id_key unique (skill_id)
);

create index habit_plans_user on public.habit_plans (user_id);

-- ---------------------------------------------------------------------------
-- checkins (one per user per proof_date; created once/day)
-- ---------------------------------------------------------------------------
create table public.checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  skill_id uuid not null references public.skills (id) on delete cascade,
  proof_date date not null,
  mode text not null
    constraint checkins_mode_check check (mode in ('full', 'rescue')),
  is_bonus boolean not null default false,
  logged_minutes int not null
    constraint checkins_logged_minutes_check check (logged_minutes between 2 and 240),
  log_note text,
  -- Authoritative flag for the single post-void/rejected re-record allowance (proofs mirror it).
  re_record_used boolean not null default false,
  created_at timestamptz not null default now(),
  constraint checkins_one_per_day unique (user_id, proof_date),
  -- Bonus is always a full-mode practice on a rest day.
  constraint checkins_bonus_is_full check (not is_bonus or mode = 'full')
);

create index checkins_skill_id_idx on public.checkins (skill_id);

-- ---------------------------------------------------------------------------
-- proofs
-- ---------------------------------------------------------------------------
create table public.proofs (
  id uuid primary key default gen_random_uuid(),
  checkin_id uuid not null references public.checkins (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  crew_id uuid not null references public.crews (id) on delete cascade,
  issue_no int not null
    constraint proofs_issue_no_check check (issue_no >= 1),
  proof_date date not null,
  event_type text not null
    constraint proofs_event_type_check check (
      event_type in ('teach_it', 'tricky_bit', 'from_memory', 'remix', 'before_after')
    ),
  is_baseline boolean not null default false,
  is_bonus boolean not null default false,
  is_rescue boolean not null default false,
  -- Ordinal proof-audio upload for the proof day (1..3, matching upload_counters).
  attempt_no int
    constraint proofs_attempt_no_check check (attempt_no is null or attempt_no between 1 and 3),
  re_record_used boolean not null default false,
  status text not null default 'draft'
    constraint proofs_status_check check (
      status in (
        'draft', 'uploaded', 'transcribing', 'phase_a', 'awaiting_answer', 'scoring',
        'scored', 'needs_witness', 'rejected', 'failed', 'void'
      )
    ),
  error_code text,
  audio_path text,
  audio_seconds numeric
    constraint proofs_audio_seconds_check check (audio_seconds is null or audio_seconds > 0),
  audio_sha256 text
    constraint proofs_audio_sha256_format check (audio_sha256 is null or audio_sha256 ~* '^[0-9a-f]{64}$'),
  transcript text,
  transcript_lang text,
  recall_questions_json jsonb,
  source_proof_ids uuid[] not null default '{}',
  question_text text,
  question_native text,
  question_audio_path text,
  answer_transcript text,
  answer_audio_path text,
  phase_a_json jsonb,
  quotes_json jsonb,
  prism_json jsonb,
  -- Final Proof Score: multiples of 1.7 rounded to 1 dp, plus 6.0 for a capped Rescue.
  performance_score numeric
    constraint proofs_performance_score_check check (
      performance_score is null
      or performance_score in (0, 1.7, 3.3, 5.0, 6.0, 6.7, 8.3, 10.0)
    ),
  checks_json jsonb,
  grid_json jsonb,
  -- { evidence?: boolean, explain?: boolean, struggle?: boolean } — uncertain (neutral-1) check flags.
  uncertain_json jsonb,
  -- { ollieLine, perCheck: { evidence, explain, struggle }, beforeAfterNote: string|null } (contracts ReceiptFeedback).
  feedback_json jsonb,
  share_quotes_json jsonb,
  vouched_by uuid references auth.users (id) on delete set null,
  flag_count int not null default 0
    constraint proofs_flag_count_check check (flag_count >= 0),
  model_ids jsonb,
  request_ids jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  scored_at timestamptz
);

comment on table public.proofs is
  'One row per proof attempt. growth_tile is derived on read (architecture.md §5.5) and is not stored. '
  'status=failed/void/rejected rows are audit history and do not block a replacement attempt.';

-- One active proof per checkin. Discarded takes are marked failed/void before the replacement is inserted.
create unique index proofs_one_active on public.proofs (checkin_id)
  where status not in ('void', 'rejected', 'failed');
create index proofs_crew_issue on public.proofs (crew_id, issue_no);
create index proofs_user_date on public.proofs (user_id, proof_date);
create index proofs_crew_date on public.proofs (crew_id, proof_date);
create index proofs_status on public.proofs (status);
-- Duplicate-audio guard helper (non-unique: the duplicate definition excludes draft/failed/void/rejected,
-- so the exclusion is applied in the app query; this index makes it cheap).
create index proofs_user_audio_sha on public.proofs (user_id, audio_sha256)
  where audio_sha256 is not null;
-- Needed for ON DELETE CASCADE from checkins (the partial unique index does not cover excluded statuses).
create index proofs_checkin_id_idx on public.proofs (checkin_id);

-- ---------------------------------------------------------------------------
-- upload_counters (max 3 proof-audio uploads per user per proof day; incremented only via RPC)
-- ---------------------------------------------------------------------------
create table public.upload_counters (
  user_id uuid not null references auth.users (id) on delete cascade,
  proof_date date not null,
  proof_audio_uploads int not null default 0
    constraint upload_counters_count_check check (proof_audio_uploads between 0 and 3),
  updated_at timestamptz not null default now(),
  constraint upload_counters_pkey primary key (user_id, proof_date)
);

-- ---------------------------------------------------------------------------
-- recall_prompts (short-lived Cold Recall staging, TTL 15 min)
-- ---------------------------------------------------------------------------
create table public.recall_prompts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  checkin_id uuid not null references public.checkins (id) on delete cascade,
  questions_json jsonb not null,
  source_proof_ids uuid[] not null default '{}',
  question_audio_paths_json jsonb,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index recall_prompts_checkin on public.recall_prompts (checkin_id, created_at desc);
create index recall_prompts_user on public.recall_prompts (user_id);

-- ---------------------------------------------------------------------------
-- idempotency_keys (guards retries of POST /api/proofs and /answer; purged after 24h)
-- ---------------------------------------------------------------------------
create table public.idempotency_keys (
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null
    constraint idempotency_keys_key_len check (char_length(key) between 1 and 128),
  route text not null
    constraint idempotency_keys_route_len check (char_length(route) between 1 and 160),
  response_json jsonb,
  created_at timestamptz not null default now(),
  constraint idempotency_keys_pkey primary key (user_id, key, route)
);

-- ---------------------------------------------------------------------------
-- witnesses (Vouch / Flag; one action per Crewmate per proof)
-- ---------------------------------------------------------------------------
create table public.witnesses (
  proof_id uuid not null references public.proofs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null
    constraint witnesses_action_check check (action in ('vouch', 'flag')),
  reason text
    constraint witnesses_reason_check check (reason is null or reason in ('fake', 'irrelevant', 'unsafe', 'other')),
  created_at timestamptz not null default now(),
  constraint witnesses_pkey primary key (proof_id, user_id),
  -- Flags require a reason; vouches carry none.
  constraint witnesses_flag_needs_reason check (
    (action = 'flag' and reason is not null) or (action = 'vouch' and reason is null)
  )
);

create index witnesses_user on public.witnesses (user_id);

-- ---------------------------------------------------------------------------
-- notebook_entries (Ollie's Notebook; one entry per scored proof)
-- ---------------------------------------------------------------------------
create table public.notebook_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  proof_id uuid not null references public.proofs (id) on delete cascade,
  title text not null
    constraint notebook_entries_title_len check (char_length(btrim(title)) between 1 and 160),
  status text not null default 'learned'
    constraint notebook_entries_status_check check (status in ('learned', 'retained', 'needs_relearning')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notebook_entries_proof_id_key unique (proof_id)
);

create index notebook_entries_user on public.notebook_entries (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- share_cards (public Proof Card; opaque random id; one per proof; deleted on void)
--   Snapshot table: everything the public /share/[cardId] landing needs is copied here at
--   creation time, so later profile/skill/streak changes never alter an existing card.
--   The card row is deleted when its proof is voided/deleted or the account is deleted.
--   No skill_visible / skill join at read time: skill_name is stored only when the author
--   chose to show it, otherwise NULL. practicePhotoUrl is always null in P0 (photo deferred).
-- ---------------------------------------------------------------------------
create table public.share_cards (
  -- 16-char base64url from 96 bits CSPRNG (base64url randomBytes(12)); allow 12..32 chars.
  id text primary key
    constraint share_cards_id_format check (
      char_length(id) between 12 and 32 and id ~ '^[A-Za-z0-9_-]+$'
    ),
  proof_id uuid not null references public.proofs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Snapshot of the proof/receipt at card creation.
  issue_no int not null
    constraint share_cards_issue_no_check check (issue_no >= 1),
  proof_date date not null,
  event_type text not null
    constraint share_cards_event_type_check check (
      event_type in ('teach_it', 'tricky_bit', 'from_memory', 'remix', 'before_after')
    ),
  proof_score numeric not null
    constraint share_cards_proof_score_check check (
      proof_score in (0, 1.7, 3.3, 5.0, 6.0, 6.7, 8.3, 10.0)
    ),
  capped boolean not null default false,
  is_rescue boolean not null default false,
  is_baseline boolean not null default false,
  -- ProofGrid { showUp, evidence, explain, struggle, growth } (0..2 each).
  grid_json jsonb not null
    constraint share_cards_grid_is_object check (jsonb_typeof(grid_json) = 'object'),
  -- UncertainFlags { evidence?, explain?, struggle? }; null when none.
  uncertain_json jsonb,
  streak int not null
    constraint share_cards_streak_check check (streak >= 0),
  -- Custom quotes are capped at 80 chars by the app; verbatim 105B quotes may be a little longer.
  card_quote text not null
    constraint share_cards_quote_len check (char_length(btrim(card_quote)) between 1 and 240),
  -- Snapshot of the author's display name at creation time.
  sharer_name text not null
    constraint share_cards_sharer_name_len check (char_length(btrim(sharer_name)) between 2 and 24),
  -- Snapshot of the visible skill name; NULL when the author hid it or has no active skill.
  skill_name text,
  -- "Beat k of Crewmates?"; both NULL for Baseline/Rescue cards (and when of = 0).
  beat_k int,
  beat_of int,
  created_at timestamptz not null default now(),
  constraint share_cards_proof_id_key unique (proof_id),
  constraint share_cards_beat_pair check ((beat_k is null) = (beat_of is null)),
  constraint share_cards_beat_range check (
    beat_k is null or (beat_k >= 0 and beat_of >= 1 and beat_k <= beat_of)
  )
);

create index share_cards_user on public.share_cards (user_id);

-- ---------------------------------------------------------------------------
-- reactions (P0: cheer only)
-- ---------------------------------------------------------------------------
create table public.reactions (
  proof_id uuid not null references public.proofs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null
    constraint reactions_kind_check check (kind in ('cheer')),
  created_at timestamptz not null default now(),
  constraint reactions_pkey primary key (proof_id, user_id, kind)
);

create index reactions_user on public.reactions (user_id);

-- ---------------------------------------------------------------------------
-- analytics_events (whitelisted names + server-derived props only; 90-day retention)
-- ---------------------------------------------------------------------------
create table public.analytics_events (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete set null,
  name text not null
    constraint analytics_events_name_len check (char_length(name) between 1 and 80),
  props_json jsonb not null default '{}'::jsonb
    constraint analytics_events_props_is_object check (jsonb_typeof(props_json) = 'object'),
  created_at timestamptz not null default now()
);

create index analytics_events_name_created on public.analytics_events (name, created_at desc);
create index analytics_events_user on public.analytics_events (user_id) where user_id is not null;

-- ---------------------------------------------------------------------------
-- api_usage (one row per Sarvam call; cost dashboard + debugging; 90-day retention)
-- ---------------------------------------------------------------------------
create table public.api_usage (
  id bigint generated always as identity primary key,
  request_id text,
  user_id uuid references auth.users (id) on delete set null,
  proof_id uuid references public.proofs (id) on delete set null,
  route text,
  provider text,
  model text,
  input_tokens int
    constraint api_usage_input_tokens_check check (input_tokens is null or input_tokens >= 0),
  output_tokens int
    constraint api_usage_output_tokens_check check (output_tokens is null or output_tokens >= 0),
  chars int
    constraint api_usage_chars_check check (chars is null or chars >= 0),
  audio_seconds numeric
    constraint api_usage_audio_seconds_check check (audio_seconds is null or audio_seconds >= 0),
  latency_ms int
    constraint api_usage_latency_ms_check check (latency_ms is null or latency_ms >= 0),
  estimated_cost_inr numeric(10, 4)
    constraint api_usage_cost_check check (estimated_cost_inr is null or estimated_cost_inr >= 0),
  status text,
  http_status int,
  error_code text,
  created_at timestamptz not null default now()
);

create index api_usage_created on public.api_usage (created_at desc);
create index api_usage_user_created on public.api_usage (user_id, created_at desc);
create index api_usage_proof on public.api_usage (proof_id) where proof_id is not null;

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger habit_plans_set_updated_at
  before update on public.habit_plans
  for each row execute function public.set_updated_at();

create trigger proofs_set_updated_at
  before update on public.proofs
  for each row execute function public.set_updated_at();

create trigger upload_counters_set_updated_at
  before update on public.upload_counters
  for each row execute function public.set_updated_at();

create trigger notebook_entries_set_updated_at
  before update on public.notebook_entries
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Profile-on-signup trigger
--   display_name: raw_user_meta_data->>'display_name' (trimmed, 2..24), fallback to the
--                 email local part, fallback 'Learner'.
--   consent_at:   raw_user_meta_data->>'consent_at' cast to timestamptz; NULL if missing/invalid.
--   avatar_color: raw_user_meta_data->>'avatar_color' if one of the six tokens, else a stable
--                 pick from the new user's UUID (last byte mod 6) so Crewmates get varied medallions.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_consent timestamptz;
  v_color text;
  v_colors text[] := array['marigold', 'leaf', 'indigo', 'vermilion', 'sky', 'rose'];
begin
  v_name := btrim(coalesce(new.raw_user_meta_data ->> 'display_name', ''));

  if char_length(v_name) < 2 then
    v_name := btrim(split_part(coalesce(new.email, ''), '@', 1));
  end if;

  if char_length(v_name) < 2 then
    v_name := 'Learner';
  end if;

  v_name := left(v_name, 24);

  v_consent := null;
  begin
    v_consent := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'consent_at', '')), '')::timestamptz;
  exception
    when others then
      v_consent := null;
  end;

  v_color := coalesce(new.raw_user_meta_data ->> 'avatar_color', '');
  if not (v_color = any (v_colors)) then
    v_color := v_colors[1 + (get_byte(uuid_send(new.id), 15) % 6)];
  end if;

  insert into public.profiles (id, display_name, avatar_color, consent_at)
  values (new.id, v_name, v_color, v_consent)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
