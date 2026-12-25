# Proofday — Full-Score & Implementation Plan (v1, 25 Dec 2026)

> **REFERENCE ONLY — NOT FINAL.** Detailed defaults and small decisions kept from planning; not commitments. The main plan is [feature-plan.md](../feature-plan.md). Where this detail conflicts with the main plan or with what the live build shows, the main plan / build decision wins.

**Scope:** reference only; no app code written yet. **Main plan:** [feature-plan.md](../feature-plan.md) · **Detailed references:** [product-spec.md](product-spec.md) · [architecture.md](architecture.md) · [plan.md](plan.md).
**Event:** Sarvam AI Year-End Hackathon, 25–30 Dec 2026 (ends 12 AM IST 30 Dec; 29 Dec is the last full build day), track **T4 Learn a New Skill**. **Team:** solo or ≤4; plan assumes **1–2 builders**.

**Bottom line:** there are two different "full score" targets, and both are addressed here:
1. **Official hackathon score = 10% leaderboard + 90% judge review.** The leaderboard is fully winnable: **100/100 points → 10/10**, with zero technical risk if we execute the daily checklist (§1). The 90% judge rubric is **not published**; §1.3 is a proxy rubric built from the event wording, and §6–§7 build the test/demo/judge evidence pack that gives judges no reason to deduct.
2. **The 70-point product-critic scorecard** (round 2: 54.5/70, READY TO BUILD). §1.4 closes the remaining concrete gaps without adding P1 scope or breaking the 5-day feasibility. Targets are engineering direction, not a claimed re-score.

---

## 1. Full-score model

### 1.1 Official leaderboard — verified 25 Dec 2026

Official page (`https://www.sarvam.ai/year-end-hackathon`, page script `DEF` and underlying rubric text, read 25 Dec 2026) defines **100 leaderboard points**, worth **10% of the final score**:

| Component | Points | Maximum | Exact condition (who checks / how) |
|---|---:|---:|---|
| **Progress stage** | `started` 5 → `building` 15 → `shipped` 25 | **25** | Form update, reviewed ~3 h. `Started`: public repo exists and the code calls at least one Sarvam API. `Building`: core feature works — the live link does its main job, or a demo clip shows it. `Shipped`: final submission is in — README with setup steps + working link or demo video. |
| **Build with Sarvam** | 10 per product actually used | **30** | Public GitHub repo checked for real usage; **cap 3 counted products** (4 in our code still counts 3). Products list includes Sarvam 105B, Token Factory, Sarvam Prism, Saaras, Bulbul, Dictate, Mayura, Document AI, Voice Agents, Content Studio, Cowork. |
| **Build streak** | 3 per day committed | **15** | Public repo commits during build week, max 5 days. Commit to the default branch all 5 days (25, 26, 27, 28, 29 Dec). |
| **Share** | 4 per social post | **20** | Post about the build on X/LinkedIn/etc., tag **@SarvamAI** and **@SarvamForDevs**, add **#SarvamYearEndHackathon**, then submit each URL via the “Add a social post” form; reviewed; max 5 posts. Approved posts appear on the wall. |
| **Product feedback** | 10 once | **10** | Detailed Sarvam product bug/rough-edge/improvement feedback through the official Tally form (`https://tally.so/r/EqK2bo`) with the registered email; counts once. |
| **Total** | | **100** | Final contribution: **10% × (points/100)** → **10.0/10 at 100 points**. |

**Operational rules from the same page:**
- Updates/social posts are reviewed in **~3 hours; no reviews 12 AM–8 AM IST**. Points appear only after approval. Submit early in the day on Dec 29, not at night.
- Every form uses the **same email registered on Luma**. Inconsistent email/team name = points not counted.
- The site’s “Send update” and “Add a social post” forms are **for leaderboard points only — not the final submission**. Final submission details come from **Discord**; the team form appears **1–2 days before the end** (Dec 28–29); use the same team name; pick one track in the final submission.
- 1,000 credits on Indus; 9 tracks, 9 winners; 90% judge review + 10% leaderboard.
- **Precondition:** every teammate must have registered on Luma before registration closed; use that exact email on all forms. The leaderboard page also lists top builders/posts live; use it for pacing, not as a reason to post low-value updates.

### 1.2 Leaderboard 100/100 runbook

All items are executed by Sujal/team; this document only plans them. Keep evidence (status screenshots/approval) in the final submission checklist. The progress stage is a **single ladder, not additive**: `Started` 5 → `Building` 15 → `Shipped` 25; the final approved stage contributes **25** (not 5+15+25).

