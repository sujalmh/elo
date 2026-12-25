-- Elo — 0004 multi-skill shelf, practice photos, active skill pointer
-- Apply after 0003_functions.sql.
--
-- Changes
--   1. A learner can keep several skills on their shelf (drop the one-active-skill index).
--   2. profiles.active_skill_id remembers which shelf skill Today is focused on.
--   3. Check-ins become practice logs per skill per Proof Day (so extra practice for another
--      skill can be logged on the same day) and can carry one optional practice photo.
--   4. Fairness rail stays intact: at most one active ranked (non-bonus) proof per user per
--      Proof Day across all skills. Bonus practice stays outside the ranked index.

-- 1. Multiple active skills per user ------------------------------------------------
drop index if exists public.skills_one_active;
create index if not exists skills_user_created on public.skills (user_id, created_at);

-- 2. Selected skill on the profile --------------------------------------------------
alter table public.profiles
  add column if not exists active_skill_id uuid references public.skills (id) on delete set null;
create index if not exists profiles_active_skill on public.profiles (active_skill_id);

-- 3. Practice logs per skill + optional photo ---------------------------------------
alter table public.checkins drop constraint if exists checkins_one_per_day;
alter table public.checkins
  add constraint checkins_one_per_skill_day unique (user_id, skill_id, proof_date);
alter table public.checkins add column if not exists photo_path text;
create index if not exists checkins_user_skill_date on public.checkins (user_id, skill_id, proof_date);

-- 4. At most one active ranked proof per user per Proof Day across every skill -----
--    (Needs a Crewmate, awaiting_answer and scored all count; void/rejected/failed do not.)
create unique index if not exists proofs_one_ranked_per_day
  on public.proofs (user_id, proof_date)
  where is_bonus = false and status not in ('void', 'rejected', 'failed');

comment on column public.checkins.photo_path is 'Optional practice photo object path inside the private practice-photos bucket.';
comment on column public.profiles.active_skill_id is 'Shelf skill currently focused on Today; null falls back to the earliest active skill.';
