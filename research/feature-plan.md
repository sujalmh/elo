# Elo — Feature Plan (v1, feature-level)

**Date:** 25 Dec 2026 (IST) · **Status:** docs only; no app code yet.
**Purpose:** the main, build-facing feature plan. It describes *what each feature is, why it exists, how it feels and roughly how it is built* without freezing small implementation decisions. Everything else is in `reference/` as **reference only, not final**: [product-spec.md](reference/product-spec.md) (detailed rules/screens/defaults), [architecture.md](reference/architecture.md) (system design defaults), [implementation-plan.md](reference/implementation-plan.md) (detailed score/ops/schedule), [plan.md](reference/plan.md) (research/strategy).
**Main plan vs reference:** this file is the plan. The `reference/` docs preserve our detailed decisions for lookup, but their micro-decisions are not commitments — change them while building when the main plan or live evidence points elsewhere.

**One-liner:** *Elo is a skill-and-habit tracker where friends learning completely different things compete on the same daily voice proof, judged by an AI learner, and ranked on verified quality + consistency + a small, bounded improvement bonus — not XP.*

**Track:** T4 Learn a New Skill · **Unit:** private Crew of 2–8 · **Persona:** Ollie, the curious AI learner · **Daily ask:** 28 seconds of honest practice.

---

## 1. Product rails (only these are fixed)

1. **Tracker first, game second.** A real skill ladder, practice plan, daily check-in, practice log, evidence archive, stats, Notebook and forgiving streak exist because the product is a tracker; the League sits on top.
2. **Same event for everyone, inside your own skill.** Five events rotate by day: Teach It · Tricky Bit · From Memory · Remix · Before & After. Content is personal; the rubric is shared.
3. **Four Sarvam products are load-bearing:** Saaras v4 (speech → text), Sarvam 105B (ladders, quote extraction, follow-ups, From Memory questions), Prism (safety + calibrated tier gates), Bulbul v4 Flash (Ollie voice). No product is decorative.
4. **Three observable checks produce the Proof Score:** Evidence, Explain, Struggle (each 0–2 → Proof Score 0–10, valid values only 0.0, 1.7, 3.3, 5.0, 6.7, 8.3, 10.0). Show Up and Growth are separate grid tiles, not part of the score.
5. **Fairness formula:** Season League = 5% Growth + 55% Proof Quality + 40% Consistency. Baseline = first full proof (in Quality). Anchor = mean(Baseline + first two scored proofs after Baseline [full or Rescue capped]) − 0.5. League is monotone in every proof score (verified exhaustively incl. Rescue mixes).
6. **Doubt is handled honestly:** one low-confidence check → neutral 1 (❔); two+ uncertain, off-task, or invalid required quote → **Needs a Crewmate** → Crew-mate Vouch using stored Prism tiers. Peers never assign scores.
7. **Proof artifact:** 10–28s voice (Rescue 8–15s) or ≥20-word typed proof; 23 Saaras languages, English-first/India-neutral UI, Ollie voice in 11 languages (English default).
8. **Daily ritual:** Proof Day = 04:00–03:59 IST; one scored proof per day; 3 proof-audio uploads/day incl. discards; 5-day Seasons with one U-turn, planned rest days, Bonus practice excluded from competition, Comeback badge.
9. **No fake data, no clinical claims, 18+ consent, Crew-private audio, public share cards are spoiler-free text only.**
10. **P0 scope only:** 24 acceptance rows (see `product-spec.md` §12.1). Everything else is P1 and cannot leak into build week.

---

## 2. Feature map