| Deadline (IST) | Action | Component & points | Notes | Owner |
|---|---|---|---|---:|
| **Day 0 · 25 Dec by 21:00** | Public GitHub repo + commit #1; real Sarvam calls in committed code (`scripts/day0-probes.ts` calling Saaras, 105B, Prism and Bulbul — all 4 verified; no key committed) | Build streak day 1: **3**; `Started` stage: **5** (later replaced) | `Started` rubric: public repo exists and the code calls ≥1 Sarvam API | A |
| **Day 0 by 22:00** | Submit leaderboard update: registered Luma email, repo URL, product checkboxes for products actually called (Saaras, 105B, Prism, Bulbul) | Products: **30** final (10 × 3 counted max; verified against public repo) | Select only products the code really calls; Bulbul is a 4th but cap counts 3 | Sujal |
| **Day 0 by 22:30** | Post #1 (thesis + repo link + tag handles + hashtag); add URL via social-post form | Share #1: **4** | Review ~3 h; no reviews 00–08 IST | Sujal |
| **Day 1 · 26 Dec by 21:00** | Commit #2 + post #2 (onboarding/tracker screens); add post URL | Streak day 2: **3**; Share #2: **4** | Same requirements as #1 | A/B |
| **Day 2 · 27 Dec 15:00** | Post #3 (voice proof → Ollie → receipt clip) after real-phone proof works; add URL | Share #3: **4** | Only after it is real | Sujal |
| **Day 2 by 18:00** | Submit update stage `Building` (live link does its main job) with repo + live URL + demo clip | `Building` stage: **15** (replaces Started 5) | Approval ~3 h; done before night | Sujal |
| **Day 1 · 26 Dec by 12:00** | Submit product feedback once (detailed; from Day-0 probe findings: bug/rough edge, request IDs, reproduction, expected vs actual, improvement) via the official Tally form (`https://tally.so/r/EqK2bo`) with Luma email; absolute fallback Day 2 20:00 | Feedback: **10** | Counts once; draft on Day 0 right after probes | A |
| **Day 2 by 22:00** | Commit #3 pushed | Streak day 3: **3** | Daily commit discipline | A/B |
| **Day 3 · 28 Dec by 21:00** | Commit #4 + post #4 (Proof Card + Season League fairness); add URL | Streak day 4: **3**; Share #4: **4** | Include Proof Card image | Sujal |
| **Day 4 · 29 Dec by 12:00** | Commit #5 (final docs/seed/tests); verify commits on all 5 dates on default branch | Streak day 5: **3** (total **15**) | Do not miss a date | A/B |
| **Day 4 by 14:00** | Post #5 (live link + 90 s demo + honest limits + thanks); add URL; confirm posts 1–5 approved | Share #5: **4** (total **20**) | 3 h review buffer | Sujal |
| **Day 4 by 16:30** | **Final submission via Discord** (details from Discord; team form 1–2 days before end): team, track T4, problem, repo, live link, video; keep confirmation screenshot | No leaderboard points; required to win | Must be in before `Shipped` can be true; separate from update form | Sujal |
| **Day 4 by 17:00** | After the Discord submission is confirmed: submit update stage `Shipped`: README with setup steps + working link + 90 s video; confirm approval shows by 20:00 (21:00 internal buffer; cutoff midnight) | `Shipped` stage: **25** (replaces Building 15) | Rubric: final submission in, README + working link or demo video; ~3 h review | Sujal |
| **Final leaderboard** | | **25 + 30 + 15 + 20 + 10 = 100 → 10/10** | Stage 25 + products 30 + streak 15 + posts 20 + feedback 10 | |

**Guardrails for leaderboard integrity:** never claim a stage before its rubric is true; never post duplicate/low-effort content; do not tag-spam; tag only in the actual post; use the same Luma email and team name; check the leaderboard at 20:00 on Dec 29 and fix any pending approval before midnight.

**Post content beats (make each a real build update with an image/clip):**
1. **Day 0 — Problem + thesis:** “4 friends learning guitar, Python, UPSC, Tamil. No shared scoreboard is fair… Proofday verifies a 28 s proof and ranks quality + consistency + bounded growth. Building in public for @SarvamAI @SarvamForDevs #SarvamYearEndHackathon — repo link in post.” Attach architecture sketch or landing.
2. **Day 1 — Tracker/onboarding:** screenshot of ladder → plan → if-then cue → Today; say why a tracker + habit layer (not another quiz).
3. **Day 2 — Voice proof clip:** 20–30 s screen recording or typed annotated clip: record → Ollie follow-up → answer → Prism receipt with 5-tile grid; show real latency/cost note.
4. **Day 3 — Proof Card + League:** image of Proof Card + worked formula (“same event + own plan consistency + bounded improvement; raw XP makes chess vs guitar unfair”).
5. **Day 4 — Invite + demo:** live link + 90 s video + one honest limit + “feedback welcome”; thank testers.

### 1.3 Judge review (90%) — proxy rubric and evidence pack

**Unpublished criteria** (no official judge rubric was found). The proxy below mirrors the official language (“Build. Experiment. Ship.”, “full review”, track wording, 90 s demo, mystery-reward judging) and common Sarvam/India hackathon evaluation: working product, real Sarvam use, usefulness, novelty, demo, honesty. Treat it as a **priority ordering**, not the judges’ actual sheet.

| Proxy criterion | Weight | What full marks looks like | Artifact where judges find it |
|---|---:|---|---|
| **Track fit + problem insight** | 10 | Clearly a tutor/practice tracker for learning something new; real Indian user + pain; English-first, India-neutral; not a one-off quiz | README first 10 lines mirror T4 wording; landing hero; video 0–15 s; `/how-it-works` |
| **Product depth & UX** | 15 | Habit + skill tracker is first-class: ladder, weekly plan, if-then cue, check-ins, forgiving streak, practice log, Notebook, daily 2-min plan; social loop; coherent “school notebook × scorecard” design on mobile | Live app walkthrough; Skill tab; Settings/reminder `.ics`; README screenshots; mobile screenshots in video |
| **Novelty & fairness** | 15 | Same daily event across unrelated skills; own-plan consistency; bounded Growth; monotone Anchor; Prism-gated uncertainty; no peer scoring; Proof Card grid | README “Fairness” section with formula + worked example; `/how-it-works`; video shows Season League story |
| **Sarvam integration depth** | 15 | 4 products load-bearing, each doing a job no generic LLM wrapper does: Saaras code-mix STT, 105B structured extraction/questions, Prism safety + probability tiers, Bulbul expressive voice; exact models, limits, fallbacks, costs shown | README “How Sarvam is used” table (calls, models, why, prompt/schema snippets), `api_usage`/receipts, architecture link |
| **Technical execution & reliability** | 15 | Working live link on real Android + iPhone; server-authoritative scoring; tests + CI green; duplicate/rate/upload guards; privacy/delete; graceful failure; no dead ends | Live demo + backup video; README tests/probe evidence; code + CI badge; `/api/health`; honest known limitations |
| **Demo & documentation** | 10 | 90 s video answered in first 10 s; judge can get to a scored proof in ≤2 min; README setup works from `.env.example`; architecture + decision record; demo account + seeded Crew | README “Try it in 2 minutes (judges)” + “Local setup”; video link at top; architecture diagram |
| **Research credibility & honest limits** | 10 | Cites why the design exists (Duolingo Friend Streak +22%, Wordle sharing, procrastination evidence, peer scoring unreliability); distinguishes reported vs measured; no overclaim; tester notes raw | README “Research basis” + “Day-0 probe results” + “What we do not claim” + tester quotes; plan.md link |
| **Total** | **90** | | |

**What full marks on the 90% requires in practice:** every claim is demonstrable in the live product or the repo; the track wording appears verbatim; the live demo works on a judge’s own phone; and the README is the one-stop judge pack. If the judge only reads README + watches 90 s video, every proxy criterion must still be visible there.

### 1.4 Closing the critic gaps (round-2 54.5/70; no claimed re-score)

