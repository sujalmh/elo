# Elo — Mistakes & Known Issues Log

Maintained by the boss thread (acting for the user). Note first, fix next.
Snapshot: 2026-12-26 ~23:59 IST. Main at time of writing: `eecd8dc` (prod deployment READY on Vercel).

## A. OPEN — verify / fix now

1. **[P0] Real voice-call test not yet run on a real phone (planned Sun 27, 08:00–21:30 IST).**
   - Code is ready: `lib/services/activityCallScheduler.ts` (materialize → sync jobs → claim → dial),
     `lib/domain/activityCalls.ts` (08:00–21:30 IST window, snooze 10/15/30, max 3 callbacks, payload builder),
     webhook `/api/webhooks/sarvam/outbound?token=…` maps `final_agent_variables.intent` and `snooze_minutes`
     onto participant response + snooze job. Unit tests green.
   - Local `.env.local` has all `SARVAM_VOICE_*`, `CALL_WEBHOOK_TOKEN`, `CRON_SECRET`,
     `ELO_TEST_PHONE_E164`; `SARVAM_VOICE_CALLS_ENABLED=0`. **`NEXT_PUBLIC_APP_URL` is NOT set** (defaults to
     localhost). Verified 26 Dec: local `CALL_WEBHOOK_TOKEN` **matches prod** (prod webhook with the local
     token + `{}` returned 200 `{ok:true,processed:false}`), and local `CRON_SECRET` **does not** match prod
     (prod cron with local secret returned 401).
   - Test recipe (no tunnel needed): in `.env.local` set `NEXT_PUBLIC_APP_URL=https://elo-lyart-ten.vercel.app`
     and `SARVAM_VOICE_CALLS_ENABLED=1`, restart dev. Owner confirmed the saved Settings phone (ending 9448)
     is the one that should ring (`ELO_TEST_PHONE_E164` ending 4895 is not used). Helper ready:
     `bun scripts/call-test.ts` = readiness check (no writes); `bun scripts/call-test.ts --apply` inside the
     window = creates a skill call-reminder activity, ticks the local cron every minute, prints
     job/participant transitions through the snooze callback, and cleans up. The dialer embeds the prod
     webhook URL; prod verifies the matching token and writes to the shared Supabase project, so the local
     UI reflects the state. Say "do it later" → expect participant response `later`, a snooze job at
     now+10/15/30 (default 10), second cron tick when due → callback with motivation line. Also check
     no-answer/busy and no-call-without-consent.
   - Turn `SARVAM_VOICE_CALLS_ENABLED` back to `0` (and restore `NEXT_PUBLIC_APP_URL` if desired) afterwards.
     Local dev uses the **production Supabase** project, so clean test rows afterwards.

