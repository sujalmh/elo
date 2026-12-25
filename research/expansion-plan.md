# Elo Expansion Plan (planning only, not yet approved)

**Date:** 26 Dec 2026 (IST) · **Status:** plan for user review; no feature implementation yet.
**Current product:** Elo web/PWA at https://elo-lyart-ten.vercel.app (main `1eb8bb3`), Next.js BFF on Vercel, Supabase project `eoteidoxzomnvpepprgc`, Sarvam Saaras/Bulbul/105B/Prism, Firebase project `elo-auth` for Google sign-in.
**Deadline:** final submission 12 AM IST 30 Dec 2026; last full day 29 Dec. About 3.5 days remain.
**Read with:** [known-issues.md](known-issues.md), [feature-plan.md](feature-plan.md), [work-split.md](work-split.md).

---

## 1. Recommendation in one page

The five requests are a large product expansion. Trying to ship all of them fully across web, native, telephony and health integrations in 3.5 days will either break the current live product or produce shallow features nobody can demo. The plan below keeps the live web app working, puts the **core of Reading and Group Sessions** into the product first, adds **lightweight comparison modules**, and treats a **focused Expo native app** as a parallel, time-boxed track with platform limits stated up front.

### What is realistically real in this window

| Feature | Realistic in 3.5 days | Recommended shape |
|---|---|---|
| Reading books as core | **Yes** | Dedicated Books tab: search/add via Open Library (no key), shelf, pages/minutes log, pace, Crew reads, grounded recommendations, link to existing proof/Ollie flow. |
| Group sessions | **Yes** | Crew Sessions: schedule, RSVP, upcoming card, in-app/reminder notify, attendance states. |
| Sarvam calls 30 min before session | **Yes, narrow path, if telephony credentials + consenting numbers exist** | Provider outbound call at T−30 plays Bulbul/Ollie prompt; keypad 1/2 confirmation plus optional short spoken answer classified with Saaras + 105B/DeepSeek. No long WebSocket call bot in 4 days. |
| Comparison: savings | **Yes, manual only** | Manual savings goals/entries and % of target shared with Crew. No bank/Account Aggregator access. |
| Comparison: development | **Yes** | Existing Elo learning data (proofs, consistency, retained notes, reading, later workouts) shown as opt-in trends. No new external coding tracker in P0. |
| Comparison: screen time | **Android only, native-only; iOS not in window** | Aggregate daily minutes on device via Android UsageStats in the native app; iOS FamilyControls needs Apple entitlement and is post-deadline. Manual fallback optional. |
| Native mobile app | **Partial only** | Expo/React Native dev build with token auth, Today, push, sessions/reading core; not an App Store/Play release, not full web parity in 3.5 days. Keep live web as judge fallback. |
| iOS push, HealthKit, TestFlight | **Only with paid Apple Developer account + physical device** | Start as a spike; do not block the web product or demo on it. |
| Workouts sync | **Stretch, native only** | Health Connect/HealthKit read-only workout minutes into daily metrics if native build and accounts land. |
| Full duplex voice agent inside a phone call | **No in this window** | P1 after the hackathon. Use pre-generated Sarvam prompt + DTMF + short recorded answer STT. |

### Decisions needed from you before coding (full list in §10)

1. **Keep web live and add Expo native as a companion, or go native-only?** Recommendation: web stays live throughout; native is a focused companion/dev build. Native-only in 3.5 days would force cutting most of Reading/Sessions/Compare and still cannot ship to stores.
2. **Telephony provider + credentials + caller ID + consenting phone numbers.** Exotel or Twilio; without these, calls cannot be real and the plan runs the in-app/notification fallback only. No fake calls.
3. **Native accounts:** Apple Developer team (for APNs/HealthKit/TestFlight), Android signing/Firebase apps, Expo/FCM push choice, physical devices.
4. **Reading privacy default** (recommend Crew-visible with a visible opt-out) and **Compare sharing default** (recommend opt-in for screen time/savings; reading Crew-visible opt-out).
5. **Call confirmation method** (recommend keypad 1/2 as guaranteed path + optional voice answer via Saaras).

---

## 2. Pre-flight: fix and verify before adding scope

Read from `research/known-issues.md` (snapshot at `1eb8bb3`; re-read latest before starting) and my quick checks today:

