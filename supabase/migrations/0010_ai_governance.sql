-- Elo — 0010 AI governance, caches and rate limits
-- Apply after 0009_season_anchor.sql. Additive and idempotent (safe to re-run).
--
-- * ai_budget_holds + ai_budget_reserve / release_ai_budget_hold: atomic per-user and
--   global Proof-Day AI budget holds (temporary reservations released in a finally block).
-- * rate_limits + check_rate_limit: shared fixed-window rate limiter for serverless instances.
-- * tts_cache: content-addressed Bulbul audio cache (key = sha256(model|language|speaker|text)).
-- * ladder_cache: AI ladder cache with a bounded lifetime (templates are never cached).
-- * reading_recommendation_cache: persistent deterministic Reading recommendations by
--   user + shelf/Crew fingerprint with expiry.
-- * api_usage.meta jsonb: small whitelisted observability primitives (never transcripts).
--
-- RLS is enabled with zero policies; anon/authenticated/PUBLIC lose all access; service_role
-- keeps access, matching 0002_rls.sql and 0006/0007/0009. Runtime code fails open if any of
-- these objects has not been applied yet.

-- ---------------------------------------------------------------------------
-- 1. api_usage observability metadata (additive, never required by old rows)
-- ---------------------------------------------------------------------------
alter table public.api_usage
  add column if not exists meta jsonb;

comment on column public.api_usage.meta is
  'Small whitelisted primitives for AI telemetry (attempt, repair, schema_valid, model_role, cache, phase). Never transcripts, prompts, audio or secrets.';

do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conname = 'api_usage_meta_is_object'
       and conrelid = 'public.api_usage'::regclass
  ) then
    alter table public.api_usage
      add constraint api_usage_meta_is_object
      check (meta is null or jsonb_typeof(meta) = 'object');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Atomic AI budget holds
-- ---------------------------------------------------------------------------
create table if not exists public.ai_budget_holds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete cascade,
  route text not null default '',
  kind text not null default 'chat',
  amount_inr numeric(12, 4) not null default 0
    constraint ai_budget_holds_amount_check check (amount_inr >= 0),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  released_at timestamptz
);

create index if not exists ai_budget_holds_user_window
  on public.ai_budget_holds (user_id, created_at desc);
create index if not exists ai_budget_holds_active_expiry
  on public.ai_budget_holds (expires_at)
  where released_at is null;
create index if not exists ai_budget_holds_created
  on public.ai_budget_holds (created_at);

comment on table public.ai_budget_holds is
  'Short-lived reservations used for atomic Proof-Day AI budget/quota accounting; released when the call ends and expired by retention.';

-- ---------------------------------------------------------------------------
-- 3. Shared fixed-window rate limiter
-- ---------------------------------------------------------------------------
create table if not exists public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  count int not null default 0
    constraint rate_limits_count_check check (count >= 0),
  reset_at timestamptz not null,
  updated_at timestamptz not null default now(),
  constraint rate_limits_pkey primary key (key, window_start)
);

create index if not exists rate_limits_reset_at on public.rate_limits (reset_at);

comment on table public.rate_limits is
  'Server-side fixed-window counters (key, window_start) shared across serverless instances.';

-- ---------------------------------------------------------------------------
-- 4. Content-addressed TTS / ladder / reading recommendation caches
-- ---------------------------------------------------------------------------
create table if not exists public.tts_cache (
  key text primary key
    constraint tts_cache_key_format check (key ~ '^[0-9a-f]{64}$'),
  model text not null,
  language_code text not null,
  speaker text not null,
  audio_path text not null,
  chars int not null default 0
    constraint tts_cache_chars_check check (chars >= 0),
  use_count int not null default 1
    constraint tts_cache_use_count_check check (use_count >= 0),
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);

create index if not exists tts_cache_last_used on public.tts_cache (last_used_at);
create index if not exists tts_cache_created on public.tts_cache (created_at);

comment on table public.tts_cache is
  'Content-addressed Bulbul audio cache; key = sha256(model|language_code|speaker|text), path = tts/cache/<key>.mp3.';

create table if not exists public.ladder_cache (
  cache_key text primary key,
  ladder_json jsonb not null
    constraint ladder_cache_ladder_is_object check (jsonb_typeof(ladder_json) = 'object'),
  source text not null default 'ai'
    constraint ladder_cache_source_check check (source in ('ai', 'template')),
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);