| # | Feature | User outcome | Primary surfaces | Build slice |
|---|---|---|---|---|
| F1 | **Join, Crew & Onboarding** | A friend group and a personal plan in ≤90 seconds | Landing, auth, invite, onboarding | Day 0–1 |
| F2 | **Skill Tracker & Habit Plan** | “I can see what I practised and whether I'm improving” | Skill tab, Today, Settings | Day 1 + 3 |
| F3 | **The Daily Proof Ritual** | One small daily ask I can actually do | Today, check-in, recorder, receipt | Day 2 |
| F4 | **Ollie & Verification Pipeline** | An AI learner who listens, asks one real question, and gives a trustworthy score | Recorder/player, receipt, Needs a Crewmate | Day 2 |
| F5 | **Scoring, Growth & Season League** | A fair contest between guitar, UPSC, coding and Tamil | Receipt, Crew tab, `/how-it-works` | Day 2–3 |
| F6 | **Crew Feed, Witness & Social Loop** | Gentle accountability with no spoilers and no popularity scoring | Crew tab, feed player, witness actions | Day 3 |
| F7 | **Proof Card & Share Landing** | A Wordle-style daily stat I’m proud to drop in the group chat | Card modal, `/share/[cardId]` | Day 3 |
| F8 | **Reminders, Clock & Seasons** | Clear daily cue; understood streaks and fresh starts | Today banner, `.ics`, Season close | Day 3 |
| F9 | **Trust, Privacy, Cost & Ops** | Safe to use, safe to demo, never overspends or bluffs | Consent, deletion, caps, fallbacks, usage log | Continuous |
| F10 | **Demo, Seed & Judge Surfaces** | Anyone can understand and try the product in 2 minutes | Seeded Crew, explanation page, README, video | Day 3–4 |

Build order is vertical: **F1 + F2 thin → F3 + F4 end-to-end voice → F5 receipt/league → F6 + F7 + F8 → F9 hardening → F10 demo**. Do not build a lower layer as a “mock”; every slice uses real data and the real pipeline.

---

## 3. Features in depth

### F1 — Join, Crew & Onboarding

**Why:** the product only works with a few real friends and a personal plan; the first 90 seconds decide whether it feels like a tracker or a toy.

**Experience**
- Email signup (18+ consent, plain-language notice) or sign in → **create or join a Crew** by link/6-character code (2–8 members; one active Crew per user).
- Pick **one skill** + level (“New to this” / “Know a little” / “Comfortable”) → get a **5-level ladder** of can-do milestones + starter task (105B; template fallback if slow/fails; user can skip/edit).
- Build a **practice plan**: days per week (default Mon–Fri), session minutes (5–120), preferred time; then a personal **if-then cue**: “If I sit at [place] [after cue], then I will practise [skill] for [minutes].”
- Choose **Ollie's language**: English default; 10 Indian languages optional. Mic permission is asked only here; denying it keeps the product usable via typed proofs.
- Close with a **first-proof preview**: “Your first full proof sets your Season baseline; ranking starts with the next full proof.” Skipping is allowed.

**Build shape**
Auth + profiles/crews/members/skills/habit_plans; auth pages, Crew gate/sheet, onboarding stepper, invite landing. Ladder call is cached by skill+level and has a static fallback. Crew admin in P0 = rename + rotate invite code; leaving ends Crew access but keeps own data.

**Done when:** a new user on a phone can sign up, join/create a Crew, finish onboarding and see Today; data survives reload; a ninth member is blocked; join-by-link lands on the right Crew; refresh/back preserves input.

**Settle while building:** copy, stepper layout, code alphabet, exact fallback ladder, password-reset flow, drag/drop polish.

---

### F2 — Skill Tracker & Habit Plan

**Why:** this is must-have #1 — if the tracker is a side feature, Elo is just another daily game.

**Experience**
- **Skill tab:** current skill + level; expandable ladder with current focus milestone; “This week's focus”; **numeric stats** (Season Proof Quality, Growth Index, Consistency %, total minutes, proof count full/Rescue, current streak); **practice log** by day (minutes, event, Show Up, Proof Score, mini grid, expandable transcript/audio/feedback); **Ollie's Notebook** (one entry per scored proof: `Learned` → `Retained` when a later From Memory/Before & After Explain check scores 2 and references it; `Needs relearning` if that check scores 0–1).
- **Today:** “Today's 2-min plan” is one concrete tiny action built deterministically from the focus milestone + last receipt feedback (no LLM call). The user's if-then cue is shown and editable later; changes apply from the next Proof Day.
- **Settings:** display name, Ollie language, reminder time, leave Crew, download `.ics`, privacy/delete.

