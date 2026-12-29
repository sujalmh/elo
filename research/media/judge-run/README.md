# Judge test run (web, 29 Dec 2026)

A recorded run through the site the way a hackathon judge would use it, recorded on the production web app at 1440x900 (30 fps, H.264, 1:30). The recording was captured in an isolated headless Chrome profile with no real account data beyond the seeded demo account.

- `judge-flow.mp4` - full recorded judge run (90.1 s, 1440x900, 30 fps, H.264, silent screen capture; no pointer cursor overlay)
- `judge-flow-contact-sheet.jpg` - 30 frames at 3.1 s intervals covering the run

## What the run does

1. Landing page: hero with the interactive Today skill deck (Guitar facing) held for ~1.8 s, then a full smooth scroll tour: daily loop, Proof Card showcase, the phone demo section (autoplaying 16 s mobile loop), Season League, Sarvam stack and languages, Android, final CTA; then back to the top.
2. Sign in with the demo account (`riya.demo@elo.app` / `EloDemo!2026`) through the AuthDialog.
3. Today dashboard: skill card and week strip, scroll to Crew updates, back to the top, then **See today's card**.
4. Receipt: Proof Card with the painted placeholder underlay while the practice photo loads, then the real photo, score, daily Elo strip (rating, today's change and Mon to Sun signed deltas), elo wordmark, GitHub repo QR footer and feedback. **Share Proof Card** opens the two-column share sheet (Elo strip + QR footer in the preview); **Download image** completes and shows the inline notice without moving the sheet.
5. Crew: green skeleton while the route streams, then stories, Aisha's story dialog, next-update arrows, proof feed and rail (no flower rosette or decorative dot trail on desktop).
6. Skills: beige skeleton on navigation, then the shelf, selected Guitar tracker, weekly chart with 3-letter day labels and Today marker, Season stats, notebook and practice log. No second "Opening your shelf" interstitial and no contradicting minutes stat.
7. You/Settings: skeleton on navigation, then Account, practice plan, reminder, Crew and data sections (no stray gutter doodles on desktop).
8. Ollie chat from the sidebar: typed question, thinking state, reply with the word highlight while speaking.
9. Public Proof Card page (`/share/YGemxMNcR18I7McZ`): indigo skeleton while the route streams, then the single-viewport card with heading, score line, GitHub repo QR footer and "Start your own proof" CTA.

## Run result

The run completed without errors. Nothing in the demo Crew was edited during the run (no Cheer/Vouch/Flag or practice log actions); the only write was the normal saved share card created by opening/downloading from the share sheet for the Day 5 receipt. That temporary card was removed afterwards to restore the seeded state, and `bun scripts/verify-demo-seed.ts` passes (8 users, 1 crew, 56 proofs, 2 share cards, 18 practice photos).

## Review

- First review with **Ember Muse 1.1** returned "Fix first" with blockers on the share sheet layout and the intermediate Proof Card state, plus major findings on blank loaders, duplicate Today CTAs/branding, Crew contrast, Skills chart labels/totals, Ollie's empty sheet and public card fit. Fixes are recorded in `research/known-issues.md` section R.
- Follow-up review of the post-fix recording returned "Fix first, narrowly" with no blockers and three majors left: Settings and public-share blank spinners, the Season minutes vs week minutes contradiction, and the demo photo mismatch (on web as well as Android); plus the share preview URL strip / notice shift, Skills' second interstitial, Crew's remaining decoration and small copy/decoration nits. Those fixes shipped in section S of `research/known-issues.md`.
- This video is recorded from production commit `b8d6999` after daily Elo strips replaced the week status strip on Today and Proof Cards, the interactive Today skill deck replaced the single Proof Card in the landing hero, the GitHub repo QR footer replaced the barcode and the landing phone demo section was added. It supersedes the earlier `4dd2c8a` (2:39), `9bb4175` (1:17), `e091821` (1:17) and `c73b467` (1:28) recordings.