| Dimension | Round-2 | Concrete move in these docs | Residual limit (state honestly) |
|---|---:|---|---|
| Mass appeal | 8.0 | Shared Proof Card + `/share/[cardId]` landing (now explicit `SHARE-01`), English-first copy, 2-min judge path, 11-language Ollie voice | P0 has no push notifications; daily return relies on in-app banner + `.ics` + Crew |
| Enthusiast pull | 7.5 | Before & After “Then → Now” comparison note via 105B-A (no extra call); deterministic Notebook transitions; numeric stats/practice log already P0 | Clips/photos, sparklines, dynamic OG image, Growth Report page stay P1 |
| Wow | 8.5 | 90 s demo owns voice → Ollie → Prism receipt → Proof Card → League upset; live phone run, warm caches, backup video | Live network latency can still slip; typed fallback + video mitigate |
| Fairness | 7.5 | League monotone in every proof score (exhaustive 7⁵ full + 158,340 full/Rescue cases); Baseline + first-two-scored Anchor; no peer scores; Vouch only resolves Prism tier; feed spoiler gate; partial minutes credited fairly | Prism calibration is on Sarvam benchmarks; thresholds provisional; verbal vs physical-skill edge remains audio-only P0 |
| Hard-to-fake | 7.0 | Audio SHA-256 replay guard; required Evidence quote and Struggle quote on Show the Struggle; Cold Recall pre-questions; Before & After re-test; Vouch needs stored Prism tiers; 2-flag void; one proof/day + upload caps | A persuasive bluffer can still fabricate audio; Vouch may rubber-stamp; no identity liveness check |
| 5-day feasibility | 7.0 | BFF architecture, one stateful dependency, 24-row P0 thin slices, 2-builder parallel lanes, Gate 2 voice freeze, no P1; 24 item count includes missing `SHARE-01` row | Solo builder is tight: ~60–75 focused hours; tests + real-phone debugging are the schedule risk |
| Sarvam fit | 9.0 | Four load-bearing products with exact contracts, fallback ladder, limits, cost/call; official SDK; Day-0 probes; usage logging | Real model behavior unknown until keyed probes; TTS persona/Accent quality must be auditioned |

---

## 2. Scope and release layers

The canonical scope is **P0 = 24 acceptance rows** (`product-spec.md` §12.1; `SHARE-01` added because Proof Card + landing was specified but missing from the acceptance table). Do **not** build P1 during build week. P0 is delivered in three layers:

| Layer | What must work | Gate |
|---|---|---|
| **A · Core loop** | Auth/consent, Crew create/join, onboarding (skill/ladder/plan/cue/language), Today, check-in + auto-Rescue, proof recorder + typed fallback, Saaras, Phase A, answer, Phase B Prism gating, receipt + grid, error/fallback/cost guards | **Gate 2: end of Day 2** — one real voice proof on physical Android + iPhone Safari from record to receipt in production |
| **B · League + share** | Daily board, Season League + Anchor/explainer/Most Improved, Vouch/Flag/void, Proof Card copy + `/share/[cardId]` | **Gate 3 AM: Day 3 midday** — seeded demo Crew shows standings, card, share link, Vouch |
| **C · Full P0** | Rescue flow, full streak/U-turn/Comeback/rest/Bonus, Skill tab stats/log/Notebook, Cold Recall pre-questions + Before & After fallback, Crew streak + members/invite, Crew feed spoiler gate + Cheer, reminders banner + `.ics`, delete account + analytics | **Gate 3 PM: end of Day 3** — complete P0 demo path green |

**Found-not-fixed list:** no P1 sneaks into P0; no fake scoring; no canned AI in the live demo. `DEMO_MODE`-style fixtures are allowed only for tests/demo Crew seeding (real stored data), never to fake live model output.

---

## 3. Work breakdown and ownership

### 3.1 Slices and estimates (thin P0)

| Slice | Deliverables (P0 IDs) | Key files / routes | Effort (person-h) |
|---|---|---|---:|
| **S0 Foundation** | Repo, CI, env validation, Supabase project/schema/migrations, seed script, health route, design tokens/layout, scoring pure modules + unit tests | `package.json`, `lib/env.ts`, `supabase/migrations/*`, `lib/scoring/*`, `tests/*`, `app/api/health`, `app/layout`, `globals.css` | 6–8 |
| **S1 Identity + Crew + Onboarding** | AUTH-01, CREW-01, ONB-01–03: auth/consent, profile trigger, create/join/leave (≤8, one active Crew), onboarding ladder 105B + fallback/cache, plan/if-then, ollie language | `app/api/auth/*`, `api/crews/*`, `api/onboarding/*`, `app/onboarding`, `components/ui`, `lib/authz.ts` | 8–10 |
| **S2 Proof + AI engine** | EVT-01, TRK-02 (check-in + auto-Rescue), PRF-01–05, PRF-06 (Vouch; Flag), SAF-01: recorder/typed fallback/drafts, upload hash/cap, Saaras, 105B-A, Prism-A, Bulbul TTS, answer, Prism-B, gating, receipt/grid, Cold Recall, Rescue/Bonus, Before & After note, error states | `components/recorder/*`, `components/proof/*`, `api/checkins`, `api/proofs/*`, `lib/sarvam/*`, `lib/ai/*`, `lib/scoring/{proofScore,gating}`, `api/events` | 14–18 |
| **S3 Tracker + calendar** | TRK-01, TRK-03, TRK-04, TRK-05: Today states, reminder banner, `.ics`, Rescue flow UI, streak/U-turn/Comeback/rest/Bonus rules, Skill tab (ladder, focus, numeric stats, log, Notebook), deterministic 2-min plan | `app/app/today`, `app/app/skill`, `api/reminders/ics`, `lib/scoring/{calendar,streak}`, `lib/services/ics.ts` | 7–9 |
| **S4 League + social** | LGE-01–02, CREW-02, FEED-01: daily board, Season League/explainer/Most Improved, Crew streak, members/invite, feed spoiler gate, Cheer, Vouch/Flag UI | `app/app/crew`, `components/crew/*`, `lib/scoring/{league,crewStreak}`, `api/crew/overview`, `api/proofs/[id]/witness` | 8–10 |
| **S5 Share** | SHARE-01: Proof Card modal, quote picker/custom moderation, copy text template, `/share/[cardId]` landing, card invalidation on void/delete | `components/share/*`, `api/proofs/[id]/share-card`, `app/(public)/share/[cardId]`, `lib/domain/shareCard.ts` | 4–6 |
| **S6 Safety + privacy + ops** | SAF-01/02 remaining: delete account cascade, rate limits, analytics whitelist, usage metrics, retention cron route, security headers, README privacy/limits | `api/account/delete`, `api/cron/retention`, `lib/services/usage.ts`, `scripts/metrics.ts` | 4–5 |
| **S7 Test + demo + submission** | Unit/integration/E2E, Day-0 probe evidence, real Crew pilot, seeded demo Crew, README, architecture/decision notes, 90 s video, backup, posts/updates/final submission | `tests/*`, `scripts/*`, `README.md`, video files, submission forms | 10–14 |

