-- Elo / Proofday — 0002 deny-all RLS + privilege lockdown (second fence)
--
-- ACCESS MODEL (BFF): the browser never queries PostgREST tables. It talks to Next.js route
-- handlers / server components only; Supabase Auth (GoTrue) issues the httpOnly session cookie
-- via @supabase/ssr, and the browser holds only NEXT_PUBLIC_SUPABASE_URL + the anon key, which
-- it uses solely for auth calls. Every table read/write happens in server code with the
-- service-role client AFTER lib/authz.ts has authorized the caller. Therefore:
--   * RLS is ENABLED on every public table with ZERO policies -> any non-bypass role is denied.
--   * anon / authenticated / PUBLIC lose ALL table, sequence, function and schema privileges,
--     so even a future accidental policy would not be reachable by those roles.
--   * service_role (BYPASSRLS, server-only key) and the table owner (postgres, used by
--     migrations, the signup trigger and the SECURITY DEFINER RPCs) keep access.
--   * RLS is intentionally NOT "forced": the owner must stay able to run migrations, seeds and
--     SECURITY DEFINER functions (e.g. handle_new_user inserting into profiles).
--
-- Idempotent: safe to re-run; it only revokes / enables, never grants to anon/authenticated.
-- Apply after 0001_init.sql and before 0003_functions.sql.

-- ---------------------------------------------------------------------------
-- 1. Enable RLS on every table currently in schema public (no policies are created).
-- ---------------------------------------------------------------------------
do $$
declare
  t record;
begin
  for t in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p') -- ordinary + partitioned tables
  loop
    execute format('alter table public.%I enable row level security', t.relname);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Revoke schema privileges from anon / authenticated / PUBLIC.
--    Postgres grants USAGE on `public` to PUBLIC by default, so anon/authenticated would
--    otherwise keep inherited usage; revoke from PUBLIC too. service_role and the owner
--    (postgres) keep usage (granted explicitly in step 4); only the owner keeps CREATE.
-- ---------------------------------------------------------------------------
revoke usage on schema public from anon, authenticated;
revoke usage on schema public from public;
revoke create on schema public from public;
revoke create on schema public from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Revoke all table / sequence / function privileges from anon, authenticated, PUBLIC.
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from public;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from public;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public;
revoke all on all functions in schema public from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Keep service_role (and therefore the server-only client) working.
--    service_role has BYPASSRLS; it still needs the ordinary object privileges.
-- ---------------------------------------------------------------------------
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- ---------------------------------------------------------------------------
-- 5. Default privileges for objects later created by the migration role (postgres):
--    new tables/sequences/functions must NOT be reachable by anon/authenticated/PUBLIC.
--    (Covers future migrations; 0003 also revokes explicitly on every function it creates.)
-- ---------------------------------------------------------------------------
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
