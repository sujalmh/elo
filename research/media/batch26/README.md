# Batch 26 QA evidence (Round 24, 29 Dec 2026)

iOS simulator ("Elo Mobile QA", iPhone 17 Pro, iOS 26.2) running Expo Go against local API `:3117` and Metro `:8081` on merged batch-26 main (bundle 9,273,147 B, sha256 `06c1ecd3...`; base `6515b1e`).

Accounts used: fresh Round24 QA accounts (`mobileqa24.r24b@example.com` with Crew "Round24 QA Crew" `DA6BGB`, `mobileqa24.r24c@example.com`), plus the boss pre-QA account `mobileqa24.r24a@example.com`. All three deleted via You -> Delete account (typed DELETE); login returned 401 `invalid_credentials` on local and prod; simulator left at sign-in (`99-final-signin.png`). Orphan QA crews remain because there is no crew-delete API.

## Summary and evidence

- Full QA report: `b26-evidence.txt`.
- Onboarding plan animations: `step1a-plan-enter.gif`, `step1b-plan-update.gif`, `step1c-plan-update.gif`, key frames `step1b-update-frame-1/2.png`, `step1c-update-frame-1.png` (the full 172 s `step1-onboarding.mp4` stays on the Mac at `/tmp/elo-mobile-qa/b26/`).
- Onboarding per-skill plan screens: `19-step1d-today.png`, `20-step1d-skills-shelf.png`, `21-step1d-python-overview.png`, `22-step1d-python-plan.png`, `24-step1d-workout-overview.png`, `25-step1d-workout-plan.png`.
- Log practice voice note: `27-step2-log-practice.png`, `32-step2-listening2.png`, `39-step2-listening-save-disabled.png`, `40-step2-writing-save-disabled.png`, `42-step2-note-save-enabled.png`, `47-step2-practice-log.png`.
- Chat practice logging and negatives: `51-step3a-chat-chip.png`, `52-step3a-today.png`, `55-step3a-workout-practice-log.png`, `56-step3b-negative-reply.png`, `57-step3b-log-it-for-today.png`.
- Crew cross-account practice cards: `60-step3c-b-crew-top.png`, `63-step3c-b-crew-second-card.png`, `62-step3c-b-story.png` (pre-fix badge "Baseline"; fixed in `66b3683`).
- Focus removal + chat focus: `66-step4-focus-chat.png`, `68-step4-focus-overview.png`.
- Red destructive rows: `70-step5-you-bottom.png`.
- Hindi localization: `74-hi-today.png`, `75-hi-crew.png`, `76-hi-skills.png`, `77-hi-skill-overview.png`, `78-hi-plan.png`, `80-hi-log-practice.png`, `82-hi-ollie-chat.png`, and contact sheets `hi-sheet-A/B/C.png`.

## Fixes shipped after QA

Commit `66b3683` (on top of `6515b1e`): Logged badge precedence over unplaced Baseline in mobile + web Crew; two-minute rescue pre-fills 2 minutes (`bootstrap.twoMinPlan.minutes` fixed from 8 to 2); fresh Skill Overview practice-log entry count; localized member counts/Code/day units/practice days/Log minutes/min rescue/member since; `(you)` spacing; Updated pill no-wrap; five new keys in all 10 dictionaries. Final APK `elo-mobile-66b3683.apk` (31,169,580 B, sha256 `331d98bb...`).