create index if not exists ladder_cache_created on public.ladder_cache (created_at);

comment on table public.ladder_cache is
  'AI-generated onboarding ladders only (deterministic templates are never cached); rows older than 30 days are purged.';

create table if not exists public.reading_recommendation_cache (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  fingerprint text not null,
  recommendations_json jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint reading_recommendation_cache_unique unique (user_id, fingerprint)
);

create index if not exists reading_recommendation_cache_expiry
  on public.reading_recommendation_cache (expires_at);
create index if not exists reading_recommendation_cache_user
  on public.reading_recommendation_cache (user_id, expires_at desc);

comment on table public.reading_recommendation_cache is
  'Persistent deterministic Reading recommendation results per user + shelf/Crew fingerprint with an expiry.';

-- ---------------------------------------------------------------------------
-- 5. RPCs (security definer, search_path pinned)
-- ---------------------------------------------------------------------------
create or replace function public.release_ai_budget_hold(
  p_hold_id uuid,
  p_now timestamptz default now()
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int := 0;
begin
  if p_hold_id is null then
    return false;
  end if;

  update public.ai_budget_holds
     set released_at = p_now
   where id = p_hold_id
     and released_at is null;

  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

create or replace function public.ai_budget_reserve(
  p_user_id uuid,
  p_kind text,
  p_amount_inr numeric,
  p_daily_budget_inr numeric,
  p_global_budget_inr numeric,
  p_daily_request_limit int,
  p_route text,
  p_window_start timestamptz,
  p_now timestamptz default now()
)
returns table (
  allowed boolean,
  hold_id uuid,
  reason text,
  spent_inr numeric,
  request_count int
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_amount numeric := greatest(coalesce(p_amount_inr, 0), 0);
  v_window_start timestamptz := coalesce(p_window_start, now() - interval '1 day');
  v_now timestamptz := coalesce(p_now, now());
  v_user_spent numeric := 0;
  v_global_spent numeric := 0;
  v_requests int := 0;
  v_hold_id uuid;
  v_kind text := left(coalesce(nullif(btrim(p_kind), ''), 'chat'), 32);
begin
  -- Serialize global and per-user reservations in a fixed order to avoid overshoot/deadlocks.
  perform pg_advisory_xact_lock(hashtextextended('elo_ai_budget_global', 0));
  if p_user_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('elo_ai_budget_user:' || p_user_id::text, 0));
  end if;

  if p_user_id is not null then
    select coalesce(sum(estimated_cost_inr), 0)
      into v_user_spent
      from public.api_usage
     where user_id = p_user_id
       and created_at >= v_window_start;

    select v_user_spent + coalesce(sum(amount_inr), 0)
      into v_user_spent
      from public.ai_budget_holds
     where user_id = p_user_id
       and released_at is null
       and expires_at > v_now
       and created_at >= v_window_start;

    select count(*)::int
      into v_requests
      from public.ai_budget_holds
     where user_id = p_user_id
       and created_at >= v_window_start;
  end if;

  select coalesce(sum(estimated_cost_inr), 0)
    into v_global_spent
    from public.api_usage
   where created_at >= v_window_start;

  select v_global_spent + coalesce(sum(amount_inr), 0)
    into v_global_spent
    from public.ai_budget_holds
   where released_at is null
     and expires_at > v_now
     and created_at >= v_window_start;

  if p_global_budget_inr is not null and v_global_spent + v_amount > p_global_budget_inr then
    return query select false, null::uuid, 'budget_guard'::text, v_global_spent, v_requests;
    return;
  end if;

  if p_user_id is not null
     and p_daily_request_limit is not null
     and v_requests >= greatest(p_daily_request_limit, 0) then
    return query select false, null::uuid, 'user_quota_guard'::text, v_user_spent, v_requests;
    return;
  end if;

  if p_user_id is not null
     and p_daily_budget_inr is not null
     and v_user_spent + v_amount > p_daily_budget_inr then
    return query select false, null::uuid, 'user_budget_guard'::text, v_user_spent, v_requests;
    return;
  end if;

  if p_user_id is null then
    return query select true, null::uuid, null::text, v_global_spent, v_requests;
    return;
  end if;

  insert into public.ai_budget_holds (user_id, route, kind, amount_inr, expires_at, created_at)
  values (p_user_id, left(coalesce(p_route, ''), 160), v_kind, v_amount, v_now + interval '15 minutes', v_now)
  returning id into v_hold_id;

  return query select true, v_hold_id, null::text, v_user_spent, v_requests + 1;
end;
$$;

create or replace function public.check_rate_limit(
  p_key text,
  p_limit int,
  p_window_seconds int,
  p_now timestamptz default now()
)
returns table (
  allowed boolean,
  remaining int,
  retry_after_sec int,
  limit_value int
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window_sec int := greatest(coalesce(p_window_seconds, 60), 1);
  v_limit int := greatest(coalesce(p_limit, 0), 0);
  v_now timestamptz := coalesce(p_now, now());
  v_window_start timestamptz;
  v_reset_at timestamptz;
  v_count int := 0;
begin
  if p_key is null or btrim(p_key) = '' then
    return query select false, 0, v_window_sec, v_limit;
    return;
  end if;

  v_window_start := to_timestamp(
    (floor(extract(epoch from v_now) / v_window_sec::numeric) * v_window_sec::numeric)::double precision
  );
  v_reset_at := v_window_start + make_interval(secs => v_window_sec);

  insert into public.rate_limits as rl (key, window_start, count, reset_at, updated_at)
  values (left(p_key, 400), v_window_start, 1, v_reset_at, v_now)
  on conflict (key, window_start) do update
    set count = rl.count + 1,
        reset_at = excluded.reset_at,
        updated_at = excluded.updated_at
  returning rl.count into v_count;

  return query select
    (v_count <= v_limit),
    greatest(v_limit - v_count, 0),
    case
      when v_count > v_limit then greatest(1, ceil(extract(epoch from (v_reset_at - v_now))))::int
      else 0
    end,
    v_limit;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. updated_at / touch helpers (kept optional for runtime best-effort writes)
-- ---------------------------------------------------------------------------
create or replace function public.touch_tts_cache(p_key text, p_now timestamptz default now())
returns void
language sql
security definer
set search_path = public
as $$
  update public.tts_cache
     set last_used_at = coalesce(p_now, now()),
         use_count = use_count + 1
   where key = p_key;
$$;

create or replace function public.touch_ladder_cache(p_cache_key text, p_now timestamptz default now())
returns void
language sql
security definer
set search_path = public
as $$
  update public.ladder_cache
     set last_used_at = coalesce(p_now, now())
   where cache_key = p_cache_key;
$$;

-- ---------------------------------------------------------------------------
-- 7. Deny-all RLS + privilege lockdown (service_role only)
-- ---------------------------------------------------------------------------
alter table public.ai_budget_holds enable row level security;
alter table public.rate_limits enable row level security;
alter table public.tts_cache enable row level security;
alter table public.ladder_cache enable row level security;
alter table public.reading_recommendation_cache enable row level security;

revoke all on public.ai_budget_holds from public, anon, authenticated;
revoke all on public.rate_limits from public, anon, authenticated;
revoke all on public.tts_cache from public, anon, authenticated;
revoke all on public.ladder_cache from public, anon, authenticated;
revoke all on public.reading_recommendation_cache from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;

grant all on public.ai_budget_holds to service_role;
grant all on public.rate_limits to service_role;
grant all on public.tts_cache to service_role;
grant all on public.ladder_cache to service_role;
grant all on public.reading_recommendation_cache to service_role;
grant all on all sequences in schema public to service_role;

revoke all on function public.release_ai_budget_hold(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.ai_budget_reserve(uuid, text, numeric, numeric, numeric, int, text, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.check_rate_limit(text, int, int, timestamptz) from public, anon, authenticated;
revoke all on function public.touch_tts_cache(text, timestamptz) from public, anon, authenticated;
revoke all on function public.touch_ladder_cache(text, timestamptz) from public, anon, authenticated;

grant execute on function public.release_ai_budget_hold(uuid, timestamptz) to service_role;
grant execute on function public.ai_budget_reserve(uuid, text, numeric, numeric, numeric, int, text, timestamptz, timestamptz) to service_role;
grant execute on function public.check_rate_limit(text, int, int, timestamptz) to service_role;
grant execute on function public.touch_tts_cache(text, timestamptz) to service_role;
grant execute on function public.touch_ladder_cache(text, timestamptz) to service_role;
