# Elo

**Your daily proof, rated.**

Elo is a skill-and-habit tracker for small friend groups. Everyone builds a shelf of skills they are learning, logs what they practised, gives one short voice proof, answers one question from Ollie the owl, and climbs a fair Season League with their Crew.

**Sarvam AI Year-End Hackathon 2026 · Track T4 Learn a New Skill**

- **Live app:** https://elo-lyart-ten.vercel.app
- **Repo:** https://github.com/sujalmh/elo
- **Demo account:** `riya.demo@elo.app` / `EloDemo!2026` — seeded Crew **Hostel Crew** (join code `CREW26`)
- **90-second demo video:** _TODO — paste the final video link here before submission_
- **Design:** [Painted League board](design/sketch-board.webp) · [UI plan](design/ui-plan.md) · [preview](design/elo-preview.html) · [full board](design/sketch-board.html)
- **Plans (reference):** [feature plan](research/feature-plan.md) · [product spec](research/reference/product-spec.md) · [architecture](research/reference/architecture.md) · [implementation plan](research/reference/implementation-plan.md) · [research](research/reference/plan.md)

## Try it in 2 minutes (judges)

1. Open **https://elo-lyart-ten.vercel.app**.
2. **Fast path:** sign in as `riya.demo@elo.app` / `EloDemo!2026` → Crew **Hostel Crew** (Season 1 seeded with Riya · Aisha · Rohan · Tanvi). Look at **Today** (skills shelf, proof prompt, 2-minute plan), **Crew** (Season League, Daily board, gated proof feed, Vouch), **Skill** (ladder, focus, practice log, Elo/global ladder), and a real public **Proof Card**: https://elo-lyart-ten.vercel.app/share/wmJ3AMATp9kJH6zV
3. **Your own run:** create an account (email/password or **Continue with Google**, 18+ consent) → onboarding with Ollie → name a skill → **Crew** → create a Crew or join `CREW26` (Hostel Crew) → **Today → Record proof** → answer Ollie's question → **Receipt** → share the Proof Card. Reading/Books skills unlock the bookshelf, Open Library search, reading pace and Crew reads.
4. Call-reminder notes: activities with call reminders appear on Today/Crew; live outbound calls are off by default (`SARVAM_VOICE_CALLS_ENABLED=0`) and the UI only shows real server call state.

## What works today (Day 1 + feedback pass + web expansion)

