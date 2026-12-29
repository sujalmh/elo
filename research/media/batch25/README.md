# Batch 25 — AI usage audit implementation (final build `5b773ac`)

Focused QA evidence from the Mac iOS simulator on `ce75c84`/`5b773ac` (client changes identical in both;
`5b773ac` adds server-only observability fields). Round23 QA account was deleted after the pass (401 local + prod);
demo aisha untouched (read-only; sign-out after API smoke).

## Screenshots (`screenshots/`)

- `b25-typed-receipt.png` — typed standard proof submits straight to the receipt (`NEEDS A CREWMATE`; no Ollie follow-up/answer screen).
- `b-02-chat-reply-1.png`, `b-03-chat-reply-2.png` — Ollie chat replies on DeepSeek-only structured chat + applied plan action chip + voice playback.
- `b25-focus-ideas-1.png`, `b25-focus-ideas-2.png`, `b25-focus-ideas-3-picked.png` — "Ask Ollie for ideas" is instant and local (no spinner/network): ladder picks rotate on the second tap and "+" fills the draft.
- `b25-reading-recs.png` — Reading overview renders deterministically (recommendations hidden when the fresh account has no candidates).
- `f-02a-recorder-prompt-0s.png` — recorder prompt voice loads/plays via the allowlisted `/api/ollie/speak` (no "voice unavailable").
- `g-04-today.png`, `g-05-plan.png` — Today/Plan smoke after the batch (plan action applied from chat at 8:00 pm).
- `h-05-final-signin.png` — cleanup state (app left at sign-in).

`qa-evidence.txt` is the simulator QA evidence summary.

## Live backend verification (after migration 0010 applied to Elo's Supabase project)

- Migration objects live: 5 new tables, `api_usage.meta`, RLS enabled on all 5, 5 RPCs; `ai_budget_reserve(null, ...)`
  returned `allowed=true`, `check_rate_limit` counted down correctly.
- `GET /api/admin/ai-usage?days=7` (CRON_SECRET bearer; unauth 401): returns totals/byRoute/byModel/byUser/byDay/
  topErrors/telemetry(chatAttempts/repairs/repairRate/schemaValid/schemaInvalid/cacheHits/retiredModelHits/budget/alerts.
- Post-deploy traffic: **0** new `sarvam-105b` calls; structured calls are `deepseekv4.1-flash-1214` (meta
  `schema_valid: true`); budget holds created and released (active holds 0); rate-limit rows created; TTS cache rows
  written (`tts_cache` use_count increments on repeats while only the first synthesis logs `api_usage`).
- `/api/ollie/speak` live smoke (demo aisha, mobile login → logout): allowlisted greeting 200 and repeat reuses the same
  `tts/cache/<hash>.mp3` key (one synthesis row); arbitrary text → `403 forbidden`; the scored receipt `ollieLine` → 200.

See `qa-evidence.txt` for the simulator QA details; server-side evidence was checked directly against the Elo
Supabase project and the local API/admin usage report.
