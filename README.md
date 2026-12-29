# Elo

**Your daily proof, rated.**

Elo is a voice-first skill tracker and a fair Season League for small friend groups. Pick a skill, log what you practised, tell Ollie the owl in your own voice, and get a rated Proof Card you can share. Your Crew keeps you going without turning learning into a vanity streak contest.

Built for the **Sarvam AI Year-End Hackathon 2026**, Track T4 (Learn a New Skill).

![Elo landing page](design/assets/elo/landing-desktop.png)

**Live app:** https://elo-lyart-ten.vercel.app
**Android APK:** [Download from GitHub Releases](https://github.com/sujalmh/elo/releases/tag/mobile-v0.1.0-preview)
**Repository:** https://github.com/sujalmh/elo
**Demo video (90 seconds):** _public link added before final submission_

## Try it now

Use the test account to explore a full Crew with a week of history:

| Field | Value |
|---|---|
| Email | `riya.demo@elo.app` |
| Password | `EloDemo!2026` |
| Crew | **Hostel Crew** (8 members, join code `CREW26`) |

All eight Hostel Crew demo members use the same password: `riya.demo@elo.app` (admin), `aisha.demo@elo.app`, `rohan.demo@elo.app`, `tanvi.demo@elo.app`, `kabir.demo@elo.app`, `meera.demo@elo.app`, `arjun.demo@elo.app`, and `isha.demo@elo.app`. Each has seven days of practice history and practice photos.

1. Sign in on the web app at https://elo-lyart-ten.vercel.app.
2. Open **Today** to log practice, start a proof, or talk to Ollie.
3. Open **Crew** to see the Season League, daily board, proof feed, and everyone's practice logs.
4. Open **Skill** for the practice log, weekly stats, Elo rating, and private ladder.
5. Open the public Proof Cards: https://elo-lyart-ten.vercel.app/share/YGemxMNcR18I7McZ (Riya, Guitar) and https://elo-lyart-ten.vercel.app/share/F3BTK_Vaw4tWzGMe (Aisha, Python).
6. Sign up with your own email to start fresh onboarding and create a Crew. Hostel Crew is full at 8 of 8 members.

## What Elo does

- **Onboarding with Ollie.** Say what you want to learn and when. Ollie builds a shelf of 1 to 5 skills, each with its own schedule, and learns a 5-level private ladder for every skill. A plan card at the bottom shows each skill's days, time, and minutes, and updates as you talk.
- **Practice logs that take seconds.** Log minutes, a short note (typed or dictated), and an optional practice photo. Ollie can also log practice for you from chat.
- **Voice proofs.** Every day has an event type: Teach It, Tricky Bit, From Memory, Remix, or Before & After. Record a short voice proof or type it. Ollie asks one follow-up, then scores Evidence, Explain, and Struggle.
- **Proof Cards.** Every scored proof becomes a receipt and a public Proof Card that shows the score, the five tiles, a quote, and your practice photo.
- **Crews and a fair Season League.** Crews have 2 to 8 members. Seasons last 5 days and combine Proof Quality (55%), Consistency (40%), and Growth Index (5%). You can cheer proofs, vouch for a Crewmate's Needs a Crewmate proof, or flag one that looks off. Practice logs appear in the Crew updates deck too.
- **Ollie chat that acts.** Ask Ollie to change your plan, switch today's skill, update your focus, add a skill, or log a practice session. Ollie only confirms something after the action is saved.
- **Reading skill extras.** A Reading or Books skill adds a bookshelf, Open Library search, reading pace, and optional Crew visibility.
- **Crew activities and reminders.** Plan a group activity, respond Do it now / Do it later / Not today, and optionally enable call reminders. Live calls are off by default.
- **11 languages.** The mobile app UI and Ollie replies support English and 10 Indian languages. Ollie replies in the language of your latest message. The web UI is currently English.

![Elo public Proof Card](design/assets/elo/proof-card.png)

## The daily loop

1. **Pick**: choose a skill from your shelf.
2. **Log**: add minutes, a note, and optionally a photo. The log is saved to Today, your Skill page, and your Crew.
3. **Prove**: record a short voice proof or type it. If a second question follows, answer it in one take.
4. **Share**: read Ollie's feedback on the receipt, then share the Proof Card or keep it for yourself.
5. **Repeat**: the Season League updates after each proof, and the 2-minute card on Today always gives you a tiny next step.

## Scoring

- **Proof Score:** `10 * (Evidence + Explain + Struggle) / 6`. Each check is 0, 1, or 2, so scores are 0.0, 1.7, 3.3, 5.0, 6.7, 8.3, or 10.0. Rescue proofs (the 2-minute version) are capped at 6.0.
- **Proof 5:** Show Up, Evidence, Explain, Struggle, and Growth. Growth is feedback only and never enters the score.
- **Season League:** 5% Growth Index + 55% Proof Quality + 40% Consistency over a 5-day Season. A Baseline is your first full proof of the Season. Eligibility requires a Baseline plus at least one ranked full proof. Most Improved needs at least two ranked proofs after the Baseline.
- **Skill Elo:** new skills start at 400. Each scored non-Bonus proof moves the rating with K=32 and a floor of 100 against a par-1000 anchor.

The worked example in Hostel Crew: Aisha 85.3 (Python, Most Improved), Rohan 78.5 (UPSC), Tanvi 75.3 (Tamil), Riya 69.5 (Guitar), Kabir 66.9 (Cooking), Meera 66.4 (Workout), Arjun 65.0 (Sketching), and Isha 61.9 (Reading). All eight members have seven days of proofs and practice photos.

## Sarvam AI used

| Product | Model / endpoint | What Elo uses it for | Docs |
|---|---|---|---|
| Saaras v4 | `saaras:v4` via `POST /speech-to-text` (`mode=codemix`, `keyterms`) | Proof, answer, note, and chat voice transcription | [Saaras](https://docs.sarvam.ai/api/api-guides-tutorials/models/saaras) |
| DeepSeek on Sarvam Token Factory | `deepseekv4.1-flash-1214` via `/v2/chat/completions` (strict JSON Schema, `reasoning_effort: none`) | Onboarding plans and ladders, Ollie chat and actions, proof follow-up quotes and notebook titles, Cold Recall questions, share card quotes | [Models](https://docs.sarvam.ai/api/getting-started/models) |
| Sarvam Prism | `sarvam-prism` via `/v2/systemone` | Calibrated Evidence, Explain, and Struggle checks plus safety gates (`on_task`, `prompt_injection`, `harassment_nsfw`) | [Models](https://docs.sarvam.ai/api/getting-started/models) |
| Bulbul v4 Flash | `bulbul:v4-flash` via text-to-speech | Ollie's voice replies, greeting lines, recorder prompts, and receipt lines, with a content-addressed cache | [Text to speech](https://docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/overview) |
| Sarvam Voice Agents | Instant Outbound calls through a signed-token webhook | Optional call reminders for scheduled activities, off by default (`SARVAM_VOICE_CALLS_ENABLED=0`) | [Sarvam API docs](https://docs.sarvam.ai/) |

DeepSeek is called through Sarvam's Token Factory so all AI features use one Sarvam API key and billing balance. Every AI route has daily budget guards, per-user rate limits, cached audio, and a deterministic fallback so the app keeps working when a model is unavailable.

## Tech stack

- **Web:** Next.js 16 App Router, React 19, TypeScript strict, CSS Modules using the Painted Pastel League tokens, no UI framework.
- **Mobile:** Expo SDK 58 / React Native app in [`mobile/`](mobile/README.md), bearer auth, Android release APK in GitHub Releases.
- **Backend:** Supabase Postgres, Auth, and private Storage. Row level security is deny-all; route handlers and RPCs use the service role after session or bearer auth.
- **AI:** Sarvam API through server routes only. Keys never reach the browser or app bundle.
- **Scheduler:** Cloudflare Worker in [`scheduler/`](scheduler) calls the reminder cron every minute.
- **Hosting:** Vercel for the web app and API routes. GitHub Actions runs typegen, typecheck, tests, and the production build on every push.

### Repository map

```
app/                 Next.js pages and API route handlers
components/          Painted Pastel League UI (Today, Crew, Skill, Ollie, Proof Card, onboarding)
lib/ai/              Prompts, JSON schemas, sanitizers, Phase A/B pipeline, ladder generation
lib/scoring/         Pure scoring: proof score, gates, growth, Season League, Elo, streaks
lib/services/        Server services: onboarding, check-ins, proofs, Crews, overviews, Ollie, receipts
mobile/              Expo app (iOS simulator / Android)
supabase/            SQL migrations 0001 to 0010
scheduler/           Cloudflare Worker cron
scripts/             Verification and seed helpers
tests/               Vitest suites (scoring, services, AI validation, UI helpers, i18n)
design/              Painted League sketches, tokens, and assets
research/            Product spec, architecture notes, AI usage audit, known issues, media evidence
```

## Run locally

Requirements: Bun, Node.js 22 or newer, and a Supabase project with the migrations applied.

```bash
bun install
cp .env.example .env.local
```

Fill `.env.local` with your Supabase URL, anon key, service role key, Sarvam API key, and app secret. Firebase variables are only needed for Google sign-in. Sarvam Voice variables are only needed for call reminders.

Apply the SQL migrations in order:

```
supabase/migrations/0001_init.sql
supabase/migrations/0002_rls.sql
supabase/migrations/0003_functions.sql
supabase/migrations/0004_multiskill_photos_voice.sql
supabase/migrations/0005_skill_catalogue_elo.sql
supabase/migrations/0006_activities_calls.sql
supabase/migrations/0007_reading_skill.sql
supabase/migrations/0009_season_anchor.sql
supabase/migrations/0010_ai_governance.sql
```

Create the private storage buckets and start the app:

```bash
bun scripts/setup-storage.ts
bun run dev
```

Useful commands:

```bash
bun run verify                  # typegen + typecheck + Vitest + production build
bun run ai:usage                # AI usage and budget report, last 7 days by default
bun scripts/seed-demo.ts        # dry run of the Hostel Crew showcase seed
bun scripts/seed-demo.ts --apply
bun scripts/verify-demo-seed.ts # read-only check of the seeded demo state
bun scripts/verify-onboarding-plans.ts  # live check of per-skill onboarding plans
```

Mobile app:

```bash
cd mobile
bun install
bun x expo start
```

The release APK talks to the production API. For local development, point `EXPO_PUBLIC_API_URL` at your machine's LAN IP and run the web app with `bun run dev -- -p 3117`.

### Cron endpoints

- `POST /api/cron/activity-calls` runs the per-minute activity reminder scheduler.
- `GET /api/cron/retention` runs daily cleanup for old audio, caches, holds, and expired rows.
- `GET /api/admin/ai-usage?days=7` returns the AI usage and cost summary.

All three require `Authorization: Bearer <CRON_SECRET>`. The Cloudflare Worker deploys with `bunx wrangler deploy` from `scheduler/` after `wrangler secret put CRON_SECRET`.

## Tests and quality

- `bun run verify` runs typegen, strict TypeScript, the full Vitest suite, and the Next.js production build. The suite covers scoring invariants (including exhaustive League monotonicity), AI validators and fallbacks, service flows, onboarding plan merging, localization parity, and UI helpers.
- The mobile app passes `tsc --noEmit`, Expo lint, and `expo export --platform android`.
- `GET /api/admin/ai-usage` tracks spend and response quality by route, model, and user, with alerts for schema failures, repair rate, errors, retired model traffic, and daily budget.
- The seeded Hostel Crew is checked by `scripts/verify-demo-seed.ts` for an exact worked example, full 8-member crew, seven days of proofs per member, practice photos, and public Proof Cards.

## Honest limits

- **Web UI is English only.** Mobile UI translations cover English and 10 Indian languages. Ollie replies follow the language of the learner's latest message on both.
- **The Android APK is a debug-signed preview build.** It installs and updates in place but is not a Play Store build. iOS runs through Expo Go or a local dev build.
- **Microphone capture needs a real device.** The simulator cannot record microphone audio reliably; typed proofs and typed notes work everywhere.
- **Call reminders are off by default.** The outbound call path is implemented and tested, including the consent gate, calling window, snooze buckets, and callback cap, but production stays at `SARVAM_VOICE_CALLS_ENABLED=0` until explicitly enabled.
- **Google sign-in needs Firebase configuration.** Set the `NEXT_PUBLIC_FIREBASE_*` variables and authorize the app domain. Email and password sign-in works without it.
- **Supabase email confirmation is enabled on the project.** New beta accounts created through the server path are already confirmed.
- **Not built yet:** push notifications, Crew admin tools beyond invite and leave, profile photo upload, and native share sheets beyond copy text and copy link.
- **Reading recommendations are deterministic.** They are selected from your own shelf, finished books, and Crew books, with no LLM in the read path.
- **Ollie is an AI coach, not a clinical service.** Elo is for adults 18 and over and makes no health or therapy claims.

## More docs

- [Product spec](research/reference/product-spec.md)
- [Architecture](research/reference/architecture.md)
- [Feature plan](research/feature-plan.md)
- [AI usage audit](research/ai-usage-audit.md)
- [Known issues and QA log](research/known-issues.md)
- [Mobile app setup](mobile/README.md)
- [Painted League design board](design/sketch-board.webp) and [UI plan](design/ui-plan.md)
