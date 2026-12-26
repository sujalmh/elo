# Elo cron scheduler (Cloudflare Worker)

**Status (26 Dec 2026): deployed as Worker `elo-cron` with both triggers live; `CRON_SECRET` is set to the Vercel Production value; verified via `wrangler tail` (`[elo-cron] ok … status 200, callsEnabled:false`).**

Runs the two server-side jobs that have no built-in timer in the app:

| Trigger (UTC) | Call | What it does |
|---|---|---|
| `* * * * *` (every minute) | `POST /api/cron/activity-calls` | Materializes today's skill activities, syncs call jobs, claims due jobs, dials Sarvam Voice Agents Instant Outbound when `SARVAM_VOICE_CALLS_ENABLED=1` |
| `0 18 * * *` (23:30 IST daily) | `GET /api/cron/retention` | Expires proof audio after 30 days, purges old recall prompts / idempotency keys / analytics + api_usage |

Both routes authenticate with `Authorization: Bearer <CRON_SECRET>`.

## Is it free?

Yes — the **Cloudflare Workers Free** plan covers this with no credit card required:

- 100,000 requests/day (this Worker uses ~1,441/day)
- 5 Cron Triggers per account (this uses 2), 1-minute granularity
- 10 ms CPU per invocation (the Worker only makes one `fetch` and logs the JSON summary; network waiting is not CPU time)
- 50 subrequests per invocation; this Worker uses 1

## Deploy (one time)

Requires a free Cloudflare account.

```powershell
cd scheduler
bunx wrangler@latest login                 # opens browser, approve once
bunx wrangler@latest secret put CRON_SECRET # paste the Vercel Production CRON_SECRET from the Vercel dashboard
bunx wrangler@latest deploy
```

> **Secret note (verified 26 Dec):** the `CRON_SECRET` in the local `.env.local` is **not** the Vercel Production value — a prod cron probe with it returned `401`. Copy the value from Vercel → Project → Settings → Environment Variables (Production), or set a new shared value in both places. (`CALL_WEBHOOK_TOKEN` in `.env.local` does match prod.)

Wrangler reads `APP_URL` from `wrangler.toml` (currently `https://elo-lyart-ten.vercel.app`). First deploy may ask you to pick a `*.workers.dev` subdomain — any name is fine; the Worker has no HTTP handler, only cron triggers.

Verify:

```powershell
bunx wrangler@latest tail      # watch live logs; within a minute you should see "[elo-cron] ok" with the activity-calls JSON counts
```

Expected log summary when calls are off (default):

```json
{"callsEnabled":false,"materialized":0,"scheduled":0,"dialed":0,"skipped":0,"failures":0}
```

If logs show `status: 401`, the `CRON_SECRET` secret does not match Vercel Production — re-run `secret put CRON_SECRET` with the correct value.

## Test a trigger locally (optional)

```powershell
cd scheduler
'CRON_SECRET="<value>"' | Set-Content .dev.vars
bunx wrangler@latest dev --test-scheduled
# in another terminal:
curl "http://localhost:8787/__scheduled?cron=*+*+*+*+*"
```

`.dev.vars` is ignored if you add `scheduler/.dev.vars` to `.git/info/exclude`; never commit secrets.

## Pause calls without redeploying

The Worker only triggers the scheduler. Dialing is gated server-side by `SARVAM_VOICE_CALLS_ENABLED` on Vercel — keep it `0` unless you are deliberately testing or demoing live call reminders.
