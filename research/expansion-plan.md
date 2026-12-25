# Elo Expansion Plan — Phone-first (rev 2, pending approval)

**Date:** 26 Dec 2026 (IST) · **Status:** rev 2 for user approval. The **round-2 quick fixes** (per-skill schedule, global skill catalogue + Elo, Today declutter) are requested now by the user and are shipping ahead of this expansion — see §12.
**Current product:** live web/PWA at https://elo-lyart-ten.vercel.app, main at `5941ccf` (recorder hook-order crash fixed and live), Next.js BFF on Vercel, Supabase project `eoteidoxzomnvpepprgc`, Sarvam Saaras/Bulbul/105B/Prism, Firebase project `elo-auth`.
**Deadline:** final submission 12:00 AM IST 30 Dec 2026; last full day 29 Dec. ~3 days remain.
**Read with:** [known-issues.md](known-issues.md), [feature-plan.md](feature-plan.md), [work-split.md](work-split.md).

---

## 1. Locked answers from the user (rev 2)

1. **Main product is the phone app.** Use the fastest path to completion: **Expo / React Native**. The live web/PWA stays up as the fallback and complete current product.
2. **Calls use Sarvam Voice Agents** with the phone number the user already created on Indus Sarvam. OpenCode Chrome/browser or the Voice Agents MCP (`https://mcp.sarvam.ai/voice-agents`) may be used; ask when accounts/secrets are required.
3. **Ask whenever accounts/secrets are required.**
4. **Savings comparison is parked** for now.
5. **Books are one of the skills**, not a separate feature/tab. **Calls are general activity reminders**: for any activity with a set time of day, the user can opt into a call reminder, then on the call choose **do it now**, **snooze / do it later**, or skip; snooze leads to a callback later **with a bit of motivation**.
6. **Group activities use the same status flow as individual skills**: members mark **show up**, **not coming**, or **do it later**.

---

## 2. What changes from rev 1

| Rev 1 assumption | Rev 2 decision |
|---|---|
| Native app as a companion; web primary | **Expo/React Native app is the primary new client**; web stays live fallback |
| Dedicated 5th **Books** tab | **No Books tab** — reading/book tracking lives inside the **Reading** skill |
| Third-party telephony adapter (Exotel/Twilio) + DTMF keypad + Saaras classification server-side | **Sarvam Voice Agents Instant Outbound API** with the rented Indus number; natural **speech-only** agent (Voice Agents docs: DTMF is still planned), agent extracts intent variables; no separate server-side STT/LLM classification |
| Calls only for group sessions at T−30 | **Call reminders for any activity with a time**; individual skill activities and Crew group activities share one status/call engine |
| Compare MVP (savings, screen time, development) | **Parked** with savings; only existing Crew Ladder/stats remain. Revisit after core ships |
| Full duplex call bot, iOS screen time, bank AA, store release | **Out of scope** |

**Removed from this window:** Books tab; Compare/savings/screen-time/development modules; account aggregator; HealthKit/Health Connect sync; DTMF/keypad; app-store submission; third-party Exotel/Twilio. (See §11.)

---

## 3. Verified Sarvam Voice Agents facts (26 Dec 2026, live Indus workspace in Chrome)

- Logged-in Indus workspace: **1,501 credits**, Voice Agents spend ₹59.00 (phone rental). **One active number** (Sarvam Vobiz, rented, renews 24 Jan 2027; full E.164 kept in env/ops notes, not committed here).
- **Zero agents created yet; zero API keys created yet.** The "Elo Reminder" agent + a workspace API key must be created and committed before calls can fire.
- **Instant Outbound API** (`docs.sarvam.ai/api-reference/instant-outbound/create`):
  - `POST https://apps.sarvam.ai/api/outbounds/v1/orgs/{org_id}/workspaces/{workspace_id}/outbounds`
  - Headers: `Content-Type: application/json`, `X-API-Key: <workspace API key>`
  - Body:
    - `app_config.app_id` (agent id), `app_config.app_version` (integer committed version), `app_type: "agent"`
    - `app_config.connection_config: { connection_id, agent_phone_number: "<rented Indus number>" }` (connection: Sarvam Vobiz)
    - `app_config.agent_variables`: our per-call context (name, activity, callback flag, motivation line)
    - `app_config.app_overrides`: `initial_bot_message?`, `initial_state_name?`, `initial_language_name?` (enum: Bengali, Gujarati, Kannada, Malayalam, Tamil, Telugu, Punjabi, Sanskrit, Odia, Marathi, Hindi, English, Assamese)
    - `user_config.user_phone_number` (E.164 destination)
    - `webhook_config: { url, metadata }` (optional but used)
  - Response: `{ attempt_id }` (200). 422 = validation error.
