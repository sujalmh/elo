# Elo — Mistakes & Known Issues Log

Maintained by the boss thread (acting for the user). Note first, fix next.
Snapshot: 2026-12-26 ~01:10 UTC / 06:40 IST. Main at time of writing: `1eb8bb3`.

## A. OPEN — fix now (verified bugs / regressions)

1. **[P0] Real recorder page crashes — React error #310 (hook order).**
   - Where: `components/recorder/RecorderScreen.tsx` — `useEffect` for scrollIntoView added after the
     conditional early return (`if (bootStatus === 'loading' || bootStatus === 'error' || !event) return (...)`).
   - Introduced in `22a3386` (Safari MP4/AAC commit).
   - Repro: authenticated `/app/today/record?checkinId=<id>&mode=full` on prod `1eb8bb3`.
     Playwright WebKit: `Minified React error #310`; iOS simulator Safari: "This page couldn't load".
   - Why missed: preview mode passes `eventProp` (no early return) and `verify` never executes React.
   - Fix: move the hook above all early returns; audit all files from `22a3386` for hooks after returns
     (OllieAnswerScreen's new effects are already before its early returns — OK).
   - Test: real authenticated record page in Chromium + WebKit (no pageerror, recorder renders), then deploy.

2. **[P1] iOS Safari take playback showed native "Error" (webm/opus).**
   - `pickRecorderMime` picked `audio/webm;codecs=opus` on WebKit; Safari `<audio>` could not play the take.
   - Fix written in `22a3386` (prefer `audio/mp4`/AAC on Apple WebKit), but NOT verified on simulator yet
     because of #1. Verify: record 28s in iOS simulator → audio controls playable, duration shown, Send to Ollie works.

3. **[P1] iOS Safari bottom toolbar covers bottom actions.**
   - Tapping AX coordinates for Send to Ollie / Type instead hit Safari's floating bar (opened favourites).
   - `22a3386` adds scrollIntoView + bottom padding; verify in simulator on Recorder, Ollie asks, Receipt,
     LogPracticeSheet, onboarding chat, dialogs.

4. **[P1] Photo picker flow — fix verified, edge path unverified.**
   - `capture="environment"` forced camera on iOS Safari; removed in `81fe6b1`.
   - Verified on simulator: Photo Library → picker → preview works.
   - Still check: cancelling the picker must not close the Log sheet / lose note+minutes state
     (earlier camera cancel appeared to dismiss the sheet).

5. **[P1] Pending UI audit legs (reported by UI manager, not yet confirmed clean):**
   - voice-answer path on Ollie asks screen (MediaRecorder → answer) — only typed was E2E'd on simulator;
   - Skill page chat clean rerun after timeout overlap.

6. **[P2] Google sign-in E2E not verified.** Route `POST /api/auth/google` + Firebase bridge + UI button are
   live on `1eb8bb3`; still needs a real Google account sign-in test (authorized domains, redirect fallback,
   session cookies, new-user onboarding, email/password path intact).

## B. Already fixed (record + regression guard)

- Photo picker camera-only bug — fixed `81fe6b1` (removed `capture`).
- Receipt "1 sessions" plural, notebook ellipsis/clamp, Today recent-meta wrap — fixed `ccf69b6`.
- `next.answerPath` pointed to `/api/proofs/:id/answer` (API) instead of UI page — backend fixed `5d7420d`
  (`PAGES.ollie`), UI guard `ff6da7e`; verified in round-4 live E2E.
- 105B skeleton placeholder ladders stored with `source='ai'` (`"..."` / `"can_do"`) — fixed `f8682db`
  (reject placeholders, fallback/template retry, tests, cache clear, stored rows repaired; verified in Supabase).
- Day-0 105B structured-output fail (12/20; Phase A 4/10) → deepseek v4.1 flash 1214 fallback validated
  20/20; adapter merged to main. Keep 105B only for ladder + strict validation.
- Root `/` showed marketing landing to signed-in users → `/` now force-dynamic: signed-in onboarded →
  `/app/today`, signed-in no crew → `/onboarding`; PWA `start_url /app/today` (`b43a2c0`).
- Git identity split (all commits were authored `sujnankumar`): per-worktree config — root/main commits as
  Sujal M H, backend worktree as sujnankumar. Existing history not rewritten (per user).
- Earlier feedback pass (onboarding flexibility, voice Ollie, multi-skill shelf, photos, Proofday purge)
  shipped in `7479b6d`; Vouch review, Crew Ladder/feed, public `/share/[cardId]` in `6cb7781`.
- Confirm-email: `mailer_autoconfirm=false` on Supabase project, but app `/api/auth/signup` creates users
  already-confirmed via admin API, so in-app signup works (my earlier claim it blocked signup was wrong).
  Toggle is optional; not a blocker.

## C. Open risks / not bugs (track)

- Physical device QA not done (simulator only so far); real phone mic/MIME still a Day-2 hard gate.
- Crew admin tools beyond invite/leave not built (out of P0).
- Ollie asks context line shows event label only (ProofQuestionResponse has no `skillName`) — optional.
- Photo uploads validate MIME/size only (≤4MB jpeg/png/webp); no OCR/moderation — documented.
  Storage bucket `practice-photos` private 5MB.
- QA/demo users created during verification remain in prod DB:
  `asha.elo26@gmail.com`, `ravi.elo26@gmail.com` (crew "Sunday Pickers", code VHQWXD) — reuse or clean up.
- Vercel deploy from `origin main` auto-builds; always wait for Ready before browser/E2E checks.
- iOS 26.2 simulator in this environment cannot capture microphone: WebKit logs `RealtimeMediaSource::captureFailed`
  / `CoreAudioSharedUnit::setMutedState failed` and `MediaRecorderPrivateEncoder::initialize ... audioCodec=-1`,
  so stopping a take yields an empty blob and the recorder silently resets to idle. Simulator recordings must use
  the typed-proof path (or a physical device for voice). Optional UX polish: show "Recording failed — try again"
  instead of silent reset when blob is empty.

## D. Process mistakes / lessons

- Boss claimed Confirm-email toggle blocked tester signup; verify the actual signup path before escalating
  (the app route bypasses it via admin confirm).
- `agent-device record stop` without `--out` saved the MP4 + gesture telemetry into the repo root
  (dirty tree). Always pass `--out <temp path>`, keep clips short, lower `--fps` (30fps overlay export
  exceeded its 70s budget on a 10-min clip), and keep recordings outside the repo.
- UI/backend lanes: `answerPath` semantics bounced once (API route vs UI page). Canonical: UI page
  `PAGES.ollie(proofId)`. Keep contract tests in both lanes aligned before changing shared fields.
- Preview-mode Chrome QA is not enough for route regressions: after touching page-level components, smoke the
  REAL authenticated page in Chromium + WebKit (`/app/today/record?checkinId=…`, Ollie asks, receipt).
- Simulator automation notes: `agent-device fill @ref` can fail on web inputs — tap the field then `type`;
  iOS "Save Password?" sheet → tap "Not Now"; Safari floating bottom bar can intercept taps near the bottom
  (scroll the action clear or fix padding).
- Headcount: keep total active subagents (UI + backend) <= 3; verify via thread list before spawning.
- Don't start extra scope while a pass is unverified; user reviews evidence-first.

## E. New feature directions requested by user (2026-12-26, planning stage — see backend-boss plan)

1. Reading books as a core feature: track books read, reading pace, what friends read, recommendations.
2. Group sessions where everyone does things together; Sarvam calls all members 30 minutes prior to confirm attendance.
3. More comparison features: screen time, savings, development metrics.
4. Native mobile app instead of web (push notifications, calls, notifications, stats, workout sync, etc.).
5. Keep the UI structured and not overwhelming with all these additions.

## F. User feedback round 2 (2026-12-26, to fix/add before/alongside expansion plan)

Mistakes to fix:
1. **Per-skill schedule** — currently every skill inherits the same day/time. Each skill needs its own
   preferred time of day and practice days (onboarding, Add skill, Settings/Skill edit, reminders/ICS, Today cue).
2. **Today/home clutter** — duplicates the same skills in two rows. Keep ONE horizontally scrollable skills row
   with per-skill stats (minutes/week, streak, latest score/target) and remove redundant rows/cards; keep Today calm.

Addition:
3. **Elo rating per skill + global leaderboard per skill** — add an Elo-style rating for each skill; whenever a
   user registers a skill name not yet in the global catalogue, auto-create it there; every skill gets its own
   global leaderboard (rating, rank, delta). Needs global skill catalogue, rating table/updates from ranked
   scored proofs, leaderboard API + UI (Skill tab / global ladder).
