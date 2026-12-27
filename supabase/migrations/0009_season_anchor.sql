-- Elo — 0009 per-user Season anchor
--
-- Every learner's own Season starts at Day 1 (Issue 1, Season 1, Teach It) on the Proof Day they
-- join, then Day 2 Tricky Bit, Day 3 From Memory, Day 4 Remix, Day 5 Before & After, then
-- Season 2 Day 1, etc. `profiles.season_anchor_date` stores the Proof Date of Issue #1.
--
-- Backfill:
--   * seeded demo users (*@elo.app) -> 2026-12-25 (keeps the worked example / Season 1 = 25–29 Dec)
--   * existing real users -> earliest proof_date, else earliest check-in proof_date,
--     else Proof Day of profiles.created_at
--   * new accounts -> Proof Day at profile creation (trigger + column default)
--
-- Additive and backward compatible: old clients ignore the column; existing proofs.issue_no /
-- event_type / share_cards / recall prompts stay as-is; new rows use the learner's anchor.

alter table public.profiles
  add column if not exists season_anchor_date date;

comment on column public.profiles.season_anchor_date is
  'Proof Date of the learner''s own Issue #1 (Season 1 Day 1). Season k starts anchor + (k-1)*5 Proof Days.';

-- 1) Seeded demo users keep the 25–29 Dec worked example.
update public.profiles as p
   set season_anchor_date = date '2026-12-25'
  from auth.users as u
 where u.id = p.id
   and p.season_anchor_date is null
   and lower(coalesce(u.email, '')) like '%@elo.app';

-- 2) Existing real users: earliest proof, else earliest check-in, else Proof Day of created_at.
update public.profiles as p
   set season_anchor_date = coalesce(
     (select min(pr.proof_date)::date from public.proofs as pr where pr.user_id = p.id),
     (select min(c.proof_date)::date from public.checkins as c where c.user_id = p.id)
   )
 where p.season_anchor_date is null;

-- 3) Remaining profiles: Proof Day (04:00 IST cutoff) of profile creation.
update public.profiles
   set season_anchor_date = ((created_at at time zone 'Asia/Kolkata') - interval '4 hours')::date
 where season_anchor_date is null;

-- New profiles default to the Proof Day at signup and the column is always present.
alter table public.profiles
  alter column season_anchor_date set default (((now() at time zone 'Asia/Kolkata') - interval '4 hours')::date);

alter table public.profiles
  alter column season_anchor_date set not null;

-- 4) Profile trigger inserts the anchor explicitly (same body as 0001 + season_anchor_date).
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
  v_anchor date;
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

  v_anchor := ((coalesce(new.created_at, now()) at time zone 'Asia/Kolkata') - interval '4 hours')::date;

  insert into public.profiles (id, display_name, avatar_color, consent_at, season_anchor_date)
  values (new.id, v_name, v_color, v_consent, v_anchor)
  on conflict (id) do nothing;

  return new;
end;
$$;
