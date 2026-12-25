-- Elo / Proofday — 0003 atomic RPCs + witness guard trigger
--
-- All functions are SECURITY DEFINER, `set search_path = public`, owned by the migration role
-- (postgres), and executable ONLY by service_role. Execute is revoked from PUBLIC, anon and
-- authenticated so nothing here can be called from a browser/PostgREST JWT.
--
-- Error convention: RAISE EXCEPTION with SQLSTATE 'P0001' and a stable snake_case message; the
-- server maps that message to its API error code. Every raised error aborts the calling
-- transaction, so multi-step RPCs are all-or-nothing.
--
-- Atomicity notes:
--   * upload counters use a single conditional UPDATE, so concurrent reserves serialize on the
--     row lock and never exceed p_max.
--   * Crew joins/locks serialize on `select ... from crews for update` (join, leave, rotate),
--     keeping the 8-member cap, admin promotion and code rotation race-free.
-- No triggers here recompute scores or boards; derived views are computed on read in TypeScript.

-- ===========================================================================
-- reserve_proof_upload
--   Atomically reserves one of the user's daily proof-audio uploads.
--   Signature: (p_user_id uuid, p_proof_date date, p_max int default 3)
--   Returns:   table (allowed boolean, used int)
--     allowed=true  -> reservation succeeded (1 <= used <= p_max)
--     allowed=false -> cap already reached; no increment happened (used = current count)
--   p_max is clamped to 0..3 (upload_counters check constraint allows 0..3).
-- ===========================================================================
create or replace function public.reserve_proof_upload(
  p_user_id uuid,
  p_proof_date date,
  p_max int default 3
)
returns table (allowed boolean, used int)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max int;
  v_used int;
begin
  if p_user_id is null or p_proof_date is null then
    raise exception 'invalid_argument' using errcode = 'P0001';
  end if;

  v_max := least(greatest(coalesce(p_max, 3), 0), 3);

  -- Make sure the counter row exists; concurrent inserts are harmless.
  insert into public.upload_counters as uc (user_id, proof_date, proof_audio_uploads, updated_at)
  values (p_user_id, p_proof_date, 0, now())
  on conflict (user_id, proof_date) do nothing;

  -- Conditional increment: only succeeds while below the cap.
  update public.upload_counters as uc
     set proof_audio_uploads = uc.proof_audio_uploads + 1,
         updated_at = now()
   where uc.user_id = p_user_id
     and uc.proof_date = p_proof_date
     and uc.proof_audio_uploads < v_max
  returning uc.proof_audio_uploads into v_used;

  if v_used is not null then
    return query select true, v_used;
    return;
  end if;

  select uc.proof_audio_uploads into v_used
    from public.upload_counters as uc
   where uc.user_id = p_user_id
     and uc.proof_date = p_proof_date;

  return query select false, coalesce(v_used, 0);
end;
$$;

-- ===========================================================================
-- refund_proof_upload
--   Gives back one reserved upload after a server-side/upstream failure (5xx/timeout/crash).
--   Never called for user-caused failures (validation, duplicate, asr_unclear, rejected).
--   Signature: (p_user_id uuid, p_proof_date date)
--   Returns:   table (used int)  -- new count, floored at 0; 0 if no counter row exists
-- ===========================================================================
create or replace function public.refund_proof_upload(
  p_user_id uuid,
  p_proof_date date
)
returns table (used int)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_used int;
begin
  if p_user_id is null or p_proof_date is null then
    raise exception 'invalid_argument' using errcode = 'P0001';
  end if;

  update public.upload_counters as uc
     set proof_audio_uploads = greatest(uc.proof_audio_uploads - 1, 0),
         updated_at = now()
   where uc.user_id = p_user_id
     and uc.proof_date = p_proof_date
  returning uc.proof_audio_uploads into v_used;

  return query select coalesce(v_used, 0);
end;
$$;

