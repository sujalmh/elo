-- Elo — 0007 Reading inside the Reading skill
-- Apply after 0005_skill_catalogue_elo.sql (and any order relative to 0006; both additive).
--
-- * `book_cache`: Open Library + manual book metadata cache (`provider_key` = Open Library
--   work key like `/works/OL...W`, or a random manual id).
-- * `reading_entries`: one row per book on a user's Reading shelf (want / reading / finished),
--   progress, 1–5 rating and short review note. Attached to the user's Reading shelf skill.
-- * `reading_sessions`: logged pages / minutes / note per Proof Day (no photo in P0).
-- * `profiles.share_reading` (default true, Crew-visible opt-out) and
--   `profiles.share_reading_public` (default false, explicit opt-in for the public Proof Card).
-- * `checkins.reading_entry_id`: optional book context attached to a Reading practice log.
-- * `share_cards.reading_json`: snapshot of the public reading context; read back ONLY while the
--   author's `share_reading_public` is still true.
-- * RLS enabled with zero policies; anon/authenticated/PUBLIC lose all access; service_role only.

-- ---------------------------------------------------------------------------
-- 1. Book metadata cache
-- ---------------------------------------------------------------------------
create table if not exists public.book_cache (
  id uuid primary key default gen_random_uuid(),
  provider text not null
    constraint book_cache_provider_check check (provider in ('openlibrary', 'manual')),
  provider_key text not null
    constraint book_cache_provider_key_len check (char_length(btrim(provider_key)) between 1 and 200),
  title text not null
    constraint book_cache_title_len check (char_length(btrim(title)) between 1 and 240),
  authors text[] not null default '{}',
  cover_url text,
  page_count int
    constraint book_cache_page_count_check check (page_count is null or page_count between 1 and 20000),
  isbn13 text,
  subjects text[] not null default '{}',
  first_publish_year int,
  raw_json jsonb,
  fetched_at timestamptz not null default now(),
  constraint book_cache_provider_key unique (provider, provider_key)
);

create index if not exists book_cache_fetched_at on public.book_cache (fetched_at);

-- ---------------------------------------------------------------------------
-- 2. Reading entries (shelf)
-- ---------------------------------------------------------------------------
create table if not exists public.reading_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  skill_id uuid not null references public.skills (id) on delete cascade,
  book_id uuid references public.book_cache (id) on delete set null,
  title text not null
    constraint reading_entries_title_len check (char_length(btrim(title)) between 1 and 200),
  authors text[] not null default '{}',
  cover_url text,
  total_pages int
    constraint reading_entries_total_pages_check check (total_pages is null or total_pages between 1 and 20000),
  current_page int not null default 0
    constraint reading_entries_current_page_check check (current_page >= 0),
  status text not null default 'want'
    constraint reading_entries_status_check check (status in ('want', 'reading', 'finished')),
  rating int
    constraint reading_entries_rating_check check (rating is null or rating between 1 and 5),
  review_note text
    constraint reading_entries_review_note_len check (review_note is null or char_length(review_note) <= 500),
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reading_entries_current_le_total check (total_pages is null or current_page <= total_pages)
);

-- One shelf entry per cached book per user (manual entries have distinct book ids).
create unique index if not exists reading_entries_user_book
  on public.reading_entries (user_id, book_id)
  where book_id is not null;
create index if not exists reading_entries_user_status
  on public.reading_entries (user_id, status, updated_at desc);
create index if not exists reading_entries_skill
  on public.reading_entries (skill_id);

-- ---------------------------------------------------------------------------
-- 3. Reading sessions (logged pages / minutes / note per Proof Day)
-- ---------------------------------------------------------------------------
create table if not exists public.reading_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  entry_id uuid not null references public.reading_entries (id) on delete cascade,
  proof_date date not null,
  pages int not null
    constraint reading_sessions_pages_check check (pages between 1 and 5000),
  minutes int
    constraint reading_sessions_minutes_check check (minutes is null or minutes between 1 and 1440),
  note text
    constraint reading_sessions_note_len check (note is null or char_length(note) <= 200),
  checkin_id uuid references public.checkins (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists reading_sessions_user_date
  on public.reading_sessions (user_id, proof_date);
create index if not exists reading_sessions_entry
  on public.reading_sessions (entry_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 4. Privacy flags + check-in / share-card reading context
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists share_reading boolean not null default true,
  add column if not exists share_reading_public boolean not null default false;

comment on column public.profiles.share_reading is
  'Reading shelf visibility to Crewmates who share a Reading skill; default true (opt-out).';
comment on column public.profiles.share_reading_public is
  'Explicit opt-in (default false) to include reading context on the public Proof Card.';

alter table public.checkins
  add column if not exists reading_entry_id uuid references public.reading_entries (id) on delete set null;
create index if not exists checkins_reading_entry on public.checkins (reading_entry_id)
  where reading_entry_id is not null;

alter table public.share_cards
  add column if not exists reading_json jsonb;
alter table public.share_cards
  drop constraint if exists share_cards_reading_is_object;
alter table public.share_cards
  add constraint share_cards_reading_is_object check (reading_json is null or jsonb_typeof(reading_json) = 'object');

-- ---------------------------------------------------------------------------
-- 5. updated_at trigger
-- ---------------------------------------------------------------------------
drop trigger if exists reading_entries_set_updated_at on public.reading_entries;
create trigger reading_entries_set_updated_at
  before update on public.reading_entries
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. Deny-all RLS + privilege lockdown (service_role only)
-- ---------------------------------------------------------------------------
alter table public.book_cache enable row level security;
alter table public.reading_entries enable row level security;
alter table public.reading_sessions enable row level security;

revoke all on public.book_cache from public, anon, authenticated;
revoke all on public.reading_entries from public, anon, authenticated;
revoke all on public.reading_sessions from public, anon, authenticated;

grant all on public.book_cache to service_role;
grant all on public.reading_entries to service_role;
grant all on public.reading_sessions to service_role;