**Build shape**
Server-computed overview queries over proofs/checkins/notebook; deterministic template for 2-min plan; Notebook transitions computed after scoring. No sparklines or generated reports in P0.

**Done when:** every scored proof appears once in the log; stats equal server aggregates; editing plan never rewrites past days; Notebook transitions match the rule; Skill tab is readable at 360×640.

**Settle while building:** exact stat tile order, expand/collapse behavior, empty-state copy, Notebook entry titles (105B can generate ≤60 chars), visual charts deferred.

---

### F3 — The Daily Proof Ritual

**Why:** the daily action must be small, repeatable, and produce evidence — not a quiz or a checkbox.

**Experience**
- Today shows the Issue, Season day, event, cutoff countdown and one CTA. **Check in** with minutes + optional note; below half the planned target automatically becomes a **Rescue**, and “Not in the mood?” offers a 2-min version explicitly.
- Record **10–28 s** (Rescue **8–15 s**) or type ≥20 words. One or two takes; auto-stop at the cap; draft survives app switches/network loss. The timer and prompt are always visible; no empty spinner.
- **Five events:**
  1. **Teach It** — teach one thing learned today with an example/analogy; Ollie asks one “what if…?” follow-up.
  2. **Tricky Bit** — name one current gap, the mistake, and one fix attempt; Ollie asks what you tried next.
  3. **From Memory** — before recording, Ollie asks two questions generated from your earlier scored proofs; answer both in one take. No post-proof follow-up.
  4. **Remix** — apply the day's shared twist (“explain it to a 7-year-old”, “use it to solve a silly problem”) to your skill; follow-up asks how it applies.
  5. **Before & After** — redo the Season's Day-1 Teach It prompt cold; the receipt shows a short “Then → Now” comparison note against the stored proof.
- Standard events end with **one Ollie follow-up** (10–25 words, voice + text); answer in 10–20 s audio, typed, or “I don't know”.
- Rest days show no check-in; optional **Bonus practice** is allowed if nothing submitted today, gives feedback + Notebook entry, but never counts for League/streak/Crew/Daily board and creates no Proof Card. Rescue is not offered on rest days.

**Rules that matter:** one scored proof/day; 3 proof-audio uploads/user/day incl. discards (answer audio not counted); Proof Day 04:00–03:59 IST; discarded take frees the day for its replacement; repeated identical audio is rejected; full proof vs Rescue vs Bonus status is server-derived from minutes/mode.

**Build shape**
Recorder client component (MediaRecorder webm/mp4 + typed fallback + local draft), check-in route, proof upload/answer routes, event prompt resolver, From Memory question flow, receipt. From Memory and Rescue/Bonus skip the answer turn; typed proofs reuse the same flow without quote requirements.

**Done when:** a real full proof completes on Android Chrome and iPhone Safari; typed fallback works with mic denied; Rescue and Bonus obey their exclusions; From Memory asks both questions before recording; Before & After shows a note; draft recovery works after a dropped upload.

**Settle while building:** waveform styling, exact prompt wording, chip values, recorder layout, take-selection UX, loading microcopy.

---

### F4 — Ollie & Verification Pipeline

**Why:** the promise “an AI actually checks your practice” is the product’s wow and its fairness risk; it must fail soft, never bluff.

**Experience**
- After the proof: processing states in plain language → **Ollie (voice + text)** asks one follow-up targeted at a gap → user answers.
- After the answer: a receipt with Proof Score, 5-tile grid, one line of specific feedback per check (with a verified quote where available), Ollie’s line, streak/season updates, and share/listen CTAs.
- If the AI is unsure or the proof is off-task, the proof enters **Needs a Crewmate**: show-up/streak count provisionally, but League/Quality/Growth/Consistency stay 0 until one Crew-mate taps **Vouch** (replaying from stored Prism tiers). Voided proofs lose all credit.