1. **P0 recorder crash (React hook order #310)** in `components/recorder/RecorderScreen.tsx` introduced by Safari MP4 commit. UI lane is already touching `RecorderScreen.tsx`; this must be fixed, deployed and tested on real authenticated `/app/today/record?...` in Chromium + WebKit before new features.
2. **iOS Safari playback / bottom toolbar / photo-picker cancel / voice-answer + Skill chat reruns** from known issues. Re-verify on simulator/real device; only mark fixed with evidence.
3. **Google sign-in E2E not verified yet.** Project `elo-auth` exists, `/api/auth/google` + Firebase ID-token verification + AuthDialog button are on main/env; still needs a real Google account sign-in test (popup + redirect fallback, new user → onboarding, existing email link, cookies, logout, prod Vercel env). This is a precondition for using native Google sign-in too.
4. **Verify 105B fallback routing is actually used in main.** Current code inspection: `lib/ai/pipeline.ts` uses the fallback model (DeepSeek `deepseekv4.1-flash-1214`) as primary for Phase A/combined JSON and `lib/ai/recall.ts`; 105B is fallback there as well; `lib/ai/ladder.ts` uses 105B primary with DeepSeek fallback. Add one explicit live forced-fallback test (or inspect `request`/`model` log + `scripts/verify-*`) to confirm env `SARVAM_FALLBACK_MODEL` is set on Vercel and errors route correctly. Known-issues confirms Day-0 105B 12/20 → fallback 20/20; keep 105B only where strict schema validation passes.
5. **Known-issues C checks** (physical phone QA, Crew admin, Ollie skillName missing, photo moderation MIME-only, QA test users) remain tracked; no new feature work should hide/erase them. The QA test users can be reused or cleaned later.

**Rule:** current web tests/E2E stay green throughout; additive migrations only; feature flags for new modules; no rewrite of auth/session model.

---

## 3. Information architecture: adding power without dashboard clutter

Keep the Painted League identity: paper, ink, marigold/vermilion, storybook typography, painted hero frames, simple icons. New features enter as **modules**, not new dashboard grids.

### Proposed navigation (web and native share this IA)

Bottom navigation becomes 5 tabs:

1. **Today** (home, unchanged single focus)
2. **Crew** (segmented header: `League` · `Sessions` · `Compare`)
3. **Books** (new; `My shelf` · `Crew reads`)
4. **Skills** (existing Skill tab: ladder, stats, log, Notebook)
5. **You** (Settings: profile, phone/call consent, notifications, connected sources, privacy toggles, delete)

If 5 tabs feel crowded on small screens, the fallback is keeping 4 tabs and putting **Books** behind a shelf card on Today + Crew compare; recommend trying 5 tabs first on 360px and real device. Sessions and Compare stay inside Crew to avoid a settings-like “features” tab.

### Calm-UI rules for every new module

- One hero/primary action per screen. Max 3 visible modules per screen; secondary details in bottom sheets.
- Today adds at most **one** contextual ribbon (today's session, or reading cue if Reading is the active focus). Never stack session, book, savings and screen-time cards on Today.
- Crew segmented tab exposes social depth; Books tab owns reading depth; Compare is a short opt-in card list, not a KPI wall.
- Reuse existing cards, arch, seals, palette, Fraunces/Instrument Sans; new art = book covers in arch frames + simple line icons, no new badge economy/XP/coins.
- Privacy controls appear where data is shared (inline toggle + You › Privacy), not hidden in legal text.
- Every card has an empty state with one clear action; no fake data; 360/390/1440 layout pass plus real device.

---

## 4. Reading books as a core feature

### 4.1 User experience

- **Books tab → My shelf:** current book hero (cover, title/author, progress bar pages read/current page, pace, “Log reading” primary); shelves for Want to read / Finished; simple recommendations row (“Because you finished X”); add/search button.
- **Log reading sheet:** pages read, minutes, optional note, optional photo/quote, choose book; session saved. If user's active skill is **Reading**, the primary Today CTA logs reading and can continue into the existing proof flow (“Teach Ollie what you read”). If Reading is not active, reading logs stay in Books and can optionally be attached to a proof only by switching active skill to Reading (one ranked proof/day still applies across all skills).
- **Crew reads:** friends' current books, pace, books finished, ratings/notes when shared. Compare pace and books finished; tap a friend's finished book to add to Want to read; recommendations seeded from Crew books + ratings.
- **Pace definition (transparent):** `pages_per_day_7d = pages logged in last 7 Proof Days / 7`; also show `minutes_this_week`, `active_reading_days`, `books_finished`. Do not call faster “better”; it is a pace stat, not a score. Reading never enters League unless the user chooses Reading as a skill and records a scored proof like any other skill.

### 4.2 Data model (new migration, additive)

- `book_cache`: `id`, `provider` (`openlibrary`|`manual`), `provider_key`, `title`, `authors jsonb/text[]`, `cover_url`, `page_count` (nullable), `isbn13` nullable, `subjects text[]`, `first_publish_year`, `language`, `raw_json`, `fetched_at`; unique `(provider, provider_key)`.
- `reading_entries`: `id`, `user_id`, `book_id` nullable (FK cache), `title`, `author`, `cover_url`, `total_pages` nullable override, `current_page` default 0, `status` (`want`|`reading`|`finished`|`paused`|`dnf`), `rating` 1–5 nullable, `review_note` ≤500, `started_at`, `finished_at`, `created_at`, `updated_at`; unique active entry per `(user_id, book_id)` where status in want/reading/paused/dnf; allow re-read later as another finished entry if needed (keep simple: one entry per book per user, re-read updates).
- `reading_sessions`: `id`, `user_id`, `entry_id`, `proof_date`, `pages`, `minutes`, `note` ≤200, `photo_url` nullable (private `practice-photos`), `checkin_id` nullable (when attached to today's proof), `created_at`; one log per user/book/day allowed? Allow multiple reading sessions/day but aggregate; keep simple: unlimited entries, totals aggregated. Reading session with active skill Reading and pages/minutes can create the normal checkin via `/api/checkins`.

### 4.3 Book metadata: Open Library, no key

- `GET /api/books/search?q=...` server-side calls Open Library Search (`https://openlibrary.org/search.json?q=...&limit=8&fields=...`), maps cover ids to `https://covers.openlibrary.org/b/id/{id}-M.jpg`, caches results in `book_cache`/memory (server-side only). Timeout 3s; fallback to manual title/author/pages entry if unavailable.
- Page counts can be missing or edition-specific; display `~N pages` and let user override `total_pages`. No ISBN scanner in P0; barcode scan is native P1.
- No API key required; optional Google Books fallback later only if quality demands it (not needed now).

### 4.4 Recommendations

- Deterministic candidate source: Open Library subject/author searches based on user's finished books’ subjects + Crew finished books not already in user's shelf; exclude read/want books.
- AI pass: existing `callChatJson` chain ranks 3 candidates and writes one short reason each, grounded only in supplied candidate list; server drops any title not in candidates; cache by hash of shelf/candidates; deterministic fallback if AI fails. This avoids hallucinated books and needs no embedding store.
- Display 3 cards in a row with “Why this?” line; “Add to shelf” one tap.

### 4.5 APIs and contracts

- `GET /api/books/search?q=`, `GET /api/reading/overview` (my shelf, current book, pace, stats, recommendations), `POST /api/reading/entries` (add book from cache/manual, status), `PATCH /api/reading/entries/:id` (progress/status/rating/note), `POST /api/reading/entries/:id/sessions` (pages/minutes/note/photo; optional `logSkill`), `GET /api/crew/reading` (Crew reads/pace/books, respecting privacy), `GET /api/reading/recommendations` or included in overview, `PATCH /api/profile` share-reading toggle.
- Contract additions: `BookSearchResult`, `ReadingEntry`, `ReadingSession`, `ReadingOverviewResponse`, `CrewReadingResponse`, `ReadingRecommendation`, `ReadingPrivacy`.
- `checkin` request may add optional `readingEntryId` for Reading skill sessions so proof prompt context includes book title/pages; existing proof pipeline otherwise reused (105B-A input can include reading context).

### 4.6 UI and privacy

- Books tab uses cover art (cached remote images with CSP allowlist) or painted placeholder; no AI faces. Crew reads only shows members who opt in; default Crew-visible with clear toggle (decision ask).
- Proof/Notebook: reading sessions appear in practice log only if tied to a checkin; otherwise in Books history. Ollie coach/progress can mention current book and pace via overview context.

### 4.7 Milestone acceptance

- Search book, add to shelf, update progress, log pages+minutes, see pace; friends see current book/pace and finished books; recommendations return real Open Library books with valid reasons; Reading as active skill logs check-in/proof through existing loop; verify + browser QA + live smoke.

---

## 5. Group sessions and Sarvam calls at T−30

### 5.1 User experience

- **Crew → Sessions tab:** upcoming sessions list (soonest first) + past sessions; “Plan a session” sheet: title, date/time, duration, optional place/link/note, call reminder toggle (default on); all active Crew members invited by default.
- Session card shows countdown, title, time, members going/maybe/not going, caller/creator, and a quiet confirmation state (`Confirmed by Ollie call`, `Going via app`). Tap to RSVP Going / Maybe / Can't make it.
- At **T−30 min**, Elo calls each Crew member who has a verified phone + call consent and has not declined. Ollie (Bulbul voice) says: “Hi {name}, {Crew}’s {session title} starts in 30 minutes. Press 1 or say ‘going’ if you’re in, or press 2 if you can’t make it.” Keypad 1/2 is primary; a short spoken answer is recorded and classified with Saaras + 105B/DeepSeek. App/push reminder is the fallback if calls are disabled/fail.
- Confirmation updates the session card/attendance; no public shaming, no streak punishment for “can’t make it”.

### 5.2 Data model (additive migration)

- `group_sessions`: `id`, `crew_id`, `created_by`, `title` ≤60, `note` ≤200, `starts_at` timestamptz, `duration_minutes`, `location_text` nullable, `join_url` nullable, `call_reminder_enabled` bool default true, `status` (`scheduled`|`cancelled`|`completed`), `created_at`, `updated_at`.
- `session_participants`: `session_id`, `user_id`, `rsvp` (`going`|`maybe`|`declined`|`pending`), `attendance` (`pending`|`confirmed_going`|`confirmed_not_going`|`unconfirmed`), `confirmed_at`, `confirmed_via` (`app`|`call_keypad`|`call_voice`|`push`|`auto`), PK `(session_id,user_id)`.
- `session_call_jobs`: `id`, `session_id`, `user_id`, `attempt` 1–2, `scheduled_for` = `starts_at - 30min`, `status` (`scheduled`|`queued`|`dialing`|`completed`|`no_answer`|`failed`|`skipped`|`cancelled`), `provider`, `provider_call_id`, `outcome` (`going`|`not_going`|`unclear`|null), `confidence`, `starred_at`/timestamps, `cost_inr`, `error_code`, `created_at`, `updated_at`; unique `(session_id,user_id,attempt)`; idempotent claim (`scheduled → queued`).
- `contact_settings`: `user_id` PK, `phone_e164`, `phone_verified_at`, `call_consent_at`, `call_consent_version`, `share_reading` bool, `share_savings` bool, `share_screen_time` bool, updated_at. (Phone number only if consent; no phone shown publicly.)
- `device_tokens`: `user_id`, `platform` (`ios`|`android`|`web`), `token`, `provider` (`expo`|`fcm`), `app_version`, `active`, `last_seen_at`. Used by native/push path.

### 5.3 Sarvam + telephony architecture

**Reality:** Sarvam handles voice intelligence (Bulbul TTS, Saaras STT, 105B/DeepSeek reasoning); outbound PSTN dialing needs a telephony carrier/provider. Use a provider adapter behind our server so Exotel or Twilio/Plivo can be swapped.

**Recommended call path (demo-feasible, no media WebSocket server):**

1. User enables call reminders in You (phone + explicit consent; SMS/OTP verification in production; for beta testers, verified team numbers only).
2. Session created → `session_call_jobs` scheduled for `starts_at - 30min` for eligible members (Crew member, not declined, consent, verified phone, session call enabled). Do not create jobs for anyone without consent.
3. **Cloudflare Worker Cron every minute** (free tier; existing Cloudflare tooling/account) calls authenticated `POST /api/cron/session-calls` with `CRON_SECRET`; also trigger manually for demo. Worker/cron is outside Vercel serverless limits. Alternative: Supabase scheduled function if preferred.
4. Server claims due jobs idempotently and calls provider’s outbound call API with a webhook answer URL. Provider callback fetches static provider markup (TwiML/ExoML or equivalent):
   - Play **pre-generated Bulbul TTS** prompt for that member/session (generate at T−35 or at call setup; store temporarily; voice in member’s Ollie language; fallback English text audio). Keep prompt <20 seconds.
   - `<Gather>` keypad input: 1 = going, 2 = can’t make it (timeout 5s, 1 retry).
   - Optional speech branch: record ≤5s answer → webhook receives recording URL → server downloads (size/time capped) → Saaras v4 REST (`mode=codemix`) → 105B/DeepSeek strict JSON classification (going / not_going / unclear) → retry once if unclear.
5. Update `session_participants.attendance`/`confirmed_via` and job outcome; provider status callbacks update dialing/no-answer/failed; retry once at T−24 min on no-answer; cancel jobs if session cancelled/already confirmed by app/push.
6. Push/in-app fallback at T−30 and T−10 (native push when available; web in-app banner; `.ics` already exists). No call audio retained after outcome (delete recording/provider copy in line with consent; store outcome + confidence + provider cost only; retention documented).
7. **Stretch (not in this window):** full-duplex voice agent via Twilio Media Streams/Exotel streaming into a small WebSocket worker running Saaras Realtime + 105B + Bulbul streaming. Needs long-running WS host and budget; P1.

**Provider/cost/compliance**

- Choose **Exotel** (India caller ID/ExoPhone, INR billing, IVR/voicebot APIs) or **Twilio** (global, programmatic, India number bundle/KYC). Both need user account credentials and verified caller ID; provider decision/availability is an ask.
- Estimate: ~1 min call/member; 4–6 members × 2 attempts; telephony ~₹0.5–2/min + number rental (~₹59–₹100/month); Bulbul prompt cached/few hundred chars; Saaras short audio + 105B classification fractions of a rupee. Confirm provider rates before setting budget.
- Consent/TRAI: explicit opt-in, purpose (session attendance confirmation), only Crew members with RSVP not declined, verified number + verified caller ID, calling window 09:00–21:00 IST, max 2 attempts/session, no marketing, easy opt-out, records of consent; respect DND/TRAI TCCCPR obligations and provider KYC. Demo only on consenting team/test numbers. For production, legal/compliance review.
- No calls for members without consent → app/push only; clearly show “Call reminders off — enable in You”.

### 5.4 API routes/contracts/UI

- Routes: `GET /api/sessions` (Crew upcoming/past; include my rsvp/attendance), `POST /api/sessions` (create; validation starts_at future, title), `PATCH /api/sessions/:id` (creator/admin cancel/update), `POST /api/sessions/:id/rsvp` (`going`|`maybe`|`declined`), `POST /api/sessions/:id/confirm` (app confirmation), `POST /api/cron/session-calls` (secret-authenticated), `POST /api/webhooks/telephony/:provider` (signature-verified answer/status/recording), `POST /api/devices` (native push token registration).
- Contracts: `GroupSession`, `SessionParticipant`, `SessionListResponse`, `CreateSessionRequest`, `SessionRsvpRequest`, `SessionCallJobStatus`; UI uses a quiet chip row for attendance.
- UI: Crew segmented Sessions; create sheet; Today single session ribbon if one starts within 24h; no call screen; You has phone verification/consent toggle with clear explanation.
- If no telephony creds: ship scheduling + RSVP + app reminder + in-app/push notification; jobs stay unscheduled until provider configured; never show a fake “called” state.

### 5.5 Milestone acceptance

- Create session, all Crew see/RSVP, cron triggers T−30 (test with 5-min offset override), consented test phone rings with Bulbul prompt, keypad confirmation updates attendance, no-answer retries once, decline skipped, cancel stops calls, push/in-app fallback works; verify + live test evidence.

---

## 6. Comparison modules: screen time, savings, development

### 6.1 Shared comparison model

- Add optional metric tables rather than cramming into profiles:
  - `daily_metrics`: `user_id`, `metric_key`, `metric_date`, `value_numeric`, `unit`, `source` (`manual`|`android_usage`|`healthkit`|`health_connect`), `updated_at`; PK `(user_id, metric_key, metric_date, source)`. Keys: `screen_total_minutes`, `screen_social_minutes`, `screen_productive_minutes`, `workout_minutes`, `steps` maybe.
  - `savings_goals`: `id`, `user_id`, `month` (YYYY-MM), `target_inr`, `created_at`; `savings_entries`: `id`, `user_id`, `amount_inr`, `saved_on`, `note` ≤120.
  - `metric_shares`: `user_id`, `metric_key` (`screen_time`|`savings`|`development`|`reading`), `shared` bool default false (reading handled separately; default decided), `updated_at`.
- **Display rule:** opt-in only; show per-member *progress/relative trends* to Crew, never raw income/bank data or app-by-app lists. Screen time: daily average + change vs last week; savings: % of monthly target, not rupees; development: Elo learning stats (proofs, consistency, retained Notebook, reading pages, workouts if synced). No composite “life score”, no shaming copy; this is a Crew Compare sheet, not a leaderboard that unlocks badges.
- API: `GET /api/metrics/overview` (self, manual entries/goals), `POST /api/metrics/manual` (savings goal/entry), `POST /api/metrics/sync` (native aggregates), `PATCH /api/metrics/privacy` (share toggles), `GET /api/crew/compare` (only shared metrics, Crew-only). Contracts: `MetricPrivacy`, `SavingsGoal`, `CompareCard`, `CrewCompareResponse`.
- UI: Crew › Compare segmented view with three quiet cards + share toggles; Charts use simple weekly bars/mini-progress, not dashboards; empty state asks user to opt in/enter goal.

### 6.2 Screen time

- **Android (real, native only):** native module using `UsageStatsManager`/`UsageEvents` aggregated on-device into daily total + coarse categories (social/productivity/entertainment based on category labels, no raw per-app list uploaded). Requires user enabling Usage Access in Android settings (`PACKAGE_USAGE_STATS` special access), explicit consent screen; send daily aggregates to `/api/metrics/sync`. Needs Expo dev build/native module; cannot work in PWA/Expo Go.
- **iOS:** `FamilyControls`/`DeviceActivity`/`ManagedSettings` require Apple Family Controls entitlement and app review; not realistic in 3.5 days. Show “Connect Android app” / manual estimate only; do not fake iOS screen time.
- **Manual fallback:** optional weekly self-report minutes; clearly labelled self-reported.

### 6.3 Savings

- Manual only: monthly savings target + entries; computed saved amount and % of target; compare % across Crew (privacy-protected).
- **Not in window:** Account Aggregator (Setu/Finvu/Perfios etc.) requires regulated FIU onboarding, consent artefacts and integration; never ask for bank credentials or read SMS. Note as roadmap; no financial advice claim.
- Currency formatting INR; input validation amount 0–10,00,000, one goal/month; edit/delete.

### 6.4 Development

- P0: use existing Elo data as the development comparison: proofs/consistency/quality trend, Notebook retained concepts, reading pages/minutes, later workout minutes from native health sync. Compute server-side from existing tables/services + metrics; show personal trend + Crew comparison of opt-in users.
- Optional stretch only: manual “development log” or public GitHub username summary; no OAuth/GitHub integration in 4 days. Workout sync: see native plan.

### 6.5 Milestone acceptance

- Enter savings goal + entries; percent appears in Crew Compare only when shared; toggle off hides from Crew immediately; development card shows real Elo stats; native Android aggregate screen time appears if native build and permission; no unshared data leaks in `/api/crew/compare` (route test + UI check).

---

## 7. Native mobile app plan (Expo / React Native)

### 7.1 Recommendation and reality

- **Recommended stack:** **Expo SDK + React Native + TypeScript + Expo Router** with development builds. Reuse the existing Next.js API/BFF and design tokens/contracts; do not rewrite business logic. Rejected alternatives: Capacitor wrapper (fast but weak for HealthKit/UsageStats/native push experience; still needs native modules) and Flutter (full rewrite; too slow).
- **Do not replace the live web app before the deadline.** Native app is an **additional client**; web stays the judge fallback and complete feature set. A native-only switch would force cutting Reading/Sessions/Compare and still cannot ship to stores in 3.5 days.
- **No App Store / Play Store submission** in window (review takes longer); deliver via local Android APK/debug or EAS internal distribution, iOS Simulator and TestFlight/internal only if Apple Developer Program + device exist. No fake “native release”.
- **Auth for native:** current web sessions are Supabase httpOnly cookies. Add a mobile session bridge:
  - `mobile_sessions` table (id, user_id, token_hash, device_id, platform, created_at, last_used_at, expires_at, revoked_at).
  - `POST /api/auth/mobile/login` (email/password) and `POST /api/auth/mobile/google` (Firebase ID token via same verifier) return opaque bearer token (stored in `expo-secure-store`); `withRoute` auth accepts `Authorization: Bearer` in addition to cookies; `/api/auth/mobile/logout` revokes. Existing web sessions remain untouched.
  - Google native sign-in via Firebase (`elo-auth` project; add Android/iOS apps; SHA-1/URL scheme config); no new auth vendor.
- **Push:** register Expo push token (or FCM token) with `/api/devices`; backend sends pushes through Expo Push Service or FCM v1. Notifications: session created/updated, T−30 call/reminder (with Going/Can’t make it actions), daily reminder/streak cue (if enabled), Vouch request/result, maybe Cheer; quiet hours and per-user limits. Deep link to Today/Sessions/Books. Android 13 notification permission; iOS permission prompt; iOS push requires APNs key + paid Apple Developer + physical device (expo-notifications does not deliver to iOS Simulator).
- **Audio/proofs in native:** Expo audio recording + multipart upload to same `/api/proofs`; native audio policy MIME (m4a on iOS / webm/opus or mp4 on Android) must match backend; optional first wave only Today check-in/proof; full proof/receipt/Ollie parity may lag web.
- **Calls:** PSTN calls ring the phone natively; no in-app VoIP in P0. Push notifications can show session/call result; call itself needs no native code beyond phone number consent screen.
- **Health/workouts:** HealthKit (iOS) / Health Connect (Android) read-only workout minutes, active calories, steps maybe; native config plugin/permissions; sync daily aggregates into `daily_metrics` after explicit opt-in. Requires custom dev build, Apple entitlements (HealthKit capability; Apple Developer likely required), Android Health Connect permissions; test on real device. Streak-safe: no write to Health.
- **Screen time:** Android module only; see §6.2. iOS no.
- **Stats/widgets/watch apps:** out of scope for 3.5 days; P1/P2 roadmap.

### 7.2 Native scope options (pick before starting)

- **Recommended P0 native companion (realistic):** Expo project with auth (email + Google), token bridge, push registration, Today (read-only summary + quick practice log or link), Sessions list/RSVP + push, Books list + reading log; native proof recording only if time permits; web remains full recorder/feed/vouch/share/Compare. Demo native on Android device/emulator; iOS simulator if Apple account available.
- **If user insists native-only for judging:** scope must shrink to auth + Today + proof recorder + push + sessions/books basics; drop new Compare/Screen time/Health and accept missing web parity; still no store release. This is a user decision, not a default.

### 7.3 Native delivery schedule (parallel track)

- **T+0–4h:** Expo scaffold/app config; add Android/iOS Firebase apps; token auth backend/migration; push token route; smoke login on Android emulator.
- **T+4–12h:** native Today shell, push registration, session reminder notifications; Books reading log screen; deep links.
- **T+12–24h:** Android dev build/APK; spike UsageStats/Health Connect; iOS simulator build if Xcode available; physical device if available; resolve native auth/push blockers.
- **Stretch only:** HealthKit, workouts, native recorder parity, widgets.
- **Secrets needed:** see §10.

---

## 8. Data/contracts/routes overview

- **Migrations (additive, separate files):** `0005_reading.sql`, `0006_sessions_calls.sql`, `0007_metrics_compare.sql`, `0008_mobile_sessions_devices.sql` (or combined if simplest; no rewriting old migrations).
- **Contracts (`lib/contracts.ts`, coordinate UI seam):** reading/book types, group session/participant types, metric/compare types, mobile auth/device types, API path constants.
- **Backend routes:** new paths in §4.5, §5.4, §6.1, §7.1; existing auth/onboarding/proofs/crew remain unchanged. All new routes wrapped with `withRoute`, Crew/authorized checks, validation, rate limits; no fake data.
- **AI/Sarvam usage:**
  - Reading recommendations + reading-session context for Ollie: existing `callChatJson` (DeepSeek primary / 105B fallback), strict JSON, deterministic fallback, cached; no embeddings.
  - Session calls: **Bulbul** TTS prompt (cached/pre-generated; member language), optional **Saaras** STT on short recorded answer + **DeepSeek/105B** classification; no Prism needed for call intent (deterministic validation).
  - Group/Ollie coach: extend existing overview context with reading/sessions/metrics summaries; no new voice model.
  - Keep 4 Sarvam products load-bearing on web; native calls add no new Sarvam product requirement.
- **External services:** Open Library (free, no key), telephony provider (paid account), Firebase `elo-auth` (Spark free; Android/iOS apps, FCM maybe), Expo push/EAS (if chosen), Apple/Android dev accounts, Health/Usage permissions (device).
- **Privacy:** phone/call consent, metric share toggles, deletion cascade; recordings deleted after outcome; no raw usage app list, no bank credentials, Crew-only compare; DPDP notice update before launch.

---

## 9. Phased milestones (provisional; start only after review)

Assumes today 26 Dec 2026 ~morning IST; deadline 30 Dec 00:00 IST. Keep web current live and green. Owners: **BE** = backend/AI manager lane; **UI** = UI lane; **LEAD** supplies accounts/decisions/secrets; **Boss** validates milestones.

| Phase | Time box | BE | UI | Demo-able exit |
|---|---|---|---|---|
| **P0 pre-flight** | First 2–4h | Verify Google E2E route/env; forced fallback test; keep API green | Fix recorder React #310 + iOS sheet regression; deploy; real route smoke | Web current flows + Google sign-in pass live; known-issues reconciled |
| **P1 Reading core** | Day 1 (Dec 26) | Migration 0005, Open Library search, reading/crew routes, recommendation fallback | Books tab: shelf, add/search, log reading, Crew reads, recommendations; Today/shelf link | Add book, log pages/minutes, see pace; friend sees shelf; recommendation valid |
| **P2 Sessions + notification** | Day 1–2 (Dec 26–27) | Migration 0006, create/list/RSVP/confirm, cron claim, provider adapter, push token table | Crew › Sessions UI, create/RSVP/attendance, Today ribbon, phone/consent settings | Create session, all RSVP, reminder fires, attendance updates (calls if creds) |
| **P3 Telephony calls** | Day 2 (Dec 27) once credentials exist | Exotel/Twilio outbound + webhook, Bulbul audio, DTMF + optional Saaras classify, retry/cancel | Call status chips + consent settings QA | Real test call at T−30 with one consented phone; keypad confirms attendance |
| **P4 Compare MVP** | Day 2–3 (Dec 27–28) | Migration 0007, savings goals/entries, compare endpoint/privacy, development stats | Crew › Compare cards + privacy toggles | Savings % and development compare show real data; opt-out hides |
| **P5 Native companion** (parallel, if accounts/decisions) | Day 1–3 | Mobile token auth, devices route, push sender, FCM/Expo config | Expo project, auth, Today, Sessions/Books, push registration; build APK/dev build | Native app signs in, receives push, opens Today/sessions on device/simulator |
| **P6 Health/screen time** (stretch) | Day 3 | Metrics sync route, native bridges | Android usage access; Health Connect/HealthKit permissions + sync screens | One real Android screen-time aggregate; one real workout sync if accounts exist |
| **P7 Hardening/demo** | Day 3 night–Day 4 | API validation, rate limits, tests, no regressions, cleanup | UI polish, 360–1440 QA, screenshots, README/demo, real device run | Full web verify green; native demo if chosen; submission ready |

**If telephony or native credentials arrive late:** merge/fallback to lower phase (sessions + app/push only; web stays primary). No hidden mock calls; no claimed native features on web.

---

## 10. External services, secrets and user decisions

### Secrets / accounts you must provide (only when approved and needed)

1. **Telephony (for real T−30 calls):** Exotel or Twilio/Plivo account credentials (Account SID/API key/secret or auth token), verified Indian caller ID/ExoPhone, outbound call permission/KYC, webhook URL capability, consenting demo/test phone numbers (E.164) with consent. Without these, calls cannot be implemented for real; plan runs app/push reminder fallback and marks calls blocked.
2. **Native Apple:** Apple Developer Program team (Team ID), iOS bundle ID, APNs auth key (`.p8`, Key ID) if iOS push/TestFlight; physical iPhone for HealthKit/push testing. If unavailable: iOS Simulator only, no real iOS push/HealthKit.
3. **Native Android/Firebase:** `google-services.json` (or permission to add Android app to `elo-auth` project and download), Android debug/release SHA-1 fingerprints for Google sign-in, FCM service account key if direct FCM push; Android device/emulator.
4. **Push choice:** Expo account/project ID + Expo access token (if Expo Push/EAS) **or** Firebase FCM v1 service account key + APNs (if direct FCM). Recommend deciding early; otherwise native push is blocked.
5. **Cloudflare Worker/cron:** confirm existing Cloudflare account/API token can deploy a tiny cron worker (or choose Supabase scheduled function); `CRON_SECRET` already generated in `.env.local`.
6. **Book metadata:** none required (Open Library). Optional Google Books API key only if search quality fails; not requested initially.
7. **Savings/screen time:** no server secrets; bank/Account Aggregator excluded. Android screen time requires user to grant Usage Access in device settings; iOS blocked.
8. **Phone verification:** SMS OTP provider (Twilio/Exotel SMS or similar) or manual verification for team testers; production needs OTP/consent records.

### Product decisions to approve

- Web stays live + native companion vs native-only.
- Reading visibility default (recommended: Crew-visible with clear opt-out; public sharing never includes reading unless explicitly shared on Proof Card).
- Savings and screen-time sharing default off (opt-in); development sharing default Crew-visible with toggle? Recommend opt-in for all Compare metrics.
- Calls: keypad confirmation primary + optional voice via Saaras; calls limited to consented members, 09:00–21:00 IST, 2 attempts max.
- Accept platform cuts: iOS screen time out, Account Aggregator out, app-store release out, full duplex call agent out.
- Which modules to demo live vs roadmap if time slips: priority order **Reading → Sessions (app/reminders) → Compare (savings/dev) → Telephony calls → Native push shell → Android screen time/workouts**.

---

## 11. Explicitly not in this window

- Account Aggregator/bank API, UPI/SMS scraping, financial advice.
- iOS FamilyControls screen time.
- Full-duplex natural phone conversation (streaming media server); only pre-generated Bulbul prompt + DTMF + short spoken answer classification.
- App Store/Play Store release or full native feature parity; no native-only switch before deadline.
- Embeddings/vector recommendation service, barcode scanner, social graph beyond Crew, public reading feed.
- Widgets, watch apps, Live Activities, in-app VoIP, Apple Watch/Health writes.

---

## 12. Open questions to answer on review

1. Approve native companion strategy (web stays live) or request native-only cut?
2. Which telephony provider/account will be used, and which test numbers can be called? Do you have Exotel/Twilio credentials and verified caller ID?
3. Apple Developer account available? Expo account/push choice? Android physical device?
4. Reading default visibility and savings/screen-time opt-in defaults?
5. Confirm priority order above and that no feature implementation starts until this plan is approved; then backend/UI managers get phased tasks with cap <=3.

*End of plan. Implementation paused pending review.*
