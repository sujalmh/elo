# Elo mobile - final QA media

Recent final captures for the Elo mobile preview. Older batches and scratch screenshots were removed locally; only the final set is kept here.

## Videos (`videos/`, 720p proxies)

Recorded from the iOS simulator on `7fdbd92` (the `54dcb58` layout only re-centres the deck and moves Today photos into the skill detail pages; video 03 and 07 are unchanged between the two builds).

| File | Length | Content |
|---|---|---|
| `video-01-today-720.mp4` | 35.6s | Today stacked playing-card deck (layers, painted card backs, drag settle, swipe reveal, bead jump), Overview morph + Back, Today Crew block |
| `video-02-ollie-chat-720.mp4` | 23.4s | Talk to Ollie: header status, keyboard open 2-line composer, Thinking/Speaking, karaoke, green Applied chip |
| `video-03-ollie-mic-720.mp4` | 20.5s | Talk to Ollie mic flow: Listening waveform, fallback hint |
| `video-04-crew-720.mp4` | 17.0s | Solo Crew: stacked updates deck with own photo update card, scroll, Rename Crew sheet |
| `video-04b-crew-demo-720.mp4` | 48.2s | Demo Hostel Crew (read-only): stories + stacked update deck swipe/wrap + Cheer, Today Crew block, sign out |
| `video-05-focus-720.mp4` | 26.9s | Overview -> Focus & ladder: Ask Ollie ideas fill draft, Save focus -> Focus saved, ladder line fill |
| `video-06-transitions-720.mp4` | 52.5s | Today -> Overview -> Focus & ladder -> Plan -> Today -> Crew -> Skills/Add a skill -> You -> Today |
| `video-07-share-card-720.mp4` | 42.8s | Daily Proof Card -> Share Proof Card sheet with watermark footer -> Share image -> Download image -> Saved to Photos. |

## Screenshots (`screenshots/`)

Final QA pass on `7fdbd92` (screenshots from the `54dcb58` verification remain on the Mac):

- `batch22-fresh-before*.png` - fresh account Today before logging: no photo window, week strip (Mon today star + halo, upcoming, rest), time-aware CTA.
- `batch22-fresh-after-photo*.png` - after logging Guitar with a real photo + typed proof: Today card in the `7fdbd92` build (photo window, Mon leaf-green check).
- `batch22-fresh-reading-no-photo*.png` - non-selected Reading front: no photo window, clean card-back peek.
- `batch22-today-*.png` - demo Hostel Crew Today Crew block (stacked update post cards, no stories circles), Crew front states.
- `batch22-share-*.png` - Share Proof Card sheet preview + watermark, native share sheet, Saved to Photos notice.
- `batch22-you-i18n.png` - You tab with App language selector.
- `batch22-final-signin.png` - cleanup state (app left at sign-in).

## Batch 24 changed-screen captures

See [`batch24/README.md`](batch24/README.md): final deck swipe/wrap clips (2/3/4-card Today + Crew demo), 10× slow-motion wrap close-ups, transitions and screens-tour clips, screenshots and 30fps frame-proof strips from the `695c752` build (batch 24: deck wrap rework, sparkle/emoji + clutter cleanup, consistent spacing, Plan fill, circular back button, Google handoff).

## Batch 25 — AI usage audit implementation

See [`batch25/README.md`](batch25/README.md): focused screenshots + QA evidence for typed-proof immediate resolution, local focus ideas, DeepSeek-only chat, deterministic reading overview and recorder/receipt voice allowlisting on the `5b773ac` build, plus the live backend/migration verification summary.

## Batch 26 - Android feedback fixes, web upgrade, full demo Crew

See [`batch26/README.md`](batch26/README.md): QA Round24 evidence for per-skill onboarding plans + animations, Log practice voice note (listening/Save disabled/transcript append), truthful chat practice logging (positive + negatives), Crew cross-account practice cards, Focus removal + chat focus, red Sign out, and Hindi screens/contact sheets, plus post-QA fixes shipped in `66b3683` (`elo-mobile-66b3683.apk`).