**How it is built (two phases, one clear contract)**
1. **Phase A:** Saaras transcribes proof audio (code-mix mode, keyterms) → **in parallel** 105B-A returns validated exact-substring quotes (Evidence always; Struggle only required on Tricky Bit), 3 share-quote candidates, one Ollie follow-up in the chosen language/native script, and an optional Before/After comparison note; Prism-A returns safety probabilities (`on_task`, `prompt_injection`, `harassment_nsfw`) on the proof transcript. Bulbul plays Ollie's question.
2. **Phase B:** Saaras transcribes the answer → one **Prism-B** batch returns `choice` probabilities for Evidence, Explain, Struggle → server gating + scoring.
3. **Gates:** injection/NSFW ≥0.75 → rejected; `on_task < 0.75`, any invalid/missing required quote, or ≥2 uncertain checks → Needs a Crewmate; exactly one low-confidence check → neutral 1 (❔); otherwise scored from top tiers. 105B never does arithmetic and never decides scores. Rescue/Bonus use a combined pass (no follow-up; Explain = reasoning). Typed proofs have no quote requirement.
4. **Fallbacks:** retry once on transient errors; one fallback model for 105B JSON; missing required quote → Needs a Crewmate rather than fake score; TTS failure → question as text; upload failure keeps the draft. Model IDs, endpoints, thresholds and prompt contracts are in `architecture.md` §7.

**Done when:** real proof → receipt works end-to-end; gating matrix behaves exactly for U=0/1/≥2, invalid quote, off-task, unsafe; Needs a Crewmate + Vouch resolves from stored tiers; storage logging/cost rows exist; no client ever sees a model key.

**Settle while building:** exact prompt sentences/temperature, persona choice (audition on Day 0), processing-state copy, clip length of Ollie lines, retry timing, how statuses animate.

---

### F5 — Scoring, Growth & Season League

**Why:** unrelated skills can only compete fairly on a common rubric, own-plan consistency and a small improvement bonus; raw XP is the unfairness we are replacing.

**Experience**
- **Receipt:** Proof Score + 5-tile grid (Show Up, Evidence, Explain, Struggle, Growth). Growth tile compares today with the member's own rolling reference; it is feedback only.
- **Daily board:** today's full ranked proofs only, sorted by Proof Score (ties Explain → Evidence → shared Daily Champ). Baseline, Rescue and Bonus are never on it; Needs a Crewmate appears only after Vouch.
- **Season League:** 5-day table on Crew tab with each member's League Score, Growth, Quality, Consistency and a **Most Improved** chip for the highest Growth Index among eligible members. “How scoring works” explainer shows the formula and components.
- **Worked example** (always the reference): Aisha 85.3, Rohan 78.5, Tanvi 75.3, You 69.5; Aisha wins with full consistency and the largest Growth Index despite Rohan having the highest absolute Quality.

**Rules at a glance**
- Proof Score = `10 × (Evidence + Explain + Struggle) / 6`; Rescue capped at 6.0; Consistency full proof credit `min(1, minutes/target)` when ≥ half target, Rescue 0.5, missed/void/unplanned 0, rest excluded, unvouched Needs a Crewmate 0.
- Season = 5 Proof Days. Baseline = first full proof, included in Quality. Proof Quality = mean of every scored proof (Baseline + ranked full + Rescue capped). Anchor = mean(Baseline + first two scored proofs after Baseline [full or Rescue capped]) − 0.5. Growth Index = clamp((mean latest up to 3 scored proofs after Baseline − Anchor)/2, 0, 1). League = 5/55/40. Eligibility = Baseline + ≥1 ranked full proof; Most Improved needs Baseline + ≥2 ranked full proofs.
- Rescue never becomes Baseline; Bonus is excluded from everything; Needs a Crewmate is excluded from League until Vouched; void removes all credit.