**Total:** ~61–80 focused person-hours. **2 builders × 4.5 days × ~8–9 h = 72–81 h** → all 24 P0 rows are tight-but-feasible; **solo** should expect to protect Layers A+B first and accept some C polish slipping, documented honestly as unfinished P0 rather than faked.

### 3.2 Ownership

| Owner | Builds | Also owns | Interfaces |
|---|---|---|---|
| **Builder A — backend/AI/platform** | S0, S1 server, S2 AI orchestration/gating/scoring, S4 server compute, S6, tests, CI, migrations, probes, metrics | Supabase/Vercel/Sarvam keys, deploy checks, seed script, cost/usage | `lib/contracts.ts` request/response types + API routes; publishes endpoint shapes |
| **Builder B — frontend/product/design** | S1 UI, S2 recorder/receipt, S3 screens, S4 boards/feed UI, S5 share pages; design system, mobile/responsive, accessibility | Demo script, video recording/editing, README screenshots, tester script, user-facing copy | Consumes `lib/contracts.ts`; mocks only at unit/story level, not in prod |
| **Sujal (lead/ops)** | Unblocks keys/accounts, runs official updates/posts/submissions, recruits real testers, approves product decisions and copy | Leaderboard 100/100 runbook, judge pack review, final Discord submission, public posting (only on explicit approval) | Checks gates, cuts scope when needed |

**Team of 4 only if available:** Builder C — QA + real-device/Playwright tests + test Crew coordination; Builder D — growth/video/README + Day-0 probe execution. Never add people without written file ownership.

**Working agreements:** trunk `main` is always the public judge link; short branches (`slice/s2-phase-a`) merged same day; commit/push before 22:00 IST every day; Deploy preview per PR; never commit `.env*`, keys, raw probe outputs with account IDs; use one shared `bun run verify` script (`tsc` + `vitest` + `next build`); content/copy strings live in one file where practical.

**Dependency graph:** `S0 → S1 → S2 → (S3, S4, S5) → S6 → S7`. Parallel start inside S2 once `S0` contracts exist: A builds adapters + gating; B builds recorder + receipt against `lib/contracts` fixture types. Add `SHARE-01` route early in S2 if B has spare cycles; it unlocks testing on Day 2.

---

## 4. Day-by-day schedule (IST; shift blocks if starting later on Day 0)

> Exact current clock is unknown; Day 0 below is written as **remaining-day blocks**. Hard rule: finish the Day-0 gate before sleeping, and never miss the 22:00 IST commit/push.

### Day 0 — Fri 25 Dec (today): probes, foundation, first leaderboard points

| Block | Builder A | Builder B | Gate / output |
|---|---|---|---|
| **0:00–0:45** Setup | Verify Indus key with one 105B/Saaras call and list served IDs (`GET /v2/models`), create Supabase project `ap-south-1` (Mumbai), create Vercel project `bom1`, create public GitHub repo with MIT license + README stub; configure `.env` (never commit) | Create design tokens + landing skeleton; repo `README` top (one-liner + T4 wording + "building in public" placeholder) | Repo public, services provisioned |
| **0:45–2:30** Probes | Run Day-0 script: Saaras 8 clips (≤28s, webm/mp4, code-mix), Bulbul 8 persona audition + 11-language smoke, 105B 20 structured JSON calls (ladder/Phase A/Cold Recall), Prism 30 labelled items + safety + U=1 rate. Record exact results and fallbacks in README table | Draft landing hero + "How it works" 5-step; capture Day-0 post #1 image (architecture sketch or landing screenshot) | Go/no-go sheet; fallback locked if any probe fails |
| **2:30–4:30** Foundation | `create-next-app` TS strict; install Supabase/SSR, Sarvam SDK, Zod, Vitest; `lib/env.ts`; migrations (all tables + constraints + RLS deny-all); `scripts/seed-demo.ts` skeleton; `health` route; `lib/scoring/{calendar,proofScore,gating,league,streak,crewStreak}`; unit tests incl. worked example + monotonicity | Design tokens/layout + mobile nav; auth/landing mock pages; component primitives; public `/how-it-works` content shell | `bun run verify` green; migrations applied |
| **4:30–6:30** If time remains | Auth/consent + Crew create/join + onboarding ladder endpoint (S1 start); draft feedback from probe findings | Onboarding form UI (skill/level, plan/cue, language); draft 3 concrete feedback items (request IDs, repro, expected vs actual) for Sujal to submit Day 1 | First vertical slice on preview; feedback draft |
| **Before 22:00** Leaderboard gate | Ensure `scripts/day0-probes.ts` (real Sarvam call) is committed and pushed to public repo | Finalise README one-liner/T4 + setup stub + probe table | **Commit #1 pushed**; **Started update submitted (5)**; **post #1 added (4)**; verify repo contains real API call + env example |
| **22:00–23:30** | Finish any S1 WIP locally; record open questions in issue/README notes | | Gate 0 checklist signed |

**Gate 0 (must pass before Day 1):** probes run and recorded (or fallback chosen); repo public with real Sarvam code; `.env.example` complete; scoring tests green locally; Supabase schema applied; Started update + post #1 submitted; daily commit pushed.

### Day 1 — Sat 26 Dec: identity, Crew, onboarding, Today shell