- **Webhook payload** (`docs.sarvam.ai/api-reference/instant-outbound/webhook-payload`): posts after each attempt with `attempt_id`, `status` (`connected` | `no_answer` | `busy` | `failed`), `app_id`, `app_version`, `duration`, `interaction_id`, `failure_reason`, `final_agent_variables`, `interaction_transcript`, and echoed `webhook_config` (including our `metadata`). Inline webhook URLs are not HMAC-signed like saved campaign webhooks, so the URL carries an unguessable token and we correlate via metadata + attempt_id. Data Fetch APIs/`attempt_id` exist as reconciliation.
- **Voice-agent limitations:** DTMF/keypad input is **not available today** (docs list it as planned) → the call is a natural spoken conversation; the agent's own LLM extracts outputs into agent variables. Outbound concurrency/limits apply on PAYG (earlier docs: 4 concurrent calls / 20 starts per minute); our call volume is tiny. Calls cost ~₹3.50/min + telephony pulse + number rental; 1,501 credits cover a hackathon demo comfortably.
- **Why this path:** the user already has the number and credits; no third-party telephony account or KYC needed. Calls trigger at the exact moment from our scheduler via Instant Outbound (the docs' "moment-critical reminders" use case).

---

## 4. Product model — activities, statuses, calls

### 4.1 One activity model for individual skills and Crew activities

An **activity** is anything scheduled at a date + time:

- **Individual skill activity** — auto-materialized for each scheduled practice day from that skill's own habit plan (per-skill days/time/minutes from the round-2 fix), or created one-off by the user tied to a skill. Default `call_reminder` follows the skill plan/one-off toggle.
- **Group activity** — created by any active Crew member: title (≤60), date/time, optional duration/note/place, call-reminder toggle (default on). All active Crew members are auto-added as participants.

**Unified response status** (same flow, same endpoint, individual and group):

| User choice (app label) | Group label | Stored status |
|---|---|---|
| Do it now | Show up | `in` |
| Do it later / Snooze | Do it later | `later` |
| Not today | Not coming | `out` |
| no response yet | no response yet | `pending` (null in DB) |

- Responded via app or via call. `in`/`later`/`out` is stored on the participant row; changing it cancels/creates pending call jobs.
- Logging practice/proof remains the existing check-in/proof system; "Do it now" on an individual skill activity opens the practice log/proof flow. Crew "Show up" just records status (no proof required).
- Every activity carries `call_reminder` and `call_lead_minutes` (individual skill default `0` = at its time; Crew default `30` = 30 min before, editable; callbacks computed from snooze time).

### 4.2 Call reminder flow

1. **Contact consent (You screen):** phone number in E.164 + explicit checkbox "Elo may call me at this number for activity reminders" + global call-reminders toggle. No phone/consent → **no call ever**; activity still works in-app. Phone is never shown to anyone.
2. **Scheduling:** when an activity is created/materialized with `call_reminder=true`, eligible participants (owner for individual; Crew members with phone + consent, not already `in`/`out`) get a pending `activity_call_jobs` row at `starts_at - call_lead_minutes` (clamped to calling window; outside window → no call).
3. **Cron every minute:** a small Cloudflare Worker cron calls `POST /api/cron/activity-calls` with `CRON_SECRET`; the route materializes today's scheduled skill activities, creates missing initial jobs, atomically claims due jobs (`scheduled → dialing`), and calls Instant Outbound with:
   - `app_id` + committed `app_version` of the **Elo Reminder** agent
   - `connection_id` + `agent_phone_number` (the rented Indus number; exact value in env/ops notes)
   - `user_phone_number` = participant's contact phone
   - `initial_language_name` mapped from `profile.ollieLang` (12-language enum; English fallback)
   - `initial_bot_message` = our dynamic opening line (activity title/time/name; callback variant includes the motivation line; localized template or English fallback)
   - `agent_variables`: `user_name`, `activity_title`, `activity_kind` (`skill` | `group`), `activity_time`, `is_callback`, `motivation_line` (for callback)
   - `webhook_config.url` = live `https://elo-lyart-ten.vercel.app/api/webhooks/sarvam/outbound?token=<CALL_WEBHOOK_SECRET>` and `metadata` = `{ callJobId, activityId, userId }`
   - Store `attempt_id`, mark `dialing`.
4. **Elo Reminder agent (single-state, committed version):** warm short Ollie-style voice. It reminds the user of the activity; for an individual skill offers **do it now / do it later / not today**; for a Crew activity offers **show up / not coming / do it later**. If later, it asks/confirms when to call back (default 10 min; 10/15/30 accepted) and confirms; if not now, accepts without shaming. It ends politely and outputs variables: `intent` (`do_now` | `later` | `skip` | `unclear`), `snooze_minutes` (number|null), optional short `user_note`. No keypad; no medical/clinical claims; language switching follows the user.
5. **Webhook:** verify token + `attempt_id` matches the stored dialing job. Record `status` (`connected` / `no_answer` / `busy` / `failed`), duration, `interaction_id`; on `connected` read `final_agent_variables`:
   - `do_now` → participant `in` (`responded_via='call'`)
   - `skip` → `out` (`responded_via='call'`)
   - `later` → `later`, schedule a **snooze callback job** at `now + snooze_minutes` (default 10, clamp 10–30; only within 08:00–21:30 IST; max 3 callbacks per activity)
   - `unclear` / missing → keep `pending`, record intent unclear; user can respond in app.
   - `no_answer`/`busy`/`failed` → mark job; no automatic retry in P0 (user still sees activity in app; avoids spam).
6. **Snooze callback with motivation:** `kind='snooze'`, `is_callback=true`; `motivation_line` comes from the deterministic `buildTwoMinPlan` (focus milestone + latest proof feedback/quote) for skills, or a warm short line for Crew activities; a different opening line says "You asked me to nudge you… two minutes is enough to keep the promise."
7. **App snooze:** choosing "Do it later" in the app sets `later` and schedules the same callback when call reminder + consent exist (else just status). Choosing `in`/`out` or cancelling the activity cancels pending jobs. Callback passing 21:30 or the max 3 snoozes is dropped (status remains `later`).
8. **Reconciliation:** if a webhook is lost, cron can mark stale `dialing` jobs after N minutes and optionally poll Data Fetch by `attempt_id` (P1). No transcript stored in P0 (only status, intent, duration, attempt ids).

### 4.3 Data model — `supabase/migrations/0006_activities_calls.sql` (additive)

- `activities`: `id` uuid PK, `kind` (`skill`|`group`), `owner_user_id` uuid not null, `crew_id` uuid null (group only), `skill_id` uuid null (skill activities), `title` text ≤60, `note` text ≤240 null, `starts_at` timestamptz not null, `duration_minutes` int null, `call_reminder` bool default false, `call_lead_minutes` int default 0 check 0–120, `source` (`scheduled`|`manual`|`crew`), `activity_date` date (IST Proof Day for materialized skill activities), `created_by` uuid, `cancelled_at` timestamptz null, `created_at`, `updated_at`. Unique partial index on `(owner_user_id, skill_id, activity_date)` where `kind='skill'` and `cancelled_at is null` (idempotent materialization); indexes on `(crew_id, starts_at)` and `(owner_user_id, starts_at)`.
- `activity_participants`: `activity_id` FK cascade, `user_id` FK, `response` (`in`|`out`|`later`|null), `responded_at` timestamptz null, `responded_via` (`app`|`call`|null), `snooze_minutes` int null, `created_at`, `updated_at`; PK `(activity_id, user_id)`.
- `activity_call_jobs`: `id` uuid PK, `activity_id` FK cascade, `user_id` FK, `kind` (`initial`|`snooze`), `attempt_no` int (1 for initial, 1..3 for snooze), `scheduled_for` timestamptz, `status` (`scheduled`|`dialing`|`completed`|`no_answer`|`busy`|`failed`|`skipped`|`cancelled`), `provider` default `'sarvam'`, `provider_attempt_id` text null, `provider_interaction_id` text null, `intent` (`do_now`|`later`|`skip`|`unclear`|null), `snooze_minutes` int null, `duration_seconds` numeric null, `error_code` text null, `started_at`, `completed_at`, `created_at`, `updated_at`. Unique `(activity_id, user_id, kind, attempt_no)` (where applicable) or idempotent insert; index `(status, scheduled_for)`.
- `contact_settings`: `user_id` PK FK, `phone_e164` text null (regex `^\+[1-9]\d{7,14}$`), `call_consent_at` timestamptz null, `call_consent_version` text null, `call_reminders_enabled` bool default false, `updated_at`.
- RLS enabled, no policies, revoke all from anon/authenticated/public, grant service_role (same as 0002); atomic claim SQL RPC in 0003 style if needed.
- No remote push/device tables required for P0 (calls + in-app).

### 4.4 Routes, contracts, UI

Routes (all `withRoute`, cookie or mobile bearer):
- `GET /api/activities?from=YYYY-MM-DD&to=YYYY-MM-DD` → materializes today's scheduled skill activities, returns my activities (individual + my Crew's group activities) with my participant status, call-reminder toggle, next pending/callback job state (`scheduled_at`, `kind`), and Crew participant statuses for group activities.
- `POST /api/activities` → create a one-off individual skill activity or group activity. Group: any Crew member; adds all active Crew members as pending participants.
- `PATCH /api/activities/:id` → owner/creator or Crew admin: title, starts_at, call_reminder, call_lead_minutes, note, or cancel. Reschedules/cancels pending jobs.
- `POST /api/activities/:id/respond` `{ response: 'in'|'out'|'later', snoozeMinutes?: 10|15|30 }` → updates caller's participant row, cancels pending own jobs; on `later` + eligible contact, schedules a snooze callback; returns updated activity/participant.
- `GET /api/contact`, `PATCH /api/contact` → ContactSettings (`phoneE164?`, `callConsent?`, `callRemindersEnabled?`).
- `POST /api/cron/activity-calls` (secret) → materialize + schedule + claim + dial due jobs; counts only.
- `POST /api/webhooks/sarvam/outbound?token=...` (public, unguessable token) → process Instant Outbound outcome.
- Contracts (`lib/contracts.ts`): `ActivityKind`, `ActivityResponseStatus`, `ActivityCallState`, `ActivityParticipant`, `ActivitySummary`, `ActivityListResponse`, `CreateActivityRequest`, `UpdateActivityRequest`, `ActivityRespondRequest`, `ActivityRespondResponse`, `ContactSettings`, `UpdateContactRequest`; `API.activities`, `API.activity(id)`, `API.contact`, `API.cronActivityCalls`.
- Native UI: **Today** shows today's activities under the single skills strip — one hero next activity with **Do it now / Do it later / Not today** (group: **Show up / Not coming / Do it later**) and a quiet call indicator ("Call at 7:00 pm" / "Calling…" / "Snoozed — callback at 7:10 pm"); other activities as compact rows. **Crew › Activities** lists upcoming/past group activities, create sheet, participant status row (same chips), call indicator. **You** has phone + consent + call reminder toggle. No clutter; no fake "called" state.
- Web P0: existing web remains live fallback untouched; new activities are native-first. Optional web parity later.

