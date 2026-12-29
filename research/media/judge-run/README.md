# Judge test run (web, 29 Dec 2026)

A recorded run through the site the way a hackathon judge would use it, recorded on the production web app at 1440x900 (30 fps, H.264, 2:39). The recording is of the isolated preview browser (incognito, no real account data beyond the seeded demo account).

- `judge-flow.mp4` - full recorded judge run (159 s, 1440x900, 30 fps, H.264, silent screen capture)
- `judge-flow-contact-sheet.jpg` - 36 frames at 4.4 s intervals (entire run)

## What the run does

1. Landing page scroll tour (hero, daily loop, Proof Card showcase, Season League, Sarvam stack and languages, Android, final CTA).
2. Sign in with the demo account (`riya.demo@elo.app` / `EloDemo!2026`) through the AuthDialog.
3. Today dashboard: skill card and week strip, View card, action card (See today's card / Log more practice / Talk with Ollie), Crew updates deck, daily brief, activities, recent practice, cue, 2-minute card.
4. Receipt: Proof Card with painted practice placeholder, score, week strip, elo wordmark and feedback; Share Proof Card modal (two-column); Download image completes and shows the notice.
5. Crew: stories row, story person dialog (Aisha), updates deck next arrows, proof feed and rail.
6. Skills: shelf + selected skill tracker, chart with 3-letter days and Today marker, Season minutes, notebook.
7. You/Settings: Account, practice plan, reminder, call reminders, Crew and data sections.
8. Ollie chat from the sidebar: typed question, thinking state, reply with word highlight while speaking.
9. Public Proof Card page (`/share/YGemxMNcR18I7McZ`): single-viewport card, headline, score line and "Start your own proof" CTA.

## Run result

The run completed without errors. Nothing was edited in the demo Crew during the run (no Cheer/Vouch/Flag or practice log actions); only a normal share-card read/save for the existing Riya card and an Ollie coaching question were issued. The demo state was re-verified afterwards with `bun scripts/verify-demo-seed.ts`.

## Review

First review with **Ember Muse 1.1** returned "Fix first" with blockers on the share sheet layout and partial Proof Card state, major findings on blank loaders, duplicate Today CTAs/branding, Crew contrast, Skills chart labels/totals, Ollie's empty sheet and the public card fit. Fixes are recorded in `research/known-issues.md` section R. This video is the post-fix run recorded from commit `4dd2c8a` on production.