| Window | Builder A | Builder B |
|---|---|---|
| **08:00–13:00** | S1 server: signup/login/logout, profile trigger, consent 18+, rate limit auth, Crew create/join/leave RPC, capacity/one-active-Crew errors, onboarding ladder endpoint + cache + template fallback, plan/complete endpoints, authz helpers | Auth/landing pages (sign in/up, consent notice link), Crew gate (create/join + invite landing `/join/[code]`), onboarding 4 steps with saved draft, HTML validations, error copy |
| **13:00–18:00** | Integrate S1 with S2 contracts; `GET /api/app/bootstrap`; check-in endpoint + auto-Rescue rule; seed demo script first version; RLS/authz route tests | Today dashboard states (first day, rest, missed/paused, due, pending, done), responsive 360×640; reminder banner visual; header/Issue/Season/cutoff; CTA states |
| **18:00–21:00** | Run end-to-end text onboarding → Today on Vercel preview; connect domain/preview envs; start S2 Sarvam adapters (`sarvamai` SDK) + prompts + Phase A route scaffolding | Finish Today shell + Skill shell (ladder view) + Settings skeleton; fix mobile bugs from preview; identify and message 6–8 potential mixed-skill testers for Days 3–4 |
| **21:00–22:00** | Push **commit #2**; verify production deploy + `/api/health`; check leaderboard shows Started 5 and post #1 if approved | Post #2 (onboarding/tracker screenshots) after screenshots captured; send URL to leaderboard form |

**Gate 1 (Day 1 night):** A new user can sign up → create/join Crew → complete onboarding → land on Today in production; data saved; login/logout works; 18+ consent required; commit #2 pushed; post #2 submitted; product feedback submitted by 12:00 (fallback Day 2 20:00); 6–8 tester leads contacted. **Do not submit `Building` yet unless the core proof feature is actually working live.**

### Day 2 — Sun 27 Dec: voice core end-to-end (highest-risk day; scope freeze)

| Window | Builder A | Builder B |
|---|---|---|
| **08:00–12:00** | Sarvam adapters finalized: Saaras (phase proof + answer, retries), 105B-A with JSON Schema + substring validation + fallback, Prism-A/B batches + safety, Bulbul stream TTS, `api_usage` logging/cost, gating + scoring + persist receipt; upload route: MIME/size/hash/upload counters/storage; answer route; Cold Recall + Rescue/Bonus paths | Recorder component: MediaRecorder MIME negotiation, 10–28 s auto-stop, 8–15 s Rescue, 2 takes, playback, IndexedDB draft restore, typed fallback ≥20 words; Ollie question player; processing states; answer recorder/typed/"I don't know"; receipt + Proof 5 grid + feedback + Before/After note component |
| **12:00–16:00** | Joint integration on preview/prod: real voice proof on **Android Chrome and iPhone Safari**; fix Safari `audio/mp4`, duration, autoplay/user-gesture, signed URL playback; Vouch route minimal; verify receipt values only valid set; duplicate audio + cap errors | Same; test slow-network/connection-drop/draft recovery; polish errors; empty/loading/success states; accessibility labels + contrast; capture screen clip for post #3 |
| **16:00–18:00** | Verify one real full proof on production; then submit leaderboard update **`Building` by 18:00** (live link + repo + demo clip) | Post #3 clip + add URL by 15:00–16:00; confirm **real mixed-skill test Crew (4–6)** from Day-1 leads by evening: 2 min chat, collect Luma/registered emails, send `/join/[code]`; schedule Day 3 Baseline + Day 4 test |
| **18:00–20:00** | Submit **product feedback (10 pts) only if not already submitted Day 1** (fallback; specifics from probe findings); **commit #3** pushed | Seed helper: UI for demo Crew? Mostly A's script; B documents tester instructions and consent for quotes |
| **20:00–23:00** | Bug fixes only; **scope freeze**: no new features except completing P0 rows; write notes for Day 3; build `scripts/seed-demo.ts` full 4-member 4-day seeded data | Finish receipts; prep Day 3 League/Share UI shells against contract fixtures; **commit** if split; do not start P1 |

**Gate 2 (Day 2, hard):** on production, a signed-in user records a real 10–28 s proof on a physical Android Chrome and iPhone Safari, receives Ollie follow-up audio/text, answers, and gets a Prism-gated receipt with correct grid/checks in ≤ ~10 s p95 observed; typed fallback works; upload/duplicate caps enforced; commit #3 pushed; Building update + post #3 submitted; test Crew recruited by evening. **If Gate 2 slips:** cut only P0-C polish (not the core proof); keep working link + video fallback; move test Crew start to Day 3 evening; state cuts honestly.

### Day 3 — Mon 28 Dec: complete P0 loop, League, share, tracker, Crew

| Window | Builder A | Builder B |
|---|---|---|
| **08:00–13:00** | League + daily board + crew streak compute services; witness/flag route + void/share-card delete + recompute; share-card route + landing query; `.ics` route; delete-account route; metrics/usage script; Cold Recall + Before & After final server checks | Crew tab: Today board, Season League table + Most Improved / “How scoring works” explainer sheet, Crew streak card, members/invite sheet, feed with spoiler lock + Cheer/Vouch/Flag; Proof Card modal + `/share/[cardId]` landing; Today reminder banner + Download `.ics` |
| **13:00–17:00** | Integration fixes on prod; seed demo Crew with 4 members × 4 days matching spec §6.5; verify worked numbers render (Aisha 85.3, Rohan 78.5, Tanvi 75.3, You 69.5); Vouch/flag deterministic tests | Skill tab: ladder, focus, numeric stats, practice log, Notebook, 2-min plan; Merge/verify League + share + feed UI; mobile visual QA (360×640, 390×844) |
| **17:00–20:00** | Tester Cohort Day 3: testers get link, sign up, join Crew, complete onboarding, submit Day-3 Baseline (real voice or typed fallback); watch logs; fix blockers without changing scoring rules; capture latency | Capture real tester quotes/observations (raw notes, no leading questions); screenshots for post #4; record demo scenes; update README with tester notes so far |
| **20:00–22:00** | **Commit #4** pushed; production smoke after testers; verify share card public URL works logged-out; health + metrics | Post #4 (Proof Card + Season League) + add URL; prep Day-4 video storyboard; final P0 bug list |

**Gate 3 (Day 3 night):** all 24 P0 rows implemented against acceptance tests (automated or explicit manual evidence); demo Crew renders expected standings/card; tester Crew used Day 3 Baseline; share link works logged-out; commit #4 pushed; post #4 submitted; no open P0 blocker that would break the 90 s demo. **If something still fails:** freeze new work; fix only the 90 s demo path + data-loss/privacy bugs; list unfinished items in README limitations.