- **Auth, consent and Crews** — email/password sign-up/sign-in with 18+ consent plus **Continue with Google** (Firebase Google popup with redirect fallback, bridged to a normal Supabase cookie session via `POST /api/auth/google`; new Google accounts enter the same Crew gate and onboarding), Crew create/join by 6-character code or invite link (`/join/[code]`), 2–8 members, one active Crew per user.
- **Conversational onboarding** (`/onboarding`) — Crew gate stays; then Ollie chat (text, quick replies, voice) collects one or more skills. Every skill starts with sensible defaults (20 min, Mon–Fri, 7:30 pm) and has its own editable days, preferred time and minutes target; "Start practising" unlocks as soon as one skill is named. The server builds a 5-level ladder and focus for each skill (DeepSeek structured JSON with a deterministic template fallback; only AI ladders are cached) and stores each skill's own schedule.
- **Personalised Today** (`/app/today`) — one horizontally scrollable skills strip with per-skill stats (minutes vs weekly target bar, trailing run, latest proof score or today's proof state, Elo rating/rank when the rating API is live), one selected-skill action card (today's prompt, compact season pips, streak, the single primary CTA and Talk with Ollie / 2-minute Rescue), and one recent practice list with photo thumbs. The cue, 2-minute card and reminder follow the active skill's own schedule. "Log what you did" sheet (skill, minutes, what you worked on, optional practice photo jpeg/png/webp ≤ 4 MB) completes as extra practice when today's ranked proof is already in.
- **Activities and call reminders** (`/app/today`, `/app/crew`) — Today shows one quiet list of today's individual skill and Crew group activities with Do it now / Do it later / Not today (group: Show up / Do it later / Not coming); Do it later on a call-reminder activity offers snooze 10/15/30 min or no callback. Crew shows Upcoming and Past group activities with a create sheet (title, date, time, note). Call labels are driven only by the server's `ActivityCallSummary` (Call at…, Snoozed — callback at…, Calling…, Call connected, Call missed, paused outside window, or a prompt to add a callable phone in Settings); no call state is ever faked.
- **Reading inside the Reading skill** (`/app/skill`) — when the selected skill is Reading/Books and the Reading API is live, the skill page adds current book progress and 7-day pace, a bookshelf (Reading / Want / Finished), Open Library search plus manual add, a log-reading sheet (pages, minutes, note), move-between-shelves, rating and notes, Crew reads (Crew-visible by default) and two privacy switches: Crew visibility and public Proof Card opt-in (off by default). The "Log what you did" sheet sends the current book's `readingEntryId` with a reading check-in.
- **Ollie voice agent** — reusable chat sheet (mic via Saaras, Bulbul replies with a mute toggle, typed fallback, suggestions) on Today, Skill and onboarding; real Ollie asks screen (`/app/today/ollie/[proofId]`) with question audio and replay, a 10–20s mic answer, a typed answer (8+ words) or "I don't know"; "Hear Ollie" on the receipt.
- **Skill shelf and tracker** (`/app/skill`) — My Shelf deck of painted skill cards, add a skill via Ollie (each new skill gets its own default schedule), selected-skill tracker with weekly bars, Season stats, Elo rating/rank badge + Global ladder sheet (shown only once the rating API returns data, never faked), ladder, editable focus, practice log with notes and photos (including logs without a proof), Ollie's Notebook, "Hear Ollie's take", per-skill schedule editor (days, preferred time, minutes, auto-kept if-then sentence) and the 2-minute plan.
- **Marked Card receipt** (`/app/today/receipt/[proofId]`) — real author-only receipt built server-side: practice photo inside the Practice Arch, "What you worked on" from the check-in note, skill name, Hear Ollie, scored / Rescue-capped / Needs a Crewmate / Bonus states, the Proof Card share modal that creates or refreshes the real public card (`POST /api/proofs/:id/share-card`) with canonical text and a working `/share/<cardId>` link (dev-only fixture ids remain for visual QA).
- **Crew Ladder and proof feed** (`/app/crew`) — real Crew overview: Crew streak and today's mark, today's board (Daily Champ, ranked proofs, Baselines, still to give, rest, 2-minute Rescues), Season League ladder with Most Improved and "How the League is scored", gated proof feed that unlocks after you give today's proof (cheer, recording playback, Vouch/Flag links, own "See your card"), Crewmates grid, admin invite (code + copy link).
- **Vouch review** (`/app/today/vouch/[proofId]`) — a Crewmate listens to a Needs a Crewmate proof and either Vouches (Ollie scores it from the stored Prism tiers) or Flags it with a reason (removed at the Crew-size threshold). Locked until the reviewer has given their own proof today, with already-handled and unavailable states.
- **Public Proof Card landing** (`/share/[cardId]`) — server-rendered, no auth: collectible Painted League card with sharer name, event prompt, Proof Score, Proof 5 grid, highlighted quote, practice photo or painted arch, streak, beat line (when present) and a "Start your own practice" CTA; warm missing state for unknown or removed cards.
- **Recorder** (`/app/today/record`) — real check-in context (skill + event), mic recording with live cues, typed fallback and local drafts; works end to end into Ollie's follow-up (or straight to the receipt for cold recall, Rescue, Bonus).
- **Settings** (`/app/settings`) - profile, app language (one setting for 11 languages: English + 10 Indian languages — translates the app UI and is Ollie's fallback language; Ollie's chat replies dynamically follow the language of your latest message and mirror native script or romanized/Hinglish style, keeping skill names/code/proper nouns untranslated), call-reminder contact card (phone in E.164, consent checkbox, call-reminders toggle, PATCH `/api/contact`; hidden when the contact route is unavailable), per-skill plan picker (choose a shelf skill, edit its days, time, minutes and if-then sentence), `.ics`, invite link, leave Crew, typed-confirmation account deletion, sign out.
- **Public pages** — landing with working auth dialog, `/how-it-works` explainer (new prompt names and shelf flow), `/share/[cardId]` Proof Card landing, `/privacy` notice.
- **Backend** — Supabase schema with deny-all RLS and service-role-only RPCs, migrations `0004_multiskill_photos_voice` (multi-skill shelf, practice photos, Ollie follow-up context), `0005_skill_catalogue_elo`, `0006_activities_calls` (activities, participants, call jobs, contact settings), `0007_reading_skill` (book cache, reading entries, reading sessions, privacy flags, check-in reading link, share-card reading snapshot) and `0010_ai_governance` (atomic budget holds, shared rate limits, TTS/ladder/reading caches, `api_usage.meta`), two-phase proof pipeline (Saaras → DeepSeek structured JSON + Prism → Bulbul → answer → Prism tiers + safety → server gating/scoring), receipts, share cards (author create/refresh + public landing read model with reading context only when public sharing is on), Vouch/Flag and Cheer APIs, Crew overview (board, League, streak, gated feed with audio checks) and Skill overview APIs, activities + call reminders (`/api/activities`, `/api/activities/:id`, `/api/activities/:id/respond`, `PATCH /api/contact`, `/api/cron/activity-calls`, `/api/webhooks/sarvam/outbound`), Reading APIs (`/api/books/search`, `/api/reading/overview` with `?recommendations=0` skip, `entries`, `entries/:id`, `entries/:id/sessions`, `privacy`, `/api/crew/reading`), Ollie chat/speak (`/api/ollie/chat`, `/api/ollie/speak` restricted to known copy/cached audio) and voice transcription (`/api/voice/transcribe`), Google sign-in bridge (`/api/auth/google`), skill shelf routes (`/api/skills`, `/api/skills/select`, `?skillId` overview), per-skill schedules in onboarding/add-skill plus `PATCH /api/plan {skillId}`, check-in context/reading link/photo routes, the reload-safe proof question route (`/api/proofs/:id/question`), admin AI usage summary (`/api/admin/ai-usage?days=7`, Bearer `CRON_SECRET`), retention and account deletion.

