-- Elo — 0006 activities, call reminders and contact consent
-- Apply after 0005_skill_catalogue_elo.sql.
--
-- * `activities` is one unified model for individual skill activities (materialized from each
--   skill's own habit plan per Proof Day, or created one-off) and Crew group activities.
-- * `activity_participants` stores each member's in/out/later response (null = no response yet).
-- * `activity_call_jobs` queues initial + snooze callbacks for Sarvam Voice Agents Instant
--   Outbound (max 3 callbacks per activity/user). No transcript/recording is ever stored.
-- * `contact_settings` stores optional phone + explicit call consent + global reminder toggle.
-- * RLS is enabled with zero policies; anon/authenticated/PUBLIC lose all access; service_role only.

-- ---------------------------------------------------------------------------
-- 1. Activities
-- ---------------------------------------------------------------------------
create table if not exists public.activities (
  id uuid primary key default gen_random_uuid(),
  kind text not null
    constraint activities_kind_check check (kind in ('skill', 'group')),
  owner_user_id uuid not null references auth.users (id) on delete cascade,
  crew_id uuid references public.crews (id) on delete cascade,
  skill_id uuid references public.skills (id) on delete cascade,
  title text not null
    constraint activities_title_len check (char_length(btrim(title)) between 1 and 60),
  note text
    constraint activities_note_len check (note is null or char_length(note) <= 240),
  starts_at timestamptz not null,
  duration_minutes int
    constraint activities_duration_check check (duration_minutes is null or duration_minutes between 1 and 1440),
  call_reminder boolean not null default false,
  call_lead_minutes int not null default 0
    constraint activities_call_lead_check check (call_lead_minutes between 0 and 120),
  source text not null default 'manual'
    constraint activities_source_check check (source in ('scheduled', 'manual', 'crew')),
  -- IST Proof Day used for idempotent materialization of scheduled skill activities.
  activity_date date,
  created_by uuid references auth.users (id) on delete set null,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint activities_shape_check check (
    -- Scheduled skill activities carry their IST activity_date (idempotent materialization);
    -- one-off manual skill activities leave it null.
    (kind = 'skill' and skill_id is not null and (source <> 'scheduled' or activity_date is not null))
    or (kind = 'group' and crew_id is not null and skill_id is null and activity_date is null)
  )
);

-- Idempotent materialization: one active materialized skill activity per owner/skill/day.
create unique index if not exists activities_skill_slot
  on public.activities (owner_user_id, skill_id, activity_date)
  where kind = 'skill' and cancelled_at is null;
create index if not exists activities_crew_starts_at
  on public.activities (crew_id, starts_at)
  where crew_id is not null;
create index if not exists activities_owner_starts_at
  on public.activities (owner_user_id, starts_at);
create index if not exists activities_starts_at on public.activities (starts_at);

-- ---------------------------------------------------------------------------
-- 2. Participants and their responses
-- ---------------------------------------------------------------------------
create table if not exists public.activity_participants (
  activity_id uuid not null references public.activities (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- null = no response yet
  response text
    constraint activity_participants_response_check check (response is null or response in ('in', 'out', 'later')),
  responded_at timestamptz,
  responded_via text
    constraint activity_participants_via_check check (responded_via is null or responded_via in ('app', 'call')),
  snooze_minutes int
    constraint activity_participants_snooze_check check (snooze_minutes is null or snooze_minutes in (10, 15, 30)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint activity_participants_pkey primary key (activity_id, user_id)
);

create index if not exists activity_participants_user on public.activity_participants (user_id, activity_id);

-- ---------------------------------------------------------------------------
-- 3. Call reminder jobs (initial + snooze callbacks, max 3 callbacks per activity/user)
-- ---------------------------------------------------------------------------
create table if not exists public.activity_call_jobs (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null
    constraint activity_call_jobs_kind_check check (kind in ('initial', 'snooze')),
  attempt_no int not null
    constraint activity_call_jobs_attempt_check check (attempt_no between 1 and 3),
  scheduled_for timestamptz not null,
  status text not null default 'scheduled'
    constraint activity_call_jobs_status_check check (
      status in ('scheduled', 'dialing', 'completed', 'no_answer', 'busy', 'failed', 'skipped', 'cancelled')
    ),
  provider text not null default 'sarvam'
    constraint activity_call_jobs_provider_len check (char_length(provider) between 1 and 32),
  provider_attempt_id text,
  provider_interaction_id text,
  intent text
    constraint activity_call_jobs_intent_check check (intent is null or intent in ('do_now', 'later', 'skip', 'unclear')),
  snooze_minutes int
    constraint activity_call_jobs_snooze_check check (snooze_minutes is null or snooze_minutes between 10 and 30),
  duration_seconds numeric
    constraint activity_call_jobs_duration_check check (duration_seconds is null or duration_seconds >= 0),
  error_code text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint activity_call_jobs_slot unique (activity_id, user_id, kind, attempt_no)
);

create index if not exists activity_call_jobs_due
  on public.activity_call_jobs (status, scheduled_for);
create index if not exists activity_call_jobs_activity_user
  on public.activity_call_jobs (activity_id, user_id);
create index if not exists activity_call_jobs_attempt
  on public.activity_call_jobs (provider_attempt_id)
  where provider_attempt_id is not null;

-- ---------------------------------------------------------------------------
-- 4. Contact settings (optional phone + explicit consent + global toggle)
-- ---------------------------------------------------------------------------
create table if not exists public.contact_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  phone_e164 text
    constraint contact_settings_phone_format check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  call_consent_at timestamptz,
  call_consent_version text,
  call_reminders_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 5. updated_at triggers
-- ---------------------------------------------------------------------------
drop trigger if exists activities_set_updated_at on public.activities;
create trigger activities_set_updated_at
  before update on public.activities
  for each row execute function public.set_updated_at();

drop trigger if exists activity_participants_set_updated_at on public.activity_participants;
create trigger activity_participants_set_updated_at
  before update on public.activity_participants
  for each row execute function public.set_updated_at();

drop trigger if exists activity_call_jobs_set_updated_at on public.activity_call_jobs;
create trigger activity_call_jobs_set_updated_at
  before update on public.activity_call_jobs
  for each row execute function public.set_updated_at();

drop trigger if exists contact_settings_set_updated_at on public.contact_settings;
create trigger contact_settings_set_updated_at
  before update on public.contact_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. Atomic due-job claim RPC (cron worker; SKIP LOCKED avoids double dialing)
-- ---------------------------------------------------------------------------
create or replace function public.claim_activity_call_jobs(
  p_limit int default 20,
  p_now timestamptz default now()
)
returns setof public.activity_call_jobs
language sql
security definer
set search_path = public
as $$
  with due as (
    select id
      from public.activity_call_jobs
     where status = 'scheduled'
       and scheduled_for <= p_now
     order by scheduled_for asc, id asc
     limit greatest(least(coalesce(p_limit, 20), 100), 1)
     for update skip locked
  )
  update public.activity_call_jobs as j
     set status = 'dialing',
         started_at = p_now,
         updated_at = now()
    from due
   where j.id = due.id
  returning j.*;
$$;

-- ---------------------------------------------------------------------------
-- 7. Deny-all RLS + privilege lockdown (service_role only)
-- ---------------------------------------------------------------------------
alter table public.activities enable row level security;
alter table public.activity_participants enable row level security;
alter table public.activity_call_jobs enable row level security;
alter table public.contact_settings enable row level security;

revoke all on public.activities from public, anon, authenticated;
revoke all on public.activity_participants from public, anon, authenticated;
revoke all on public.activity_call_jobs from public, anon, authenticated;
revoke all on public.contact_settings from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;

grant all on public.activities to service_role;
grant all on public.activity_participants to service_role;
grant all on public.activity_call_jobs to service_role;
grant all on public.contact_settings to service_role;
grant all on all sequences in schema public to service_role;

revoke all on function public.claim_activity_call_jobs(int, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_activity_call_jobs(int, timestamptz) to service_role;
