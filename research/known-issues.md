# Elo — Mistakes & Known Issues Log

Maintained by the boss thread (acting for the user). Note first, fix next.
Snapshot: 2026-12-28 ~21:15 IST. Main at time of writing: `31f652f` (batch 19 micro-polish: hide suggestion chips while keyboard open, painted deck dots, stronger off-day contrast; on top of batch 18 `b60f29b` Today days row + dynamic time-aware CTA + Today Crew block / always-visible Crew updates as swipeable deck on Today+Crew / matching Overview+Crew skeletons / directly editable focus input / motion pass; batch 17 `a0d0ba4`; batch 16 `e8904b4`+`2460117`; batch 15 `7fd2178`; batch 12-14 `96a346d`..`a44b1fc`; docs `3fa45c8`, `544032d`, `6efcf22`).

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

5. **[RESOLVED 28 Dec] Production Vercel Sarvam API key updated by the user.**
   - Verified on prod after the key update: `/api/health` 200 db ok sarvamConfigured true; mobile login for
     `aisha.demo@elo.app` -> `/api/ollie/brief` 200 with `audioUrl` (Supabase signed URL) and
     `/api/ollie/chat` 200 with a real LLM reply + `audioUrl`. (`api_usage` shows `status=ok` for
     `ollie.brief` / `ollie.chat.coach` / `voice.transcribe`.)
   - The old prod 402 `insufficient_quota_error` window (27 Dec 15:47 UTC onward) is closed.

6. **[ACKNOWLEDGED by user] Demo account can be deleted by anyone trying the demo.** `riya.demo@elo.app`
   auth user was deleted from Supabase; Hostel Crew members are Aisha/Rohan/Tanvi/Dhruva. User said
   "demo account can be deleted by anyone who tries out the demo" -> do NOT re-seed automatically; README
   demo login (`riya.demo@elo.app / EloDemo!2026`) may fail once a tester deletes it. Live demo accounts
   that still work: `aisha.demo@elo.app`, `rohan.demo@elo.app`, `tanvi.demo@elo.app` / `EloDemo!2026`.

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

## H. Mobile QA — Rounds 3–11 + batch 8–11 redesign (27–28 Dec 2026, Mac iOS Simulator, Expo Go 58.0.9)

Suites ran on local dev API `:3117` with the user's new Sarvam key (same Supabase DB). Throwaway QA accounts/crews Round3–Round9 deleted via Delete account; demo `aisha.demo@elo.app` used read-only for the demo Crew video. Orphan crews created by account deletion remain (`Round7 Crew`, `Round8 Crew`, `Round9 Crew` etc. — no crew-delete API).