## Scoring in one screen

- **Proof Score** = 10 × (Evidence + Explain + Struggle) / 6 → only 0.0, 1.7, 3.3, 5.0, 6.7, 8.3, 10.0. Rescue (2-minute version) is capped at 6.0.
- **Proof 5**: Show Up · Evidence · Explain · Struggle · Growth. Show Up compares minutes with your own plan; Growth is feedback only and never enters the score.
- **Season League** = 5% Growth Index + 55% Proof Quality + 40% Consistency over a 5-day Season. Baseline is your first full proof of the Season (counted in Quality, not ranked daily). Anchor = mean(Baseline + your first two scored proofs after it) − 0.5. Eligibility = Baseline + at least one ranked full proof; Most Improved requires two.
- **Worked example (Season 1, Day 5):** Aisha 85.3 (Python) · Rohan 78.5 (UPSC) · Tanvi 75.3 (Tamil) · Riya 69.5 (Guitar). Aisha wins with full consistency and the largest growth bonus, even though Rohan has the highest Quality.
- **Monotonicity:** raising any proof score never lowers a League Score across all 12⁵ full/Rescue sequences (248,832 cases, tested in `tests/scoring/league.test.ts`). Pre-Baseline Rescues do not enter League Quality/Growth (they count in Consistency and streak).
- **Global Elo rating:** new/unrated skills start at **400**; existing ratings and the ledger are never rewritten. Each scored non-Bonus proof moves the rating with K=32 and floor 100, with expected score measured against the par-1000 anchor: `E = 1 / (1 + 10^((1000 − R) / 400))`, `R' = max(100, R + 32 × (S − E))`. Unrated skills display 400 with no rank or delta; the first proof is rated from 400.

## How Sarvam is used