-- ===========================================================================
-- create_crew_with_admin
--   Creates a Crew and makes the caller its admin, atomically.
--   Signature: (p_user_id uuid, p_name text, p_code text)
--   Returns:   table (crew_id uuid, code text)
--   Raises:    'invalid_argument'    p_user_id is null
--              'crew_name_invalid'   trimmed name not 2..24 chars
--              'invalid_code'        code not 6 chars from [A-HJ-NP-Z2-9]
--              'already_in_crew'     caller already has an active membership
--              'code_taken'          code already used by another Crew (generate a new code)
-- ===========================================================================
create or replace function public.create_crew_with_admin(
  p_user_id uuid,
  p_name text,
  p_code text
)
returns table (crew_id uuid, code text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_code text;
  v_crew_id uuid;
  v_constraint text;
begin
  if p_user_id is null then
    raise exception 'invalid_argument' using errcode = 'P0001';
  end if;

  v_name := btrim(coalesce(p_name, ''));
  if char_length(v_name) < 2 or char_length(v_name) > 24 then
    raise exception 'crew_name_invalid' using errcode = 'P0001';
  end if;

  v_code := upper(btrim(coalesce(p_code, '')));
  if v_code !~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$' then
    raise exception 'invalid_code' using errcode = 'P0001';
  end if;

  -- Fast path; the partial unique index below is the real guard against concurrent calls.
  if exists (
    select 1 from public.crew_members as cm
     where cm.user_id = p_user_id and cm.active
  ) then
    raise exception 'already_in_crew' using errcode = 'P0001';
  end if;

  begin
    insert into public.crews (name, code, created_by)
    values (v_name, v_code, p_user_id)
    returning id into v_crew_id;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'crews_code_key' then
        raise exception 'code_taken' using errcode = 'P0001';
      end if;
      raise;
  end;

  -- One active Crew per user (crew_members_one_active). If the caller raced into another
  -- Crew, nothing is inserted, FOUND is false, and the raise rolls back the crew row above.
  insert into public.crew_members (crew_id, user_id, role, active)
  values (v_crew_id, p_user_id, 'admin', true)
  on conflict (user_id) where active do nothing;

  if not found then
    raise exception 'already_in_crew' using errcode = 'P0001';
  end if;

  return query select v_crew_id, v_code;
end;
$$;

-- ===========================================================================
-- join_crew_by_code
--   Joins the Crew with the given invite code as a 'member'. The code is trimmed and
--   upper-cased before lookup. A user who previously left this same Crew (inactive row)
--   is re-activated as 'member' with joined_at = now().
--   Signature: (p_user_id uuid, p_code text)
--   Returns:   table (crew_id uuid, crew_name text, role text)  -- role is always 'member'
--   Raises:    'invalid_argument'  p_user_id is null
--              'already_in_crew'  caller already has an active membership (any Crew)
--              'invalid_code'     no Crew has that code
--              'crew_full'        8 active members already (MAX_CREW_MEMBERS)
-- ===========================================================================
create or replace function public.join_crew_by_code(
  p_user_id uuid,
  p_code text
)
returns table (crew_id uuid, crew_name text, role text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_crew public.crews%rowtype;
  v_active_count int;
begin
  if p_user_id is null then
    raise exception 'invalid_argument' using errcode = 'P0001';
  end if;

  v_code := upper(btrim(coalesce(p_code, '')));

  if exists (
    select 1 from public.crew_members as cm
     where cm.user_id = p_user_id and cm.active
  ) then
    raise exception 'already_in_crew' using errcode = 'P0001';
  end if;

  -- Row lock serializes concurrent joins to the same Crew so the capacity check is exact.
  select * into v_crew
    from public.crews as c
   where c.code = v_code
   for update;

  if not found then
    raise exception 'invalid_code' using errcode = 'P0001';
  end if;

  select count(*) into v_active_count
    from public.crew_members as cm
   where cm.crew_id = v_crew.id
     and cm.active;

  if v_active_count >= 8 then
    raise exception 'crew_full' using errcode = 'P0001';
  end if;

  begin
    -- ON CONSTRAINT avoids ambiguity between the `crew_id` output column and the table column.
    insert into public.crew_members (crew_id, user_id, role, active, joined_at)
    values (v_crew.id, p_user_id, 'member', true, now())
    on conflict on constraint crew_members_pkey do update
      set active = true,
          role = 'member',
          joined_at = now();
  exception
    when unique_violation then
      -- Lost a race on crew_members_one_active (joined/created another Crew concurrently).
      raise exception 'already_in_crew' using errcode = 'P0001';
  end;

  return query select v_crew.id, v_crew.name, 'member'::text;
end;
$$;

-- ===========================================================================
-- leave_crew
--   Deactivates the caller's active membership. If the caller was the admin and other active
--   members remain, promotes the earliest-joined active member to admin. If the caller was
--   the last active member, the Crew row is kept with no active members.
--   Signature: (p_user_id uuid)
--   Returns:   void
--   Raises:    'invalid_argument'  p_user_id is null
--              'not_in_crew'      caller has no active membership
-- ===========================================================================
create or replace function public.leave_crew(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_crew_id uuid;
  v_locked_id uuid;
  v_role text;
  v_next_admin uuid;
begin
  if p_user_id is null then
    raise exception 'invalid_argument' using errcode = 'P0001';
  end if;

  select cm.crew_id into v_crew_id
    from public.crew_members as cm
   where cm.user_id = p_user_id
     and cm.active;

  if not found then
    raise exception 'not_in_crew' using errcode = 'P0001';
  end if;

  -- Lock order is always crews row first, then crew_members rows (same as join/rotate).
  select c.id into v_locked_id
    from public.crews as c
   where c.id = v_crew_id
   for update;

  -- Re-read under the lock so a concurrent leave by the same user resolves cleanly.
  select cm.role into v_role
    from public.crew_members as cm
   where cm.crew_id = v_crew_id
     and cm.user_id = p_user_id
     and cm.active
   for update;

  if not found then
    raise exception 'not_in_crew' using errcode = 'P0001';
  end if;

  update public.crew_members as cm
     set active = false
   where cm.crew_id = v_crew_id
     and cm.user_id = p_user_id;

  if v_role = 'admin' then
    select cm.user_id into v_next_admin
      from public.crew_members as cm
     where cm.crew_id = v_crew_id
       and cm.active
     order by cm.joined_at asc, cm.user_id asc
     limit 1;

    if v_next_admin is not null then
      update public.crew_members as cm
         set role = 'admin'
       where cm.crew_id = v_crew_id
         and cm.user_id = v_next_admin;
    end if;
  end if;
end;
$$;

-- ===========================================================================
-- rotate_crew_code
--   Replaces a Crew's invite code. Only an active admin of that Crew may call it.
--   Signature: (p_crew_id uuid, p_user_id uuid, p_new_code text)
--   Returns:   text  -- the new (normalized, upper-case) code
--   Raises:    'invalid_argument'  p_crew_id or p_user_id is null
--              'invalid_code'     p_new_code fails the 6-char code format
--              'forbidden'        Crew does not exist, or caller is not its active admin
--              'code_taken'       new code already belongs to another Crew
-- ===========================================================================
create or replace function public.rotate_crew_code(
  p_crew_id uuid,
  p_user_id uuid,
  p_new_code text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_locked_id uuid;
  v_role text;
begin
  if p_crew_id is null or p_user_id is null then
    raise exception 'invalid_argument' using errcode = 'P0001';
  end if;

  v_code := upper(btrim(coalesce(p_new_code, '')));
  if v_code !~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$' then
    raise exception 'invalid_code' using errcode = 'P0001';
  end if;

  select c.id into v_locked_id
    from public.crews as c
   where c.id = p_crew_id
   for update;

  if not found then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;

  select cm.role into v_role
    from public.crew_members as cm
   where cm.crew_id = p_crew_id
     and cm.user_id = p_user_id
     and cm.active;

  if v_role is distinct from 'admin' then
    raise exception 'forbidden' using errcode = 'P0001';
  end if;

  begin
    update public.crews as c
       set code = v_code
     where c.id = p_crew_id;
  exception
    when unique_violation then
      raise exception 'code_taken' using errcode = 'P0001';
  end;

  return v_code;
end;
$$;

-- ===========================================================================
-- Witness guard: the author of a proof can never vouch/flag their own proof.
--   Trigger: prevent_self_witness BEFORE INSERT OR UPDATE on public.witnesses
--   Raises:  'self_witness_forbidden' (SQLSTATE P0001)
--   Crew-mate / status / one-action checks stay in the route + PK (proof_id, user_id).
-- ===========================================================================
create or replace function public.prevent_self_witness()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author_id uuid;
begin
  select p.user_id into v_author_id
    from public.proofs as p
   where p.id = new.proof_id;

  if v_author_id is not null and v_author_id = new.user_id then
    raise exception 'self_witness_forbidden' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists prevent_self_witness on public.witnesses;
create trigger prevent_self_witness
  before insert or update on public.witnesses
  for each row execute function public.prevent_self_witness();

-- ===========================================================================
-- Privileges: nothing callable by PUBLIC / anon / authenticated; service_role only.
-- (Argument type lists match the signatures above; defaults do not change them.)
-- ===========================================================================
revoke all on function public.reserve_proof_upload(uuid, date, int) from public, anon, authenticated;
grant execute on function public.reserve_proof_upload(uuid, date, int) to service_role;

revoke all on function public.refund_proof_upload(uuid, date) from public, anon, authenticated;
grant execute on function public.refund_proof_upload(uuid, date) to service_role;

revoke all on function public.create_crew_with_admin(uuid, text, text) from public, anon, authenticated;
grant execute on function public.create_crew_with_admin(uuid, text, text) to service_role;

revoke all on function public.join_crew_by_code(uuid, text) from public, anon, authenticated;
grant execute on function public.join_crew_by_code(uuid, text) to service_role;

revoke all on function public.leave_crew(uuid) from public, anon, authenticated;
grant execute on function public.leave_crew(uuid) to service_role;

revoke all on function public.rotate_crew_code(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.rotate_crew_code(uuid, uuid, text) to service_role;

-- Trigger functions are fired by the table owner's triggers, not called directly.
revoke all on function public.prevent_self_witness() from public, anon, authenticated;