### Day 4 — Tue 29 Dec: test, freeze, polish, submit (deadline discipline)

| Window | Builder A | Builder B | Sujal / lead |
|---|---|---|---|
| **08:00–11:00** | Bug fixes from Day-3 tester notes; tester Crew Day 4 first ranked proof; verify Vouch flow with a seeded Needs Witness proof; run full unit/integration suite; verify delete-account cascade on a throwaway account; backups/seed check | Bug fixes UI; finish README sections (Sarvam table, scoring, setup, architecture link, probe evidence, tester notes, honest limits); capture final screenshots; verify copy text template | Real Crew Day 4 check; ask testers the fixed usability questions; record ≥80% comprehension / fairer / next-season counts; no leading |
| **11:00–12:00** | **CODE FREEZE** at 12:00; final `bun run verify`; ensure `main` builds production; verify all env/cron; run `scripts/metrics.ts`; central results table | Freeze README; run local setup from clean clone once (setup steps work) | Review judge pack: README top, demo path, demo credentials, links |
| **12:00–15:00** | Support final video recording: warm API, seed reset, check demo account + Crew, hover logs | Record 90 s live demo (2 takes max); edit captions; export 1080p/720p; fallback still frames? Use real recording only; upload unlisted/public video (YouTube/Drive link in README) | Do not allow new features. Decide final video take |
| **14:00–15:00** | Verify leaderboard state: commits 26/27/28/29 + 25 = 5 days; products selected; Started/Building approvals visible; feedback points | **Post #5** (live link + video + learnings) by 14:00 and add URL; check 1–5 approved | Re-check team form + Discord submission details; assemble final submission package (team, track T4, problem, repo, live link, video) |
| **15:00–16:30** | Final production smoke: `/`, signup→Crew→onboarding, demo login, share landing, `.ics`, delete test; keep Vercel deployment untouched during demo | Final walkthrough of README: fix typos/links; ensure docs referenced, sources included, env example accurate | **Submit final project via Discord by 16:30 IST** (confirmation screenshot); verify team form is complete |
| **16:30–17:00** | Hold deploy; verify `/api/health` and production build | Confirm README/video links match submission | **Submit `Shipped` update by 17:00 IST** (now true: final submission in + README + working link + video) |
| **17:00–21:00** | Incident-watch only: no migrations, no risky deploys; fix only judge-blocking bugs | On standby for video/link fixes in README | Confirm `Shipped` approval + leaderboard 100/100 at 20:00; 21:00 is internal buffer (hard cutoff midnight) |
| **After submit** | Keep link alive through judging; no code changes unless a judge-blocking bug (then ensure README accurate) | | |

**Hard external deadlines:** final submissions close **12 AM IST on 30 Dec** (midnight between 29 and 30 Dec). Internal runbook: **final Discord submission by 16:30 IST 29 Dec → `Shipped` update immediately after, by 17:00 IST**; 21:00 IST is the buffer. Leaderboard review has no coverage 12 AM–8 AM IST — never rely on late-night reviews.

---

## 5. P0 acceptance map (24 rows)

`Gate`: **G2** = Layer A by Day-2 gate; **G3** = Layer B/C by Day-3 gate. `Test` = primary evidence.

| ID | Feature | Gate | Primary test / acceptance evidence |
|---|---|---|---|
| AUTH-01 | Email/password auth + 18+ consent notice | G2 | Route tests: signup requires consent/18+, login/logout, auth rate limit; E2E |
| CREW-01 | Create/join Crew by link/code, max 8, one active Crew | G2 | Tests: 9th blocked, wrong/expired code, leave/rejoin, admin rotate code; E2E invite link |
| ONB-01 | Skill + 105B ladder (+ template fallback) | G2 | Unit/schema: 5×3 ladder; fallback path; cache; route timeout≤12s |
| ONB-02 | Habit plan + if-then sentence | G2 | Validation tests (≥2 days, 5–120 min, sentence ≤100), saved verbatim; UI E2E |
| ONB-03 | Ollie language + rhythm + baseline preview | G2 | Language allowlist; mic-denied → typed; baseline copy "first full proof sets baseline; next is ranked" |
| TRK-01 | Today dashboard states + reminder banner + `.ics` | G3 | Fake-clock unit tests: due only ≥preferred on scheduled undone; states; `.ics` snapshot test; E2E download |
| TRK-02 | Check-in minutes/note, auto-Rescue threshold | G2 | Unit: full_threshold=max(2,ceil(0.5×min_target)); below → Rescue, Show Up mapping 0/1/2 |
| TRK-03 | Rescue flow | G3 | Manual E2E: explicit & auto Rescue; micro-proof 8–15s; capped score; Consistency 0.5; not Baseline/board |
| TRK-04 | Streak/rest/U-turn/Comeback/technical pending/Bonus | G3 | Fake-clock unit suite from spec §6.6 incl. Season-boundary U-turn, rest neutral, Bonus excluded |
| TRK-05 | Skill tab: ladder, focus, stats, log, Notebook | G3 | Aggregates equal server values; every valid proof listed once; Notebook transitions deterministic; manual UI |
| EVT-01 | Issue/Season + 5 events; Cold Recall pre-questions; Before & After | G2/G3 | Calendar unit tests; Cold Recall live flow asks before recording; Before & After fallback when no Day-1 proof; comparison_note |
| PRF-01 | Recorder full 10–28s, Rescue 8–15s, 2 takes, MIME, typed, drafts | G2 | Real Android Chrome + iPhone Safari recordings (webm/mp4); auto-stop; draft survives reload; typed ≥20 words |
| PRF-02 | Saaras transcription (codemix, keyterms, single call) | G2 | Day-0 probe evidence + live route test; <8 words → re-record prompt (no miss); no chunking |
| PRF-03 | Phase A: 105B evidence/struggle quotes + follow-up + Prism safety; Bulbul TTS | G2 | Fixture/schema tests + real call: validated substrings, invalid quote → Needs Witness, text fallback when TTS fail |
| PRF-04 | Answer turn + Phase B Saaras + one Prism batch + gating | G2 | Gating matrix tests: U=1 neutral, U≥2 / invalid required quote / on_task fail → Needs Witness, safety rejected; only valid scores |
| PRF-05 | Receipt + Proof 5 grid + Ollie line + card gating | G2 | Component/E2E: grid order, score consistency, quotes only validated, no card unless scored; Before&After note |
| PRF-06 | Needs Witness: Vouch + Flag/void | G3 | Vouch uses stored top tiers & recomputes; 2 flags void (1 in 2-person Crew); unvouched 0 League/Consistency; void deletes share card + recompute |
| LGE-01 | Today board + Daily Champ | G3 | Unit fixtures: ranked full only, ties Explain→Evidence→shared; Baseline/Pending/Rest sections; E2E |
| LGE-02 | Season League formula + Anchor + explainer + Most Improved | G3 | Exact worked example (85.3/78.5/75.3/69.5), eligibility, ties, monotonicity (7⁵ full + 158,340 full/Rescue cases), Rescue included in Anchor at cap; explainer shows components |
| SHARE-01 | Proof Card copy + `/share/[cardId]` landing | G3 | Template snapshot (4-member `Beat 2/3 Crewmates?`; hidden skill; no audio/transcript); void → 404; quote moderation |
| CREW-02 | Crew streak scheduled denominator + members/invite | G3 | Thresholds 2–8, rest excluded, all-rest neutral, Bonus excluded; invite/leave/rename/rotate; UI |
| FEED-01 | Feed spoiler gate + Cheer + Vouch + Flag | G3 | Lock until today's proof submitted (no rest exception); feed payload empty when locked; cheer; vouch/flag; no Poke |
| SAF-01 | Moderation/injection, rate/cost guards, error states, fallback ladder | G2 | Route tests: caps, 402/429/5xx fallback, injection reject, body/MIME limits, AI_DISABLED, health; no dead ends |
| SAF-02 | Delete account + audio cleanup + analytics/request IDs | G3 | Throwaway account delete removes storage objects/auth/rows; analytics props contain no audio/text; metrics script |

