# Elo — Supabase schema

Apply in order (SQL editor or `supabase db push` after `supabase link`):

1. `migrations/0001_init.sql` — extensions/tables/FKs/checks/indexes/updated_at triggers + `auth.users` signup trigger (`handle_new_user` → `profiles`).
2. `migrations/0002_rls.sql` — deny-all second fence: RLS on every `public` table, no policies, all table/sequence/function privileges revoked from `anon`, `authenticated`, `PUBLIC`; `service_role` kept. Re-runnable.
3. `migrations/0003_functions.sql` — atomic RPCs + `prevent_self_witness` trigger. Re-runnable.

Browser talks to Next.js only. All DB access is server-side through the service-role client after `lib/authz.ts` authorization. Env needed: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (auth only), `SUPABASE_SERVICE_ROLE_KEY` (server only). Storage buckets (`proof-audio`, `tts-audio`, private) are created separately by the app/ops setup, not by these migrations.

## RPCs (service_role only; errors are SQLSTATE `P0001` with the message shown)

| Function | Returns | Raises |
|---|---|---|
| `reserve_proof_upload(p_user_id uuid, p_proof_date date, p_max int default 3)` | `(allowed boolean, used int)` — `allowed=false` + current count when capped (no error) | `invalid_argument` |
| `refund_proof_upload(p_user_id uuid, p_proof_date date)` | `(used int)` — floored at 0; 0 if no counter row | `invalid_argument` |
| `create_crew_with_admin(p_user_id uuid, p_name text, p_code text)` | `(crew_id uuid, code text)` — code trimmed/upper-cased | `invalid_argument`, `crew_name_invalid`, `invalid_code`, `already_in_crew`, `code_taken` |
| `join_crew_by_code(p_user_id uuid, p_code text)` | `(crew_id uuid, crew_name text, role text)` — `role='member'`; re-activates a prior inactive row for that crew | `invalid_argument`, `already_in_crew`, `invalid_code`, `crew_full` |
| `leave_crew(p_user_id uuid)` | `void` — promotes earliest-joined active member if an admin leaves; crew row remains if last member leaves | `invalid_argument`, `not_in_crew` |
| `rotate_crew_code(p_crew_id uuid, p_user_id uuid, p_new_code text)` | `text` (new code) | `invalid_argument`, `invalid_code`, `forbidden`, `code_taken` |

Trigger `prevent_self_witness` on `public.witnesses` raises `self_witness_forbidden` when `user_id` equals the proof author.

Server-side constants mirrored in SQL: crew cap 8, upload cap 3, `days_of_week` Postgres subscripts 1..7 = Sunday..Saturday (JS `getDay()` order 0..6), preferred time 06:00–21:59.
