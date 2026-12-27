# Elo — Mistakes & Known Issues Log

Maintained by the boss thread (acting for the user). Note first, fix next.
Snapshot: 2026-12-27 ~11:05 IST. Main at time of writing: `7a03be2` (mobile Expo P0 merged) + this voice-call results commit.

## A. OPEN — verify / fix now

1. **[P1] Physical-device QA still pending (Android Chrome + iPhone Safari).**
   - Record → Ollie asks → answer → receipt end to end with a real mic (FC/WebKit).
   - iOS Apple-WebKit MP4/AAC pick fix (`pickRecorderMime`) has a unit test (`tests/ui/audioMime.test.ts`)
     but real playback/sending still unverified on iPhone.
   - iOS Safari bottom toolbar: `env(safe-area-inset-bottom)` padding is applied across Recorder,
     LogPracticeSheet, Onboarding, Receipt, OllieAnswer, dialogs and tabs; verify real-device overlap.
   - Photo picker cancel must keep note/minutes in LogPracticeSheet (only library pick verified on simulator).
   - Voice-answer path on Ollie asks (only typed E2E'd so far); Skill page chat clean rerun.

2. **[P2] Google sign-in on production not E2E'd with a real Google account.**
   - Local bridge worked 26 Dec: dev-server log shows `POST /api/auth/google 200` followed by crew
     create → Ollie onboarding → Today. Production popup + redirect + new-user gate still needs an
     incognito run against https://elo-lyart-ten.vercel.app (authorized domains, cookies).

3. **[P2] No-answer / busy call outcomes not exercised on a real phone (unit-tested only).**
   - The live test (27 Dec) covered: initial call → "do it later" → 15-min snooze → callback with
     motivation line → "do it now". Optional quick check: with calls re-enabled locally, run
     `bun scripts/call-test.ts --apply --minutes 3` and let the phone ring out; expect initial job
     `no_answer`, participant stays pending, no automatic retry (by design).

4. **[P0] Submission artifacts still with the user.**
   - 90-second demo video + backup file; README has a visible TODO placeholder for the link.
   - Incognito check of the final production build; Discord final submission by ~16:30 IST Tue 29 (team
     form Dec 28–29, Track T4); leaderboard runbook (Building → Shipped, daily posts, Tally, commits
     on 27/28/29, same Luma email); screenshot confirmation.
   - Expo mobile app has landed on main (`mobile/`, Expo SDK 58, Expo Go preview, own README) with
     bearer auth, Ollie daily brief, Cold Recall pre-step and Reading; Round 2 mobile QA bugs are tracked
     in section G. No skip decision needed; fix only high-severity mobile bugs before submission.
   - Recruit real testers for fresh signup → Crew → onboarding → proof → receipt → Proof Card; collect
     raw feedback/quotes; fix only high-severity findings.

## B. Already fixed / done (record + regression guard)

- Recorder hook-order crash (React #310) — fixed in `5941ccf` (hooks moved above early returns);
  preview-mode-only QA lesson recorded below.
- Cleanup 2026-12-26 ~23:00 IST: deleted 20 QA users via the real `deleteAccount` service (cleans
  storage per user) and 16 orphan QA crews. Remaining 5 users: 4 demo (`*@elo.app`) + owner
  (`2022becs166@mite.ac.in`); remaining 2 crews: Hostel Crew `CREW26` and Sujis crew `AR6Z36`.
  QA owners asha/ravi/meera, `@example.com` smoke users and `user1@test.com` are gone.
- Demo seed refreshed for Sun 27 Dec with `bun scripts/seed-demo.ts --apply`; `bun scripts/verify-demo-seed.ts`
  PASS: clean unvouched state, 20 proofs (19 scored + 1 needs_witness), share card `wmJ3AMATp9kJH6zV`
  (https://elo-lyart-ten.vercel.app/share/wmJ3AMATp9kJH6zV), Tanvi vouch proof
  `737b3269-0337-4444-a214-b914fc1b41ee` (from_memory, 2026-12-27), Riya Day-2 receipt
  `3508fb61-9b0b-4c6d-8b9d-99a57a03a657`; worked example Aisha 85.3 (Most Improved), Rohan 78.5,
  Tanvi 75.3, Riya 69.5. **The seed is Proof-Day-relative** (vouch proof + demo state follow the current
  Proof Day, rolling at 04:00 IST): re-run `seed-demo.ts --apply` after rollover, then update the README
  share-card link (each seed creates a new card ID). Old 26 Dec IDs `W5N6SndzHdiBq3hR` /
  `6a3a4f7e-…` / `4f2fa561-…` are retired.
- Scheduler worker + README judge path / demo account / architecture / cron docs added (P0 commits).
- **Live voice-call test PASSED on a real phone (Sun 27 Dec, 10:27–10:45 IST, inside the 08:00–21:30 window):**
  locally set `NEXT_PUBLIC_APP_URL=https://elo-lyart-ten.vercel.app` + `SARVAM_VOICE_CALLS_ENABLED=1`
  (no tunnel — webhook handled by prod; token matched), restarted dev, ran `bun scripts/call-test.ts --apply`.
  Evidence from the helper log: created skill activity `a836a38c…` (Python call test); first cron tick
  `dialed=1 failures=0`; 10:27:34 initial#1 `dialing`; 10:28:44 webhook → initial#1 `completed`,
  `intent=later`, `snooze_minutes=15`, participant `later via=call`, snooze#1 `scheduled` (+15m);
  second cron tick at ~10:44 `dialed=1` (callback with motivation line); 10:44:41 snooze#1 `dialing`;
  user answered "do it now" → webhook → participant `in via=call`. Helper cleaned up the activity;
  `.env.local` restored from backup (`SARVAM_VOICE_CALLS_ENABLED=0`, no `NEXT_PUBLIC_APP_URL`), dev
  server running normally again. 0 call jobs remain in DB. Phone confirmed: saved Settings number ending 9448.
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
  crew overview (boardRanked=3, feed 4), skill overview, public share card (then `W5N6SndzHdiBq3hR`; now
  `wmJ3AMATp9kJH6zV` after the 27 Dec re-seed), leaderboard (`Guitar`, myRating 1020.23, 1 entry).
  Reading overview without a Reading skill returns 409 by design. Post-mobile-merge prod re-check 27 Dec:
  health ok, `/api/ollie/brief` POST 405, `/api/auth/mobile/refresh` POST 400, `/api/proofs/recall-questions`
  401 (all routes deployed), demo login/bootstrap/crew/activities/leaderboard OK, `/share` page has OG
  meta (`og:title`), `bun run verify` now 34 files / 427 tests green on the merged main.
- Final DB state after cleanup + smoke + first worker tick (as of 00:00 IST 27 Dec): 5 users (4 demo + owner),
  2 crews (Hostel Crew `CREW26`, Sujis crew `AR6Z36`), 5 activities (today's scheduled skills
  Guitar/Python/UPSC/Tamil/Fitness, all `call_reminder=false`), 0 call jobs, 0 witnesses. The live worker
  added the 27 Dec scheduled activities (10 total, all `call_reminder=false`); new QA residue appeared after
  10:00 IST 27 Dec — see section C.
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

- Vercel Production env verified 26 Dec (project-scoped token, file deleted): all 8 `SARVAM_VOICE_*`
  present and equal local, `CALL_WEBHOOK_TOKEN` equals local, `SARVAM_VOICE_CALLS_ENABLED=0`,
  `NEXT_PUBLIC_APP_URL=https://elo-lyart-ten.vercel.app`; `CRON_SECRET` differs from local `.env.local`
  and the Cloudflare Worker uses the Vercel Production value (worker logs ok). Local `CRON_SECRET` only
  works against the local dev cron route.
- QA residue / active teammate testing on the shared prod DB continues after the 26 Dec cleanup:
  at 27 Dec ~10:55 IST there were 7 auth users (4 demo + owner `2022becs166@mite.ac.in` +
  `sujalmh9@gmail.com` with `Test room (TAHG5S)` + `ollie-qa-1798348733@example.com`) and 18 crews, of
  which 14 are empty orphan QA crews (`Web Reading QA 7879`, `Recall QA 4050/8482`, `Reading Proof 5487`,
  `Mobile QA Crew`, `Mobile QA R2 Crew`, `Visual QA Crew`, `Ollie Smoke 8799`, `Brief Smoke 3144`,
  `Mobile Smoke my4wlz35/my4wmwgc/my4xvzq8`, `Smoke Two my4wpshz/my4xxzd8`). Hostel Crew still has only
  the 4 demo users; `verify-demo-seed` passes. Teammates are still testing — re-inventory and clean empty
  crews/test accounts (with agreement) right before the final demo/README snapshot. The live worker
  materializes daily skill activities (7 total now, all `call_reminder=false`; 0 call jobs).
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

- ~~Mobile Expo app — paused pending decision~~ → landed on main 27 Dec (`mobile/` Expo SDK 58 app with
  Painted League P0 flows, bearer auth, Ollie brief, Cold Recall pre-step; Round 2 QA notes in section G).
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