2. **[P1] Physical-device QA still pending (Android Chrome + iPhone Safari).**
   - Record → Ollie asks → answer → receipt end to end with a real mic (FC/WebKit).
   - iOS Apple-WebKit MP4/AAC pick fix (`pickRecorderMime`) has a unit test (`tests/ui/audioMime.test.ts`)
     but real playback/sending still unverified on iPhone.
   - iOS Safari bottom toolbar: `env(safe-area-inset-bottom)` padding is applied across Recorder,
     LogPracticeSheet, Onboarding, Receipt, OllieAnswer, dialogs and tabs; verify real-device overlap.
   - Photo picker cancel must keep note/minutes in LogPracticeSheet (only library pick verified on simulator).
   - Voice-answer path on Ollie asks (only typed E2E'd so far); Skill page chat clean rerun.

3. **[P2] Google sign-in on production not E2E'd with a real Google account.**
   - Local bridge worked 26 Dec: dev-server log shows `POST /api/auth/google 200` followed by crew
     create → Ollie onboarding → Today. Production popup + redirect + new-user gate still needs an
     incognito run against https://elo-lyart-ten.vercel.app (authorized domains, cookies).

4. **[P0] Submission artifacts still with the user.**
   - 90-second demo video + backup file; README has a visible TODO placeholder for the link.
   - Incognito check of the final production build; Discord final submission by ~16:30 IST Tue 29 (team
     form Dec 28–29, Track T4); leaderboard runbook (Building → Shipped, daily posts, Tally, commits
     on 27/28/29, same Luma email); screenshot confirmation.
   - Decide Sun 28 09:00 GMT on Expo (recommended: skip; README already states web only).
   - Recruit real testers for fresh signup → Crew → onboarding → proof → receipt → Proof Card; collect
     raw feedback/quotes; fix only high-severity findings.

## B. Already fixed / done (record + regression guard)

- Recorder hook-order crash (React #310) — fixed in `5941ccf` (hooks moved above early returns);
  preview-mode-only QA lesson recorded below.
- Cleanup 2026-12-26 ~23:00 IST: deleted 20 QA users via the real `deleteAccount` service (cleans
  storage per user) and 16 orphan QA crews. Remaining 5 users: 4 demo (`*@elo.app`) + owner
  (`2022becs166@mite.ac.in`); remaining 2 crews: Hostel Crew `CREW26` and Sujis crew `AR6Z36`.
  QA owners asha/ravi/meera, `@example.com` smoke users and `user1@test.com` are gone.
- Demo seed refreshed with `bun scripts/seed-demo.ts --apply`; `bun scripts/verify-demo-seed.ts` PASS:
  clean unvouched state, 20 proofs (19 scored + 1 needs_witness), share card `W5N6SndzHdiBq3hR`,
  Tanvi vouch proof `6a3a4f7e-5dcb-427f-bc22-f7b98403b749`; worked example Aisha 85.3 (Most Improved),
  Rohan 78.5, Tanvi 75.3, Riya 69.5.
- Scheduler worker + README judge path / demo account / architecture / cron docs added (P0 commits).
- **Cloudflare Worker scheduler LIVE (26 Dec ~23:57 IST):** `elo-cron` deployed to the user's Cloudflare
  account (free Workers plan), cron triggers `* * * * *` and `0 18 * * *`, `CRON_SECRET` secret set from
  the Vercel Production value (never printed), `APP_URL=https://elo-lyart-ten.vercel.app`. Verified with
  `wrangler tail`: `[elo-cron] ok {"job":"activity-calls","status":200,"ms":7756,"summary":{"callsEnabled":false,"materialized":4,"scheduled":0,"dialed":0,"skipped":0,"failures":0}}`.
  Prod `SARVAM_VOICE_CALLS_ENABLED=0`, so the live minute cron never dials (materializes activities only).
- **Vercel Production env verified via friend's project-scoped token (26 Dec; token file deleted):** all 30
  production keys present. Supabase, Sarvam API, Firebase match local `.env.local`; `NEXT_PUBLIC_APP_URL`
  = `https://elo-lyart-ten.vercel.app`; all 8 `SARVAM_VOICE_*` keys present and equal local (values from
  Vercel API include a trailing newline — matched after trim), `CALL_WEBHOOK_TOKEN` equals local,
  `SARVAM_VOICE_CALLS_ENABLED=0`. `CRON_SECRET` is the only different value (worker uses prod value).
  Latest prod deployment `dpl_7ERqHM3N6G9ijP6roKwVD3QrURKM` READY for commit `eecd8dc`.
- Prod verified 26 Dec: `/api/health` 200 db ok; landing 200; latest API routes live (CI green on every
  push `8ea17ff` → `9355e76` → `eecd8dc`); migrations 0006/0007 applied on prod Supabase (all 7 tables,
  `claim_activity_call_jobs` RPC, `checkins.reading_entry_id`); buckets `proof-audio`, `tts-audio`,
  `practice-photos` exist and are private.
- Prod live smoke 26 Dec — **ALL PASS** (throwaway account cleaned up): signup → crew create → reading
  overview (empty) → Open Library books search (8 results, "Atomic Habits") → add shelf entry → log reading
  session (12 pages, currentPage=12, pagesThisWeek=12) → privacy patch → crew reading 200 → group activity
  create 201 → list → respond `in` persisted → contact consent + callable → account delete 200 (auth user
  gone; no orphan crew). Also verified on prod: demo login, bootstrap (Hostel Crew, Guitar, 4 members),
  crew overview (boardRanked=3, feed 4), skill overview, public share card `W5N6SndzHdiBq3hR`, leaderboard
  (`Guitar`, myRating 1020.23, 1 entry). Reading overview without a Reading skill returns 409 by design.
- Final DB state after cleanup + smoke + first worker tick: 5 users (4 demo + owner), 2 crews (Hostel Crew
  `CREW26`, Sujis crew `AR6Z36`), 5 activities (today's scheduled skills Guitar/Python/UPSC/Tamil/Fitness,
  all `call_reminder=false`), 0 call jobs, 0 witnesses.
- `bun run verify` green on 26 Dec: typegen + tsc + 28 test files / 370 tests + next build.
- Photo picker camera-only bug — fixed `81fe6b1` (no `capture` attributes remain).
- Receipt "1 sessions" plural, notebook ellipsis/clamp, Today recent-meta wrap — fixed `ccf69b6`.
- `next.answerPath` pointed to `/api/proofs/:id/answer` (API) instead of UI page — backend fixed `5d7420d`
  (`PAGES.ollie`), UI guard `ff6da7e`.
- 105B skeleton placeholder ladders stored with `source='ai'` — fixed `f8682db`.
- Day-0 105B structured-output fail (12/20) → `deepseekv4.1-flash-1214` fallback validated 20/20.
- Root `/` showed marketing landing to signed-in users → `/` now force-dynamic; PWA start_url `/app/today`.
- Git identity split: root/main commits as Sujal M H, backend worktree as sujnankumar.
- Earlier feedback pass (per-skill schedule, onboarding flexibility, voice Ollie, multi-skill shelf,
  photos, Elo + leaderboard, reading, activities/calls) shipped.
- Confirm-email: `mailer_autoconfirm=false` at Supabase project level, but `/api/auth/signup` creates
  users already-confirmed through the admin API, so signup works in practice.

## C. Open risks / not bugs (track)

- Vercel `SARVAM_VOICE_*` env vars could not be verified from this machine (no Vercel CLI/token);
  confirm with `vercel env ls production` or the dashboard before enabling calls on prod.
- `CALL_WEBHOOK_TOKEN`/`CRON_SECRET` in `.env.local` are used for local dev; ensure the Cloudflare
  `CRON_SECRET` secret matches Vercel Production (worker logs show 401 otherwise).
- Crew admin tools beyond invite/leave not built (out of P0).
- Ollie asks context line shows event label only (ProofQuestionResponse has no `skillName`) — optional.
- Photo uploads validate MIME/size only (≤4MB jpeg/png/webp); no OCR/moderation — documented.
- iOS 26.2 simulator in this environment cannot capture microphone (CoreAudio captureFailed), so voice
  recording must be tested on a physical device; optional UX polish: show "Recording failed — try again"
  when blob is empty instead of silent reset.
- Vercel auto-deploys `origin main`; always wait for Ready before browser/E2E checks.
- Joining Hostel Crew `CREW26` with testers adds real members (cap 8); re-run `seed-demo.ts --apply`
  before recording the video/demo if it gets polluted.

## D. Process mistakes / lessons

- Preview-mode Chrome QA is not enough for route regressions: after touching page-level components,
  smoke the REAL authenticated page in Chromium + WebKit (`/app/today/record?checkinId=…`, Ollie asks, receipt).
- Verify the actual signup path before escalating (admin-confirm bypasses the email-confirm toggle).
- `agent-device record stop` without `--out` saved recordings into the repo root; keep clips in temp.
- Simulator automation notes: `fill` can fail on web inputs — tap then `type`; "Save Password?" sheet →
  "Not Now"; Safari bottom bar can intercept taps near the bottom.

## E. Paused / out of scope (as of 26 Dec)

- Mobile Expo app — paused pending the Sun 28 09:00 GMT decision (recommended skip: web stays final product).
- Reading recommendations — P1, currently returns `[]` (`lib/services/reading.ts`) and the UI hides the row.
- Live smoke scripts for activities / reading / account — not added yet (unit tests cover services/domain;
  `verify-proofs`, `verify-ollie`, `verify-multiskill`, `verify-skill-elo`, `verify-social`,
  `verify-google-auth`, `verify-demo-seed` exist).
- Savings / screen time / health sync, app-store releases — parked.

## G. Mobile QA — Round 2 bugs (2026-12-27, Mac iOS Simulator, build `3fa4914`, Expo Go 58.0.9)

Round 2 passed all fixed flows (Cold Recall pre-step, photo persistence, Sheet layout, Today activity feedback, Reading add/log, Crew) — real bugs/nits found:

1. **[OPEN] Reading: marking a book Finished leaves progress at the last page %** — status updates and the book moves to "Your shelf", but shows e.g. `4% · Page 12 of 323`. Setting status `finished` should push progress to 100% / `currentPage = totalPages` (or not show the % on finished books). Mobile Reading detail / Edit progress sheet (`mobile/src/app/reading/[skillId].tsx`).
2. **[OPEN] Plan-activity form call switch still toggleable without phone/consent** — the activity-card toggle is correctly disabled ("Call reminders need a phone number in You"), but the "Plan an activity" form's "Call me before this activity" switch turns ON (reveals At start / 10 min before / 30 min before) with no phone/consent. Disable the form switch until phone + consent exist (or prompt to add in You).
3. **[OPEN][minor] Edit plan stale summary** — right after Save the skill detail summary briefly reads "Mon, Tue, Wed, Thu, Fri, Sun" (missing the newly enabled day) until the sheet closes/refetches, then "Every day · …". Update local plan state from the PATCH response / optimistic summary.
4. **[OPEN][minor] Global ladder grammar** — "1 rated proofs" should be "1 rated proof" (singular/plural).
5. **[OPEN][P2] Public share page has no OG/Twitter meta** — `/share/<cardId>` returns 200 and renders fine, but `og:title` / `og:description` / `og:image` are absent so pasted links unfurl plain. Add metadata + OG tags (optional/P2).
6. **[TEST GAP] "Needs a Crewmate" → Vouch path not exercised in round 2** — both solo proofs auto-scored as Baseline 6.7 on fresh accounts; the Needs-a-Crewmate/Vouch visual flow needs a non-baseline proof or a low-confidence scoring run to verify on device.
7. **[NOTE] Simulator harness limits (not app bugs)** — `fill` on non-empty fields can fail on this simulator (HID text-clear), so the Reading current-page text edit wasn't typed (status edit verified); switch refs need coordinate taps. The Sheet fix only appears after a hard relaunch (`open host.exp.Exponent exp://… --relaunch`); plain `open exp://…` / metro reload kept the previous bundle.

Round-2 evidence screenshots (Mac `/tmp/elo-mobile-qa/`): `round2-01` … `round2-46` (signup, gate, onboarding, Today, log+photo, recall pre-step, typed keyboard, receipt scored Baseline 6.7, share card + public `/share` 200, B join/vouch-not-offered/cheer, Skills sheets, Reading add/log, Crew, delete account). Accounts A/B + old QA user deleted; orphan Crew "Mobile QA R2 Crew" remains (no crew-delete API).