**Build shape**
Pure server-side scoring modules and league computation from stored rows; no LLM arithmetic; no stored mutable aggregates. Daily board and League both read from the same function; write per-proof raw checks/scores only. Explanations are server-rendered from the same calculation.

**Done when:** worked example matches to the decimal; valid score values only; eligibility, ties, Rescue/Bonus/Needs a Crewmate/Vouch/void all match; monotonicity property test passes; explainer explains “why the winner won”.

**Settle while building:** table layout, badge art, tie display, explainer copy, chart-less stat presentation.

---

### F6 — Crew Feed, Witness & Social Loop

**Why:** a tiny private audience is the accountability engine; it must create gentle pressure without spoilers, popularity contests or shame.

**Experience**
- **Feed** stays locked until the viewer has submitted today's proof (no rest-day exception). Once unlocked, friends’ proofs are playable with transcript/checks, **Cheer**, **Vouch** (only Needs a Crewmate) and **Flag** (reason required).
- **Vouch** uses the stored Prism safety/tier results; it is not peer grading. **Flag** from two distinct members voids a proof; in a 2-person Crew the other member's flag voids immediately (documented limitation).
- **Crew streak:** consecutive days the Crew meets its scheduled-member threshold; rest days of individual members are excluded, an all-rest day is neutral; Bonus never counts. Members/invite sheet and admin rename/rotate live here.
- Voided proofs lose Show Up, streak, consistency and all League credit, disappear from boards/feed, and their share cards stop resolving.

**Build shape**
Crew overview service (members, board, league, crew streak, spoiler-gated feed), audio signed-URL route, witness mutation route with idempotent Vouch/Flag rules and recompute-on-read. No Poke or reactions beyond Cheer in P0. No DMs or global feed.

**Done when:** locked response contains no feed data; Vouch/Flag rules and thresholds hold incl. 2-person Crew; void deletes the share card and recomputes standings; Crew streak uses scheduled denominator; feed player works on phone; all routes reject non-Crew.

**Settle while building:** feed card density, reaction icons/animation, flag reason copy, empty states, sorting polish.

---

### F7 — Proof Card & Share Landing

**Why:** the daily Wordle-style shareable stat is how the habit spreads; it must be spoiler-free, self-explanatory and work without login.

**Experience**
- From a scored receipt/log, open **Share Proof Card**: live text preview of the card, optional “Show skill?” toggle, a quote picker from validated candidates or a custom ≤80-character line (moderated), then Copy text / Share / Copy link.
- Public `/share/[cardId]` is a clean HTML card: event line (same for everyone that day), Proof Score, 5-tile grid, streak, chosen quote, sharer's name, optional skill, and CTA **“Start your own practice”** → landing/signup. No audio, transcript, email or user id. Opaque card ID. Deleted/voided cards 404.
- Card copy text: `🎯 PROOFDAY #issue · event / Skill · score/10 · streak / grid / "quote" / Beat k/(m-1) Crewmates? Try today's Proof on your own skill: link`. Baseline and Rescue cards omit the Beat sentence; Bonus never creates a card. `k` = Crewmates ranked below by Daily rank; ties don't count.
- P0 ships copy + server-rendered landing + default link preview; generated OG image/Growth Report are P1.

**Build shape**
Share-card creation route with quote validation/moderation (Prism or keyword fallback), opaque id, public server-rendered page; card row deleted on proof void/delete. No public audio bucket; static HTML/CSS only.

**Done when:** copy equals preview; hidden skill is absent from landing; public page works logged out; quote moderation rejects unsafe lines; void/delete removes link; 4-member sample shows `Beat 2/3 Crewmates?`.

**Settle while building:** card visual polish, exact sharing-sheet text, image layout for P1.

---

### F8 — Reminders, Clock & Seasons