---

## 6. Testing and validation plan

### 6.1 Day-0 blocking probes (today; must finish before locking scope)
Run `scripts/day0-probes.ts` with the real key; save the output summary (no keys/emails) into README table. Use exact targets and fallbacks from spec §13.1 / plan §6.8:
1. **Saaras 8 clips ≤28s** (English×2, Hindi/Hinglish×2, Tamil-English×2, Bengali-English×2; phone mic, some noise; webm + mp4): ≥80% key-term accuracy, p95 ≤3s, readable. Fail → shorter clips/explicit language/typed-first.
2. **Bulbul 8 persona audition** (English + one Indian language; native script; pace 1.1–1.25, pitch +0.2): pick English + one Indian default; smoke 11 language codes; p95 first audio ≤2s. Fail → companion persona/texture; English text fallback if a language voice is bad.
3. **105B structured JSON ×20** (ladder, Phase A quotes/follow-up/share quotes, Cold Recall questions; varied skills): 20/20 schema-valid after ≤1 repair; p50 ≤3s; quotes substring-valid; verify V2 structured outputs + `reasoning_effort: null` + `max_tokens`. Fail → model fallback `deepseekv4.1-flash-1214`/`glm5.3-flash` + simpler schema.
4. **Prism 30 labelled items** (English + code-mixed; Evidence/Explain/Struggle 0/1/2 + on_task/injection): ≥80% agreement; Needs Witness ≤20% after U=1 neutral rule; wrong-proof pass rate acceptable. Fail → lower thresholds / more neutral 1 checks; if unusable, 105B + witness (3 products), document honestly.
5. Secondary same day if time: scoring stability (same proof ×3 range ≤1.0), duplicate hash guard, monotonicity test, media capture, end-to-end latency, credit sanity (~₹0.85–1.20/proof), `.ics`.

**If no API key yet:** Day-0 probe is the blocking item; continue scaffolding/testing pure modules meanwhile, but do not claim probe evidence or submit `Started` (rubric requires real Sarvam API call in repo).

### 6.2 Automated tests
- **Unit (Vitest; CI required):** scoring/gating/calendar/league/streak/crewStreak/shareCard/duplicate per architecture §11.1; worked example vectors + exhaustive monotonicity; every valid score check.
- **Route tests:** every non-public route wrapped in `withRoute` rejects unauthenticated (401) and unauthorized (403: non-Crew, non-author, self-witness); auth/consent; Crew capacity/one-active; upload 3/day incl. discards; counter refund on server 5xx but not user failures; discard take releases active-proof index; duplicate audio 409; answer status guards; retry does not consume upload; profile/plan/focus validation; duplicate hash; Vouch stored tiers; 2-person flag threshold; void share-card deletion; delete-account cascade; `.ics`; feed lock; custom quote rejection. Sarvam HTTP stubbed in CI only (never in production); fixtures anonymized.
- **Build gate:** `bun run verify` = `tsc --noEmit` + `vitest run` + `next build`; green before merging to `main`; no direct commits to `main` after Day 3 except docs/seed/fixes on Day 4 (still verified).
- **Playwright optional:** run only on real deployed preview with demo account and typed fallback for smoke (signin → Today → checkin → typed proof → receipt; Crew page; share page). If time-constrained, manual script + route tests are mandatory.

### 6.3 Real-device and real-tester validation
- **Physical devices:** Chrome Android + Safari iOS (16.4+), plus desktop Chrome/Safari. Record OS/browser/device/date for: mic permission allow/deny, 28s proof auto-stop, 15s Rescue, playback, upload, receipt, share/copy, `.ics` open. Test one low-bandwidth/throttled run and one connection drop during upload (draft recovery).
- **Tester Crew (recruited Day 2 evening):** 4–6 mixed-skill testers; Day 3 Baseline; Day 4 first ranked proof. Ask fixed questions: “Who is winning and why?” (target ≥80% explain quality + consistency vs raw score); “Would this feel fair compared to Duolingo leagues?” (≥80% fairer/more motivating); “Would you want a next Season?” (≥75%: ≥3/4, ≥4/5, ≥5/6); “One thing that felt unfair”; plus record first-proof completion without help and any errors. Raw quotes/notes in README (with consent); never extrapolate to 30-day retention.
- **Demo dress rehearsal:** run the 90 s script twice on production with the seeded Crew; measure Ollie audio start and receipt; warm APIs; verify backup video; record actual latency in README. Do not run Cold Recall live in the demo.

