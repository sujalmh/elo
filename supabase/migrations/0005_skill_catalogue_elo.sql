-- Elo — 0005 global skill catalogue, Elo ratings and rating ledger
-- Apply after 0004_multiskill_photos_voice.sql.
--
-- * `skill_catalogue` is the global canonical skill identity (slug/name/theme/icon).
-- * `skills.catalogue_id` links a learner's shelf skill to its global catalogue row.
-- * `skill_ratings` stores one Elo-style rating per (user, catalogue skill): base 1000,
--   floor 100, K=32, updated only through the ledger RPC.
-- * `skill_rating_changes` is the idempotency ledger: unique proof_id (one rated proof → one change).
--   Rated proofs = status 'scored' AND is_bonus = false (full, Baseline, Rescue capped, Vouched).
-- * RLS is enabled with zero policies + anon/authenticated revoked (BFF service-role only).

-- ---------------------------------------------------------------------------
-- 1. Global skill catalogue
-- ---------------------------------------------------------------------------
create table if not exists public.skill_catalogue (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    constraint skill_catalogue_slug_format check (
      slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and char_length(slug) between 1 and 80
    ),
  name text not null
    constraint skill_catalogue_name_len check (char_length(btrim(name)) between 1 and 60),
  theme_key text not null
    constraint skill_catalogue_theme_check check (
      theme_key in ('marigold', 'indigo', 'vermilion', 'leaf', 'sky', 'rose')
    ),
  icon_key text not null
    constraint skill_catalogue_icon_check check (
      icon_key in ('guitar', 'python', 'upsc', 'cooking', 'fitness', 'tamil', 'music', 'art', 'book', 'custom')
    ),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Link each shelf skill to its global catalogue identity.
alter table public.skills
  add column if not exists catalogue_id uuid references public.skill_catalogue (id) on delete set null;
create index if not exists skills_catalogue_id_idx on public.skills (catalogue_id);

-- ---------------------------------------------------------------------------
-- 2. Per-user, per-skill Elo rating
-- ---------------------------------------------------------------------------
create table if not exists public.skill_ratings (
  user_id uuid not null references auth.users (id) on delete cascade,
  catalogue_id uuid not null references public.skill_catalogue (id) on delete cascade,
  rating numeric(8, 2) not null default 1000
    constraint skill_ratings_rating_floor check (rating >= 100),
  proofs_count int not null default 0
    constraint skill_ratings_proofs_count_check check (proofs_count >= 0),
  last_delta numeric(7, 2) not null default 0,
  updated_at timestamptz not null default now(),
  constraint skill_ratings_pkey primary key (user_id, catalogue_id)
);

-- Leaderboard order: rating desc, proofs_count desc, user_id asc.
create index if not exists skill_ratings_leaderboard_idx
  on public.skill_ratings (catalogue_id, rating desc, proofs_count desc, user_id asc);
create index if not exists skill_ratings_user_idx on public.skill_ratings (user_id);

-- ---------------------------------------------------------------------------
-- 3. Idempotency ledger: one row per rated proof
-- ---------------------------------------------------------------------------
create table if not exists public.skill_rating_changes (
  id bigint generated always as identity primary key,
  proof_id uuid not null references public.proofs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  catalogue_id uuid not null references public.skill_catalogue (id) on delete cascade,
  rating_before numeric(8, 2) not null,
  rating_after numeric(8, 2) not null,
  delta numeric(7, 2) not null,
  expected numeric(6, 4) not null,
  performance numeric(6, 4) not null,
  k_factor numeric(6, 2) not null,
  created_at timestamptz not null default now(),
  constraint skill_rating_changes_proof_id_key unique (proof_id)
);

create index if not exists skill_rating_changes_user_cat_idx
  on public.skill_rating_changes (user_id, catalogue_id, created_at);
create index if not exists skill_rating_changes_cat_idx
  on public.skill_rating_changes (catalogue_id);

-- ---------------------------------------------------------------------------
-- 4. updated_at triggers (public.set_updated_at created in 0001)
-- ---------------------------------------------------------------------------
drop trigger if exists skill_catalogue_set_updated_at on public.skill_catalogue;
create trigger skill_catalogue_set_updated_at
  before update on public.skill_catalogue
  for each row execute function public.set_updated_at();

drop trigger if exists skill_ratings_set_updated_at on public.skill_ratings;
create trigger skill_ratings_set_updated_at
  before update on public.skill_ratings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 5. Atomic, idempotent rating application RPC
--    Inserts the ledger row (unique proof_id) and updates skill_ratings in one
--    transaction. Replays with the same proof return applied=false (no change).
--    If the stored rating no longer equals p_rating_before (a concurrent proof
--    changed it), raises 'rating_conflict' so the caller recomputes and retries.
--    Any exception rolls back both ledger + rating (no silent corruption).
-- ---------------------------------------------------------------------------
create or replace function public.record_skill_rating_change(
  p_proof_id uuid,
  p_user_id uuid,
  p_catalogue_id uuid,
  p_rating_before numeric,
  p_rating_after numeric,
  p_delta numeric,
  p_expected numeric,
  p_performance numeric,
  p_k_factor numeric
)
returns table (applied boolean, rating_after numeric, proofs_count int)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted int;
  v_row public.skill_ratings%rowtype;
begin
  if p_proof_id is null or p_user_id is null or p_catalogue_id is null
     or p_rating_before is null or p_rating_after is null or p_delta is null then
    raise exception 'invalid_argument' using errcode = 'P0001';
  end if;

  insert into public.skill_rating_changes (
    proof_id, user_id, catalogue_id, rating_before, rating_after,
    delta, expected, performance, k_factor
  )
  values (
    p_proof_id, p_user_id, p_catalogue_id, p_rating_before, p_rating_after,
    p_delta, p_expected, p_performance, p_k_factor
  )
  on conflict (proof_id) do nothing;

  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    -- Already rated earlier: idempotent replay, never touch the rating again.
    select * into v_row
      from public.skill_ratings
     where user_id = p_user_id and catalogue_id = p_catalogue_id;
    return query select false, coalesce(v_row.rating, 1000::numeric), coalesce(v_row.proofs_count, 0);
    return;
  end if;

  select * into v_row
    from public.skill_ratings
   where user_id = p_user_id and catalogue_id = p_catalogue_id
   for update;

  if not found then
    insert into public.skill_ratings (user_id, catalogue_id, rating, proofs_count, last_delta, updated_at)
    values (p_user_id, p_catalogue_id, p_rating_after, 1, p_delta, now());
    return query select true, p_rating_after::numeric, 1;
    return;
  end if;

  if v_row.rating <> p_rating_before then
    raise exception 'rating_conflict' using errcode = 'P0001';
  end if;

  update public.skill_ratings
     set rating = p_rating_after,
         proofs_count = v_row.proofs_count + 1,
         last_delta = p_delta,
         updated_at = now()
   where user_id = p_user_id and catalogue_id = p_catalogue_id;

  return query select true, p_rating_after::numeric, v_row.proofs_count + 1;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Deny-all RLS + privilege lockdown (second fence; service_role only)
-- ---------------------------------------------------------------------------
alter table public.skill_catalogue enable row level security;
alter table public.skill_ratings enable row level security;
alter table public.skill_rating_changes enable row level security;

revoke all on public.skill_catalogue from public, anon, authenticated;
revoke all on public.skill_ratings from public, anon, authenticated;
revoke all on public.skill_rating_changes from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;

grant all on public.skill_catalogue to service_role;
grant all on public.skill_ratings to service_role;
grant all on public.skill_rating_changes to service_role;
grant all on all sequences in schema public to service_role;

revoke all on function public.record_skill_rating_change(
  uuid, uuid, uuid, numeric, numeric, numeric, numeric, numeric, numeric
) from public, anon, authenticated;
grant execute on function public.record_skill_rating_change(
  uuid, uuid, uuid, numeric, numeric, numeric, numeric, numeric, numeric
) to service_role;