### 4.5 Milestone acceptance

- Create a real group activity with call reminder; cron fires at the set offset; consented phone rings from the rented Indus number; Ollie speaks the reminder; saying "I'll do it later" / "snooze 10 minutes" produces `later` status and a **second call ~10 min later with the motivation line**; answering "doing it now" sets `in`; app (same screen) reflects status. Individual skill activity call works the same. No call to numbers without consent; calling window enforced. Verified with real live call + webhook evidence, not mocks.

---

## 5. Books inside the Reading skill (no separate tab)

- **Reading is a skill** on the shelf: add it to onboarding suggestions (`Reading`) and the Add-skill picker; existing free-form names like "Book reading"/"Books" canonicalize via the global catalogue (round-2 B) and resolve to the reading capability. Book tracking appears **inside that skill's detail screen** (`/app/skill`→select skill; native Skills→skill). No bottom tab, no standalone Books section.
- **UX inside Reading skill:**
  - Current book hero: cover, title/author, progress bar (current page / total pages), pace, primary "Log reading".
  - Shelves: `Want to read` · `Reading` · `Finished` (ratings 1–5 and short note optional).
  - Add/search book: Open Library search (no API key; server-side, 3s timeout) with manual title/author/pages fallback; cover URLs normalized; `~N pages` when edition count is approximate, user can override total pages.
  - **Log reading sheet:** pages read, minutes, optional note/photo (existing private `practice-photos` bucket). Updates progress; if this is today's Reading practice it can also create the normal check-in (minutes) so the existing proof/Ollie loop works; book title + pages are appended to the check-in context used for Ollie's question.
  - Stats: pages/day over last 7 Proof Days (transparent formula = pages logged ÷ 7), minutes this week, active days, finished books. Pace is informational, never a score; Reading's **Elo rating** comes only from ranked scored proofs like any other skill (round-2 B).
  - Crew reads: Crewmates who have a Reading skill show current book, pace, finished books and notes; tap a finished book to add to Want to read. Default **Crew-visible with an opt-out toggle** (You/Reading settings); never on the public Proof Card unless explicitly shared.
  - Recommendations: deterministic candidate pool from Open Library subjects/authors of finished books + Crew finished books not on the user's shelf; existing `callChatJson` ranks 3 with one grounded reason each, server drops any non-candidate title; deterministic fallback if AI fails. Display 3 cards with "Why this?" + "Add to shelf". (P1 if time runs short; core shelf/progress/log/Crew reads first.)
