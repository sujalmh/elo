# Batch 24 — deck swipe/wrap rework, UI cleanup, app-wide spacing, Google sign-in handoff

Final captures from the batch 24 builds (`f74beca` → `da3a671` → `695c752`). Only changed screens/clips were
recorded. Source recordings are 1206×2622 @30fps iOS simulator captures; files here are 402×874 720p proxies.

## Clips (`clips/`)

| File | Length | Build | Content |
|---|---|---|---|
| `b24-final-today-2cards-720.mp4` | 15.2s | `da3a671` (2-card path unchanged in `695c752`) | Today 2-skill deck: rest (front + exactly one painted card-back layer, no dots) → short drag settles back → full left swipe (opaque outgoing card, next card resolves, stack leans left, just-swiped card-back with butter star medallion arcs in from the right behind the deck, tucks to back, front recenters) → second swipe cycles. |
| `b24-final-today-3cards-720.mp4` | 15.6s | `695c752` | Today 3-skill deck: rest (front + 2 back layers, no dots) → 3 swipes cycling back to the first; whole remaining stack leans left during each wrap; medallion fully visible in the exposed right window for 4 frames on every swipe; promote frames static (0 px changed); no ghost/translucency. |
| `b24-final-today-4cards-720.mp4` | 18.2s | `695c752` | Today 4-skill deck: 4 left swipes cycle all 4 and return to identical rest; promote gaps 0 px changed; medallion fully visible on every swipe; no dots/fake layers. |
| `b24-final-crew-demo-deck-720.mp4` | 13.8s | `695c752` | Demo Hostel Crew (read-only): Crew tab 3-update deck (no dots, no flower on "Crew updates") 2 swipes with visible card-back/medallion wrap-in + Today Crew block swipe (wrap visible). |
| `b24-final-transitions-720.mp4` | 30.7s | `f74beca` (screens unchanged in `da3a671`/`695c752`) | Today → Overview (circular back button, hero morph) → Focus & ladder → Back → Plan (Schedule + THIS WEEK strip + Two minutes card) → Back → Today → Crew block → Crew → Skills → You (no owl footer, no "Calls off" pill) → Today → Ollie chat sheet open/close. |
| `b24-final-screens-tour-720.mp4` | 29.3s | `f74beca` | Slow tour: Today, Crew solo (Season league row), Skills shelf, You, Skill Overview (circular back), Focus & ladder, Practice log, Plan. |
| `b24-final-wrap-CLOSEUP-SLOW10x.mp4` | 9.0s | `da3a671` | 10× slow-motion close-up of the 2-card wrap-in (motion review copy): cream card-back + ink border + butter star medallion enters from the right, peeks in the exposed strip, tucks behind as the front recenters. |
| `b24-final-3cards-wrap-CLOSEUP-SLOW10x.mp4` | 9.0s | `695c752` | 10× slow-motion close-up of the 3-card wrap-in: the remaining stack (front + layer1) leans left, the cream card-back with star medallion is fully visible in the exposed right strip, then slides left/tucks behind as the stack recenters. |

## Screenshots (`screenshots/`)

- `batch24f-deck-2cards.png`, `batch24f2-deck-3cards.png`, `batch24f2-deck-4cards.png` — deck rest states (no dots; 2/3/4-card layer counts).
- `batch24f-today.png` — Today after cleanup (kite moved below top row).
- `b24f-you.png`, `b24f-you-bottom.png` — You tab: no "Calls off" pill when toggles are off; floating owl footer removed.
- `b24f-plan.png` — Plan with Schedule card + THIS WEEK strip + "Two minutes" card + circular back button.
- `b24f-overview-top.png` — Skill Overview circular back button (replaces "‹ Back").
- `b24f-crew-top.png`, `b24f-crew-season.png`, `b24f2-crew-demo-top.png` — Crew solo (no flower on "Crew updates", Season league row), demo Hostel Crew.
- `b24-google-prod-redirect.png`, `b24-google-prod-idle-tap.png` — production `/auth/mobile`: auto=1 redirect → accounts.google.com; no-auto page idle → tap → accounts.google.com.
- `b24-authcb-warm-1-finishing.png`, `b24-authcb-warm-2-error.png` — mobile invalid `auth-callback` deep link: "Finishing sign-in…" → error card with "Back to sign in".

## Frame proof sheets (`proof/`)

- `two2-s1-right.png` — 30fps right-strip frames of the 2-card wrap (cream back + star medallion; 4 full-medallion frames).
- `three2-s1-medal.png` — 30fps right-window frames of the 3-card wrap on `695c752` (stack lean + full medallion f123–f126).
- `four2-s1-medal.png` — 30fps right-window frames of the 4-card wrap on `695c752` (full medallion f123–f126).
- `crew2-s1-medal.png` — 30fps right-window frames of the demo Crew deck wrap on `695c752`.

## Verification summary

- **QA (Mac iOS simulator, local API + Metro on `695c752`)**: bundle `f2ca14c5…`; 3-card, 4-card and Crew demo clips re-recorded and PASS (medallion fully visible 4 frames per swipe; promote gaps 0 px changed; cycles return to identical rest; no ghost); Round22 QA deleted → 401 local+prod; demo aisha signed out (login still 200); app left at sign-in.
- **Muse Ember 1.1**: transitions PASS, screens tour PASS, 10× slow-motion wrap close-ups PASS (2-card and 3-card). Real-time deck clips returned NEEDS-FIX only on the ~0.2 s wrap beat because Muse samples at ~1 fps; the frame-by-frame QA/30fps sheets above show the card-back + star medallion fully visible for 4 frames on every swipe with continuous motion.