| Product | Model / endpoint | What it does | Fallback |
|---|---|---|---|
| Saaras v4 | `POST /speech-to-text`, `mode=codemix`, `keyterms` | Proof and answer transcription (any of 23 languages) | Typed proof/answer |
| DeepSeek structured JSON | `deepseekv4.1-flash-1214` via `/v2/chat/completions`, strict JSON Schema, `reasoning_effort: none` (DeepSeek-only; `sarvam-105b` is retired from active duty) | Onboarding ladders, Phase A quotes/follow-up, share quotes, Cold Recall questions, Ollie chat/progress, misc JSON — one model, max 2 HTTP calls (initial + one repair or transport retry) | Deterministic template/warm-up/Ollie fallback or Needs a Crewmate |
| Prism | `sarvam-prism` via `/v2/systemone` | Safety gates (`on_task`, `prompt_injection`, `harassment_nsfw`) and calibrated Evidence/Explain/Struggle choice tiers; server does all gating and arithmetic. `PRISM_VERIFY_THRESHOLD` (default 0.70) is wired into `applyGates` as the pTop verify threshold; Phase A + Phase B safety are merged fail-closed | Needs a Crewmate |
| Bulbul v4 Flash | `bulbul:v4-flash` via text-to-speech | Ollie's voice (English default, 11 languages; native script) | Show the question as text |

## Day-0 probe results (measured 25 Dec 2026)

Raw evidence is git-ignored in `research/probes/day0-results.json` (synthetic fixtures only; no keys stored). Estimated spend across probes and fallback run: ₹7.62.

| Probe | Target | Measured | Verdict |
|---|---|---|---|
| Saaras v4 STT (8 clips) | key-term ≥80%, p95 ≤3s | 8/8 clips ≥80% (avg 97.5%), p95 460ms — Bulbul-synthetic speech, not phone mic | PASS |
| Bulbul v4 Flash (8 auditions + 11 languages) | audio returns, low latency | 8/8 auditions + 11/11 language smoke HTTP 200; en-IN `nupur_en_kids`, hi-IN `ishita_enhi_companion`; TTFB p50 154ms / p95 164ms | PASS |
| Sarvam 105B structured JSON (20 cases, historical pre-batch-25 probe) | 20/20 valid after ≤1 repair | 11–12/20 valid (ladder 3/3, phase_a 3–4/10, cold_recall 2–4/5) | FAIL → retired from active duty |
| DeepSeek structured JSON `deepseekv4.1-flash-1214` (same 20 cases) | 20/20 valid after ≤1 repair | 20/20 valid (19 first try + 1 repair); p50 913ms, p95 4.6s | PASS → sole structured chat model |
| Prism calibration (30 labelled items) | ≥80% agreement, Needs a Crewmate ≤20%, no unsafe escape | 95% agreement (171/180); gates @0.70: 23 scored, 3 Needs a Crewmate (10%; 4.2% of legit on-task), 4 rejected, 0 unsafe/off-task escaped; p50 109ms / p95 132ms | PASS |
| Browser `MediaRecorder` → Saaras | browser webm/opus accepted | 10.0s webm/opus (167KB) from our recorder with Chrome fake mic fed a TTS clip → HTTP 200, 654ms, transcript accurate for recorded span | PASS (synthetic input; physical phone mic still a Day-2 gate) |

## Run locally

```bash
bun install
cp .env.example .env.local   # fill Supabase URL/keys, Sarvam key, secrets (+ Firebase for Google, Sarvam Voice for calls)
# Apply supabase/migrations/0001_init.sql → 0002_rls.sql → 0003_functions.sql → 0004_multiskill_photos_voice.sql → 0005_skill_catalogue_elo.sql → 0006_activities_calls.sql → 0007_reading_skill.sql → 0009_season_anchor.sql → 0010_ai_governance.sql
# Create the private storage buckets (proof-audio, tts-audio, practice-photos):
bun scripts/setup-storage.ts
bun run dev                  # http://localhost:3000
bun run verify               # typegen + tsc + vitest + next build
bun run ai:usage             # optional read-only AI cost/telemetry report (last 7d; --days N)
bun scripts/verify-demo-seed.ts      # verify the seeded Hostel Crew demo state (read-only)
bun scripts/seed-demo.ts --apply     # refresh the Hostel Crew demo (resets only the 4 demo accounts)
bun scripts/day0-probes.ts --section=stt,tts,chat,prism,chat-fallback
VERIFY_BASE_URL=http://localhost:3111 bun scripts/verify-proofs.ts   # live proof-pipeline smoke
```