- **Data — `supabase/migrations/0007_reading_skill.sql` (additive):**
  - `book_cache` (`id`, `provider` `openlibrary`|`manual`, `provider_key`, `title`, `authors` jsonb/text[], `cover_url`, `page_count` nullable, `isbn13` nullable, `subjects` text[], `first_publish_year`, `raw_json`, `fetched_at`, unique `(provider, provider_key)`).
  - `reading_entries` (`id`, `user_id`, `catalogue_id` or `skill_id` link? attach to user's Reading skill implicitly; store `user_id`, `book_id` nullable, `title`, `author`, `cover_url`, `total_pages` nullable, `current_page` default 0, `status` `want`|`reading`|`finished`, `rating` 1–5 nullable, `review_note` ≤500, `started_at`, `finished_at`, `created_at`, `updated_at`; unique `(user_id, book_id)` where book_id not null).
  - `reading_sessions` (`id`, `user_id`, `entry_id`, `proof_date`, `pages`, `minutes`, `note` ≤200, `photo_url`/path nullable, `checkin_id` nullable, `created_at`).
  - `reading_privacy` or add `share_reading` to `profiles`/`contact_settings` (default true = Crew-visible).
- **Routes:** `GET /api/books/search?q=`, `GET /api/reading/overview`, `POST /api/reading/entries`, `PATCH /api/reading/entries/:id`, `POST /api/reading/entries/:id/sessions`, `GET /api/crew/reading`, `PATCH /api/profile` (`shareReading?`). Contracts: `BookSearchResult`, `ReadingEntry`, `ReadingSession`, `ReadingOverviewResponse`, `CrewReadingResponse`, `ReadingRecommendation`, `ReadingPrivacy`.
- **Check-in tie-in:** `CheckinRequest` optional `readingEntryId?`; server appends book context into the check-in/proof context (no new AI provider).
- **Milestone acceptance:** search/add real Open Library book inside Reading skill, update progress, log pages/minutes, see 7-day pace; friend in Crew sees current/finished book and opt-out hides it; Reading skill proof goes through existing proof flow and its Elo updates; recommendations (if shipped) return real books with valid reasons. No books on Today as a separate block.

---

## 6. Phone-first Expo / React Native app

### 6.1 Approach

- **Stack:** Expo (current SDK) + React Native + TypeScript + Expo Router, in a new top-level `mobile/` app inside this repo (own `package.json`/`tsconfig`; root Next.js `tsconfig` excludes `mobile/`, Vercel build ignores it). Reuse the existing Next.js API/contracts/design language — no backend rewrite.
- **Fastest delivery:** **Expo Go** on the already-booted iOS Simulator (iPhone 17 Pro, Xcode 27.2) and on a physical phone for the demo. No App Store/Play submission. A dev build/EAS is only needed for remote push or custom native modules — not P0.
- **Web stays live:** next app continues as fallback; mobile is the main new experience. Backend changes are additive and shared.
- **Visual identity:** Painted League tokens (paper/cream, ink, marigold/vermilion, painted frames, Fraunces + Instrument Sans) carried into React Native styles; calm layout — max one hero/primary action per screen, no dashboard grids, no AI faces, no extra badge economy.

### 6.2 Auth & API

- Add **bearer token authentication** to the existing API alongside cookies: `withRoute`/auth accepts `Authorization: Bearer <Supabase access JWT>` verified server-side (Supabase `getUser`), user context identical; CSRF same-origin check only applies to cookie browser flows. Web cookie sessions untouched.
- Mobile sign-in/up via existing `/api/auth/login`, `/api/auth/signup` (additive mobile mode returning Supabase access + refresh tokens + state) and Google via existing `/api/auth/google` (mobile mode returns tokens; native Google flow is a stretch). Tokens stored in `expo-secure-store`; refresh supported. All existing endpoints (bootstrap, skills, checkins, proofs, crew, etc.) work with bearer auth.
- API base URL from `EXPO_PUBLIC_API_URL` (defaults to live `https://elo-lyart-ten.vercel.app`) so the phone works on any network. No secrets in the app (only Supabase anon/public config as needed).

### 6.3 Navigation and screens (primary scope)

Bottom tabs: **Today · Crew · [+ center action] · Skills · You** (4 tabs + raised center Log/Record action, matching Painted League's dock).

P0 screens that must work end-to-end on device:
1. **Auth:** sign in / sign up (email+password); Google native optional stretch; session persists.
2. **Crew gate:** create Crew or join by 6-char code; invite link copy.
3. **Onboarding:** add skills (suggestions incl. **Reading**), each with its own days/time/minutes (sensible defaults; editable), Ollie language; Start practising once ≥1 skill. Concise/quick — no long rigid wizard; Ollie chat can be simplified or added later.
4. **Today:** one horizontally scrollable skills row (round-2 declutter; per-skill minutes/target/Elo) + today's **activities** (today's skill activities + Crew group activities) with statuses (**Do it now / Do it later / Not today**; group **Show up / Not coming / Do it later**), call indicator/toggle, primary "Log practice" / "Start proof" for the active skill. Calm, no duplicate rows/cards.
5. **Practice & proof flow (core Elo loop):** log practice (minutes, note, optional photo via image picker → `/api/checkins` + photo upload) → record voice proof 10–28s (`expo-audio`; m4a/mp4 MIME supported by backend) or typed proof → upload to `/api/proofs` → Ollie's follow-up question (`/api/proofs/:id/question`, play audio) → answer by voice (10–20s) or typed → submit → receipt (score, feedback, Ollie audio, share-card link). Polls real API; loading/error/retry states.
6. **Skills:** shelf, add skill, skill detail with focus, ladder, **own plan edit** (days/minutes/time/call reminder default), Elo rating + **Global ladder** sheet (from round-2 B), practice log/notebook summary, and the **Reading book section** (§5) when the skill is Reading.
7. **Crew:** Crew streak/League summary (existing `/api/crew/overview`), **Activities** segment: upcoming/past group activities, plan activity sheet, participant statuses, respond buttons, call indicators. (Full Vouch/feed may be simplified initially; statuses/activities are P0.)
8. **You:** display name, Ollie language, **phone number + call consent + call reminders toggle**, Reading visibility, sign out, delete account (typed confirm optional).

**Not P0:** remote push notifications (calls are the reminder; in-app + local notification optional), widgets/watch, offline mode, full web parity, App Store release. Push can be added if Expo/FCM/APNs accounts are provided and time allows.

### 6.4 Native technical notes

- Audio: `expo-audio` (recording plays AAC/m4a on iOS, mp4/m4a on Android — backend already accepts `audio/mp4`/`audio/x-m4a`/`audio/webm`; verify recorded MIME against `/api/proofs`). Playback of Bulbul/Saaras URLs via `expo-audio`.
- Photos: `expo-image-picker` (library), multipart upload.
- Session: `expo-secure-store`.
- Notifications: `expo-notifications` local only (optional); no remote push dependency.
- Build/run: `npx expo start` + Expo Go; simulator test with `xcrun simctl`/deep links; test on physical phone via QR for real demo. Keep native code in `mobile/` with its own `npm/bun` scripts; do not break root `bun run verify`.
- Testing gate: run the app against the live API on iOS Simulator (and real phone if available); use existing demo accounts/crew plus a freshly signed-up account; no preview fixtures in the app.

---

## 7. Pre-flight and round-2 quick fixes (ship first)

1. **Round-2 fixes requested now** (backend manager + UI manager in parallel; detailed in §12):
   - Per-skill schedule: onboarding/add-skill accept per-skill `plan`; editing uses `PATCH /api/plan` with `skillId`; defaults for a new skill are its own (Mon–Fri, 20 min, 19:30). Today cue/2-min plan use the selected skill's plan.
   - Today declutter: one scrollable skills row with per-skill stats; remove duplicate rows/cards (UI only).
   - Global skill catalogue + Elo per skill + global leaderboard (migration `0005`, backfill real proofs, leaderboard UI on Skill/Today tiles).
2. **Known issues from [`research/known-issues.md`](known-issues.md):** P0 recorder hook crash is fixed and live (`5941ccf`); still verify the remaining P1 items (iOS Safari playback/toolbar/photo picker/voice-answer/Skill chat) during current UI pass. Google sign-in real E2E remains open (P2; web email/password works; native email/password first).
3. **Fallback routing:** code shows DeepSeek primary/105B fallback for structured JSON and 105B primary/DeepSeek fallback for ladders; add one live forced-fallback assertion.
4. **Web must stay green** through every backend/UI change: `bun run verify` + real live smoke; additive migrations only; no rewrite of auth/web sessions.

---

## 8. External accounts / secrets needed (ask when required)

1. **Voice Agents:** Indus workspace is accessible via Chrome (number active, 1,501 credits). Needed:
   - **Permission** to create the **Elo Reminder** agent and a workspace **API key** inside the logged-in Indus workspace (via Chrome UI; or the user provides the API key via the secret prompt). Store key only in `.env.local`/Vercel (`SARVAM_VOICE_API_KEY` or similar); never print/commit.
   - Agent must be committed to a version (`app_version` integer) and connection id/number recorded in env (`SARVAM_VOICE_AGENT_ID`, `SARVAM_VOICE_APP_VERSION`, `SARVAM_VOICE_CONNECTION_ID`, `SARVAM_VOICE_FROM_NUMBER` (rented Indus number), `SARVAM_VOICE_ORG_ID`, `SARVAM_VOICE_WORKSPACE_ID`).
   - **Consenting test phone number(s)** to call (user's own phone) for real E2E; nobody is called without consent. Callback timing & snooze defaults to confirm.
2. **Cron:** confirm Cloudflare account/API token access for a tiny cron Worker (every minute) calling the Vercel cron route; if unavailable, alternative is Supabase scheduled/pg_cron or ask for a free scheduler. Demo can also use a manual trigger.
3. **Mobile/demo:** Expo Go works without accounts on iOS Simulator; physical phone via Expo Go (no account required). EAS/Expo account, APNs, FCM, Apple Developer only needed for remote push/dev build — optional stretch. Google native sign-in needs Firebase iOS/Android app config in `elo-auth` (stretch).
4. **Books:** Open Library requires no key.
5. **Webhook secret/CRON_SECRET:** generated locally/added to Vercel env; no user action.

---

## 9. Phased milestones (provisional; ship round-2 first)

Owners: **BE** backend/AI lane (`backend-ai` worktree, commits as `sujnankumar`); **UI** UI lane (`main`, commits as `Sujal M H`); **LEAD/BOSS** review, verify, accounts. Max **3 active subagents/employees total** across lanes.

| Phase | Time box | Backend | UI / Native | Demo-able exit |
|---|---|---|---|---|
| **M0 Round-2 + pre-flight** | Now, ~4h | Round-2 A/B contract+service+migration 0005+backfill+leaderboard; apply live; verify real data | Round-2 per-skill schedule UI, Today declutter, Elo/global ladder; keep web green; scaffold Expo app + bearer auth | Per-skill schedule works; global ladder shows real Elo; mobile app signs in to live API |
| **M1 Activities + calls + Today** | Day 1 (Dec 26–27) | Migration 0006, activities/respond/contact/cron/webhook routes, Voice Agent + API key setup, scheduler state machine, tests | Native Today activities + statuses + call consent/toggle; Crew group activity create/list/respond; call indicators | Real test call to user's phone; `later` triggers callback with motivation; status reflects in app |
| **M2 Native core loop** | Day 1–2 (Dec 27) | Bearer auth for all routes (if not already), mobile auth session responses; proof/checkin context fixes found on device; group call fan-out | Native onboarding, skills shelf/edit plan, practice log + photo, recorder voice/typed proof → Ollie asks → receipt; Crew tab summary | Fresh signup → crew → onboard → practice → proof → receipt on phone (live API) |
| **M3 Reading skill + polish** | Day 2–3 (Dec 27–28) | Migration 0007 (or combined), Open Library search, reading entries/sessions/crew reads, Reading check-in context, recommendations (stretch) | Native Reading skill books UI inside Skills; Crew reads; Elo ladder sheet; real-device QA, calm polish | Add real book, log pages/minutes, see pace + Crew reads; Reading proof rated |
| **M4 E2E + submission** | Day 3–4 (Dec 29) | Live call E2E evidence, webhook/callback test, cleanup, rate limits, docs | Full native E2E on simulator + physical phone, web regression, README/demo script/screenshots | Web live green; phone demo + real calls verified; submission ready |

**Cut line if behind:** web stays live → call reminders + snooze callback → individual status/activity flow → group activities/statuses → books inside Reading skill → native proof loop (must keep) → recommendations → native Google/push. Never fake calls, ratings, leaderboards, or readings; show empty/blocked states honestly.

---

## 10. Minimal decisions/asks for the user (blocking calls setup)

1. **Approve rev 2 scope** (phone-first Expo app; web stays live fallback; books inside Reading skill; unified activity statuses; savings/compare parked).
2. **Voice Agents setup:** OK to create the **Elo Reminder** agent + a workspace API key in your logged-in Indus workspace via Chrome and store the key in Vercel? (Or create an API key yourself and send it via the secret card.) Also: which **test phone number(s)** can I call for real E2E (with your consent)?
3. **Call defaults:** individual skill activity calls at its set time; Crew activity calls **30 min before** (editable; 0/10/30); snooze default **10 min** (options 10/15/30), max **3 callbacks**; no calls outside **08:00–21:30 IST**; no auto-retry on no-answer. Confirm or adjust.
4. **Demo phone/device:** test on booted iOS Simulator + which physical phone (iPhone/Android) with Expo Go for the final demo? (No Android emulator here; physical phone via Expo Go needs no account.)
5. **Reading visibility default:** Crew-visible with opt-out toggle (phone number is never shared; call transcripts not stored). OK?

---

## 11. Explicitly parked / out of scope for this window

- **Savings comparison** (parked by user); **screen time** (Android UsageStats/iOS FamilyControls); **HealthKit / Health Connect / workout sync**; **development comparison beyond existing Crew stats**; bank/Account Aggregator/UPI/SMS.
- **Full-duplex voice-agent streaming media server**; DTMF keypad (not supported yet by Voice Agents); in-app VoIP.
- App Store / Play Store releases; remote push notifications as a P0 dependency; widgets/watch apps/Live Activities; barcode scanning; embedding vector DB; saving transcripts/recordings; public reading feed.
- Web parity for new expansion features in P0 (web remains existing complete fallback; revisit after phone app).

---

## 12. Addendum — Round-2 fixes (requested now; shipping ahead of expansion)

Tracked in [`known-issues.md`](known-issues.md) §F; UI lane and backend lane coordinate contract hashes. **Round 2 does not wait for expansion approval.**

### A) Per-skill schedule (bug fix)

- Database already per skill (`habit_plans.skill_id unique`): **no migration**.
- Contract additions (UI applied in `lib/contracts.ts`, additive):
  - `OnboardingSkillInput.plan?: OnboardingPlanInput` — server's `completeOnboarding` uses `item.plan ?? data.plan` per skill; per-skill `ifThenText` if supplied else composed from that skill's minutes/cues/name. Top-level `plan` remains required fallback; `OnboardingSkillInput` stays strict otherwise.
  - `AddSkillRequest.plan?: OnboardingPlanInput` — when omitted the new skill gets its **own default plan** (Mon–Fri, 20 min, 19:30, empty cues, ifThen composed for the new name), not a copy of the selected skill's plan; when provided, use it.
  - `PATCH /api/plan` with `{ skillId?, daysOfWeek?, minutesTarget?, preferredTime?, ifThenText?, cueAfter?, cuePlace? }` already edits only that skill; UI uses it for Skill/Settings edits.
  - `SkillSummary.plan`, bootstrap, and `SkillOverviewResponse.plan` already per skill; Today cue/2-min plan use selected skill's plan; reminders/ICS use active skill's plan (unchanged).
- Backend files: `lib/services/profiles.ts`, schemas/tests; UI updates onboarding/AddSkill/Settings/Skill sheets to pass and edit per-skill plans.

### B) Global skill catalogue + Elo rating per skill + global leaderboard

**Data (migration `supabase/migrations/0005_skill_catalogue_elo.sql`):**
- `skill_catalogue` (`id` uuid PK, `slug` text unique, `name` text, `theme_key`, `icon_key`, `created_by` uuid null, timestamps).
- `skills.catalogue_id` uuid null FK → `skill_catalogue(id)` + index (backfilled; service always sets for new skills).
- `skill_ratings` (`user_id`, `catalogue_id` PK pair; `rating` numeric(8,2) default 1000 check ≥100; `proofs_count` int default 0; `last_delta` numeric(7,2) default 0; `updated_at`); index `(catalogue_id, rating desc, proofs_count desc, user_id asc)`.
- `skill_rating_changes` (`id`, `proof_id` uuid **unique** FK proofs cascade, `user_id`, `catalogue_id`, `rating_before`, `rating_after`, `delta`, `expected`, `performance`, `k_factor`, `created_at`) — idempotency ledger; index `(user_id, catalogue_id, created_at desc)`.
- RLS enabled + deny-all + service_role grants (same pattern as 0002).

**Catalogue behavior:**
- Pure `lib/domain/skillCatalogue.ts`: normalize NFKC/trim/collapse spaces; unicode-safe kebab slug; conservative exact-name alias map (`js→javascript`, `ts→typescript`, `py→python`, `reactjs→react`, `nodejs→node`, `ml→machine-learning`, `books`/`book→reading`); no fuzzy merges. First-seen canonical display name/visual via existing `skillVisualFor(name)`.
- Auto-register on onboarding complete and AddSkill (also covers Ollie `add_skill`); race-safe insert on slug conflict; always write `skills.catalogue_id`. Backfill existing skills/catalogue + ratings in `scripts/backfill-skill-elo.ts`.
- Leaderboard queries resolve by canonical name/slug/catalogue.

**Elo formula & policy (transparent, in code/README):**
- Base **1000**, **K = 32**, floor **100**, anchor/par **1000**. Expected `E = 1 / (1 + 10^((1000 − R)/400))`. Performance `S = clamp(Proof Score, 0–10) / 10`. New `R' = max(100, R + 32 × (S − E))`, stored 2 decimals; `last_delta = R' − R`.
- **Rated proofs:** `status='scored'` and `is_bonus=false` — full proofs, Season Baseline, and Rescue (Rescue uses its existing capped 0–6.0 score); includes proofs scored later via Vouch. **Excluded:** bonus/extra practice, practice-only logs, Needs a Crewmate/awaiting/rejected/void/failed until/unless scored.
- One rating change per proof row (`proof_id` unique ledger). Hooks: `finalizeProof` scored path (`lib/services/proofs.ts`) and Vouch scoring path (`lib/services/witness.ts`). Backfill replays existing real ranked scored proofs chronologically (`COALESCE(scored_at, created_at), proof_date, id`) — no fake users/ratings.

**Contracts/API (as adopted by UI):**
- `SkillElo { rating: number; rank: number | null; delta: number | null; proofsRated?: number }`; `SkillSummary.elo?` and `SkillOverviewResponse.elo?` filled for every shelf skill: unrated = `{ rating: 1000, rank: null, delta: null, proofsRated: 0 }`; rated = actual rating/rank/delta (`delta` = latest change; first proof delta vs base 1000; UI may hide on `proofsRated === 1`).
- `API.leaderboard = '/api/leaderboard'`; `GET /api/leaderboard?skill=<name>&limit=50` (auth user; limit default 50, max 100) → `GlobalLeaderboardResponse { skillName, totalPlayers, myRank, myRating, myDelta, entries: GlobalLeaderboardEntry[] }`; `GlobalLeaderboardEntry { rank, displayName, rating, delta, proofsRated?, isMe? }` (no user IDs/emails). Unknown skill → 200 with trimmed `skillName`, `totalPlayers: 0`, `entries: []`, my* null. Known skill: caller's `myRating` (base 1000 if unrated), `myRank`/`myDelta` null if unrated; `entries` = top `limit` rated players ordered rating desc → proofsRated desc → user_id asc (internal only), sequential ranks, caller's row marked `isMe` and appended if outside top; `totalPlayers` = rated players only.
- UI: Elo/rank/delta on Today skill tiles + Skill shelf cards + Skill tracker header; "Global ladder" sheet/section on Skill screen; hide when API absent; never fake data in production (dev fixtures only in preview).

**Status/ETA:** backend employee working now; contract sync + services + migration + route + unit tests ~2–3h, then merge/deploy/migrate/backfill/live smoke ~1h (ETA ~3–4h). No expected breaks (additive); behavior change in `addSkill` default plan and new tests; UI lane handles Today declutter and UI pieces in parallel.

*End of plan. Expansion implementation pauses for user approval; round-2 fixes (§12) proceed now.*
