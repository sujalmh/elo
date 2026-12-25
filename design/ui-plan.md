# Elo — UI Plan v3 ("Painted League")

**Date:** 25 Dec 2026 (IST). **Status:** final design direction after the preview review. Replaces the v2 ON AIR plan and all earlier working-title UI naming. Superseded where noted by the feedback-pass addendum (§0).
**Artifacts:** compact preview [elo-preview.html](elo-preview.html) · full 8-screen board [sketch-board.html](sketch-board.html) · safe image assets [assets/elo](assets/elo) · behaviour reference [product-spec.md](../research/reference/product-spec.md) and [feature-plan.md](../research/feature-plan.md) (mechanics unchanged; UI labels below supersede old working names on design surfaces).
**Name:** **Elo** (wordmark `elo`, capital E in prose). Line: **"Your daily proof, rated."**
**Tagline for the look:** **Painted League** — hand-painted gouache and ink, gamified.

---

## 0. Feedback-pass addendum (v3.1, after Day-1 review — supersedes conflicting details below)

- **Conversational onboarding:** the four rigid steps (skill → level → ladder → plan → language) are replaced by an Ollie chat (text, quick replies, voice). Multiple skills are allowed; sensible defaults cover minutes, days and time; "Start practising" unlocks as soon as at least one skill is named. The Crew gate stays.
- **Events are conversation prompts, not lessons.** UI labels: `teach_it` Practice update, `tricky_bit` Tricky bit, `from_memory` From memory, `remix` Try it another way, `before_after` Then and now. `EVENT_CHAT_PROMPT` gives the one-line nudge. The skill tracker leads.
- **Ollie voice agent everywhere:** reusable chat sheet (mic input via Saaras, Bulbul replies with a mute toggle, typed fallback, suggestions) on Today ("Talk with Ollie"), Skill ("Hear Ollie's take") and onboarding; a real Ollie asks screen (`/app/today/ollie/[proofId]`) with question audio/replay, 10–20s mic answer, typed answer and "I don't know"; "Hear Ollie" on the receipt.
- **Multi-skill shelf + personalised Today:** horizontal shelf strip, selected-skill hero card in its theme colour (glyph, focus, weekly minutes vs target, 7-day bars, stats), "Log what you did" sheet (skill, minutes, what you worked on, optional practice photo), recent practice sessions with photo thumbs. Skill tab = My shelf deck + selected-skill tracker (weekly bars, stats, ladder, practice log with notes/photos, Notebook, Ollie's take).
- **Practice photo + extra practice:** photo is optional (jpeg/png/webp ≤ 4 MB, multipart `photo`, non-fatal if upload fails). If today's ranked proof is already in, the log counts as extra practice and completes in the sheet ("Practice logged") instead of opening the recorder. Rest-day bonus is unchanged.
- **Receipt:** shows the check-in practice photo inside the Practice Arch, "What you worked on" from the check-in note, the skill name, and a "Hear Ollie" button.

---

## 1. Locked decisions (no further open items)

| Area | Decision |
|---|---|
| Name | **Elo**. Lowercase wordmark `elo` with a marigold sun dot; capital E in body copy. App name is always Elo. |
| Art direction | **Painted League**: consistent storybook gouache + ink illustration with modern Indian folk motifs: marigolds, kites, stars, flags, dotted trails, ribbons, wax seals, scalloped borders, paper grain. |
| Character | **Ollie is an owl**, drawn as original inline SVG (not AI-generated). Big headphones, indigo head and wings, marigold belly and ear cups, cream eyes, vermilion beak, tiny mic boom. Three variants: hero (masthead/Today), listener close-up (Ollie asks), stamp face (cards). |
| Gamified UI | **Season Trail** on Today, collectible **Proof Card** (wax seal `CHECKED`, gem Proof 5 tokens, art arch, serial and barcode), **Crew Ladder** along a painted trail with trophy, ranks, score shields and a `MOST IMPROVED` ribbon, **skill medallions**, streak flame. No XP, loot boxes, coins or pay-to-win. Formulas and fairness are unchanged. |
| Identity layer | Display name/username and an **optional daily practice photo**. Until a real photo is added, Elo shows a **painted placeholder** (`practice-placeholder.jpg` still life) and **initial medallions** (R, A, T, R). User photos appear on Today (avatar), Marked Card art, Crew Ladder token and the public Proof Card only when the user opts in. |
| No AI faces | **No AI-generated faces anywhere** in Elo: no AI kid, no AI avatar, no AI face in sample data. Seed data uses placeholders and initials. Landscape and still-life paintings are non-face art only. |
| Wording | Warm, welcoming, plain. Event labels are Practice update, Tricky bit, From memory, Try it another way and Then and now (§0). `CHECKED` replaces `MARKED`; "Needs a Crewmate" replaces user-facing "Needs Witness"; the 2-min Rescue link reads "Short on time? Try the 2-minute version". Product terms kept: Today's Proof, Proof Score, Proof 5, Proof Card, Crew, Season League, Ollie, My shelf. |
| Visual quality | One dominant graphic per screen, no pills, no separator dots or pipes, no all-caps eyebrows, no zero-padded numbering, no walls of text, one filled primary button per view. |
| Motion | Keep the PopDay/Muse Ember physics, repainted: anchored hero, sheet lift, object arcs, count-ups, stamp thump, gem pops, card lift and fan, ladder token hop. The full board includes a playable motion loop. |
| Scope of this pass | Update preview, full board, this plan, README links and design assets. App implementation follows later. |

---

## 2. Why this direction

v1 ("Marked Paper") was a specification wearing phone frames: text walls, pills, separator dots, no real art. v2 ("ON AIR") replaced it with 3D emoji objects and a radio studio, but user review asked for a **consistent painting/drawing art style with gamified UI**, and flagged that AI-generated faces would score the project down.

v3 combines what worked — the motion philosophy and the anti-slop discipline — with a real illustrated world:

- **Painting is the product's skin.** Every screen leads with a painted illustration, a collectible card, a painted landscape or a custom folk motif. Fraunces carries the storybook/game voice; Instrument Sans keeps the controls quiet.
- **Gamification makes consistency visible.** Elo already means a rating. The Season Trail, wax-seal Proof Card, Crew Ladder and medallions make progress feel like a game without changing the fairness engine (quality, consistency, bounded growth; no XP).
- **Your name and your practice belong on the card.** The user's name and optional practice photo sit inside the collectible: Riya's practice placeholder, Riya's banner, Riya on the ladder. Placeholder graphics keep the sample clean and honest.
- **Ollie is an owl.** An owl is curious, watchful and bookish — a learner who listens, asks one good question and never shames. It also removes every AI-generated human face from the brand.

---

## 3. Visual system

### 3.1 Palette

| Token | Hex | Use |
|---|---|---|
| `--indigo` | `#1E2A78` | Primary field (Today, Marked Card, Proof Card landing), headings on cream |
| `--indigo-deep` | `#141D56` | Vouch field, depth, dark panels |
| `--cream` | `#FBF1DE` | Paper cards, type on indigo/leaf, dock |
| `--paper` | `#F3E4CB` | Board canvas, soft panels |
| `--marigold` | `#F6A723` | Primary buttons, ribbons, sun, active trail token |
| `--marigold-light` | `#FFC64B` | Highlights, wax-seal stars, score details |
| `--vermilion` | `#E4472B` | Wax seals, mic token, flags, accents (large graphics) |
| `--vermilion-deep` | `#C7361C` | Small text or cream-text fills that need AA |
| `--leaf` | `#1E7A52` | Verified/green gem tokens, done states |
| `--leaf-deep` | `#155C3D` | Crew Ladder field, dark leaf depth |
| `--ink` | `#1B1A2F` | Outlines, type on light fields, icons |

Contrast pairs that pass: cream on indigo (11.3), indigo on cream (11.3), ink on marigold (8.5), ink on cream (15.2), cream on leaf (4.7), cream on leaf-deep (7.1), cream on indigo-deep (14.0). Cream on vermilion only for 24px+ display; use `--vermilion-deep` for smaller cream text.

### 3.2 Type and shape

- **Display: Fraunces (700–900, optional soft/wonk axes, italic for quotes).** Wordmark, screen titles, event names, giant scores, card names, banners, buttons. It gives the painted storybook/collectible-card voice.
- **UI: Instrument Sans (500–700).** Labels, body, tile labels, tab labels, small print. No mono, no third family, no Caveat.
- **Hand-drawn rules:** 2–2.5px ink outlines; slightly irregular border radii; hard offset ink shadows (`3px 4px 0 ink`) instead of soft SaaS shadows; notched ribbons via clip-path; scalloped wax seals; dotted trails; 4-point painted stars; marigold rosettes; patang kites; leaf sprigs; paper grain overlay (inline SVG feTurbulence at low opacity). No gradients/glows/glass.
- **No pills.** Buttons are large rounded rectangles with ink border and offset shadow; circular tokens are controls, avatars or gems; ribbons/seals/flags are diegetic. Plain text tabs use an underline. Labels are not chips.

### 3.3 Illustration and asset rules

- **Ollie the Owl is inline SVG, drawn once as a reusable symbol set** (hero, listener, stamp). Anatomical anchors: round body, two ear tufts, huge cream eye discs, ink pupils with marigold highlights, small vermilion beak, indigo head back and wings, scalloped marigold belly rows, cream face mask, oversized indigo headphones with marigold cups and a small mic boom, a tiny star on the chest. Keep proportions and colours identical between variants.
- **Safe raster assets only (no faces):**
  - `design/assets/elo/practice-placeholder.jpg` — painted still life: acoustic guitar, open notebook, chai, starry window, marigold lights. This is the default practice-photo placeholder for every user and appears on Riya's Marked Card.
  - `design/assets/elo/crew-trail.jpg` — painted forest path with a marigold trail; Crew Ladder hero.
  - Both are non-face paintings generated with Pollinations, cropped free of watermarks, stored locally. Credit in footer/README.
- **Removed:** all AI-face images (`ollie-hero`, `ollie-asks`, `riya-activity`, `recorder-night`) and the old ON AIR Fluent 3D PNG set. Do not reintroduce AI faces, stock faces or real-person avatars in seed/demo assets.
- **Placeholders for people:**
  - Profile avatar = painted initial medallion in a member colour ring (Riya `R` marigold, Aisha `A` leaf, Rohan `R` indigo, Tanvi `T` vermilion) with a tiny motif (guitar, laptop, books, speech bubble).
  - Practice photo = `practice-placeholder.jpg` until a real photo is uploaded. If a user adds a real practice photo, it replaces the placeholder inside the same arch frame (object-fit cover); photo is optional and never required for the proof.
  - Public Proof Card: photo is shown only if the user opts in; otherwise the placeholder or no photo. Audio and transcript are never public.
- **Skill icons and microphone** are custom painted SVG (guitar, laptop, books, pan, dumbbell, speech bubbles; vintage mic for Recorder), not AI faces.

---

## 4. Wording map (UI)

| Old working label | Elo UI label |
|---|---|
| Show the Struggle | **Tricky Bit** |
| Cold Recall | **From Memory** |
| Show today's proof / Start today's Proof | **Let's do today's practice** (Today CTA) |
| Goal line "Name one thing you can't do yet and one fix you tried." | **"Tell Ollie one thing that still feels tricky, and one small fix you'll try."** |
| Not in the mood? 2-min Rescue | **Short on time? Try the 2-minute version** |
| MARKED (seal) | **CHECKED** |
| Needs Witness | **Needs a Crewmate** (seal `NEEDS A CREWMATE`; mechanics unchanged) |
| Vouch for Tanvi | **Vouch for Tanvi** (keep) |
| Flag this proof | **Something's off?** (opens flag reasons) |
| Play today's Proof (public landing CTA) | **Start your own practice** |
| How it works on landing | **How Elo works** |

Unchanged product terms: Today's Proof, Proof Score, Proof 5, Proof Card, Crew, Season League, Ollie, Issue, Day.

Tone rules: invitational, never "show me", "prove yourself", "struggle", "cold", "witness" or "marked". Buttons name the action. No middle dots or pipes; no all-caps eyebrows; no zero-padded numbering; no helper paragraphs.

---

## 5. Screens (8)

### 5.1 Today — the daily invitation (default tab, indigo)
- Top: `elo.` wordmark in cream; right: Riya's placeholder avatar medallion (initial `R`, marigold ring) with small flame `2` (streak).
- Hero: Ollie the Owl hero SVG inside a painted arch with marigold ring, kites, stars, marigold rosettes.
- Ribbon over arch bottom-left: **"Riya's Day 2"**; small cream tag **"Issue 02"**.
- Title: huge cream Fraunces 900 **"Tricky Bit."**
- Line: **"Tell Ollie one thing that still feels tricky, and one small fix you'll try."**
- Season Trail: dotted cream path with five tokens: Day 1 leaf check, Day 2 marigold flame token (active), Days 3–5 dashed cream circles; small "Day 2 of 5".
- Primary button (marigold, ink outline, hard shadow, mic icon): **"Let's do today's practice"**.
- Link: **"Short on time? Try the 2-minute version"**.
- Cream dock: Today active, Crew, Skill, Settings, raised vermilion mic token.
- States: due banner as a marigold ribbon; rest day swaps CTA to "Enjoy your rest day" + ghost "Bonus practice"; starting proof uses "Record the starting proof"; done turns CTA into "See today's card".

### 5.2 Ollie asks — one curious question (butter/marigold field)
- Back circle, title **"Ollie asks"** with a small star.
- Ollie listener owl SVG in an arch, tilted slightly; parchment speech scroll overlapping with **"What did you try next?"** and a playback strip (play disc, waveform, 0:07).
- Big indigo mic token with 20-second marigold arc; **"Tap to answer"**; underlined **"Type answer"** and **"I don't know"**.
- No helper paragraph; audio never autoplays; when typing is chosen the button is replaced by a lined textarea.

### 5.3 Recorder — 28-second studio (vermilion field, no dock)
- Back circle; ribbon **"Tricky Bit"**; timer **0:14 / 0:28** in Fraunces cream; painted vintage microphone SVG in a cream/indigo ring with a 28-tick marigold progress arc; cream waveform bars.
- Three friendly cue lines: **"What's still tricky"**, **"The exact mix-up"**, **"One small fix to try"**.
- Big round ink stop button with cream square; underlined links **"Start over"** and **"Type instead"**. Small Ollie owl peeking from a corner.
- From Memory variant swaps cues for a parchment scroll with two questions and a play disc; no follow-up.

### 5.4 Marked Card — collectible Proof Card (indigo field with stars/petals)
- Cream collectible card, tilted −1.2deg, ink outline, hard marigold/ink shadow, ornate inner border, corner flourishes.
- Top: marigold notched ribbon **"Riya's Day 2"**; small **"Elo #02"** and **"Tricky Bit"**; scalloped vermilion wax seal **"CHECKED"** with star.
- Card art arch: `practice-placeholder.jpg` still life (guitar, notebook, chai) with **Riya** + **Guitar** cream banner; text **"Practice photo"** tiny on frame corner (placeholder marker) or a small camera star.
- Score row: **"Proof Score"**, giant indigo **8.3** /10; sunburst sticker **"Issue 02"**.
- Proof 5 tokens: five octagonal gem tokens 2 2 2 1 2 (leaf for 2, marigold for 1; ink outlines; cream/ink numbers) with labels Show Up, Evidence, Explain, Struggle, Growth.
- Quote (Fraunces italic, marigold swipe): **"Clean F chord today. My pinky still drags on the C change."**
- Footer: tiny owl stamp, **"Issued to Riya"**, **"No. 02"**, hand-drawn barcode.
- Primary **"Share Proof Card"** (marigold) and underlined **"Hear your Crew"**.
- States: Needs a Crewmate shows dashed gem placeholders and no score; the one-uncertain-check state shows one hatched ❔ counted as 1; 2-minute version shows the same card capped at 6.0.

### 5.5 Crew Ladder — Season League as a trail (leaf-deep)
- Header **"Hostel Crew"**, invite circle, plain text tabs Today / League / Feed (League active, marigold underline).
- `crew-trail.jpg` hero in a painted frame with summit gold trophy and dotted trail. Season League flag.
- Four cream player banners stacked top to bottom along a dotted rank line, each ink-outlined with hard shadow and octagonal score shield:
  1. **Aisha** (leaf `A` medallion), Python, **85.3**, mini trophy + vermilion **MOST IMPROVED** ribbon.
  2. **Rohan** (indigo `R` medallion), UPSC, **78.5**.
  3. **Tanvi** (vermilion `T` medallion), Tamil, **75.3**.
  4. **Riya** (marigold `R` placeholder medallion with guitar motif), Guitar, **69.5**, marigold outline.
- Underlined **"How scoring works"**. Cream dock with Crew active.
- Live-season note: Day 2 of 5 replaces the final worked-example scores; same layout.

### 5.6 Skill picker — onboarding (cream/paper)
- Back circle; title **"What are you learning?"**; line **"Pick one. Ollie builds your ladder."**
- 2×3 painted tiles with custom SVG icons and Fraunces labels: Guitar (butter), Python (indigo/cobalt), UPSC (vermilion), Cooking (leaf), Fitness (sky), Tamil (rose). Selected tile gets a marigold check sticker, lift and offset shadow.
- One indigo primary button **"Continue"**. No pills or level chips in the sketch (level choice is a plain three-row sheet later).

### 5.7 Vouch — Needs a Crewmate (indigo-deep, no dock)
- Back circle; Ollie owl looking curious at top/right with a small magnifying glass or question star.
- Heading **"Ollie isn't sure."**; line **"Tanvi's practice needs a Crew-mate."**
- Cream card: vermilion `T` medallion, **Tanvi**, **Tamil**, a placeholder illustration (e.g., speech-bubble/kite motif; no AI face); three dashed gem circles labelled Evidence, Explain, Struggle; scalloped marigold/vermilion seal **"NEEDS A CREWMATE"**; playback strip 0:09 / 0:22.
- Primary marigold **"Vouch for Tanvi"**; underlined cream **"Something's off?"** (opens flag reasons). No helper copy.

### 5.8 Proof Card landing — public share (indigo/star field, no dock)
- Top `elo.` wordmark; fan of three cards (leaf and vermilion behind, front cream/indigo Proof Card with Riya's practice-placeholder arch, **Riya**, **Guitar**, **8.3/10**, Proof 5 tokens 2 2 2 1 2, quote, **"Beat 1/3 Crewmates?"**, **CHECKED** seal, barcode).
- Primary marigold **"Start your own practice"**; small line **"No audio is shared."**; underlined **"How Elo works"**.

### 5.9 P0 states not drawn as full screens
Check-in sheet (big minutes number, −/+ circular buttons, tape-mark ruler, Rescue line, Continue), due banner, rest day, From Memory variant, Vouch/flag reason sheet, Settings and privacy, empty Crew, 402 banner, offline draft. All follow the same palette, typography and no-pill rules.

---

## 6. Gamification rules (visual layer only)

- **Season Trail:** five tokens = one 5-day Season, matching the Proof Day index. It shows progress, not extra points.
- **Proof Card:** collectible framing (border, wax seal, gems, serial, barcode) is decoration around the real Proof Score and Proof 5. No random rarity, no loot, no trading.
- **Crew Ladder:** order is always Season League Score; scores stay readable on every banner; Aisha's Most Improved ribbon marks largest Growth Index among eligible members; the formula is unchanged.
- **Skill medallions:** six starting skills; chosen skill lifts; no unlock economy.
- **Streak flame:** current streak count; rest days never burn it.
- **Vouch:** user-facing "Needs a Crewmate" is the same deterministic gate as product-spec Needs Witness; one Vouch resolves it; flags remain.
- **No XP, coins, gems-as-currency, energy timers, paid boosts or gambling.**

---

## 7. Identity layer (name + practice photo)

- User has a display name (unique not required) and optional practice photo upload. Profile defaults to an initial medallion in the user's member colour.
- Until a photo is uploaded, every image slot uses the painted placeholder or medallion. No AI faces in seed or demo data.
- If a real photo is uploaded: it replaces the placeholder in the Today avatar ring, Marked Card art arch, and Crew Ladder token. It stays private to the user's Crew. It is included on the public Proof Card only when the user enables "Show practice photo" (default off).
- Public landing never exposes audio, transcript, email or user id; photo only by opt-in; share card is invalidated on delete/void as before.
- Review/moderation: same safety gates as other user content; placeholder fallback if a photo is rejected or missing.

---

## 8. Motion (kept from Muse Ember, repainted)

Muse Ember's study of the PopDay reel found the physics worth keeping: one anchored hero object, object constancy, reversible sheets, arc transfers, count-ups as consequences and dwells between moves. Elo translates them:

1. **Brush into the studio:** tapping "Let's do today's practice" pushes the owl hero arch toward the camera (+14% scale) while indigo paints over to vermilion and Recorder rises from the bottom edge (420ms spring; 30ms stagger). Anchored: owl/mic cluster.
2. **Tape and timer:** the check-in number rolls mechanically; confirming drops a cassette token into the recorder and wakes the 28-tick arc.
3. **Wave becomes Ollie:** stopping squeezes waveform bars into a cream token that arcs into Ollie's speech scroll; background blooms from vermilion to butter; the owl pops up with overshoot, bubble scales from token.
4. **The check lands:** the cream Proof Card flips in (rotateY 90→0, 320ms); `CHECKED` seal presses down (1.55→0.93→1, −12°→−4°); five gem tokens pop in 55ms stagger; score counts 0→8.6→8.3.
5. **Tear off the Proof Card:** perforation highlights, card face lifts along the tear, rotates +2° and scales 1.04; two fan cards open behind it; gems stay fixed to the card.
6. **Ladder hop / Vouch flip:** a Vouch flips Tanvi's card, lands the seal, turns dashes into scores and slides her banner to its new rank while neighbours shift. A new proof card arcs into the viewer's ladder slot.

Rules: motion only on taps/score arrival/Vouch; no infinite decorative loops; press 0.97; springs `cubic-bezier(.2,1.25,.3,1)` 280–420ms; haptic tick on seal/gems; reduced motion turns transforms into 120ms opacity changes. The full board's Motion tab carries a playable compact loop (or animated storyboard stepping on Play) with Play/Replay and no autoplay audio.

---

## 9. Anti-slop checklist for the build

- [ ] No pills or chip rows; use tiles, tokens, ribbons, seals, underlined tabs/links and large buttons.
- [ ] No middle dots, pipes, all-caps eyebrows or zero-padded numbering in UI. `Elo #02` and diegetic stamps are fine.
- [ ] One primary filled button per screen; one dominant illustration or card; lots of air.
- [ ] No AI-generated faces, avatars or stock faces. Ollie = custom SVG owl; people = medallions/placeholders; raster art = still life + trail only.
- [ ] Warm copy per §4: no "Show the Struggle", "Start today's Proof", "Show today's proof", "MARKED", "Needs Witness" in UI.
- [ ] Every user image slot shows a placeholder until a real opt-in photo exists.
- [ ] 360×640 check: Today CTA above the fold; 44px taps; contrast per §3.1; focus visible; reduced motion.
- [ ] Board is self-contained; no relative images in the inline HTML; 0 console errors; no horizontal overflow at 390/728/1440; inline 728px default height ≤1900.

---

## 10. Build handoff and assets

- **Files:** `design/elo-preview.html` (4-screen compact preview), `design/sketch-board.html` (full 8-screen board + Motion tab), `design/assets/elo/practice-placeholder.jpg`, `design/assets/elo/crew-trail.jpg`; old ON AIR 3D assets removed.
- **Attribution:** non-face paintings generated with Pollinations and cropped locally; owl, folk motifs, icons and layout are custom inline SVG/CSS. Fraunces and Instrument Sans via Google Fonts (OFL).
- **Day 0:** tokens/fonts, owl SVG symbol set, placeholder/medallion components, dock, ribbon/seal/token components.
- **Day 1:** auth + Crew gate + Skill picker + Today; Day 2: Recorder + Ollie asks + Marked Card + real voice end-to-end; Day 3: Crew Ladder, Feed/Vouch, Proof Card share/landing, Settings; Day 4: motion polish (brush-in, check lands, tear off, two-phone Vouch flip), QA, README, demo video.
- **Cut first if behind:** Landing fan to one card; Motion loop to 4-stage animated storyboard; Crew Ladder to 3 visible banners with scroll; owl to two variants (hero + stamp). Never cut: placeholders-only rule, no AI faces, warm wording, Needs a Crewmate (Vouch) flow, Proof Card.
- **Demo climax:** Phone A gets "Ollie isn't sure" with dashes; Phone B plays 8 seconds and taps Vouch; Phone A's card flips to CHECKED 8.3 and the ladder updates.