### Scheduler (cron)

`POST /api/cron/activity-calls` (per-minute reminder scheduler), `GET /api/cron/retention` (daily cleanup) and `GET /api/admin/ai-usage?days=7` (AI cost/repair summary) require `Authorization: Bearer <CRON_SECRET>`. The `scheduler/` Cloudflare Worker runs both on Cloudflare's free Workers plan (100k requests/day, 5 cron triggers, 1-minute granularity — this uses ~1,441 invocations/day):

```powershell
cd scheduler
bunx wrangler@latest login
bunx wrangler@latest secret put CRON_SECRET   # same value as Vercel Production CRON_SECRET
bunx wrangler@latest deploy
```

Manual trigger for tests/demo:

```powershell
$secret = (Select-String -Path .env.local -Pattern '^CRON_SECRET=(.*)$').Matches.Groups[1].Value
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/cron/activity-calls -Headers @{ Authorization = "Bearer $secret" }
```

Real call-reminder testing needs a webhook origin Sarvam can reach (the outbound call payload embeds `${NEXT_PUBLIC_APP_URL}/api/webhooks/sarvam/outbound?token=…`). Local `.env.local`'s `CALL_WEBHOOK_TOKEN` matches Vercel Production, so the simplest test is to set `NEXT_PUBLIC_APP_URL=https://elo-lyart-ten.vercel.app` and `SARVAM_VOICE_CALLS_ENABLED=1` in `.env.local` and restart dev: the local scheduler dials, the webhook is handled by prod (same Supabase project), and the local UI shows the updated call state. A tunnel (`NEXT_PUBLIC_APP_URL=https://<tunnel-host>`) also works. Create an activity with a call reminder inside the **08:00–21:30 IST** calling window (skill lead 0 min, Crew group lead 30 min; max 3 callbacks; consent required). Set calls back to `0` afterwards.

Helper for the live test (inside that window, with the dev server restarted):

```powershell
bun scripts/call-test.ts            # readiness check only (no writes, no calls)
bun scripts/call-test.ts --apply    # create a skill call-reminder activity, tick the local cron every minute,
                                    # print job/participant transitions through the snooze callback, then clean up
```

Architecture: the browser only talks to Next.js route handlers; all DB/storage access is server-side with the Supabase service role after cookie-session authz, behind deny-all RLS and service-role-only RPCs. Pure TypeScript modules own scoring (`lib/scoring`), call-window/callback rules (`lib/domain/activityCalls.ts`) and reading progress (`lib/domain/reading.ts`). Sarvam AI handles STT (Saaras v4), DeepSeek structured JSON, Prism gates and TTS (Bulbul v4 Flash, content-addressed cache for reusable Ollie lines); call reminders use Sarvam Voice Agents Instant Outbound with the signed-token webhook above. Vitest covers scoring, services, AI validation and UI helpers; GitHub Actions runs `typegen → typecheck → test → build` on every push.

Stack: Next.js 16 (App Router, TypeScript strict), CSS Modules on Painted League tokens, Supabase (Postgres + Auth + private Storage, BFF with service-role server access and deny-all RLS), Sarvam AI, Cloudflare Workers (scheduler), Vitest, Vercel (`bom1` project).

## Honest limits (as of 26 Dec 2026)