**Why:** habits need a reliable cue and a forgivable streak; time rules are invisible when right and trust-breaking when wrong.

**Experience**
- **Today banner:** on a scheduled undone day after the preferred time, show “Time to practise” (in-app only; no push permission). Settings lets the user download an **`.ics`** recurring reminder matching their weekdays/time.
- **Clock:** 04:00–03:59 IST Proof Day; Issue #1 = 25 Dec 2026; Season = 5 Issues; events cycle Teach It → Tricky Bit → From Memory → Remix → Before & After. All cutoffs use server time.
- **Streaks:** planned rest days are skipped, not broken; a missed scheduled day pauses the streak. One **U-turn** per Season repairs that miss if a proof arrives within 2 calendar days (charged to the missed day's Season). If the streak resets, the next proof starts at 1 and gets the **Comeback** badge. Technical AI failure by cutoff is neutral (`technical_pending`, consistency 0, excluded; retry).
- **Crew streak:** threshold over members scheduled that day; all-rest day is neutral; shield/restart rules as specified. Season close freezes final standings and shows a simple per-member summary; the next Proof Day opens a new Season with a new Baseline requirement.

**Build shape**
One timezone helper and lazy state evaluation on read (no cron dependency); `.ics` route; streak/U-turn/crew-streak pure functions. Banner requires no background worker. A small retention route handles 30-day audio deletion later (not user-facing).

**Done when:** fake-clock tests cover 03:59:59 vs 04:00:00 IST, rest days, paused/U-turn/season boundary, second miss + Comeback, technical pending, Crew all-rest neutral; `.ics` opens in Google/Apple Calendar; banner appears only when due; season close shows final table and next day starts Season 2.

**Settle while building:** banner placement/copy, time-picker UI, `.ics` summary text, Season-close summary layout.

---

### F9 — Trust, Privacy, Cost & Ops

**Why:** voice is personal and access to model credits is limited; trust is part of the product, not paperwork.

**What it covers**
- **Consent & privacy:** 18+ confirmation + plain-language notice at signup; withdrawal = account deletion; privacy summary in Settings.
- **Access:** browser talks only to the Next.js server; server handles Supabase sessions and keys; deny-all RLS on tables; private audio buckets with short-lived signed URLs only to authorized author/Crew; no direct public audio.
- **Abuse/limits:** 3 proof-audio uploads/day incl. discards (server-side failures refunded, auto-retries and answer audio don't count), duplicate-audio rejection, auth + route rate limits, MIME/size/duration validation, prompt-injection treated as untrusted data, custom share-quote moderation, authz checks on every route, 2-person unilateral flag noted.
- **Cost/failure:** log one usage row per Sarvam call (request id, model, tokens, latency, estimated ₹); daily budget guard + `AI_DISABLED` kill switch; on 402 show a read-only service banner; never fabricate a score when a model is down (Needs a Crewmate / fallback / draft).
- **Retention/deletion:** raw proof/answer audio auto-purged after 30 days; account deletion removes Storage objects, auth user and cascaded rows (≤7 days incl. backups); transcripts/scores kept until deletion.
- **Ops surfaces:** `/api/health`, metrics script, seeded demo environment, no secrets in client/logs.

**Done when:** throwaway account deletion removes audio and rows; non-Crew cannot fetch proof/audio/feed/card data; locked feed leaks nothing; caps/refunds/duplicates behave; 402 and AI out-turn off cleanly; budget/usage report exists; CI typecheck/tests/build green.

**Settle while building:** exact rate-limit numbers, auth-email confirmation setting, deletion-job mechanics, error-code names, log format, security headers.

---

### F10 — Demo, Seed & Judge Surfaces

**Why:** judges see the product through the demo and README first; a great feature set that is hard to try loses points.

**What it covers**
- **Seeded demo Crew “Hostel Crew”**: four members on four skills with four days of history matching the worked example, one Needs a Crewmate proof, sample share card, and demo credentials in the README.
- **`/how-it-works`**: public, static explanation of the daily ritual, scoring formula, fairness and anti-gaming for judges/new users.
- **README judge path:** one-liner + track wording + live link + 90s video + “Try it in 2 minutes” + how Sarvam is used + setup (clean clone works) + probe/test evidence + raw tester notes + honest limitations.
- **90s demo:** live voice proof → Ollie follow-up → answer → Prism receipt → Proof Card → Season League upset → share landing; recorded backup always ready.

**Done when:** a fresh judge can open the live link, understand the proposition, see the seeded League/card, run a real proof (or typed fallback), and find setup + evidence in the README in under 2 minutes; demo data matches the formula on screen.

**Settle while building:** video storyboard, exact seed copy/screens, README typography/screenshots.

---

## 4. Build order (vertical, by feature)

| Stage | Features | Exit condition |
|---|---|---|
| **Day 0** | Infrastructure + Day-0 probes + F1 auth/onboarding start + F5 scoring functions | Key works; probes recorded; repo live; `Started` RN; scored modules tested |
| **Day 1** | F1 complete, F2 thin, F3 check-in shell, Today states | Signup → Crew → onboarding → Today works on production with real saved data |
| **Day 2** | F3 recorder + F4 end-to-end voice pipeline + F5 receipt/grid + F6 Vouch minimal | Real voice proof → Ollie → answer → Prism receipt on physical Android + iPhone; scope frozen |
| **Day 3** | F5 League/board/explainer + F6 feed/flags + F7 card/share + F8 streaks/reminders/.ics + F2 full tracker + F9 hardening | Seeded demo Crew shows League + card + share link + Vouch; full P0 demo path green; tester Crew Day 1 |
| **Day 4** | F10 seed, real Crew Day 2, tests/QA, README/video, submission checklist | Final Discord submission by 16:30 IST → `Shipped` update by 17:00; judge path verified |

Two builders work in parallel: one on F1/F3/F4/F5/F6 server/scoring/AI, the other on F1/F2/F3 UI, design, F7 share UI, F10 demo. Solo protects F1 + F3 + F4 + F5 demo path first; remaining depth follows only after the live proof works.

---

## 5. Small decisions deliberately deferred to build

These do **not** change a rail in §1 or a user-visible contract; decide them while implementing:

- File/folder names, route naming, exact error codes and JSON field naming; test framework details.
- Exact copy/microcopy, empty/error-state wording, iconography, colors, spacing, animation, accessibility specifics beyond the guidelines.
- Exact prompt sentences, temperature, retry/timeout numbers within the latency budgets, and which synthesis voice from the Audition shortlist wins.
- Database index names, cache headers, whether a small derived view is cached, background cleanup scheduling details, email-confirmation toggle for beta.
- Loading-state wording, sort orders where not specified, picker layouts, calendar-event summary wording, seed-data formatting.
- Any P1 idea (clips, push, OG image, Poke, sparklines, Growth Report page, translation, admin appeal, etc.) — parked, not discussed during P0.

**Rule:** if a choice is not in §1 (or the product rails), pick the simplest workable option during build, note it in the PR/README if user-visible, and keep moving.

---

## 6. Validation state

The feature rails and their critical edge cases have been through three Gemini Helium critic passes (round-2 verdict READY TO BUILD, 54.5/70), plus a full architecture/full-score Helium review whose four blocking findings were patched. Remaining uncertainty is empirical, not conceptual: **real model behaviour, latency, voice quality and tester comprehension** — those are settled by Day-0 probes and the Days 3–4 tester Crew, not more document review. If Helium is used again, point it at a working demo/build or a specific risky decision; no further doc-level cycle is needed now.

---

*Reference only (not final): [product-spec.md](reference/product-spec.md) · [architecture.md](reference/architecture.md) · [implementation-plan.md](reference/implementation-plan.md) · [plan.md](reference/plan.md).*