---

## 7. Judge pack and demo

### 7.1 README structure (the one-stop judge pack)
1. **One-liner, track (T4 wording), live link, 90 s video, repo, screenshots.** 2. **Try it in 2 minutes (judges):** demo account email/password (if seeded), Crew invite/demo path, supported devices, 90 s script. 3. **What it is / how the daily loop works / 5 events.** 4. **Scoring + fairness**, worked example table (85.3/78.5/75.3/69.5), monotonicity note, anti-gaming. 5. **How Sarvam is used:** 4-product table, exact endpoints/models, example prompt/schema snippets, limits/timeouts, fallbacks, cost table, `api_usage` evidence. 6. **Architecture + repo map + local setup** (`bun install`, env, migrations, seed; tested from a clean clone) + links to `research/architecture.md` / `/how-it-works`. 7. **Day-0 probe results:** measured numbers, what passed/failed, what fallback we chose. 8. **Real tester notes** (raw quotes/counts, n=4–6). 9. **Privacy/safety/DPDP, limitations, P1/P2, sources.** Keep it scannable; judges may spend minutes, not hours.

### 7.2 90-second demo (already specified in plan §6.5; execution rules)
- Seed `Hostel Crew` with 4 members, 4 days of proofs; live Day-5 “Before & After” on a real phone; pre-warm API; live part = one proof + Ollie follow-up + answer + receipt + Proof Card + League + share landing. Have a recorded backup video. No fake/canned scores. Rehearse with timer; if live segment exceeds ~6 s per turn use typed fallback or cut to the next pre-warmed screen.
- Judge follow-up path: README live link → `/how-it-works` → `/share/<seeded-card>` → demo login → Crew League. `research/architecture.md` and `research/implementation-plan.md` are public docs too; link them from README.

---

## 8. Risk register and pre-agreed responses

| Risk | Trigger | Pre-agreed response |
|---|---|---|
| No API key / key fails | Day 0 | Cannot run probes or claim Started; do foundation/tests; escalate to Sujal; never fake keyed evidence |
| Prism calibration fails/low pass | Day 0 probe 4 | Lower thresholds / more neutral-1 per spec; if unusable, 3 products: 105B + witness + say so; update readiness honestly |
| 105B structured output unreliable | Day 0 probe 3 / runtime | Retry→fallback `deepseekv4.1-flash-1214`; simpler schema; Phase A failure → Needs Witness path |
| Safari `audio/mp4`/duration/autoplay | Day 2 | Test real iPhone early; `playsInline`, play after gesture; typed fallback; if unsupported browser, state device support (Chrome Android primary, Safari 16.4+) |
| Day-2 gate slips | Day 2 18:00 | Cut only polish; keep auth→onboarding→Today→proof→receipt working; test Crew starts Day 3 evening; no P1; document unfinished P0 honestly |
| Latency > target on demo network | Day 3/4 rehearsal | Warm APIs + caches, pre-recorded backup video, typed fallback; keep single Prism batch and parallel Phase A; do not add model calls |
| Credits/budget | Any | Track via `scripts/metrics.ts`; `AI_DISABLED=1` kill switch; catch 402 banner; stop exploratory calls; budget ≤₹250–400 |
| Reviewer/leaderboard delay | Day 4 | Submit Building by Day 2 18:00, Shipped by Day 4 17:00, posts by 14:00, no reviews 00–08 IST; check leaderboard 20:00; escalate in Discord only if missing after review window |
| Testers don't show | Day 2 night | Recruit 6 to get 4–5 active; DM reminder at preferred time; have backup hostel/classmate Crew; report real n even if 3 |
| Critical bug at 18:00 Day 4 | Any | No risky deploy after 18:00; Vercel instant rollback; recorded backup; fix only if judge-blocking and verified |
| Name/domain collision | Day 0 | “Proofday” provisional; no trademark search done; use `proofday.vercel.app`; avoid spending build time on naming |

---

## 9. Submission checklist (29 Dec, IST)

- [ ] **Final Discord submission** (not the website update form) by **16:30** (then submit the `Shipped` leaderboard update by **17:00** once submission is confirmed): team members (≤4, all registered on Luma), project name, track **T4 Learn a New Skill**, problem statement, public repo URL, live link, 90 s demo video link, README pointer; run twice for field accuracy; keep confirmation screenshot.
- [ ] **Team form** (from Discord, 1–2 days before end) filled and verified by 20:00 Dec 28–29 with same team name/emails.
- [ ] **Leaderboard 100/100 confirmed visible** before midnight: Started/Building/Shipped approved (25), 3+ products counted (30), commits on all 5 days (15), 5 posts approved (20), feedback counted (10). Check final points at 20:00–22:00.
- [ ] **Live smoke from a fresh browser + phone:** `/` → signup → Crew → onboarding → Today → typed proof (or demo account) → League → share landing logged out → `.ics`; `/api/health` ok.
- [ ] **Repo hygiene:** public, README judge path, `.env.example` complete, no secrets (search `git log`/files for `sk_`/keys), setup steps tested from clean clone, daily commits 25–29 visible, tests green, license, sources.
- [ ] **Evidence in README:** Day-0 probe results, real tester raw counts/quotes, latency/cost numbers, known limitations, architecture/diagram links, demo creds.
- [ ] **Backup:** 90 s video playable from a second device/link; seeded demo account reset; Vercel rollback URL known; credits remaining >₹300.
- [ ] **Do not:** make new feature commits after 12:00; fake tokens/stats; submit P1 claims; leave `.env` or service keys in git; miss the 12 AM cutoff.

---

## 10. After the hackathon (do not start during build week)

P1 backlog in priority order: dynamic OG image / generated card image; optional clip/photo evidence; Web Push via Cloudflare Worker Cron + VAPID; email reminders; sparklines; Growth Report page/card; Poke; milestone verification; 1v1 Duels; Mayura cross-language feed; Dictate check-in parsing; Document AI notes import; admin review + flag appeal; JSON export; Google OAuth; badge page. Treat every P1 as post-submission only; if judges ask, describe it as roadmap with honest limits.

---

*End of implementation plan. Pair with [architecture.md](architecture.md) for exact contracts and [product-spec.md](product-spec.md) for canonical behaviour.*