- **Physical device QA is not done yet.** Mic capture, MIME handling and playback have been verified in desktop Chrome (including a fake-mic MediaRecorder run) and the Apple-WebKit MP4/AAC MIME pick has a unit test (`tests/ui/audioMime.test.ts`); real Android Chrome and iPhone Safari remain to be verified on hardware.
- **Elo ratings and Global ladder** appear only when the rating API returns data (`SkillSummary.elo`, `SkillOverviewResponse.elo`, `GET /api/leaderboard?skill=`); unrated skills show Unrated at the 400 starting rating with no rank or delta, and no placeholder ratings are ever shown.
- **Google sign-in** needs the `NEXT_PUBLIC_FIREBASE_*` web config env vars on the deployment and the app origin in Firebase Auth's authorized domains (see `.env.example`). Popup, cancel, error mapping and redirect fallback are implemented. On the canonical HTTPS app host the client uses the app's own host as `authDomain` and `next.config.ts` proxies `/__/auth/*` to `<project>.firebaseapp.com`, so redirect sign-in is same-origin and works in browsers that partition third-party storage; Google OAuth must authorize `https://<app-domain>/__/auth/handler` for that domain. Localhost/preview hosts keep the Firebase-hosted helper (popup works; blocked popups show an allow-popups message rather than stranding the user).
- **DeepSeek-only structured JSON (batch 25).** `sarvam-105b` is retired from active duty: structured calls use `deepseekv4.1-flash-1214` with `reasoning_effort: "none"` only (one model, max 2 HTTP calls: initial + one schema repair or one network/5xx transport retry; 429 never retried). Ladders fall back to the deterministic template; voice proofs without a follow-up become Needs a Crewmate rather than a fake score; Cold Recall falls back to ladder warm-up. Per-user budget/quota holds, shared rate limits, TTS caching and `PRISM_VERIFY_THRESHOLD` calibration are deploy-safe even before migration `0010_ai_governance.sql` is applied.
- **Email confirmation** is still ON at the Supabase project level (`mailer_autoconfirm=false`); beta signup creates already-confirmed accounts through the server's admin path, and the confirm-email notice UX remains as a fallback.
- **Web + Expo mobile app:** the web app remains the primary/final product; `mobile/` also ships an Expo SDK 58 app (Expo Go preview, own setup in [mobile/README.md](mobile/README.md)) with bearer-token auth, Ollie daily brief, Cold Recall pre-step, Reading and activity call reminders. Mobile Round 2 QA bugs are listed in [research/known-issues.md](research/known-issues.md) section G. Web preview-only fixtures (`?preview=1`) exist for design QA and are never used in real mode.
- **Voice call reminders are off by default.** `SARVAM_VOICE_CALLS_ENABLED=0` holds the activity-call cron and outbound calls (prod stays at 0; the live Cloudflare Worker only materializes activities). The full path was exercised on a real phone on 27 Dec 2026: initial call → "do it later" → webhook `intent=later`, `snooze_minutes=15`, participant `later via=call`, snooze job scheduled → callback with the motivation line → "do it now" → participant `in via=call`. The consent gate, 08:00–21:30 IST window, 10/15/30-minute snooze buckets, 3-callback cap and no-consent skip are unit-tested; no-answer/busy outcomes have only been unit-tested so far. The UI shows call state only from server responses, and phone numbers are stored with explicit consent. The deployed `scheduler/` Cloudflare Worker triggers the cron every minute; manual triggering remains possible.
- **Reading recommendations are deterministic** (no LLM in the hot path): top 3 from the grounded candidate pool with deterministic reasons, cached in-memory + `reading_recommendation_cache` by user/fingerprint; they return `[]` when there are no finished/shelf seeds or candidates (the reading section hides the row when empty). `?recommendations=0` skips the lookup on hot overview reads.
- **Not built yet:** Crew admin tools beyond invite and leave (member removal/transfer), push notifications (in-app due banner and `.ics` only), profile photo upload, and native share sheets beyond copy text and copy link. Ollie chat/speak and voice transcription have live routes with graceful inline fallbacks in the UI; onboarding chat also falls back to a local skill extractor if the chat route is unavailable.
- Notifications are in-app due banner plus `.ics` only; no push.
- No clinical claims; 18+ only.