- **Rounds 3–7 functional**: all PASS (Google handoff, signup/onboarding/Today with Ollie greeting karaoke, reminder banner, `.ics`, Leave Crew, Reading recommendations, Crew manage, focus freedom, Ollie chat/mic, regression log -> proof -> receipt -> delete).
- **TTS replay bug (`bd041b1`)**: `signTtsAudio`/`synthesizeAndStore` signed Bulbul MP3 URLs with a 300s TTL, so Today brief "Replay" / chat "Hear again" silently did nothing after 5 minutes (the auto-play-once flag was already set, so Today never replayed). Replayable TTS URLs now sign for 24h (`TTS_REPLAY_URL_TTL_SECONDS`); proof-take / recall prompts keep short TTLs / re-sign on demand. Verified Today brief Replay karaoke PASS.
- **Batch 8 (`8412c3c`)**: pastel palette tokens (paper `#FAF6F0`, white surfaces, lavender/peach/butter/mint/sky/rose, soft ink, hairline borders), 4pt spacing + 20px gutters + radii 24/20/14/999; Today redesign (single lavender hero, one Ollie assistant pill, brief, stats, shelf peek, rest card, inline empty state); shared-element morphs (skill card <-> detail hero ghost, hero pill -> Talk to Ollie sheet, Dock springing active pill, tab transitions); karaoke (`KaraokeText`, 100ms `expo-audio` progress clock, char-weighted word timings, butter active word) in chat bubbles, Today brief, onboarding; painted Crew skeleton trail art; tiered borders.
- **Skill morph RedBox hotfix (`dbffff5`)**: cold-open detail threw "Attempting to run JS driven animation on animated node that has been moved to native earlier" because the ghost hero view mixed a native-driven transform with JS-driven borderRadius. All ghost hero props are now JS-driven (morph + morphRadius), content reveal/settle/reverseFade stay native on separate views. Guard test `tests/ui/mobileSpringConfig.test.ts`.
- **Batch 9 (`e32921c`)**: Today rest-day hierarchy (no dark CTA in hero; white rest card carries next practice + secondary "Log bonus practice" + note), focus line deduped against brief (script-agnostic normalizer), 3-column stats strip (Streak / This week / Elo; season dots removed), Skills shelf subtitle wraps (2 lines, focus check badge instead of "✦ Focus ·"), Crew wordmark + admin pill on paper above mint hero + softened/shortened Season League trail banner + flat transparent section stack on paper (no outer white card), skill detail mint short-on-time card + 3 stat tiles + caption until first proof, >=44pt hit areas on inline links, You avatar aligned with heading.
- **Sheet drag-to-dismiss fix (`e51ce58`)**: Sheet header drag View relied on `onMoveShouldSetResponder` after start returned false -> iOS never granted the pan (zero movement on timed pans). Now claims responder on touch start + `onResponderTerminationRequest: () => false`; X button moved to a sibling outside the drag area. Verified: pan dy 60 follows + springs back; pan dy 560 follows + dismisses; X + scrim close.
- **Batch 10 (`cf8a1ef`)**: tab scenes fade-through-paper (outgoing opacity 0 by 42% progress, incoming 0->1 from 58%, cream scene bg) + inner TabFocusFade wrappers removed from the 4 tab screens (no double-printed text; Crew skeleton->content swaps crisply with Reveal stagger); Crew streak shows "All in" when submitted >= required (was "3 of 2 in"); skill detail Back during skeleton pops immediately; ghost hero text fades with morph (no stretched text); sheet pill->sheet spring softened (18/110); Dock 30px paper fade apron so content fades into paper behind the raised Log FAB instead of hard-clipping; two-minute copy prefix "Spend 2 minutes: " (was "Spend 2 minutes on " + capital focus) in server + mobile optimistic rebase + tests; Crew feed own-card empty footer omitted.
- **Batch 11 (`f0c2413`)**: Sheet morph is a true two-axis container morph from the hero pill rect (scaleX pillW/windowW, scaleY pillH/panelH, panelCenterY = windowHeight - panelH/2, panel solid almost immediately, inner content fades in during last ~half; fit-sheet wrapper stays height-auto; drag/X/scrim untouched).
- **Final videos on `f0c2413`** (`/tmp/elo-mobile-qa/videos2/`, raw MP4 on Mac; 720p proxies in `C:\Users\sujal\AppData\Local\Temp\elo-videos2\`): `video-01-today`, `video-02-ollie-chat` (karaoke), `video-03-ollie-mic` (silent-mic graceful fallback), `video-04-crew`, `video-04b-crew-demo` (aisha read-only, streak "Today / All in"), `video-05-focus` (hero collapse, real ideas, immediate 2-min copy "Spend 2 minutes: ..."), `video-06-transitions` (morph open/back over loaded detail, tab fade-through + Dock pill, Crew skeleton).
- **Muse Ember 1.1 final video review on `f0c2413`** (`opencode-go/muse-ember-1.1#high` via standalone CLI + opencode-media-input plugin + HTTP transport): v01 PASS, v02 PASS, v03 PASS, v04b PASS, v05 PASS; v04 NEEDS-FIX = solely the Expo Go blue dev-gear overlay clipping the top-right admin label (not app UI; absent in APK); v06 NEEDS-FIX = dev-gear artifacts + subjective strictness on the card<->detail ghost crossfade/tab fade ghosting in the 30fps proxy (QA 30fps frame checks show ghost hero grow/shrink + fade-through paper with no two screens readable). Remaining Muses MINORs: sheet morph very fast (still read over ~11 frames), low-contrast tiny grey labels, demo Crew ranking/score colour consistency, 2-min "closing transition briefly flashes scrolled detail" (video-05).
- **Android APK rebuilt from `f0c2413`**: GitHub release `mobile-v0.1.0-preview` updated (old `elo-mobile-9e95b4e.apk` removed; new `elo-mobile-f0c2413.apk`, 30,179,896 bytes, sha256 `59ffa4287a39f1162ed1926b9dd46d57691fa7de15c446440a6475c41e6e9bf1`); release URL unchanged: https://github.com/sujalmh/elo/releases/tag/mobile-v0.1.0-preview.
- **Remaining blockers before submission**: (1) production Vercel still has the OLD Sarvam key (402) -> Ollie chat/brief voice + real LLM fallback to text-only until the user updates `SARVAM_API_KEY` in Vercel Production + redeploys; (2) demo Riya account missing -> user approval to run `bun scripts/seed-demo.ts --apply`; (3) 90s demo video + README link TODO + Discord submission (user).

## I. Mobile — Batch 12-14 redesign correction + copy deslop + Ollie dock (28 Dec 2026)

User review of batch 11: (1) restore the Painted League design language but recolored to pastel ("same design as the painted league, just change the colors to pastel. keep painted league design, artistic painting style"); (2) Today must be minimal: "practice description isnt required, just the skill, streak, elo points, more details can be viewed inside skill details when clicked on it"; (3) remove backend-explainer text everywhere ("saaram hears 105b thinks prism scores bulbul scores, Your daily brief bulbul voice, remove calculations"); (4) remove redundant / AI-slop two-clause copy ("Tap the mic to talk, or type. Short and honest works best" -> "Tap the mic to talk, or type."); follow anti-slop UI + writing rules (x.com/neropursue/status/2136770507726872718, x.com/juampitech/status/2090834948332655011; rules distilled to `C:\Users\sujal\AppData\Local\Temp\opencode\antislop-rules.md`). (5) Later: "remove log button and replace with ollie, it does the same job and ollie does everything".

- **Batch 12 (`96a346d`) — Painted Pastel League**: tokens `shadows` back to hard offset ink shadows (`hero 4px 4px 0`, `card 3px 3px 0`, `cardSmall 2px 2px 0`, `primary 3px 4px 0`, `dock 0 -2px 0`), ink borders on Card/Sheet/Seal/Avatar/Btn/Chip/Badge/Input/Notice, pastel Btn fills with ink text + ink outline + offset shadow + press nudge; `fieldLavender #E4DFFB` Today + `FieldDecor tone="indigo"`, `fieldMint #D6EEE2` Crew + `FieldDecor tone="leaf"`; Dock cream bar + 2px ink top edge + butter indicator pill w/ ink border/shadow + butter FAB with ink border/shadow (batch-10 fade apron removed); Skill detail painted hero/hero-band/stat tiles/morph ghost ink-outlined; all remaining screens ink-outlined pastel (auth/gate/onboarding/log/recorder/receipt/ollie/reading/activity-new/chat bubbles/composer/action chip). `SarvamLine` deleted (no "Powered by Sarvam" / provider names anywhere in UI). Kept all batch 8-11 motion (skill morph, two-axis sheet morph, drag dismiss, karaoke, tab fade-through, focus hero collapse).
- **Batch 12 — Today minimal**: wordmark/avatar, reminder (if due), Ollie pill, ONE painted skill card (pastel band: glyph + name + status badge + chevron; cream body: primary CTA per `today.cta` — `Log practice`, `Log bonus practice`, `Continue proof`, `Continue bonus practice`, `See today's card`, `Answer Ollie`, `Record again`, `Try again`; optional link `See today's card`/`Log more`; short note `Waiting for a Crewmate`/`Saved. Scoring failed.`/`Rejected. One re-record left.`), Streak tile + Elo tile. Removed: brief/Replay/YOUR FOCUS/rest card prose/3-col stats strip/shelf strip/activities/useOllieBrief/activities fetch. TestIDs: kept `today-log-cta`, `today-ollie-tone`, `today-reminder-banner`, `today-reminder-dismiss`, `today-stats`, `today-streak-states`; added `today-skill-card`, `today-streak-tile`, `today-elo-tile`. Tapping the skill card measures its full rect (`rememberSkillOrigin`) -> skill detail morphs from it.
- **Batch 12 — Copy deslop (mobile + server, backend `f846524` cherry-picked)**: removed all backend/scoring explanations from UI (Elo K=32/par/starts-at paragraph, "Plan edits apply from next Proof Day", Crew league formula/eligibility footnote, "% legend", "Proofs in today - ranked by score", "Crew kept private", "Each skill has its own ladder", "How you show up...", helper captions/subtitles); em dashes/exclamation marks removed from visible strings; chat: greeting "Hi, I'm Ollie.", composer hint "Tap the mic to talk, or type.", "Thinking…/Speaking…/Transcribing…", "Didn't catch that. Try again or type.", action labels "Applying…/Applied/Couldn't apply"; two-minute copy `Try {focus} for 2 minutes.` (+ tails `. Then fix: {struggle}` / `. {ollie}` / `. Say it like "{quote}".`) in `lib/services/plan.ts` + `lib/services/bootstrap.ts` + mobile `rebaseTwoMinPlan` (legacy prefixes migrated). Server prompts (`lib/ai/ollie.ts`, `lib/ai/prompts.ts`, `lib/services/ollie.ts`): texting-friend STYLE rules (1-2 short sentences, <30 words, no lists/markdown/emoji/em dashes/exclamations, no provider/model names, no scoring formulas unless asked, no binary contrasts/filler); focus ideas: 3 short imperative ideas 4-9 words, not restating current focus or ladder can-dos (top-level `ladder_can_do` in coach state, multiline skipAudio sanitizer); deterministic fallbacks/errors/reading reasons/brief native locales rewritten plain. Tests updated (525).
- **Batch 13 (`8a46eab`)**: painted `FieldFoot` art at bottom of Today lavender field (cropped marigold bottom-left, leaf sprig bottom-right, kite + sparkles) to fill sparse field; Add-a-skill sheet now `fit` (content-hugs; lifts above keyboard); Crew: removed duplicate inline "Plan a Crew activity" link (header still "+ Plan"), hid redundant "N members" text when avatar stack shows >1 members; Log practice: photo caption trimmed to "JPEG, PNG or WebP, up to 4 MB.", removed bottom "Next you'll record…" footnote; focus sheet loading copy "Drafting three ideas…" (removed "Fresh picks"/"Tap one to use it" while busy).
- **Batch 14 (`f39cf97` + `a44b1fc`)**: **Dock centre Log button replaced with Ollie button** — butter circle, 3px ink border, ink shadow, painted `OllieStamp` (40px), label "Ollie"; `testID="dock-ollie"`, a11y "Talk to Ollie"; opens Talk to Ollie sheet (`surface: 'coach'`) and measures button rect -> `rememberOllieOrigin` so the sheet morphs out of the dock button; `router`/`MicIcon` removed from Dock; Log practice still reachable via Today skill card CTA (`today-log-cta` -> `/log`) and Ollie chat. `a44b1fc`: focus ideas extractor hardened (`extractFocusIdeas`): splits run-on multi-sentence replies into sentences (Hermes-safe manual scanner, no lookbehind), rejects idea chips > 13 words / > 92 chars or multi-sentence, falls back to next lines/suggestions/ladder spread; regression tests added (`tests/ui/focusIdeas.test.ts` 8 tests). Root verify now 49 files / 527 tests.
- **Muse Ember 1.1 video review on `a44b1fc`** (opencode-go/muse-ember-1.1#high): v02 PASS, v03 PASS, v04 PASS, v04b PASS, v05 PASS (clean short ideas, "Try {focus} for 2 minutes."); v01 NEEDS-FIX = subjective notes on the intentionally minimal Today (sparse lavender field even with foot art, pill->sheet morph read at 30fps proxy, "U-turn ready" state chip) — QA 30fps frames confirm the solid two-axis grow from pill/dock rect; v06 NEEDS-FIX = strict notes on 30fps-proxy crossfade/ghost overlap during morph/tab transitions ("no blank screen, dead Back, stuck ghost after settling, or backend/debug text"; Back collapse "shows no stretched text") — QA frame checks show clean ghost grow/shrink + fade-through paper.
- **QA final pass on `a44b1fc`**: ALL PASS (Round11 QA account/crew deleted via Delete account sheet; demo aisha read-only signed out; app left at sign-in; device claim kept). Final 7 videos (a44b1fc): `/tmp/elo-mobile-qa/videos2/` on Mac; 720p proxies in `C:\Users\sujal\AppData\Local\Temp\elo-videos2\` (`video-01-today-720.mp4` painted Today foot art + dock Ollie + skill card morph + pill->sheet; `video-02-ollie-chat-720.mp4` karaoke; `video-03-ollie-mic-720.mp4` opened via dock Ollie; `video-04-crew-720.mp4`; `video-04b-crew-demo-720.mp4`; `video-05-focus-720.mp4` short ideas + "Try ... for 2 minutes."; `video-06-transitions-720.mp4` fade-through, morphs, fit add-skill sheet, Crew skeleton).
- **Android APK from `a44b1fc`**: GitHub release `mobile-v0.1.0-preview` updated (`elo-mobile-f0c2413.apk` removed; `elo-mobile-a44b1fc.apk`, 30,138,184 bytes, sha256 `ef14534f2a522538cefbc17fba2103c02c624a4d9b796d58d8a2bc144fa46ce0`); release title "Elo Mobile — Android preview APK (a44b1fc)"; URL unchanged https://github.com/sujalmh/elo/releases/tag/mobile-v0.1.0-preview.
- **Known minor LLM drift**: Ollie focus ideas occasionally drift to non-concrete/suggestion-style lines ("Try the breath idea tonight") or long sentences — extractor splits/drops long ones and falls back, but short vague lines can still pass; acceptable for now (re-roll if it happens on stage). Prod Sarvam key verified working (brief/chat audio on prod).
## J. Anti-slop audit (batch 15) + Today deck / chat / skill split / Crew redesign (batches 16-17, 28 Dec 2026)

User asked to actually run the anti-slop UI skills they shared (x.com/neropursue/status/2136770507726872718, x.com/juampitech/status/2090834948332655011) and then sent Android-APK feedback with screenshots.

- **Anti-slop audit (`7fd2178`, report `research/anti-slop-audit.md`)**: ran `no-slop-design/scripts/slop_lint.py` on `mobile/src` (25k lines) -> SLOP GRADE A, 0 findings after fixes; applied `impeccable` (craft floor, audit.native, ios reference), `emilkowalski/skills` (animate-expo), `design-anti-slop`. Fixes: removed emoji icons (reading cover `📖` -> painted `SkillGlyph icon="book"`; deleted dead `SKILL_EMOJI`/`skillEmoji`); `inkMuted` `#8C8DA1` -> `#5E6073` (WCAG AA >=4.4:1 on cream/paper/pastels); disabled `Btn`/`Chip` now muted paper fill + inkSoft border/label (no opacity 0.48/0.45); skill detail `gestureEnabled` no longer false -> iOS edge-swipe back restored; `Btn size="sm"` hitSlop 6; renamed `FieldDecor` `sparkles` prop -> `withStars` (lint false positive).
- **Batch 16 UI (`ec6abc2`) + gutter fix (`2460117`)**:
  - **Today = skill-card deck**: horizontal scrollable deck, one painted card per skill (active skill first), card width `windowWidth-40-28` (334 on 402pt), gap 12, snapToInterval, page dots; each card = pastel skill band (glyph, name, status badge, chevron -> skill Overview morph) + STREAK & ELO mini tiles + CTA (active card uses full `today.cta` mapping with `today-log-cta`; non-active cards: "Log practice" / rest-day secondary "Log bonus practice" -> `selectSkill` + `refreshBootstrap` + `/log?skillId=…`). Removed separate streak/elo tiles, Today "Talk to Ollie" pill (dock Ollie button is the single Ollie entry) and avatar streak bubble. Header = wordmark + avatar. `2460117` removed Today's double 20px gutter so content sits on the standard 20pt gutter and the next card peeks ~34px; dots below.
  - **Chat sheet**: Ollie live status combined into the sheet header (`Sheet` optional `status` node; "Ollie is here"/"Listening…"/"Transcribing…"/"Thinking…"/"Speaking…"); removed the separate presence row/bar above the composer and the duplicate "Ollie is here" label under the owl arch.
  - **Skill detail split**: `app/skill/[id]/index.tsx` = Overview ONLY (hero morph target + Today's focus + stats grid + Elo rating card + 3 nav rows: Focus & ladder / Practice log / Plan); `focus.tsx` = focus card + Change focus sheet (Ask Ollie ideas, quick picks, Save) + 2-min card + ladder; `logs.tsx` = practice log, notebook, Reading books + Open Reading; `plan.tsx` = plan summary + Edit plan sheet. Shared cache `state/skillOverview.ts`; `_layout.tsx` Stack screens `skill/[id]/index|focus|logs|plan`.
  - **Skills / Add skill**: mobile `theme/skillTheme.ts` mirrors token-based keyword matching (phrases includes; single tokens >=4 chars equal/prefix/suffix; short tokens exact) — "daily workout" no longer matched python via "ai" in "daily". Add-a-skill sheet (fit) adds Level chips (New/Know a little/Confident), Days chips (Every day default / Weekdays / Weekends), Minutes chips (10-60) and sends `declaredLevel` + `plan {daysOfWeek, minutesTarget, preferredTime:'19:30', cueAfter:'', cuePlace:''}` (AddSkillRequest accepts optional plan).
  - **Log practice**: skill-switcher chips hidden when opened with a `skillId` (only shown when no skill locked and >1 skills); removed normal-mode "N min target." subline, removed misleading "N min this week."/"Scores up to 6.0." caption; note placeholder "What did you practise?"; disabled steppers muted paper/inkSoft.
  - **Crew redesign**: forest photo removed from screen + skeleton; compact mint header (wordmark/role, name/count, invite code + copy, "Crew streak · N days · Today …" strip); first view "Crew updates": horizontal stories strip of member circles w/ status rings -> person "Update" sheet, today's update cards (feed for today; or locked "Log today's practice to see Crew updates." + Log practice) with Vouch/Cheer/Flag; "Crewmates" per-person cards (avatar, name, admin tag, score/status badge, skill·status; tap -> story sheet); then Group activities (+Plan), Season league, Manage Crew card (admin) + Rename/Rotate sheets. Skeleton matches (story + card placeholders, no image).
- **Batch 16 backend (`c3596fa`, cherry-picked as `e8904b4`)**: `skillVisualFor` token matching (fix); `defaultFocusFor` always Level 1 first can-do; `OllieAction add_skill` extended with `declaredLevel`, `daysOfWeek`, `minutesTarget`, `preferredTime`; prompts ask 1-2 questions first (level + days/minutes/time) unless details already given; cleanSkillName strips frequency words ("daily workout" -> "Workout", "leetcode" -> "LeetCode"); duplicate add matches existing skill ignoring frequency/case and UPDATES level/plan -> detail `Updated Workout.` (applied chip) instead of "You already track that skill"; new -> `Added Stretch.`; deterministic fallback cleaned. Tests 51 files / 543.
- **Batch 17 (`a0d0ba4`)**: Overview focus line no longer clamped to 2 lines (full focus shown); Crew streak strip copy "Today All in" / "Today x/y"; Ollie action chip "Applied" kicker leaf green on mint chip.
- **QA final pass on `a0d0ba4`** (Round14 QA throwaway, deleted via Delete account; demo aisha read-only signed out; app left at sign-in): ALL PASS, no RedBox. 7 final videos re-recorded on `a0d0ba4` (/tmp/elo-mobile-qa/videos2/ on Mac; 720p proxies in `C:\Users\sujal\AppData\Local\Temp\elo-videos2\`): video-01 Today deck/swipe/Overview morph/dock Ollie; video-02 chat header statuses + karaoke + Applying…/Applied (green) + Updated Guitar's plan; video-03 mic via dock Ollie; video-04 Crew solo updates-first + rename; video-04b demo Hostel Crew stories/updates/Crewmates/season league; video-05 Reading Overview -> Focus & ladder -> Change focus -> ideas -> save -> "Try … for 2 minutes."; video-06 Today deck -> Overview morph -> Focus & ladder -> Back -> Plan -> Back -> Skills -> Add-a-skill sheet -> Crew skeleton -> Crew -> You -> Today.
- **Muse Ember 1.1 on batch-16 videos (2460117)**: v01 PASS, v03 PASS, v04 PASS, v05 PASS; v02 NEEDS-FIX (subjective karaoke contrast + keyboard-open chip clip in proxy); v04b NEEDS-FIX (proxy ghosting; "Manage Crew absent" is expected for non-admin aisha); v06 NEEDS-FIX (proxy ghosting + 2-line focus truncation on Overview — fixed in a0d0ba4).
- **Android APK from `a0d0ba4`**: GitHub release `mobile-v0.1.0-preview` updated (elo-mobile-2460117.apk removed; `elo-mobile-a0d0ba4.apk`, 30,142,592 bytes, sha256 `2a7e3a95e1a8297ea19e565c49d1148d53a5273a226b9be41b41298c5cd3e8cd`); release title "Elo Mobile — Android preview APK (a0d0ba4)"; URL unchanged https://github.com/sujalmh/elo/releases/tag/mobile-v0.1.0-preview.
- Remaining user items before submission: 90s demo video + README link TODO; Discord final submission (Tue 29 Dec ~16:30 IST); production Vercel already has the working Sarvam key; demo account may be deleted by any tester (acknowledged).
## K. Batch 18-19 (28 Dec 2026 evening): Today days row + dynamic CTA + Crew block; always-visible Crew deck; matching skeletons; editable focus; motion pass; chat chip fix

User feedback batch 17 (6 items, with annotated screenshots): (1) Today skill card days row + remove "U-turn ready" chip + dynamic time-aware Log practice CTA that hurries the user + Crew block under the deck; (2) show Crew updates regardless of the viewer's log; (3) show Crew updates as a swipeable card deck in the same row; (4) loading skeletons must match page contents; (5) user should be able to change their focus freely, not fixed goals; (6) animations sloppy, not smooth (https://github.com/emilkowalski/skills).

### Shipped in batch 18 (`c2493bc` UI + `43f5fd6` backend, merged as origin/main `b60f29b`)
- **Today** (`app/(tabs)/index.tsx`): 7-day row `Mon Tue Wed Thu Fri Sat Sun` under each skill name (scheduled days from `skill.plan.daysOfWeek` full ink, off days faded); removed the streak/U-turn badge chips row (`today-streak-states`); Streak + Elo mini tiles kept. Active card CTA when `today.cta === 'start'` is time-aware from `plan.preferredTime` with a 30s ticker + AppState-active refresh: >120m `Log practice - 7:30 pm`; 20-120m `Starts in 1h 45m - Log now`; -15..20m `It's 7:30 - Log now`; <=-15m `7:30 pm slot passed - Log now`. `Btn` labels shrink to fit (`adjustsFontSizeToFit`, `minimumFontScale 0.82`). New **Today Crew block** under the skill deck (dots): `Crew` + `Open Crew` link, shared stories row (testID `today-crew`, `today-crew-stories`, `today-crew-story-USERID`), shared swipeable update deck (`today-crew-updates`, `today-crew-update-PROOFID`) with inline Flag/Cheer/Vouch, tap story/card -> shared `CrewPersonSheet`; testID `today-skill-days-ID`. Fetches `getCrewOverview()` on focus (shared cache, quiet failure when no crew).
- **Backend** (`lib/services/crewOverview.ts`, `lib/contracts.ts`, `lib/fixtures.ts`, `scripts/verify-social.ts`, new `tests/services/crewOverview.test.ts`): removed the spoiler lock; the feed is always built (today's non-bonus scored + needs_witness proofs, newest first, same viewer-specific action flags) and the response always returns `feedLocked: false` + non-null `feed` (empty when nobody posted). `fixtureCrewOverviewLocked` now unlocked. Tests 52 files / 545.
- **Crew** (`app/(tabs)/crew.tsx`, new `components/crew/CrewStories.tsx`, `CrewUpdateCard.tsx`, `CrewUpdateDeck.tsx`, `CrewPersonSheet.tsx`, `crewUtils.ts`, `state/crewOverview.ts`): locked card and `feedLocked` gating removed. Updates-first: stories strip above a horizontal snapping update deck (card width `window - 40 - 28`, gap 12, next card peeks 28pt, bleed -20, page dots; cards -> person sheet + inline Vouch/Flag/Cheer). Shared `selectCrewUpdates` uses today's proofs (max 4) and falls back to latest updates; empty copy "No updates yet today." / solo "Invite a Crewmate to see updates." Crewmates, Group activities, Season league, Manage Crew kept. Shared cache + `useCrewInteractions` (cheer cache update, witness reload).
- **Skeletons**: `SkillOverviewSkeleton` mirrors the loaded Overview (real hero band, focus bars, ONE row of 3 stat tiles + caption bar, Elo section/card skeleton, 3 nav rows in one card); `CrewLoadingSkeleton` mirrors the new Crew (streak strip pill, updates title bar, 5 story rings, one deck-card skeleton + dots, Crewmates 2 person cards, Group activities title + pill). No forest image.
- **Focus** (`app/skill/[id]/focus.tsx`): directly editable painted multiline `TextInput` (`skill-focus-input`, prefilled from saved focus, max 300, counter `N/300`, placeholder "Type your focus..."), `Save focus` (`skill-focus-save`, disabled when empty/unchanged, `Saving focus...` busy, `Focus saved.` notice, error banner), optimistic two-min rebase + overview cache update. `Ask Ollie for ideas` (`skill-focus-ideas`, loading -> `skill-focus-ideas-list`, `skill-focus-idea-N`) and tapping ladder can-do lines only FILL the draft (no auto-save). `Make this Today's focus` kept for non-active skills. Old Change-focus sheet and testIDs `skill-focus-change` / `skill-focus-panel` removed.
- **Motion pass** (new `theme/motion.ts`; `Motion.tsx`, `ui.tsx`, `Dock.tsx`, `OllieAssistantPill.tsx`, `OllieActionChip.tsx`, `Scenes.tsx`, `skill/[id]/index.tsx`, `(tabs)/_layout.tsx`, `skills.tsx`): tokens `EASE_OUT = bezier(0.23,1,0.32,1)`, `EASE_IN_OUT = bezier(0.77,0,0.175,1)`, `EASE_SHEET`, `DUR {press 120, state 180, enter 260, exit 180, sheetExit 180}`. Removed all `Easing.in`; press feedback converted from bouncy springs to timing (0.97, 120ms press / 140ms release); Reveal 300ms y12 EASE_OUT; PopIn 220ms timing scale from 0.94; CountUp only setState when the rounded readout changes; skill hero morph ghost split so outer transform runs on the native driver while inner view owns JS borderRadius/background/ink border/shadow (no view mixes drivers); Sheet exit 180ms EASE_OUT; tab fade 280ms EASE_OUT; single Reveal per block; reduced-motion branches kept. Remaining `Animated.spring`: Sheet entry morph + drag-back, Dock indicator slide, skill forward morph, StampIn.

### Batch 19 micro-polish (`31f652f`, on top of `b60f29b`)
- Chat suggestion chips hidden while the keyboard is open and restored on keyboard close (`OllieChatSheet.tsx`) - fixes the chip peeking half-clipped behind the composer that Muse flagged again in video-02.
- Painted deck dots for Today skill deck and Crew/Today update deck: inactive 7px cream dot with 1.5px ink border; active 18px butter pill with ink border (were faint 6px paperDeep dots invisible on mint).
- Today off-day labels opacity 0.38 -> 0.5 (readable but still clearly off).

### QA on `b60f29b` (Round15 QA deleted via Delete account; app left at sign-in)
- Today: days row Mon-Sun (Mon-Fri ink, Sat/Sun faded), no U-turn chips, Streak+Elo tiles intact (`batch18-today-card.png`). Dynamic CTA observed: `7:30 pm slot passed - Log now`, `It's 8:00 - Log now`, `Starts in 1h 25m - Log now` -> `Starts in 1h 24m` after 36s (ticker), `Starts in 48m - Log now`. >2h-out state unreachable at 20:05 IST because the Edit-plan time stepper maxes at 9:30 pm (branch works before ~19:30 IST).
- Today Crew block: solo crew stories + "Invite a Crewmate to see updates." + Open Crew jumps to Crew; story -> person sheet (`batch18-today-crew.png`, `batch18-person-sheet.png`).
- Crew: solo "Crew streak - 0 days - Today 0/1", invite card, no lock; demo Hostel Crew updates-first horizontal deck with next card peeking + dots, stories, swipe works, `Today All in`, no locked card/forest photo (`batch18-crew-deck.png`, `-swiped.png`).
- Skeletons captured (`batch18-skill-skeleton.png` reviewed - mirrors Overview; `batch18-crew-skeleton.png` actually captured loaded Crew because local API loads too fast; skeleton code reviewed, not visually confirmed).
- Focus editor: prefilled input 51/300, Save disabled; typed custom focus -> Saving focus... -> `Focus saved.` -> Overview shows full custom focus; Ask Ollie ideas loading -> 3 ideas -> tap idea 1 fills input only -> Save works; tapping a ladder line fills draft only (`batch18-focus-editor.png`, `-saved.png`, `-idea-filled.png`, `-ladder-filled.png`). Clear-to-empty Save-disabled not captured (harness delete key didn't register); unchanged-state disabled verified.
- Motion/smoke: hero morph forward + reverse, sheets, tabs, deck swipes; no RedBox/crash; chat green Applied + Updated Guitar's plan; mic video caught real ambient speech -> real transcript + reply (STT/LLM live) instead of the silent-room fallback.
- 7 videos re-recorded on `b60f29b` (720p proxies in `C:\Users\sujal\AppData\Local\Temp\elo-videos2\`).

### QA micro-polish on `31f652f` (Round16 QA deleted; app left at sign-in; device claim held)
- All 3 fixes PASS: days off-day contrast readable with painted beads active pill moving on swipe (`batch19-today-dots.png`, `-card2.png`); chat keyboard open shows 2-line composer with NO suggestion chip/clipped chip, chips return when keyboard closes, Applied flow works (`batch19-chat-keyboard.png`, `batch19-chat-applied.png`); demo aisha Today Crew block shows stories Aisha/Rohan/Tanvi/Dhruva + swipeable update deck with peeking card + painted beads, swipe moves active card + pill, story -> person sheet (`batch19-today-crew-demo.png`, `-swipe.png`, `batch19-person-sheet.png`). No BLOCKER/MAJOR/MINOR defects.
- Videos on `31f652f`: video-01-today (34.9s, demo aisha: Today card + swipe skill deck + Today Crew deck swipe + story sheet + Overview morph + reverse morph), video-02-ollie-chat (53.8s, keyboard 2-line composer no clipped chip + green Applied/Done); other 5 remain `b60f29b` takes (video-03 mic 40.6s, video-04 crew 24.0s, video-04b crew demo 25.8s, video-05 focus 32.3s, video-06 transitions 44.9s).

### Muse Ember 1.1 verdicts
- On `b60f29b` videos: v02 NEEDS-FIX (clipped suggestion chip behind composer - fixed in `31f652f`; muted karaoke upcoming low contrast), v03 NEEDS-FIX (status/helper "crossfade double-render" - status line is plain Text, proxy frame artifact; big orb disappearing on first message; suggestion chips hide while listening), v04/v04b/v06 NEEDS-FIX (skeleton not visible because API loads too fast; tab fade-through cross-dissolve reads as double exposure at 30fps; v04b "Vouch missing" is expected - Vouch only shows on needs-witness proofs; v06 morph "stretch+crossfade" roughness, sparse Plan page), v01 NEEDS-FIX (solo crew showed invite placeholder instead of update deck; sheet sparse with no updates; reverse morph not in that take).
- On `31f652f` re-records: v02 PASS (only minor: brief status/control flips, scroll-clipped previous reply top, sheet closed while still Speaking). v01 NEEDS-FIX only due to content/prompt mismatch: demo aisha has a single skill and already logged today -> generic `See today's card` CTA, single card (no peek/dots/scheduled-day contrast because plan is all 7 days). Multi-skill deck/swipe/dots/dynamic CTA verified in batch-18 QA and `batch18-today-card.png`.

### Android APK from `31f652f`
GitHub release `mobile-v0.1.0-preview` updated: `elo-mobile-a0d0ba4.apk` removed; `elo-mobile-31f652f.apk` (30,153,348 bytes, sha256 `361856cc3f3dce327f19f10aceee2d65f191c56e1013822fd9f7f7b57d6f7ffd`), title "Elo Mobile - Android preview APK (31f652f)"; URL unchanged https://github.com/sujalmh/elo/releases/tag/mobile-v0.1.0-preview.

### Remaining notes / not fixed
- Single-skill Today deck renders no peek card and no dots (by design; page indicator only when >1).
- Edit-plan time stepper maxes at 9:30 pm, so the >2h-out CTA branch ("Log practice - 9:30 pm") is only reachable before ~19:30 IST.
- Two-minute action copy `Try {focus} for 2 minutes.` reads awkwardly for imperative focus ideas ("Try Sound out one word..."); server-generated format, left as-is.
- Tab fade-through cross-fades old/new tabs (designed); on 30fps proxies it reads as ghosting.
- Plan page has empty space below the schedule card.
- Remaining user items before Discord submission (Tue 29 Dec ~16:30 IST): 90-second demo video, README link TODO, incognito production check.

## L. Batch 20-22 + practice photo URLs + mobile 11-language localization (28 Dec 2026)

### Shipped (`f17a9e0`, `e3d9e68`, `87c950d`/`9ba906e`, `9a2af8f`/`ab0c017`, `5272486`/`3033e69`/`7fdbd92`, `9c16c55`)
- **Batch 20 (`f17a9e0`)**: new `components/deck/PlayingCardDeck.tsx` stacked playing-card deck with swipe-left-to-reveal, painted page beads and reduced-motion instant swap. Today skill cards and Crew update cards use playing-card framing with an art window for the latest signed practice photo; Crew person sheet also shows card photos. Receipt Share Proof Card captures the painted card as PNG and adds **Share image** (native share sheet) + **Download image** (saved via `expo-media-library`), alongside copy link/text. `app.json` adds `expo-media-library` plugin and Android media permissions (`READ_MEDIA_AUDIO`/`VIDEO`/`VISUAL_USER_SELECTED` surfaced by the library manifest).
- **Practice photo URLs (`e3d9e68`, `3033e69`)**: backend derives signed practice-photo URLs for Crew feed items, person updates and skill summaries; Today/skill photo display is gated to today's completed check-in/proof (`lib/services/profiles.ts`, `tests/services/skillPhoto.test.ts`, `tests/services/crewOverview.test.ts`).
- **Batch 21 (`9a2af8f` + `ab0c017`)**: crafted Today skill card, painted `WeekStatusStrip` Mon-Sun week status (done/missed/today/rest/upcoming states; unit tests in `tests/ui/weekStatus.test.ts`), photo-only art window (no painted placeholder art), removed Today Crew stories strip, resilient Share image capture/share failure flow.
- **Batch 22 (`5272486` + `3033e69` + `7fdbd92`)**: Today active status/CTA/tiles follow the front card; back deck layers clipped to front height with a painted card back so hidden content never peeks; skill photo shown only for today's check-in/proof.
- **Mobile 11-language localization (`87c950d`, merged `9ba906e`; week-status labels `9c16c55`)**: static JSON dictionaries for Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu (1,187 keys each; no paid/runtime translate calls). `I18nProvider` + `AppText` wrapper localize all mobile screens/components, alerts, placeholders and accessibility labels; single **App language** setting in Onboarding and You > Profile (`profile.ollieLang`); dynamic Ollie chat replies still follow the latest message language via the shared backend. Guard test `tests/i18n/mobileDictionaries.test.ts` checks key parity, placeholders, non-empty values and leaked-token absence.
- **Static gates**: mobile `npm run typecheck`, `npx eslint src` passed on final source; Gradle release JS bundle completed; root `bun run test tests/i18n` passed (10 tests). No emulator QA for this build.
- **Android APK from `7fdbd92`**: built arm64-v8a with Gradle (`assembleRelease -PreactNativeArchitectures=arm64-v8a`), debug-signed with the same keystore as previous previews. GitHub release `mobile-v0.1.0-preview` updated (`elo-mobile-9ba906e.apk` / `elo-mobile-31f652f.apk` removed; new `elo-mobile-7fdbd92.apk`, final re-upload 31,115,980 bytes, sha256 `8bacb7b2b0de2cf4514aecedd8e06c03539ae48b99e0eec93884852791996e00`, title "Elo Mobile - Android preview APK (7fdbd92)"); URL unchanged https://github.com/sujalmh/elo/releases/tag/mobile-v0.1.0-preview.
- **Compared with `31f652f`**: +820,168 bytes total; JS bundle 2,929,016 -> 3,792,776 bytes (+863,760, includes 10 dictionaries); native libs 19,965,264 -> 19,983,464 (+18,200); dex 7,790,040 -> 7,988,696 (+198,656). Same package `app.elo.mobile`, versionCode 1 / versionName 1.0.0, minSdk 24 / target 36 / compile 37, arm64-v8a only, same debug signing certificate (in-place `adb install -r` works). Added Android media permissions from `expo-media-library`.
### Final QA on `7fdbd92` (Mac simulator, local API :3117 + Metro :8081; Round18 Round17 throwaway accounts deleted, app left at sign-in)
- **Today fix + painted card backs - PASS**: on `3033e69` the deck-active follow-front fix worked (Guitar front clean, Stretching front had no photo/icon panel) but the peek strip below a short front card still showed clipped STREAK/ELO tiles from the taller hidden card; `7fdbd92` covers non-front layers with a painted card back (cream/paper + ink border + butter star medallion) that fades away with drag progress, so peek strips are clean card-back edges (short-over-tall case verified both directions) and the drag reveal still shows the next card's face mid-drag. Active state follows the front card: non-selected front shows only "Log practice" + no active-only testIDs; wrapping back restores active tiles/CTA/link. Beads jump, short drag settles, left swipe advances/cycles, band -> Overview morph -> Back all work.
- **Photo rule - PASS**: fresh Round18 account (Guitar + Reading): before logging -> Today has NO photo window, week strip Mon butter star + halo ("today"), Tue-Fri upcoming, Sat/Sun rest, time-aware CTA "7:30 pm slot passed - Log now". Logged Guitar 20 min with a real photo (IMG_0009 storm clouds) + typed proof -> Today shows the real photo cover-cropped in an ink frame ONLY for that completed skill; Mon becomes leaf-green check with halo; Reading front (not done, no photo) shows no photo window and a clean card. Backend `SkillSummary.photoUrl` now today-only (tests updated); `FeedItem.photoUrl` unchanged.
- **Today Crew block - PASS**: solo = Crew + Open Crew + invite card only; demo aisha = Crew + Open Crew + stacked update post cards deck (layers, beads, Flag/Cheer/Vouch, tap card -> person sheet), NO stories circles (`today-crew-stories` absent). Crew tab keeps stories row + stacked deck swipe reveal/wrap + Cheer + Crewmates/Group activities/Season league.
- **Daily card Share image - PASS**: Receipt "Share Proof Card" sheet shows compact card + photo/placeholder + quote choices + watermark footer below ("elo." wordmark + `elo-lyart-ten.vercel.app`). Quote change updates preview. "Share image" captures PNG and opens the native iOS share sheet (captured PNG includes card + photo + quote + watermark; outside-tap dismisses cleanly, sheet responsive, no stuck "Sharing..." - the earlier freeze was fixed by clearing the loading state before firing `Sharing.shareAsync`). "Download image" requests Photos access -> "Saved to Photos." -> asset verified in simulator DCIM (IMG_0011.PNG 1.6 MB on ab0c017; IMG_0012.PNG 1.9 MB on 7fdbd92). Local API share URLs print `localhost:3000/share/...` (env only; prod uses the public URL).
- **i18n sanity - PASS**: English default intact on Today/Crew/chat/receipt; You tab App language selector present; no blank strings/RedBox. Observed: a mic take with ambient simulator audio can be transcribed as Kannada and Ollie replies in that language (data-driven by spoken language, UI stays English).
- **Final videos on `7fdbd92`** (720p proxies in `C:\Users\sujal\AppData\Local\Temp\elo-videos2\`): video-01-today 35.6s (Guitar photo card + week strip + drag/swipe reveal + bead jump + Overview morph/Back + solo Crew invite), video-02-ollie-chat 23.4s (keyboard 2-line composer no clipped chips, Thinking/Speaking, karaoke, green Applied / Updated Guitar's plan), video-03-ollie-mic 20.5s (Listening + "Didn't catch that"), video-04-crew 17.0s (solo Crew stacked own photo update card, scroll, Rename sheet), video-04b-crew-demo 48.2s (aisha: Crew stories + stacked deck swipe reveal + Cheer + Today Crew block swipe + sign out), video-05-focus 26.9s (editable focus, ideas fill, Save, ladder fill), video-06-transitions 52.5s, video-07-share-card 42.8s (receipt -> Share Proof Card -> quote change -> Share image -> native sheet -> Download image -> Saved to Photos.).
- **Defects on `7fdbd92`**: none BLOCKER/MAJOR. Minor/notes: 200ms stage height apron visible for a frame when promoting a shorter card (height animation), and on solo Crew the card photo shows a blank box briefly while loading. Skeleton frames were not captured once data was cached (skeletons unchanged from batch 18 verification). Round18's own proof stayed needs_witness (no vouch account created); share flow verified on demo aisha's scored proof. Bead hitSlops overlap slightly (bead 1 AX ref can resolve to bead 2; tapping the bead dot centre works).
- **APK release**: `elo-mobile-7fdbd92.apk` (31,115,980 bytes, sha256 `8bacb7b2b0de2cf4514aecedd8e06c03539ae48b99e0eec93884852791996e00`) uploaded to `mobile-v0.1.0-preview` with the final release notes (today-only photo, week status, painted card backs, share watermark).