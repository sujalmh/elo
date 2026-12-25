# Proofday — Functional & Feature Specification (v2, post-critique)

> **REFERENCE ONLY — NOT FINAL.** Detailed defaults and small decisions kept from planning; not commitments. The main plan is [feature-plan.md](../feature-plan.md). Where this detail conflicts with the main plan or with what the live build shows, the main plan / build decision wins.

**Date:** 25 Dec 2026 (IST) · **Status:** research + product definition only; no app code written.
**Naming & language decision:** earlier drafts used Hindi/Hinglish names; these are removed. Product, UI and feature names are **English-first and India-neutral**. Proofs can be spoken in any of 23 Saaras languages and Ollie can reply in 11; Hindi/Hinglish is an option, never the default identity.
**Companion docs:** [feature-plan.md](../feature-plan.md) (main plan) · [plan.md](plan.md) · [architecture.md](architecture.md) · [implementation-plan.md](implementation-plan.md) (all reference only). **Detailed reference for behaviour, screens, scoring, data and acceptance defaults — not final.**
**Review status (25 Dec 2026):** Round-1 independent Gemini Helium critics: 47.5/70 and 48.5/70 ("FIX FIRST") → v2 fixes below. Round-2 Gemini Helium critic: **READY TO BUILD, 54.5/70** (+7.0); its final scoring, rubric and schema fixes are applied in this version. No further critique cycle before building.

**What changed in v2 (after three Gemini Helium critic passes: two independent round-1 passes and one round-2 pass):**
1. Scoring is split into **three observable performance checks** (Evidence, Explain, Struggle → Proof Score) plus a **derived Growth tile**; Growth is no longer double-counted.
2. **Baseline = the first valid full proof of each Season** (not two proofs), included in Proof Quality; ranking starts with the next full proof.
3. **League weights are 5% Growth + 55% Proof Quality + 40% Consistency**, with a starting anchor (after two scored proofs exist, `mean(Baseline, first two scored proofs after Baseline [full or Rescue capped]) − 0.5`) that makes deliberate early sandbagging unprofitable; the largest Growth Index earns the separate **Most Improved** badge.
4. **Rescue now counts in Proof Quality and Growth at its capped score (≤6.0)**, closing the "freeze a lucky average with Rescues" loophole.
5. **Two-phase AI pipeline** (Phase A proof → question/safety; Phase B answer → Prism tiers) replaces the impossible "everything in parallel" flow; **Cold Recall asks its 2 questions before recording**.
6. **Audio caps: full 10–28s, Rescue 8–15s** — one Saaras REST request, no WebM byte-splitting.
7. **Gating no longer compounds**: per-check uncertainty marks one tile neutral (❔ with value 1); only two or more uncertain checks, `on_task` failure, or a missing/invalid required quote block a proof as **Needs Witness** (one-tap Vouch; Flag rules deterministic, no admin queue).
8. **Crew streak denominator = members scheduled that day** (planned rest handled fairly; all-rest day is neutral).
9. **P0 is ~40% smaller**: in-app reminder + `.ics` instead of Web Push/Cloudflare Cron; copyable Proof Card + landing instead of dynamic OG image; no Poke, Growth Report page, sparklines, milestone verification or multi-flag admin review in P0.
10. **Round-2 critic fixes (final):** Anchor now averages Baseline with the first two scored proofs after Baseline (full or Rescue capped) minus 0.5, so League Score is monotone in every proof score including Rescue mixes (early sandbagging can never help); Rescue/Bonus define Explain as "explains why"; unvouched Needs Witness proofs earn 0 Quality/Growth/Consistency until Vouched (retroactive if before the Season freeze); worked example reconciles Consistency 0.80 as partial-target minutes (not a missed day); schema adds `recall_questions_json`, `source_proof_ids`, `re_record_used`, `attempt_no`, upload counters and `void`; invalid/missing required quote always → Needs Witness; only Evidence (plus Struggle on Show the Struggle) requires a quote; Proof Card footer says `Crewmates`; tester targets match 4–6 testers; stale strings removed.
11. Cleaned all remaining Hinglish UI strings, impossible example scores, schema gaps, citations and typos.
12. **Build-readiness pass (25 Dec 2026):** added `SHARE-01` to P0 (Proof Card + `/share/[cardId]` were specified but missing from the acceptance table → P0 now **24 items**); added deterministic audio-hash replay guard (`audio_sha256`), Before & After `comparison_note` via 105B-A; clarified the BFF access model (deny-all RLS, all data through Next.js server routes, keys server-only). Full system design: [architecture.md](architecture.md); execution: [implementation-plan.md](implementation-plan.md).

---

## 0. One page

**Proofday (working title) is a skill-and-habit tracker for small friend groups where members learning completely different things compete on the same daily practice event, verified by short voice proofs an AI learner cross-examines, and ranked by verified quality + consistency + a bounded improvement bonus — not XP.**

| Item | Decision |
|---|---|
| Primary user | Indian students / early professionals (18–27) in tight groups (hostel, exam study circle, builder friends, gym/run friends) |
| Unit of competition | **Crew** — private friend group of 2–8, each on their own skill; one active Crew per user |
| Input | 10–28s voice proof (Rescue 8–15s), any of 23 Saaras languages; typed fallback |
| Daily ritual | Reminder/cue → 10–28s proof → Ollie's follow-up → score + Proof 5 grid → share **Proof Card** / listen to Crew |
| Tracker core | one active skill, 5-level AI ladder, weekly plan, if-then cue, check-ins, forgiving streak, practice log, evidence archive, Ollie's Notebook, reminders |
| Competition | **Proof Day** = 04:00–03:59 IST; **Issue #** = global day index since 25 Dec 2026; **Season** = 5 Proof Days; events cycle in fixed order |
| Scoring | **Proof Score 0–10** = `(Evidence + Explain + Struggle) / 6 × 10`; Show Up and Growth are separate grid tiles; League = 5% Growth + 55% Proof Quality + 40% Consistency |
| AI stack | Saaras v4 (STT), Sarvam 105B (`sarvam-105b`, `sarvam-105b-conversations`), Prism (calibrated gates), Bulbul v4 Flash (Ollie voice) |
| Track | **T4 Learn a New Skill** (primary); T5 parked; Open Initiative backup |
| Platform | mobile-first responsive PWA; Android Chrome + iPhone Safari; desktop usable |
| MVP testers | one real mixed-skill Crew of 4–6 on Days 3–4 + seeded demo Crew; no public launch required |
| Non-goals (v1) | native apps, full-duplex realtime calls, video-AI scoring, voice cloning, money stakes, DMs, global public feed, clinical claims |

**Core loop (user view):** pick a skill + practice plan → get ladder → every day see today's event → practise → prove it in ≤28s → answer one Ollie question → get a Proof Score and 5-tile grid → streak/tracker update → share Proof Card or listen to Crew → Season League and (P1) Growth Report.

**Definition of done for the hackathon**
1. A new user can sign up, create/join a Crew, onboard, and submit a voice proof end-to-end on a physical phone in production.
2. The proof returns a Prism-gated score, 5-tile grid, Ollie voice follow-up + answer turn, and writes to tracker, streak and Crew boards.
3. A Proof Card generates copyable text + a working `/share/[cardId]` page; a shared link opens today's event for a recipient.
4. One real mixed-skill Crew (4–6), recruited by Day 2 evening, uses it on Days 3–4 (2 test days); tracker, League, Needs Witness/Vouch and reminders work; numbers are instrumented.
5. README + working link + 90s backup video submitted via Discord before 12 AM IST on 30 Dec (29 Dec is the last full day; target Discord submission by 16:30 IST 29 Dec, then submit the Shipped leaderboard update by 17:00 IST; 21:00 IST is the internal buffer).

---

## 1. Research conclusions that determine functionality

| Evidence | What it forces in the product |
|---|---|
| Habit/health apps leak: median **70% of users discontinue a health app within 100 days** (Kidman et al., JMIR, 18 Dec 2024) | Tracker cannot be a checklist; needs a small daily ask, evidence, social nudge, forgiving streak |
| Duolingo learners with ≥1 Friend Streak are **22% more likely** to complete the daily lesson (Duolingo, 20 Sep 2024) | Daily social ritual in a small private Crew, not a giant leaderboard |
| Streak forgiveness works: streak freezes raised daily active learners **+0.38%** without more days off (Duolingo, 31 Jan 2022); **15.4M learners revived a lost streak** in June 2026, ~8M with no active streak (Duolingo Q2 2026 letter) | U-turn, planned rest days, Comeback badge; no public missed-day wall |
| Procrastination is short-term mood repair/present bias (Sirois & Pychyl, 2013); predicted by task aversiveness, delay, low self-efficacy, impulsiveness (Steel, 2007); implementation intentions **d = .65** (Gollwitzer & Sheeran, 2006); progress monitoring **d = .40** (Harkin et al., 2016) | If-then cue, 2-min Rescue, Ollie nudge with one tiny action, visible progress, no shame |
| LLM judges need one-dimension-at-a-time rubrics, grounded evidence, quote validity checks, human calibration and an uncertainty outcome (ACL 2026 evidence-grounded judging; MLflow judge calibration, 2 Dec 2026) | Three observable checks only; server-validated quotes; Prism gates; Needs Witness |
| Prism's calibration is measured on Sarvam's benchmarks, **not on Proofday's rubric**; Indian-language answers clear a 0.9 threshold far less often (docs: 68.5% English vs 38.4% Indian languages) | Thresholds are provisional; per-tile uncertainty instead of all-or-nothing; Day-0 calibration before locking |
| Single peer grades are unreliable (ICC ≈ .22, Springer 2024) and biased by friendship (+0.164 points, T&F 2025) | Peers never score; Vouch only resolves uncertain AI tiers; Flag is deterministic |
| Audio-only scoring rewards articulate conceptual talkers over physical skills (guitar form, gym, cooking); "proof" cannot mean verified physical performance | Product language: **proof of understanding + consistency**, not proof of physical form. Clips/photos are P1 evidence, Clef only a Day-0 experiment |
| Duolingo's leagues rank all courses by XP; its own FAQ says competitors may be on other courses; users complain | No XP or volume; compare the **same event rubric + own plan consistency + bounded growth** |
| Wordle: 4.2B solves in 2025, **46 shares/second**; Contexto: **90%** discovered via friend/social and people "play it because they have someone to talk to" | Spoiler-free **Proof Card** with shared event line + 5-tile grid + one quote; link opens today's event for the recipient |
| India is voice-first (WhatsApp ~7B voice notes/day globally) with **250M+ code-mix speakers**; **62%** fear accent hurts English scores; HiACC shows code-mixed ASR is 30–50% harder | Voice proof in any Indian language; **no accent scoring**; English-first UI; Ollie voice optional in 11 languages |
| Live wall (25 Dec): AI tutor/viva builds and "2-minute action" T5 agents already appeared; most stacks use 105B+Saaras+Bulbul+Prism | Lead with **tracker + fair cross-skill Season League + proof**, not "AI kid" or "2-min rescue"; keep T4 |
| DPDP Rules 2025: standalone plain-language notice, itemised data/purpose, easy consent withdrawal, erasure, parental consent for children (Rules 2025; core obligations take effect May 2027 per phased timeline) | 18+ only; in-product consent notice; delete/withdraw; short audio retention; no children's data; notice in English now, multilingual notices before full compliance |
| Vercel Hobby cron runs once/day; Cloudflare Workers Cron free allows 5 triggers, every minute, UTC | P0 ships in-app due reminder + `.ics`; Web Push via Cloudflare Worker Cron is P1 (see §8) |

---

## 2. Users, jobs and success

**Primary persona:** "Riya, 20, hostel student, learning guitar (or UPSC/coding/Tamil) and wants to practise daily; her friends are learning four different things; they already share voice notes and tease each other." Secondary: early-career friends (22–27) learning English speaking, coding, cooking, dance, gym.

**Jobs to be done**
1. **Track:** "Show me what I actually did this week and whether I'm improving, without spreadsheets."
2. **Start:** "Get me over the starting hump and back after a missed day without guilt."
3. **Prove:** "Let me show real evidence of practice in under a minute without typing an essay."
4. **Compete fairly:** "Let me compete with friends even though our skills and levels are nothing alike."
5. **Share identity:** "Give me a spoiler-free stat I'm proud to drop in the group chat."

---

## 3. Vocabulary and domain model

### 3.1 Vocabulary

| Term | Meaning |
|---|---|
| **Proofday** | Product name (English working title): a daily proof ritual for any skill |
| **Crew** | Private friend group, 2–8 members; one active Crew per user in v1 |
| **Proof Day** | 04:00:00–03:59:59 IST next day |
| **Issue #** | Global day index since 25 Dec 2026 = Issue 1; same event for every Crew that day |
| **Season** | 5 Proof Days = Issues 5k+1…5k+5; one Baseline, one U-turn and one League per Season |
| **Event** | Fixed order by Season day: 1 Teach It, 2 Show the Struggle, 3 Cold Recall, 4 Remix, 5 Before & After |
| **Ollie** | AI learner (fictional kid character); asks follow-ups, never shames |
| **Baseline proof** | First valid **full** proof of the Season; sets Baseline Score; not ranked on Daily board; included in Proof Quality |
| **Ranked proof** | Any scored proof after the Baseline (full, or Rescue capped ≤6.0); Daily board ranks full ranked proofs only |
| **Proof Score** (Performance Score) | 0–10; `(Evidence + Explain + Struggle) / 6 × 10`, rounded to 1 decimal. Possible values: 0.0, 1.7, 3.3, 5.0, 6.7, 8.3, 10.0 |
| **Proof 5 grid** | 5 tiles: Show Up + Evidence + Explain + Struggle + Growth; 🟩=2, 🟨=1, ⬜=0, ❔=uncertain tile (counted as 1) |
| **Show Up** | 2 = full proof with minutes ≥ target; 1 = full proof with ≥ half target but < target, or Rescue; 0 = none |
| **Evidence** | Specificity/concreteness of the practice evidence (0–2) |
| **Explain** | Answers Ollie's follow-up; or explains why with a reason (Rescue/Bonus, no follow-up); or (Cold Recall) accurate recall (0–2) |
| **Struggle** | Names a genuine current gap/error and what to try (0–2) |
| **Growth** | Derived 0–2 tile comparing today's Proof Score with the member's own rolling reference; display only, never used in formulas |
| **Rescue** | "Not in the mood" 2-min version: 2+ min log + 8–15s micro-proof; Proof Score capped at 6.0; counts in Quality/Growth at capped score; not on Daily board; never Baseline |
| **U-turn** | One streak repair per Season for a missed scheduled day |
| **Needs Witness** | ≥2 checks uncertain, `on_task` failed, or a required quote is invalid/missing → Show Up and streak provisional only; excluded from Daily board, Proof Quality, Growth, Consistency and League until a Crew-mate taps **Vouch** (if never Vouched, League credits stay 0; if voided, all credit is lost) |
| **Vouch / Flag** | Crew-mate actions on a proof: Vouch resolves Needs Witness (uses stored Prism top tiers); Flag is a safety/authenticity report (two flags from distinct members void; in a 2-person Crew one flag from the other member voids) |
| **Cheer / Poke** | Cheer = reaction (P0); Poke = one friendly nudge per member per day (P1) |
| **Proof Card** | Shareable daily stat: copyable text (P0) + optional image/OG (P1) |
| **Growth Report** | Season-end review page (P1); P0 shows final standings + simple summary |

### 3.2 Entities (logical schema — Zod + Postgres; BFF + deny-all RLS)

| Entity | Key fields (MVP) | Notes |
|---|---|---|
| `users` | `id`, `email`, `display_name`, `ollie_lang` (`en-IN` default), `timezone` (`Asia/Kolkata` only v1), `consent_at`, `onboarded_at` | 18+ confirmation stored; UI English-only in v1 |
| `crews` | `id`, `name`, `code` (6-char uppercase), `timezone`, `created_by`, `created_at` | max 8 members; `/join/[code]` |
| `crew_members` | `crew_id`, `user_id`, `role` (`admin`/`member`), `joined_at`, `active` | unique active membership per user |
| `skills` | `id`, `user_id`, `name`, `declared_level` (`new`/`some`/`comfortable`), `ladder_json`, `focus_milestone`, `active` | one active skill/user in v1; ladder = 5 levels × 3 can-do statements |
| `habit_plans` | `id`, `skill_id`, `days_of_week` bool[7], `minutes_target` (5–120), `preferred_time`, `if_then_text`, `cue_after`, `cue_place` | if-then sentence built from fields at onboarding |
| `proof_days` | `user_id`, `proof_date`, `issue_no`, `is_scheduled`, `state` (`open`/`done`/`rest`/`paused`/`missed`/`technical_pending`), `checkin_id`, `u_turn_applied` | unique (user_id, proof_date) |
| `checkins` | `id`, `user_id`, `skill_id`, `proof_date`, `mode` (`full`/`rescue`), `is_bonus`, `re_record_used`, `logged_minutes`, `log_note`, `showup` (0–2), `created_at` | Unique `(user_id, proof_date)`; Bonus is `is_bonus=true` on a rest day (mode `full`); `re_record_used` is authoritative for the one re-record (proof rows mirror it); Rescue auto-derived when minutes < full threshold |
| `proofs` | `id`, `checkin_id`, `user_id`, `crew_id`, `issue_no`, `proof_date`, `event_type`, `is_baseline`, `is_bonus`, `is_rescue`, `attempt_no`, `re_record_used`, `status`, `error_code`, `audio_path`, `audio_seconds`, `audio_sha256`, `transcript`, `transcript_lang`, `recall_questions_json`, `source_proof_ids`, `question_text`, `question_native`, `question_audio_path`, `answer_transcript`, `answer_audio_path`, `phase_a_json`, `quotes_json`, `prism_json`, `performance_score`, `checks_json`, `grid_json`, `growth_tile`, `share_quotes`, `vouched_by`, `flag_count`, `model_ids`, `request_ids`, `created_at`, `scored_at` | status includes `draft` and `void`; see §6.7 for status machine; answer-audio uploads do not count toward the proof-upload cap |
| `upload_counters` | `user_id`, `proof_date`, `proof_audio_uploads` (0–3), `updated_at` | server-side check before every proof-audio upload; includes discarded/re-recorded takes; excludes answer audio and server-side failures/auto-retries |
| `witnesses` | `proof_id`, `user_id`, `action` (`vouch`/`flag`), `created_at` | author cannot vouch/flag own; one Vouch resolves; two distinct flags void (one in a 2-person Crew) |
| `notebook_entries` | `id`, `user_id`, `proof_id`, `title`, `status` (`learned`/`retained`/`needs_relearning`), `created_at`, `updated_at` | Ollie's Notebook |
| `share_cards` | `id` (opaque `card_id`), `proof_id`, `user_id`, `card_quote`, `skill_visible`, `created_at` | public landing snapshot; no audio; deleted/invalidated when its proof is voided or deleted (`/share/[cardId]` stops resolving) |
| `reactions` | `proof_id`, `user_id`, `kind` (`cheer`/`poke`), `created_at` | Poke = P1; one Poke/member/day |
| `push_subscriptions`, `reminder_jobs` | P1 only (Web Push / email) | unused in P0 |
| `growth_reports` | id, user_id, crew_id, season_no, stats_json (P1 page) | P0 uses computed standings + summary |
| `analytics_events` | `id`, `user_id?`, `name`, `props_json`, `created_at` | append-only; no audio/text in props |

**Proof status machine:** `draft → uploaded → transcribing → phase_a → [awaiting_answer →] scoring → scored | needs_witness | rejected | failed | void`; Cold Recall, Rescue and Bonus skip `awaiting_answer`; `needs_witness → scored` on Vouch; `scored | needs_witness → void` when the Flag threshold is reached; `rejected | void → draft` allows one re-record before the day cutoff if time remains (sets `re_record_used`); `failed` (technical) retries up to 2 automatically. A voided proof's `share_cards` row is deleted and its `/share` link stops resolving; boards/streak recompute.

**Proof row notes:** `attempt_no` = ordinal submitted proof-audio upload for the Proof Day (1–3, matching `upload_counters`); `audio_sha256` = SHA-256 of proof audio bytes (replay guard); `re_record_used` = snapshot of the single post-`void`/`rejected` re-record allowance (authoritative value on `checkins.re_record_used`); `error_code` = machine code for failed/rejected/void reasons; `recall_questions_json` = Cold Recall pre-questions + expected facts; `source_proof_ids` = earlier scored proofs referenced by Cold Recall or Before & After.

**Member ranking state (per Season):** `unplaced` (no valid full proof yet) → `baseline_set` (first valid full proof scored; next full proof is ranked) → `ranked` (has ≥1 ranked full proof; appears on Daily board when a full ranked proof is submitted and in Season League). Rescue does not advance this state but counts in Quality/Growth once ranked.

---

## 4. Information architecture & navigation

**Public (no auth):** `/` (landing + login), `/share/[cardId]` (Proof Card landing), `/join/[code]` (invite → auth/onboarding).
**Authenticated app (4 bottom tabs on mobile):** **Today** (`/app/today`), **Crew** (`/app/crew`), **Skill** (`/app/skill`), **Settings** (`/app/settings`).
**Full-screen flows:** onboarding, check-in/recorder, witness/vouch review, (P1) Growth Report.
**Primary persistent CTA on Today:** **“Start today's Proof”** → check-in; after submit → **“Share Proof Card”**.

```text
Auth → Create/Join Crew → Onboarding (Skill → Ladder → Plan + If-Then → Language/Permissions → First Proof)
Today ──► Check-in (minutes) ──► [Cold Recall: Ollie's 2 questions first] ──► Recorder ≤28s ──► Phase A (Ollie question + voice) ──► Answer 10–20s ──► Phase B (Prism) ──► Receipt ──► Share / Crew feed
  │                                                                                                                     └─ Needs Witness → Crew Vouch / Flag
  ├─ "Not in the mood?" → Rescue (2+ min, 8–15s micro-proof, score ≤6.0, consistency 0.5)
  ├─ Reminder banner (when due) + Download .ics
  └─ Streak strip (done / rest / paused / missed / U-turn / Comeback)
Crew tab: Today board · Season League · Crew streak · Feed · Members/Invite
Skill tab: Ladder · Focus milestone · Stats · Practice log · Ollie's Notebook · 2-min plan
Settings: profile · Ollie language · Reminder/.ics/display name · leave Crew · privacy/delete · scoring explainer
```

---

## 5. Screen-by-screen functional specification (P0 unless marked)

### 5.1 Auth, consent & invite/share landing
- **Sign in/up:** email + password (Supabase Auth); Google OAuth optional (P1). Signup: email, password, display name; standalone plain-language consent line (what data, purpose, retention, withdrawal via delete, 18+ checkbox) with link to Data & Privacy notice. Sign-in success → Crew gate.
- **Invite `/join/[code]`:** shows Crew name, member count, “How it works”; auth/onboarding → auto-joins. Crew full (8) → message + option to create a Crew. Onboarding errors are human-readable.
- **Public share landing `/share/[cardId]`:** read-only Proof Card (event, score, grid, quote, sharer's display name, optional skill), CTA **“Play today's Proof”**; never exposes audio/transcript; CTA → auth → onboarding. Guest-first capture is P1.
- **Acceptance:** invite joins the right Crew; 9th member blocked; consent timestamp stored.

### 5.2 Create / Join Crew
- Create: name (2–24 chars), generated code/link, copy/WhatsApp share text; creator = admin; timezone fixed `Asia/Kolkata` in v1.
- Join: link or 6-char code.
- Constraints: 2–8 members; one active Crew per user (leaving requires confirmation; leaving ends access; user's own proofs/stats stay in their account, Crew can no longer see them; user can create/join another Crew). Admin can rename and regenerate code (P1: remove member).
- **Acceptance:** capacity enforced server-side; new member sees members' names/skills but no proofs until they submit today's proof.

### 5.3 Onboarding (target ≤90 seconds before first proof)
| Step | Content & actions | Rules / states |
|---|---|---|
| 1. Skill | Pick from suggestions (Guitar, Coding/Python, UPSC, Spoken English, Tamil, Gym, Dance, Cooking, Finance, Drawing, Singing, custom ≤40 chars); level chips **“New to this” / “Know a little” / “Comfortable”**; tap **“Build my ladder”** | 105B generates 5 levels × 3 can-do statements + example + 3 cheat-sheet examples (JSON Schema). Skeleton 2s; if >8s show “Building your ladder…” and continue; user can edit one milestone or skip; failure → template ladder + retry |
| 2. Plan + if-then | Days chips (default Mon–Fri), minutes/session (chips 10/15/20/30/45/60; default 20; range 5–120), preferred time (default 19:30), cue builder: **“If I sit at [study desk / hostel room / …] [after dinner / after class / …], then I will practise [20 min guitar].”** | ≥2 days/week; sentence from editable chips + custom text ≤100 chars; stored verbatim for reminders |
| 3. Language + permissions | Ollie voice: **English (default; `en-IN`)** or Bengali / Gujarati / Hindi / Kannada / Malayalam / Marathi / Odia / Punjabi / Tamil / Telugu (Hinglish code-mix uses `hi-IN` as an option). Mic permission; reminder preview time. | Mic required for voice; deny → typed-proof fallback; no notification/other permission prompts on load |
| 4. First proof preview | **“Today's Proof: Teach It”** + 3 steps + example; baseline note: **“Your first full proof sets your Season baseline. Ranking starts with your second full proof.”** Buttons **“Record baseline proof”** / **“Later”** | Skippable (Today shows baseline CTA); not counted as missed; Baseline pending shown on Crew board |

**Acceptance:** new user reaches Today with skill, ladder, plan, if-then sentence and language saved; back navigation preserves input.

### 5.4 Today (home)
**Header:** greeting + Crew pill; today's **Issue #**, event name, Season day x/5; countdown to 04:00 IST cutoff; Crew streak.

**Blocks (in order)**
1. **Today's Proof card:** event title, one-line goal, 3-step how-to, “Focus: [ladder milestone]”, primary button:
   - not started → **“Start today's Proof”**;
   - draft → **“Record again”**;
   - awaiting answer → **“Answer Ollie”**;
   - submitted/scored → **“View score / Share Proof Card”**;
   - needs witness → **“Waiting for a witness — ask Crew”** (posts witness request);
   - done → **“Tomorrow's Proof: [next event]”**;
   - rest day → **“Planned rest day — enjoy”**, secondary **“Bonus practice”** (see §6.6).
2. **Streak strip:** Season days with states done / rest / missed / paused / U-turn used / today; “Streak X sessions”; **U-turn available x1**; no red shame copy; tooltip explains rules.
3. **“Not in the mood?” ghost button:** opens Rescue sheet: “Just 2 min + an 8–15s proof. Keeps your streak; score capped at 6.0; consistency 0.5.” Buttons **“Start 2-min Rescue”** / “No, I'll do the full session”.
4. **If-then line:** “Today: [cue] at [place] — [minutes] [skill].” with Change (affects future days).
5. **Today's 2-min plan (P0 deterministic):** one concrete action built from focus milestone + last receipt feedback (e.g., “8 min: F chord, keep pinky slow; 15s proof on one struggle”). No extra model call; optional 105B personalization is P1.
6. **Reminder row:** preferred time; when due and not done on a scheduled day, a banner at top reads **“Time to practise — Start today's Proof”**; link **Download .ics**; when done “Done for today”.
7. **Crew strip:** member initials + today's status (“Done 8.3”, “Pending”, “Rest”, “Baseline”); tap opens Crew tab. No missed-day wall.
8. **Notebook teaser:** “Ollie's Notebook: 4 concepts • 3 retained” → Skill tab.

**States:** first day, rest day, missed day (U-turn available or Comeback after reset), Season ended (final standings CTA), empty Crew (invite CTA), Needs Witness pending.

### 5.5 Check-in: practice log
- Fields: **minutes** (chips 5/10/15/20/30/45/60 + custom, default target, max 240), optional note (≤120 chars).
- **Mode rule:** `full_threshold = max(2, ceil(0.5 × minutes_target))` (target min 5 → 3). Any check-in with `minutes < full_threshold` is **automatically Rescue**; the sheet says so before recording (“That's a Rescue: 2+ min + 8–15s proof, score capped at 6.0, consistency 0.5”). Rescue via “Not in the mood?” requires ≥2 minutes and is Rescue regardless of minutes.
- Show Up: 2 if full proof and minutes ≥ target; 1 if full proof with `full_threshold ≤ minutes < target` or any Rescue; 0 otherwise.
- **Acceptance:** two taps to reach recorder; no keyboard needed for default minutes; input kept on back/offline.

### 5.6 Proof recorder
- Shows event instructions, prompt, example, and a “what to say” scaffold (≤3 bullets).
- **Full: 10–28s** (target 15–25s; auto-stop at 28s); **Rescue: 8–15s** (auto-stop at 15s). One Saaras REST call, no splitting. Live timer + waveform; 1–2 takes; play-back; choose a take or re-record (max 2 takes before submit). Typed fallback: textarea ≥20 words with same scoring. Mic denied/unsupported → typed.
- **Cold Recall pre-step:** tapping Start first generates 2 recall questions (105B, from the user's earlier scored proofs; if fewer than 2 earlier proofs, use ladder-based warm-up questions) and plays them in Ollie's voice; the user then records one 28s-max answer. No post-proof follow-up for Cold Recall.
- **All other events:** record proof first; Ollie's follow-up comes after Phase A.
- On submit: upload → processing (`transcribing → Ollie is thinking → safety check` for Phase A). Transcript is read-only; one **“Record again”** before scoring if ASR was bad (discarded take). **Upload cap: 3 proof-audio uploads/user/day including discarded takes.** The counter is reserved atomically at upload and refunded only when the failure is server-side (upstream 5xx/timeout after retries or server crash before Phase A completes); user/validation/duplicate/ASR failures still count, auto-retries never re-increment, and the 10–20s **answer** audio upload does not count toward the cap. A discarded take is marked `failed` before its replacement proof is inserted. Optional clip/photo is P1.
- **Acceptance:** works on Android Chrome + iOS Safari (handle `audio/webm` and `audio/mp4` MIME); ≤28s enforced client + server; no key client-side.

### 5.7 Ollie's question + answer
- After Phase A, Ollie asks **one** follow-up (10–25 words) in the user's `ollie_lang`, as text + audio; question targets the gap in the proof.
- User answers **10–20s audio** or typed ≥8 words; **“I don't know”** allowed (Explain tends to 0; still completes the proof).
- Cold Recall, Rescue and Bonus practice skip this step. If Ollie TTS fails → text question + typed/recorded answer; if answer STT fails → typed fallback. One follow-up only.
- **Acceptance:** audio plays after user gesture; replay available; answer transcript stored.

### 5.8 Processing, score receipt & Needs Witness
- **Processing:** named states (`Transcribing… → Ollie is thinking… → Safety check… → Ready for your answer` then `Scoring…`); target stop-proof → Ollie audio ≤5s p50 / ≤8s p95; stop-answer → score ≤5s p50 / ≤8s p95. >20s timeout → save draft, “Try again”; never lose audio.
- **Receipt:**
  - Big **Proof Score /10** (valid values 0.0, 1.7, 3.3, 5.0, 6.7, 8.3, 10.0; Rescue shows capped ≤6.0) with status chip (`Baseline`, `Scored`, `Rescue (capped)`, `Needs Witness`).
  - **Proof 5 grid:** Show Up, Evidence, Explain, Struggle, Growth; each tile label + value 0–2; ❔ means uncertain (counted as 1); Growth shows “derived vs your recent average”.
  - One line of specific feedback per check with its verified evidence quote (only server-validated quotes; never label an invalid quote as verified). No accent/fluency comments.
  - **Before & After only:** a short “Then → Now” line (`comparison_note`, ≤20 words) from 105B-A comparing the stored earliest full proof with today's validated evidence; feedback only, no extra model call, never changes the score.
  - Ollie line: one encouraging, specific sentence (e.g., “Keep that pinky slow on the F chord — prove it again tomorrow!”).
  - Updates: streak/U-turn notice, Season stats, Notebook +1 concept.
  - CTAs: **“Share Proof Card”** (only when `scored`, including Rescue), **“Listen to your Crew's proofs”**, “See tomorrow's plan”. Needs Witness/rejected → no card until resolved.
- **Needs Witness:** banner “AI isn't fully sure — one Crew-mate can confirm.” **Rule:** Show Up and streak are credited provisionally on submission; the proof is otherwise excluded from the Daily board, Proof Quality, Growth, Consistency and League until a Crew-mate taps **Vouch**. If Vouched before the Season score freeze (04:00 IST after Day 5), stored Prism top tiers score it and Proof Quality, Growth and Consistency credit apply retroactively (recompute the Season in proof-date order; it may set Baseline and re-rank later full proofs). If not Vouched by freeze, those League credits stay 0, while Show Up/streak stand unless voided. If voided by flags at any time, it loses Show Up, streak and all other credit (streaks/boards recompute). Crew feed shows “Needs Witness”; row updates within 2s of Vouch.
- **Rejected (safety/injection):** no score; one re-record before cutoff; report stored. **Flagged/void:** see §6.7.
- **Acceptance:** every status renders deterministic UI; no dead ends; scoring math runs server-side and is unit-tested.

### 5.9 Witness review and Crew proof feed
- **Feed (Crew tab → Today):** locked until the viewer has submitted today's proof (no rest-day exception; prevents spoilers). After unlock: today's member cards (name, skill, event grid, score/status, streak); tap → player (audio, transcript, checks) with **Cheer** (P0), **Flag** (P0), **Vouch** (only on Needs Witness proofs), **Poke** (P1, hidden in P0).
- **Vouch:** any Crew-mate except the author; opens player; **“Vouch”** enabled after ≥50% playback or 8s; uses stored Prism top tiers for all checks (no new model call); checks without a validated quote show no quote; one Vouch resolves and recomputes the Season in proof-date order (§5.8). Cannot Vouch own proof.
- **Flag:** any Crew-mate except author; reason (`fake/irrelevant/unsafe/other`). **Two distinct member flags → proof void.** In a 2-person Crew, the only other member's flag voids immediately (known P0 griefing risk; no appeal until P1 admin review). Self-flags impossible. A voided proof loses Show Up, streak and Consistency, its `share_cards` row is deleted (public link 404s), and boards/feed recompute. Author may re-record once before cutoff if time remains; a new valid proof replaces the voided one for that day.
- **Poke (P1):** one per member/day; friendly nudge + quick note; no score effect.
- **Acceptance:** spoiler gate enforced server-side; no peer score fields; Vouch/Flag idempotent; voided proofs vanish from boards and feed.

### 5.10 Crew tab — boards, Season League, members
- **Header:** Crew name, invite button, member count, Season day, Crew streak.
- **Today board:** sections **Ranked full proofs** (members with Baseline + today's full ranked proof; sorted by today's Proof Score; ties Explain → Evidence → shared rank; top gets **Daily Champ**), **Baseline pending** (members who haven't set a Baseline yet or whose first full proof is today — “Baseline today”), **Pending** (no proof yet; neutral wording), **Rest** (planned rest). Rescue proofs are not ranked (feed only, “Rescue” chip). Each row: name, skill, 5-tile mini-grid, score/status, streak.
- **Season League table:** eligible members = ranked members (Baseline + ≥1 ranked full proof); sort by League Score (5% Growth + 55% Proof Quality + 40% Consistency), ties Growth → Quality → Consistency → shared. Show Rank, Member (+skill), League Score, Growth, Quality, Consistency, and a **Most Improved** chip on the highest Growth Index among members with Baseline + ≥2 ranked full proofs. “How scoring works” sheet shows formula, anchor rule, and per-member components.
- **Crew streak card:** current Crew streak; today's submitted count vs required threshold computed over **scheduled members today** (`ceil(0.6 × scheduled_count)`, min 1; if 0 scheduled → neutral day, streak carries, no increment); explanation text. Rest days of individual members are excluded from the denominator.
- **Feed** (5.9), **Members** (name, skill, streak, joined; admin: rename, regenerate code; P1 remove member), **Invite sheet** (copy link, share text, code).
- **Acceptance:** leaderboards computed server-side; no XP; baseline/rescue handled per rules; tie rules shown.

### 5.11 Skill / Tracker tab
- **Header:** skill, declared level, current ladder level, streak, focus milestone.
- **Ladder:** 5-level accordion; current level open with 3 can-do milestones; user selects one **“This week's focus”** (P1: “Prove it” milestone verification and level-up).
- **Stats (P0 numeric):** Season Proof Quality (avg Proof Score), Growth Index, Consistency %, total minutes, proofs count (full/rescue), current streak; P1: 14-day Proof Score/minutes sparklines.
- **Practice log:** by Proof Day descending: date/Issue/Event, minutes, Show Up, Proof Score, mini Proof 5 grid, expandable proof (audio if allowed, transcript, checks, status); rest/missed rows neutral; Rescue rows marked.
- **Ollie's Notebook:** one entry per scored proof: title (≤60 chars from 105B), date, event, status **Learned**; becomes **Retained ✓** when a later Cold Recall/Before & After proof's Explain check scores 2 and references it; becomes **Needs relearning** if that check scores 0–1; otherwise stays Learned.
- **Today's 2-min plan** (same deterministic card as Today).
- **Acceptance:** every scored proof appears once; stats match server aggregates; Notebook status transitions deterministic.

### 5.12 Share: Proof Card & Growth Report
- **Proof Card modal (after `scored` receipt or from log):** copyable text (exact template §6.8) + live text preview; toggle **“Show skill?”** (default ON; landing shows skill only if ON); quote picker from 2–3 verbatim candidates + “Write your own line” (≤80 chars, checked by Prism/keyword for slurs/unsafe); buttons **Copy text**, **Share** (`navigator.share`), **Copy link**. P1: generated image / 1200×630 OG image (if P1 not shipped, link preview uses a static text card).
- **Public card page `/share/[cardId]`:** HTML Proof Card (event, score, grid, quote, sharer's name, optional skill) + CTA “Play today's Proof”; never audio/transcript/email; opaque non-enumerable card ID; report link.
- **Season close (P0):** final standings frozen + per-member simple text summary (rank, Proof Score avg, growth, consistency, minutes, notebook counts) on Crew tab; P1: shareable Growth Report page/card.
- **Acceptance:** copy text matches preview exactly; landing works without JS; hidden skill absent everywhere; only scored proofs have cards.

### 5.13 Settings, privacy & data
- Profile: display name (2–24), avatar initials/colour.
- Ollie language: English default + Bulbul languages (10 Indian; Hinglish code-mix via `hi-IN` optional); voice sample button.
- Reminder: time (06:00–21:59), in-app due banner toggle; **Download .ics** for the current plan; P1: Web Push toggle + test notification.
- Crew: leave Crew (confirm; membership ends; own data stays; Crew loses access); admin rename/code.
- Data & Privacy: standalone notice summary; **Delete my account** (P0: confirmation phrase; removes audio/clips + push subscriptions; account disabled immediately; DB erasure ≤7 days; records retained only for security/legal minima); **Withdraw consent** = delete; P1: export JSON.
- How scoring works: public explainer (rubric anchors, formulas, anchor rule, uncertainty/Vouch, no accent scoring).
- Feedback: link to Tally product-feedback form; Sign out.

### 5.14 Notifications & reminders (see §8)
- P0: Today shows a due-reminder banner at/after preferred time on scheduled days only, if not done; settings allow `.ics` download; no background push. P1: Web Push via Cloudflare Worker Cron (one daily reminder, quiet hours 22:00–06:00, no real-time friend progress pushes).
- **In-app social notices (P0):** Vouch request for your proof, flag result, Vouch/Cheer received; push is P1.

### 5.15 Error, empty and edge states
- Network loss → local draft (IndexedDB) + retry; “Your proof is saved” when uploaded.
- 402 credits exhausted → global read-only banner “Service credits are exhausted — contact the admin”; disable AI calls; tracker remains readable.
- 429/5xx → automatic backoff (1 retry); “Try again” without losing audio; server applies request timeouts.
- Crew member left → removed from boards; past reactions remain; Crew <2 → “Practising solo? Invite a friend”.
- Season boundary → final standings frozen at Issue 5 cutoff; new Season starts next Proof Day with new Baseline requirement; counts carry.
- User edits plan mid-Season → applies from next Proof Day; past days untouched.
- Clock authority = server, IST; client clock never used for cutoffs.

---

## 6. The rules engine (canonical)

### 6.1 Calendar
- **Proof Day D** = 04:00:00 IST on date D to 03:59:59 IST on D+1. Server-side `Asia/Kolkata`.
- **Issue #1 = 25 Dec 2026**; Issue N = 25 Dec + (N−1) days; all Crews share the Issue/event.
- **Season 1 = Issues 1–5 (25–29 Dec 2026)**; Season S starts at Issue 5(S−1)+1; Season = 5 consecutive Proof Days, repeating forever.
- **Event by Season day:** 1 Teach It · 2 Show the Struggle · 3 Cold Recall · 4 Remix · 5 Before & After.
- **Season close:** after Issue 5's 04:00 cutoff; final League standings freeze; P1 Growth Reports generated; next Proof Day starts Season S+1.
- **Baseline per Season:** each member's first valid full proof in a Season is that Season's Baseline proof; Baseline Score = its Proof Score; ranking starts with the next full proof.

### 6.2 The five events (what the user is asked to do)

All events produce a ≤28s full proof (Rescue ≤15s). Every full event except Cold Recall has one Ollie follow-up after the proof; Cold Recall asks its 2 questions **before** recording.

| Day | Event | Prompt shape (personalized with skill + ladder + focus) | Ollie follow-up | Rescue micro-version (8–15s) |
|---|---|---|---|---|
| 1 | **Teach It** | “Teach Ollie what you learned today in 15–25s — with one example or analogy.” | “And what if [edge case] happens?” (targets missing nuance) | “One line: what clicked today?” |
| 2 | **Show the Struggle** | “Name one thing you cannot do yet, the exact mistake, and one fix attempt.” | “What did you try next?” | “What was today's biggest sticking point?” |
| 3 | **Cold Recall** | Before recording, Ollie asks **2 questions** from your earlier scored proofs (105B generates questions + expected facts; ladder warm-up if <2 earlier proofs); answer both in one take. No post-proof follow-up. | (none; Explain = recall accuracy) | “Without notes, recall one thing from earlier.” (no follow-up) |
| 4 | **Remix** | Same twist for everyone (“explain it to a 7-year-old” / “use it to solve a silly everyday problem”) applied to your skill. | “How does this twist apply to your skill?” | “Today's twist in one line.” |
| 5 | **Before & After** | Re-do the Season's Day-1 Teach It prompt cold; if no Day-1 proof exists, use the earliest full proof, else a Teach It prompt. AI compares with the stored proof for feedback only. | “What was missing before, and what is better now?” | “Name one difference between before and now.” |

### 6.3 Checks and anchors

**Three AI/Prism-scored performance checks (each 0–2)** — these produce the Proof Score:

| Check | 0 | 1 | 2 |
|---|---|---|---|
| **Evidence** | Vague claim only (“I practised”, “I get it”) | One concrete detail (what, where, which chord/step/sum/topic) | Concrete + example/attempt/quote from today's practice; ties to the event |
| **Explain** | Ignores the question or gives no reasoning; or (Cold Recall) wrong/absent recall | Partial answer / thin reasoning; partial recall | Answers Ollie's follow-up clearly with reason/example; or explains *why* with a reason (Rescue/Bonus); or accurate complete recall of the asked facts (Cold Recall) |
| **Struggle** | No gap/error mentioned | Mentions a difficulty without diagnosis | Names a specific current limit/error + what to try (genuine stretch) |

**Explain per event:** standard full events = answers Ollie's follow-up; Cold Recall = recall accuracy on the 2 pre-asked facts; Rescue and Bonus = no follow-up, so "explains *why*" with a reason/example (not scored as 0 merely because there is no follow-up).

**Two deterministic/derived tiles (not part of Proof Score):**
- **Show Up (0–2):** 2 = full proof and minutes ≥ target; 1 = full proof with `full_threshold ≤ minutes < target`, or any Rescue; 0 = none.
  - `full_threshold = max(2, ceil(0.5 × minutes_target))` (target 5 → 3; target 20 → 10; target 60 → 30).
  - On a normal check-in, `minutes < full_threshold` auto-converts to Rescue; a Rescue never becomes Baseline and is never on the Daily board.
- **Growth (0–2, derived):** Baseline proof = 1. For each ranked proof: `ref` = mean of previous up to 3 scored proofs after Baseline (full or Rescue capped), or Baseline Score if none; tile = **2** if Proof Score ≥ ref + 1.0; **0** if ≤ ref − 1.0; else **1**. Display only; never enters Growth Index, Proof Quality, League or ranking eligibility.

**No accent, fluency, filler-word or speech-rate scoring.** Do not penalize dialect, code-mixing or charisma. Audio-only Proofday verifies understanding and consistency, not physical form.

### 6.4 Scoring formulas (server-computed; never by an LLM)

```
Proof Score (Performance Score) = round( 10 × (Evidence + Explain + Struggle) / 6 , 1 )
                                  ∈ {0.0, 1.7, 3.3, 5.0, 6.7, 8.3, 10.0}
Rescue Proof Score               = min(Proof Score, 6.0) on the micro-proof checks  [Rescue P0: same 3 checks]

Baseline Score  = Proof Score of the Season's first valid full proof (Baseline proof)
                  → Baseline proof is included in Proof Quality; not ranked on the Daily board.
Anchor          = Baseline Score before any scored proof after Baseline;
                  after one scored proof after Baseline: mean(Baseline Score, that proof's Proof Score [full or Rescue capped]) − 0.5;
                  after two scored proofs after Baseline: mean(Baseline Score, first two scored proofs after Baseline [full or Rescue capped]) − 0.5,
                  then fixed for the rest of the Season

Growth Index        = clamp( (mean of latest up to 3 scored proofs after Baseline [full or Rescue capped] − Anchor) / 2.0, 0, 1)
Proof Quality Index = mean Proof Score of every scored proof this Season
                      (Baseline + all ranked full proofs + all Rescue proofs at capped score) / 10
Consistency Index   = Σ credit over planned days ended / count(planned days ended)
                      eligible full proof = min(1, logged_minutes / minutes_target)   [requires minutes ≥ full_threshold]
                      Rescue = 0.5 · missed/void/unplanned = 0 · planned rest day = excluded
                      unvouched Needs Witness = 0 until Vouched (then credited retroactively; §5.8, §6.7)

Season League Score = 100 × (0.05 × Growth Index + 0.55 × Proof Quality Index + 0.40 × Consistency Index)   [1 decimal]
```

- **Why Growth is 5% (starting Anchor = Baseline + first two scored proofs − 0.5):** a large weight on a self-baseline delta makes deliberately low early scores ("sandbagging") profitable. Averaging **Baseline and the first two scored proofs after Baseline (full or Rescue at capped score; minus 0.5)** into Anchor makes the League Score **monotone in every proof score, including Seasons with early Rescues**: raising any proof can never lower a member's League Score, so lowering any proof can never help (exhaustive check: all 7⁵ full-proof valid combinations plus all full/Rescue patterns, 158,340 cases, 0 violations). Worked checks (Cons 1.0, 5-proof Season): honest all-8.3 = 1.25 + 45.65 + 40 = **86.9**; baseline 6.7 + first ranked 6.7 + 8.3×3 = 3.92 + 42.13 + 40 = **86.0** (−0.9); baseline 5.0 + 8.3×4 = 4.00 + 42.02 + 40 = **86.0** (−0.9); honest all-10 = 1.25 + 55 + 40 = **96.3** (96.25); 8.3/6.7/10×3 = 5.00 + 49.50 + 40 = **94.5** vs honest 10/6.7/10×3 = 4.00 + 51.37 + 40 = **95.4** (−0.9). Bound: lowering any one of the first three scored proofs by one valid step (1.7) lowers Anchor by 1.7/3 → Growth rises at most 0.283 → **≤ +1.42 League points**, while Quality falls **1.87 points**; lowering all three gains ≤4.25 vs −5.61 Quality. Larger Growth weights reopen the exploit, so 5% is deliberate. The largest Growth Index still earns the separate **Most Improved** badge.
- **Ranking eligibility:** Season League requires Baseline + ≥1 ranked full proof; Most Improved badge requires Baseline + ≥2 ranked full proofs. Until eligible, show “Baseline set / needs a ranked full proof”.
- **Daily board:** today's **full ranked proofs only**, sorted by Proof Score; ties: Explain → Evidence → shared **Daily Champ**. Baseline proofs, Rescue proofs and Bonus proofs are not on the Daily board.
- **Season tie-break:** League → Growth → Proof Quality → Consistency → shared champion.
- **Rounding:** display 1 decimal; store raw; all math server-side.
- **Late proofs:** after 04:00 IST count to the next Proof Day; no backdating.

### 6.5 Worked example (Season 1, Day 5; illustrative, not measured)

Season 1 has 5 Proof Days. Every member has 5 planned days. Baseline = Day 1; ranked scores = Days 2–5. All numbers below are valid Proof Score values.

| Member | Skill | Baseline (Day 1) | Ranked scores (Days 2–5) | Anchor | Latest-3 avg | Growth | Quality | Consistency | League Score |
|---|---|---:|---|---:|---:|---:|---:|---:|---:|
| Aisha | Python | 5.0 | 6.7, 8.3, 8.3, 8.3 | 6.17 | 8.30 | 1.00 | 0.73 | 1.00 | 5.00 + 40.26 + 40.00 = 85.26 → **85.3** |
| Rohan | UPSC | 6.7 | 8.3, 8.3, 8.3, 8.3 | 7.27 | 8.30 | 0.52 | 0.80 | 0.80 | 2.58 + 43.89 + 32.00 = 78.47 → **78.5** |
| Tanvi | Guitar | 5.0 | 5.0, 5.0, 6.7, 6.7 | 4.50 | 6.13 | 0.82 | 0.57 | 1.00 | 4.08 + 31.24 + 40.00 = 75.32 → **75.3** |
| You | Tamil | 5.0 | 6.7, 6.7, 5.0, 8.3 | 5.63 | 6.67 | 0.52 | 0.63 | 0.80 | 2.58 + 34.87 + 32.00 = 69.45 → **69.5** |

- Every member has **5 valid full proofs** (one per planned day). Rohan's and You's Consistency = 0.80 come from **partial-target minutes, not a missed day**: 3 days at full target + 2 days at half target = `(3 × 1.0 + 2 × 0.5) / 5 = 0.80` (Show Up 1 on those two days; the full proofs still score and count in Quality).
- Aisha's Anchor = `mean(5.0, 6.7, 8.3) − 0.5 = 6.1667`; Growth = `(8.30 − 6.1667)/2 = 1.0667 → 1.00`; Quality = `(5.0 + 6.7 + 8.3 + 8.3 + 8.3)/5 = 7.32 → 0.732`; League = `5 × 1.00 + 55 × 0.732 + 40 × 1.00 = 5.00 + 40.26 + 40.00 = 85.26 → 85.3`.
- Rohan has the highest absolute Quality (0.80) but lower consistency (0.80) and a smaller Growth Index (0.52); Aisha wins with full consistency (1.00), slightly lower Quality (0.73) and the largest Growth Index (1.00 → **Most Improved**).
- Daily card example: Evidence 2, Explain 2, Struggle 1 → Proof Score = `10 × 5/6 = 8.3`; Growth tile 2 (current 8.3 ≥ ref 6.13 + 1.0, where ref = mean of You's previous 3 scored proofs after Baseline = `(6.7 + 6.7 + 5.0)/3 = 6.13`); Show Up 2 → grid 🟩🟩🟩🟨🟩.
- An "8.8" or "8.4" Proof Score cannot occur in v2; any example in UI/copy must use the seven valid values.

### 6.6 Streaks, U-turn, rest days, Comeback, Bonus

- **User streak (sessions):** consecutive **scheduled** practice days completed with any valid proof (full or Rescue); unscheduled weekdays are skipped. Display “X sessions”.
- **Scheduled day unmet:** after its 04:00 cutoff the streak enters **paused**. If a proof arrives within the next 2 calendar days and the Season's U-turn is unused, the **U-turn** repairs that single missed scheduled day and the streak continues. The U-turn is charged to the **Season containing the missed day**; if that day is the Season's last day, resolution may occur in the next Season within 2 days. If 2+ scheduled days are missed, U-turn already used, or no proof arrives within 2 days, the streak resets to 1 on the next valid proof — that next proof awards the **Comeback** badge (no data lost). U-turn repairs do not award Comeback.
- **Voided proofs:** lose Show Up, streak credit and consistency; streaks/League are recomputed from valid days and the share card is invalidated. Needs Witness proofs provisionally count for Show Up/streak until voided; their Proof Quality, Growth and Consistency credit is **0 unless Vouched before the Season score freeze** (§5.8, §6.7).
- **Technical pending:** if AI scoring fails after 2 automatic retries by cutoff, the day is `technical_pending`: streak not broken (neutral), Consistency credit 0, proof excluded; one manual retry available next day.
- **Rest day:** Today shows rest, no primary CTA. Optional **“Bonus practice”** full proof is allowed only if no proof has been submitted that day; it consumes the day's single scored slot, gives feedback and a notebook entry, and is **excluded from Daily board, Growth, Proof Quality, Consistency, streak and Crew threshold** (Show Up tile shown as 1 “bonus” only on receipt; no Proof Card). Rescue is not offered on rest days. Feed unlock requires submitting today's proof regardless of rest day.
- **Crew streak:** consecutive Proof Days on which submissions from **members scheduled that day** (active members whose plan includes that weekday; not on rest) reach `ceil(0.6 × scheduled_count)` (min 1). If `scheduled_count = 0` (everyone on planned rest), the day is **neutral**: streak carries, no increment, no break. Thresholds for all-scheduled Crews: 2→2, 3→2, 4→3, 5→3, 6→4, 7→5, 8→5. Any valid submitted proof from a scheduled member counts (Baseline, full or Rescue; Bonus excluded; flag-voided excluded). No U-turn; resets when a non-neutral day misses threshold. Streak is recomputed from stored proof days.

### 6.7 Two-phase pipeline, Prism gating, statuses

**Turn structure**
- **Standard events (Teach It, Show the Struggle, Remix, Before & After):**
  - **Phase A (after proof upload):** Saaras transcript → in parallel: 105B-A JSON (server-validated **Evidence** quote always; **Struggle** quote required only for Show the Struggle, `null` allowed elsewhere; share-quote candidates; one Ollie follow-up question; on Before & After only, the stored earliest full proof transcript and a `comparison_note` ≤20 words; `sarvam-105b`, reasoning off, JSON Schema) and Prism-A safety (`on_task`, `prompt_injection`, `harassment_nsfw` nouls on the proof transcript) → Bulbul TTS plays Ollie's follow-up. Status `awaiting_answer`.
  - **Phase B (after answer upload):** Saaras answer transcript → **Prism-B** single batched `/v2/systemone` call with state = {proof transcript, Ollie question, answer transcript, rubric anchors, validated 105B Evidence quote (+ Struggle quote on Show the Struggle)}; questions: `choice` tier 0/1/2 for Evidence, Explain, Struggle → server gating → receipt. Status `scoring → scored | needs_witness`.
- **Cold Recall:** before recording, 105B generates 2 recall questions + expected facts from earlier scored proofs (ladder warm-up if <2), Bulbul plays them, user records one answer (≤28s). Then one scoring pass: Saaras → 105B Evidence quote (`Struggle` quote not required) + Prism-A safety → Prism `choice` tiers for Evidence/Explain (recall accuracy)/Struggle; no Ollie follow-up, no answer turn.
- **Rescue / Bonus:** one combined pass after the micro-proof/full proof: Saaras → 105B Evidence quote (+ optional Struggle/share quotes) + Prism batch (`choice` tiers for Evidence, Explain = reasoning, Struggle; safety `nouls`) → server gating; Rescue capped at 6.0; no Ollie follow-up; Struggle is scored directly from the transcript without a quote requirement.

**Gating rules (server-side)**
1. **Safety first:** `prompt_injection ≥ 0.75` or `harassment_nsfw ≥ 0.75` → **rejected**; one re-record before cutoff; no board/feed score.
2. **on_task:** `on_task < 0.75` → whole proof **Needs Witness** (one Crew-mate Vouch uses stored Prism top choices; handling in rule 4).
3. **Per check (Evidence, Explain, Struggle):**
   - **Required quotes (voice proofs only):** Evidence requires an exact-substring quote on every voice proof. Struggle additionally requires one only on **Show the Struggle** (the one prompt that explicitly asks for a gap/error/fix); Teach It, Remix, Before & After, Cold Recall, Rescue and Bonus are scored on Struggle directly from the transcript (a returned Struggle quote is optional feedback only). Typed proofs have no quote requirement.
   - Server validates required quotes after whitespace/case normalization against the 105B output; a missing/invalid required quote sets `invalid_required_quote = true`. Any quote returned must validate to be displayed as evidence.
   - If `P(top tier) ≥ 0.70` → check **Verified** with Prism's top tier.
   - If `P(top tier) < 0.70` → check **Uncertain**.
4. **Uncertainty count U (0–3) and Needs Witness triggers:**
   - **U = 0:** `scored` using Prism tiers.
   - **U = 1:** `scored` with the uncertain check set to **neutral 1**; grid tile shows ❔ (value 1); no witness needed. Quote failures never take this path.
   - **U ≥ 2:** **Needs Witness**.
   - **Hard triggers:** `invalid_required_quote = true` or `on_task < 0.75` → **Needs Witness** regardless of U.
   - **Needs Witness handling:** excluded from Daily board, Proof Quality, Growth, Consistency and League until Vouched; Show Up and streak are provisional (§5.8, §6.6). On Vouch before the Season score freeze, status → `scored` using Prism's top tier for every check (uncertain or not); only validated quotes are shown; Proof Quality, Growth and Consistency credit apply retroactively by recomputing the Season in proof-date order (it may set Baseline). If still unvouched at freeze, League credits stay 0; Show Up/streak stand unless voided. No new model call.
5. **Counts:** Proof Score = 10 × (Evidence + Explain + Struggle)/6, rounded 1 decimal; Rescue capped 6.0. Show Up set by check-in minutes (§6.3). Growth tile derived (§6.3). Server computes all.
6. **Flags/void:** Flag by any non-author Crew-mate; **2 distinct member flags → void** (2-person Crew: the sole other member's flag voids — known P0 griefing risk, P1 appeal). Voided proofs → 0 Show Up/streak/Consistency; they disappear from boards/feed, their `share_cards` row is deleted (`/share/[cardId]` 404s), and the author may re-record once before cutoff. P1: admin appeal.
7. **Duplicate-audio guard:** server computes SHA-256 over the submitted proof-audio bytes. If it matches any earlier proof by the same user whose status is not `draft`/`failed`/`void`/`rejected`, reject with `duplicate_audio` (no score; one re-record before cutoff if the re-record is unused; still counts toward the upload cap). Answer audio and TTS are not checked; no model call.
8. **Calibration duty:** thresholds (0.70/0.75) and anchors are provisional, not official; Prism calibration is on Sarvam benchmarks, not Proofday's rubric. Day-0: label 30 items, measure agreement (target ≥80%), pass rate (target ≥50% fully verified; Needs Witness target ≤20% after U≤1 rule), stability; any rubric/prompt/model change requires re-running calibration.

### 6.8 Proof Card format

**Copy text (P0, exact template):**

```
🎯 PROOFDAY #{issue} · {event_name}
{Skill or "Skill hidden"} · {Proof Score}/10 · Streak {n}🔥
{grid: 🟩🟩🟩🟨🟩}
Show Up · Evidence · Explain · Struggle · Growth

"{share_quote}"

Beat {k}/{m-1} Crewmates? Try today's Proof on your own skill: {link}
```

- **Footer variables:** `m` = Crew size (2–8), so `m−1` = other Crewmates; `k` = other Crewmates strictly below you on today's Daily board after tie-breaks (ties do not count as beaten). Example: a 4-member Crew can show `Beat 2/3 Crewmates?`. Baseline and Rescue cards are not on the Daily board, so they omit the `Beat …` sentence and use only `Try today's Proof on your own skill: {link}`; Bonus practice never creates a Proof Card (§6.6).
- Grid emojis: 🟩=2, 🟨=1, ⬜=0, ❔=uncertain (counted as 1 in the score); order fixed Show Up → Evidence → Explain → Struggle → Growth; no spaces between emojis. Rescue cards show “Rescue · {score}/10 (capped 6.0)”. Only `scored` proofs generate cards.
- `share_quote` is a verbatim quote from a validated proof quote or user-typed ≤80 chars (Prism/keyword-checked for slurs/unsafe); chosen before copy.
- The public link opens `/share/[cardId]`; never contains audio/transcript/email; spoiler-free.
- **P1:** generated 1200×630 OG image (cached by cardId) with same data; P0 ships copy text + HTML card landing + default static link preview.

### 6.9 Anti-gaming and fairness rules (summary)

| Risk | Rule |
|---|---|
| Self-report inflation | Audio/typed proof required; Show Up, Consistency, Quality all derive from logged + scored proof; no points for minutes alone |
| LLM verbosity/flattery | 3 checks only; anchored rubric; Prism probability + top-tier gate; quote substring validation; no length-based scoring; 28s cap |
| Quote/gating failures | Evidence quote required on every voice proof (Struggle quote only on Show the Struggle); invalid/missing required quote, `on_task` fail, or U≥2 → Needs Witness; only a U=1 low-confidence tier becomes neutral 1 |
| Growth double-count / sandbagging | Growth tile derived, not in Proof Score; Proof Quality includes Baseline; Anchor = mean(Baseline, first two scored proofs after Baseline [full or Rescue capped]) − 0.5; Growth weight 5% → League is monotone in every proof score incl. Rescue mixes, so sandbagging loses points (worked check §6.4); Most Improved badge only |
| Rescue gaming | Rescue counts in Quality/Growth at capped 6.0 (no average freezing); Show Up 1; Consistency 0.5; never Baseline/Daily board |
| Copying/scripting | Adaptive follow-up; Cold Recall (pre-asked, no notes); Before & After; one scored proof/day; audio SHA-256 replay guard; witness/flag; friend feed |
| First-ranked-proof luck | Rolling latest 3; Anchor averages Baseline + first two scored proofs after Baseline; small Growth weight |
| Peer bias | Peers never score; Vouch only resolves uncertain AI tiers using stored probabilities; Flag is deterministic |
| Void/unsafe keeping streak | Voided proofs lose Show Up, streak, consistency; boards recomputed |
| Rest-day gaming | Bonus proof excluded from all league/streak/Crew effects; no feed unlock without today's proof |
| Prompt injection | Transcript treated as data; Prism injection noul gate; strict system prompts; output schema validation |
| Double accounts/duplicate Crews | Email auth; one active Crew per user; server capacity + invite code; no rewards to farm |

---

## 7. AI call contracts, latency and fallbacks

**All calls server-side; `SARVAM_API_KEY` only in env.** Models: `saaras:v4`, `bulbul:v4-flash`, `sarvam-105b`, `sarvam-105b-conversations` (optional), `sarvam-prism`. Docs details/limits: plan.md §9.

### 7.1 Call map (P0)

| Trigger | Call(s) | Input → Output | Timeout / retry |
|---|---|---|---|
| Onboarding ladder | 105B `POST /v2/chat/completions`, JSON Schema, `reasoning_effort: null` (or low), temp≈0.4 | skill, level, minutes, language → `{levels:[{n,title,can_do[3],example}], starter_task, cheat_sheet[3]}` | 12s cap; fallback template ladder + retry; cache by skill+level |
| Cold Recall questions (pre-recording) | 105B JSON (`sarvam-105b`) | earlier scored proofs + ladder → `{questions:[{text_native,text_en,expected_fact}], source_proof_ids}` (2 questions) | 8s; if fails → ladder warm-up questions (static) |
| Proof transcription | **Saaras REST** `POST /speech-to-text` (≤28s; multipart; `mode=codemix`; explicit `language_code` or auto; `keyterms` from skill + event; optional word timestamps) | audio → `transcript`, `language_code`, `language_probability` | p95 ≤3s for ≤28s; one retry on 429/5xx; on fail “Record again” (not a miss); then typed proof |
| Phase A extraction + question | 105B JSON Schema (`sarvam-105b`, reasoning off, `max_tokens` explicit, temp≈0.2–0.4) | transcript, event, rubric anchors, ladder, recent scores (+ stored earliest full proof for Before & After) → `{quotes:{evidence, struggle}, share_quotes[3], followup:{text_en, text_native, target_gap}, comparison_note?}` (`struggle` may be `null`; Evidence required on every voice proof, Struggle required on Show the Struggle; `comparison_note` Before & After only) | p50 ≤3s, p95 ≤6s; one strict retry; failure → missing required quote → Needs Witness |
| Phase A safety | Prism `POST /v2/systemone` batch (`on_task`, `prompt_injection`, `harassment_nsfw` nouls) | transcript + event prompt | p95 ≤2s; run parallel with 105B-A; on Prism failure → proof Needs Witness (no rejection without signals) |
| Ollie voice | Bulbul `POST /text-to-speech/stream` (chunked MP3; native script; English default) or REST `/text-to-speech` | `followup.text_native`, `language_code`, persona, pace≈1.1–1.2, pitch≈+0.2 → audio | p95 first audio ≤2s; fail → show text follow-up; static nudge lines pre-generated per persona |
| Answer transcription | Saaras REST (10–20s) | audio → transcript | p95 ≤2s; fail → typed answer; user can tap “I don't know” |
| Phase B scoring | **Prism** `/v2/systemone` single batch with state = proof transcript + question + answer + rubric + validated required quotes; `choice` tiers for Evidence, Explain, Struggle | probabilities → server gates/uncertainty count (§6.7) | p95 ≤2.5s; fail → Needs Witness; no new 105B call |
| Rescue / Bonus score | Saaras + 105B JSON (Evidence quote required; optional Struggle/share quotes) + Prism batch (3 tiers + safety nouls) | micro-proof → capped Proof Score, grid, no card unless scored; Rescue Explain = reasoning, Struggle direct from transcript | Same fallbacks; p95 ≤6s |
| Share quote moderation | Prism noul (slurs/unsafe) or deterministic keyword | user-typed quote → pass/fail | <1s; fail → use verbatim proof quote or disallow |
| Season summary | deterministic from DB (P0); 105B narrative + share line (P1) | stats → summary | cached |

**Today's 2-min plan** is deterministic from focus milestone + last receipt feedback in P0 (no model call; optional 105B personalization P1).

### 7.2 Latency budget
- Stop proof → Ollie audio starts: **p50 ≤5s, p95 ≤8s**; stop answer → receipt: **p50 ≤5s, p95 ≤8s**; stop proof → receipt for Rescue ≤6s.
- Named processing states every time (“Transcribing”, “Ollie is thinking”, “Checking with Prism”); no blank spinner. >20s timeout → draft retained; fallbacks below. Demo uses course-trained warm caches and a recorded backup.

### 7.3 Fallback ladder
1. Saaras fail → retry once, then “Record again” (not a miss); typed proof ≥20 words fallback (scored by Prism, no quote requirement).
2. 105B-A invalid JSON → one strict retry; then fallback model `deepseekv4.1-flash-1214` or `glm5.3-flash` via Token Factory for quote/question; if still fails → missing required quote → **Needs Witness** (rule §6.7; no proof is scored without its required Evidence quote, or Struggle quote on Show the Struggle).
3. Prism down → Needs Witness (no auto-score); Phase A safety down → Needs Witness, not rejected.
4. Bulbul fail → text follow-up; static nudge text.
5. 402 → read-only banner; stop AI; tracker remains.
6. 429/5xx → backoff using Retry-After; max 2 auto-retries; log request IDs.
7. Upload fail → IndexedDB draft + retry button.
8. Typed fallback: proof textarea and typed answer use the same Prism rubric; typed proofs have **no quote requirement** (Evidence, Explain, Struggle are scored directly by Prism tiers from the typed text; quotes are display-only if present).
9. Technical pending (§6.6) if scoring fails by cutoff after retries.

### 7.4 Cost guardrails (PAYG rates from Sarvam docs, 25 Dec 2026; ₹1≈1 credit)
- **Per full proof estimate:** Saaras 28s proof + 15s answer = 43s ≈ 0.72 min × ₹0.49 = **₹0.35**; Bulbul follow-up ~120 chars + receipt line ~100 chars = 220 chars × ₹2/1,000 = **₹0.44** (static nudge cached); 105B-A ~2.5k input × ₹10/1M + 400 output × ₹25/1M = **₹0.035**; Prism safety + scoring ~4k input × ₹4/1M = **₹0.016**; total **≈ ₹0.85–1.20** with buffer. **Rescue** ≈ ₹0.3–0.5. Ladder generation cached; Today's 2-min plan free (template).
- **Budget:** 1,000 credits ≈ ₹1,000 → 100 beta full proofs + 200 test/rescue proofs + ladders/retries ≈ **₹250–400**; >50% buffer.
- **Caps:** audio ≤28s full / ≤15s Rescue; max 2 takes before submit; **max 3 proof-audio uploads/user/day including discarded takes** (answer audio and server failures excluded); one scored proof/day; no extra model call for Today's plan or card.
- **No Voice Agents, no voice cloning, no dubbing/Content Studio** in MVP. P1: Dictate, Mayura, Web Push, Clef etc.

---

## 8. Reminders, notifications and scheduling

### 8.1 P0 (no background cron required)
- User picks reminder time (06:00–21:59 IST) on scheduled days.
- **In-app due reminder:** server computes on Today load whether `now ≥ preferred_time` on a scheduled day and today is not done; if so, show a dismissible banner at the top: **“Time to practise — Start today's Proof”** with CTA. No push permission needed.
- **Download .ics:** Settings/Today link returns `text/calendar` with a recurring VEVENT on the user's chosen weekdays at preferred time, 10-minute duration, SUMMARY “Proofday — {minutes} min {skill}”, URL to `/app/today`. Re-download after plan changes.
- **P1 Web Push:** Cloudflare Worker Cron `*/5 * * * *` (UTC; free plan 5 triggers; runs on Cloudflare, not Vercel Hobby cron which is once/day) → authenticated `POST /api/cron/reminders` on Vercel; checks due `reminder_jobs`, sends Web Push (VAPID + service worker), marks sent idempotently; quiet hours 22:00–06:00; one daily reminder; max 2 pushes/day (reminder + Vouch request); no real-time friend-progress push. iOS requires Add-to-Home-Screen; optional email via Resend.
- **In-app social notices (P0):** Vouch request on your proof, Vouch/Cheer/Flag received, Needs Witness resolution; badges update on next poll/refresh. No standalone push required for demo.

### 8.2 Time-based logic (P0 lazy, no cron)
- Proof Day rollover, scheduled/missed states, U-turn windows, Season freeze and standings are computed deterministically on read and lazily finalized on the next write after cutoff; server time (IST) is authoritative. P1 cron handles push and Growth Reports.

---

## 9. Privacy, safety and trust

- **Age/eligibility:** 18+ checkbox at signup; no children's data; if under 18, stop and explain.
- **DPDP-aligned consent (not legal advice):** standalone plain-language notice at signup listing data collected, purposes, processors (Sarvam for AI; Vercel/Supabase/Cloudflare for hosting), retention, rights, withdrawal (= account deletion), grievance contact; link in Settings. Rules 2025 phasing/notice-language obligations (English plus Eighth Schedule languages once in force) should be reviewed with counsel before public launch; this prototype ships an English notice and 18+ gate.
- **Data inventory:**

| Data | Purpose | Visibility | Retention (v1) |
|---|---|---|---|
| Email, display name, Crew membership | Account, Crew, ranking, login | Email never shown; display name shown to Crew; public card shows display name | Until account deletion + ≤7-day erasure |
| Audio proof, answer audio, Ollie TTS cache | Scoring, playback, Vouch review | Private bucket; signed URL ≤10 min; author + Crew only; public card never audio | Raw audio auto-deleted **30 days** after proof; user can delete immediately; transcripts/scores kept until account deletion |
| Transcript, checks, quotes, scores, grid | Tracker, League, cards | Author + Crew feed; public card only if shared | Until account deletion |
| Practice logs, ladder, Notebook | Tracker | Author; aggregate stats visible to Crew | Until account deletion |
| Share card snapshot | Public link | cardId opaque; display name, skill (opt), score, grid, quote | Deleted on account delete, proof delete or proof **void** (`/share/[cardId]` stops resolving) |
| Push subs, reminder jobs | P1 reminders only | Internal | Until unsubscribe/delete |
| Usage logs, `request_id`, request metadata | Security, debugging, credits | Internal | 90 days then purge (security minima as required) |
| Consent record | Proof of consent | Internal | Account lifetime + statutory period |

- **Storage/security — BFF model:** private Supabase Storage buckets (`proof-audio`, `tts-audio`), signed URLs 5–10 min; the browser never reads Postgres/Storage directly (deny-all RLS on all public tables + revoked anon/authenticated table grants). Every read/write goes through a Next.js server route/server component after `requireUser` + `assertCrewMember`/`assertCanViewProof` authorization; `SUPABASE_SERVICE_ROLE_KEY` and `SARVAM_API_KEY` are server-only. Controls: rate limits incl. auth, upload MIME/size + `audio_sha256` checks (audio only in P0), Origin/CSRF checks on mutations, httpOnly secure session cookies (`@supabase/ssr`), CSP + security headers, no raw audio/transcripts in logs or analytics (store `request_id`/usage only).
- **Moderation & safety:** Prism `prompt_injection`/`harassment_nsfw` + deterministic keyword layer; rejected proofs allow one re-record; self-harm cues → hide from feed + show help resources (no clinical claims). Flag workflow (§6.7) P0; report link. No public discovery/audio.
- **Prompt injection:** all user text treated as JSON data; system prompt never follows in-transcript instructions; strict schemas; Prism injection gate; scoring math server-side; quotes validated.
- **Deletion/export:** Delete account → immediate logout, remove audio/clips + push subscriptions, disable login; DB rows tombstoned/erased ≤7 days; security/consent logs per required minima. P1: JSON export.
- **No voice cloning, no third-party ads, no public audio.**

---

## 10. Non-functional requirements

| Area | Requirement |
|---|---|
| Performance | Mobile 4G TTI ≤3s; Today CTA above fold at 360×640; API p95 ≤8s; audio upload ≤2s for 28s mono Opus/WebM/MP4 |
| Reliability | Local drafts survive network drop; idempotent submissions; retries with backoff; AI failures never delete audio; server-authoritative time |
| Devices | Chrome Android (primary), Safari iOS 16.4+ (`audio/mp4` capture supported; handle MIME), Chrome/Safari desktop; test on 2 physical phones |
| Accessibility | ≥44px tap targets; transcript + captions for all Ollie audio; labels + numerals + emoji (not colour-only); contrast ≥4.5:1; reduced motion respected; plain English UI copy (native-language audio/transcript options) |
| Languages | P0 UI English-only; proof any of 23 Saaras languages; Ollie voice English default + 10 Indian languages (Hinglish code-mix via `hi-IN` option); card text English |
| Scale | 1 real Crew (4–6) + demo Crew during hackathon; design for 50 beta users, ≤1,000 proofs; PAYG rate limits (STT 150/min, TTS 150/min, 105B 60/min, Prism 120/min) are ample |
| Testability | Scoring/normalization/streak functions pure + unit-tested; seeded fixture Crew + `DEMO_MODE=1` canned fallback only for demo, clearly flagged and never used for real scoring |
| Design system | “School notebook × scorecard”: cream paper, ink blue, vermilion accent, bold display type, stamp/Proofday seal, chunky tappable tiles; no generic purple gradient/dashboard cliché; deliberate empty states and microcopy |

---

## 11. Analytics & validation plan

### 11.1 Event taxonomy (server + client; no PII/text in props)

`auth_completed`, `crew_created`, `crew_joined`, `onboarding_step_completed(step)`, `ladder_generated(duration_ms, fallback)`, `if_then_saved`, `reminder_banner_shown`, `reminder_ics_downloaded`, `checkin_started(start_latency_s, mode)`, `rescue_offered`, `rescue_started`, `recording_submitted(duration_s, attempt)`, `proof_uploaded`, `transcript_ready(ms, words)`, `phase_a_completed(ms, fallback)`, `followup_asked`, `followup_answered(skipped)`, `prism_gate(result, uncertain_count, p_bucket)`, `proof_scored(score, status, ms)`, `needs_witness`, `vouched`, `flag_raised`, `proof_void`, `card_generated`, `card_shared(channel)`, `share_link_opened`, `feed_opened`, `cheer_sent`, `poke_sent`, `u_turn_used`, `comeback_badge`, `season_closed`, `account_deleted`.

### 11.2 Metrics and beta targets (directional only; n = 4–6 real testers)

| Metric | Definition | Beta check |
|---|---|---|
| Activation | % signed-up testers submitting first full proof within 24h | ≥60% of invited testers |
| Completion | % scheduled testers submitting a full/Rescue proof per day | ≥50% by Day 3–4 |
| Latency | stop-recording → Ollie audio starts; stop-answer → receipt | p50 ≤5s / p95 ≤8s |
| Scoring gates | % proofs scored vs Needs Witness vs rejected vs failed | Needs Witness ≤20%, rejected <5%, failed <5% |
| Rescue | “Not in the mood?” taps → Rescue completed | track; target ≥50% of taps convert |
| Spread | cards generated / scored proofs; share link opens; signups from links | ≥30% of scored proofs generate a card |
| Return after miss | missed scheduled day → proof within 48h | track; qualitative |
| Comprehension | testers who can explain “why the winner won” | ≥80% of testers explain quality + consistency vs raw score |
| Usability | time from Start to scored receipt without help | ≤2 min |

**Usability checks (Days 3–4, 4–6 testers in one mixed-skill Crew; final check on Day 4):** observe first proof without help; ask “who is winning and why?” (target: explain consistency/quality/Growth); “what happens if you miss a day?”; “would this feel fair vs Duolingo leagues?”; one thing that felt unfair. Record raw quotes and failures in README; never extrapolate to 30-day retention.

---

## 12. Scope and acceptance criteria

### 12.1 P0 — must ship (MVP, 24 items)

| ID | Feature | Acceptance criteria |
|---|---|---|
| AUTH-01 | Email/password auth + 18+ consent notice | Sign up/in/out works; consent timestamp stored; unauthenticated redirected |
| CREW-01 | Create/join Crew by link/code, max 8 | Invite joins correct Crew; 9th blocked; creator regenerates code; one active Crew/user |
| ONB-01 | Skill + 105B ladder (+template fallback) | 5×3 ladder saved; fallback works if AI fails; ≤8s p50 or skeleton continues |
| ONB-02 | Habit plan + if-then sentence | Days (≥2)/minutes (5–120)/time/if-then saved; copy uses exact sentence |
| ONB-03 | Ollie language + rhythm + baseline preview | English default; mic denied → typed fallback; baseline copy correct |
| TRK-01 | Today dashboard + states + reminder banner + .ics | All states render; banner due only at/after time on scheduled undone days; .ics downloads valid recurring event |
| TRK-02 | Check-in: minutes, note, auto-Rescue threshold | Full threshold `max(2, ceil(0.5×target))`; below auto-Rescue; Rescue min 2; Show Up mapping correct |
| TRK-03 | Rescue flow | 2+ min + 8–15s micro-proof; score capped 6.0; counts in Quality/Growth at capped score; not Daily board; consistency 0.5 |
| TRK-04 | Streak, rest days, U-turn, Comeback, technical pending, Bonus | Rules in §6.6 pass with fake-clock unit tests, incl. Season-boundary U-turn and Crew rest-day denominator |
| TRK-05 | Skill tab: ladder, focus, numeric stats, practice log, Notebook | Values equal server aggregates; log lists every scored proof once; Notebook status transitions deterministic |
| EVT-01 | Issue/Season calendar + 5 events; Cold Recall pre-questions; Before & After fallback | Events/cutoffs match §6.1–6.2; Cold Recall questions before recording; fallbacks work |
| PRF-01 | Recorder: full 10–28s, Rescue 8–15s, 2 takes, MIME handling, typed fallback, draft | Works Android Chrome + iOS Safari; ≤28s enforced client+server; drafts survive reload/network |
| PRF-02 | Saaras transcription (codemix, keyterms, no chunking) | ≤28s single REST call; empty/<8 words → re-record prompt (not a miss); typed fallback |
| PRF-03 | Phase A: 105B evidence quotes + Ollie follow-up + Prism safety; Bulbul TTS | JSON schema valid; quotes validated; TTS text fallback; Cold Recall/Rescue paths skip correctly |
| PRF-04 | Answer turn + Phase B: Saaras + single Prism batch + gating | Gating matrix §6.7 exact; U=1 neutral tile; U≥2 or invalid required quote or on_task fail → Needs Witness; rejection path; scores only valid values |
| PRF-05 | Receipt + Proof 5 grid + Ollie line + card gating | Displays Proof Score, 5 tiles, per-check feedback, verified quotes only; no card unless scored |
| PRF-06 | Needs Witness: Vouch + Flag/void rules | One Vouch resolves using stored Prism tiers (retroactive Season recompute); unvouched has 0 League/Consistency credit; flags/void rules incl. 2-person Crew; void recomputes streak/League and deletes share card |
| LGE-01 | Today board + Daily Champ | Ranked full proofs only; ties Explain→Evidence→shared; Baseline/Pending/Rest sections |
| LGE-02 | Season League formula + anchor + explainer + Most Improved | Scores match §6.4 incl. Baseline in Quality and Rescue; explainer shows components/anchor; eligibility rules |
| SHARE-01 | Proof Card copy + `/share/[cardId]` landing | Copy text matches §6.8 template incl. footer variables; quote picker/custom moderation; hidden skill absent from landing; landing spoiler-free, no audio/transcript, opaque id; voided/deleted proof 404s and card is invalidated on void |
| CREW-02 | Crew streak (scheduled denominator, neutral all-rest day) + members/invite | Threshold math correct incl. rest days; all-rest neutral; rename/regenerate code; leave works |
| FEED-01 | Crew feed with spoiler gate + Cheer + Vouch + Flag | Locked until today's proof submitted (no rest-day exception); Vouch/Flag rules; no Poke in P0 |
| SAF-01 | Moderation/injection rejection, rate/cost guards, error states, fallback ladder | Caps enforced; 402 banner; retries capped; no dead ends |
| SAF-02 | Delete account + retire audio + remove any push; analytics events + request IDs | Cascade verified; bucket object gone; events logged without audio/text |

### 12.2 P1 — should / post-MVP (if time)
Milestone verification + level-up; 10–20s clip/photo upload (optional Clef check if Day-0 passes); guest-first capture from share links; 1v1 Duel on today's event (delta vs own rolling average, no score effect on League); Poke + Poke reply; Web Push via Cloudflare Worker Cron + VAPID + service worker; email reminders; dynamic 1200×630 OG image; Growth Report page/card; sparklines; 105B personalized Today's 2-min plan; JSON export; Mayura cross-language feed/cards; Dictate voice check-in → JSON; Document AI notes import; Google OAuth; admin remove member/block + flag appeal; badge page.

### 12.3 P2 — won't ship in 5 days
Native apps; full-duplex realtime voice calls; video-AI judging as primary; Voice Agents telephony; voice cloning; money stakes; public discovery/global leaderboard; DMs/chat; clinical/mental-health features; AI tutor curriculum; offline scoring.

---

## 13. QA, Day-0 gates and unresolved items

### 13.1 Day-0 keyed probes
**Blocking four (run first with the API key):**
1. **Saaras v4** on 8 clips ≤28s (English ×2, Hindi/Hinglish ×2, Tamil-English ×2, Bengali-English ×2; phone mic, some noise): ≥80% key-term accuracy; p95 ≤3s; readable. Fail → shorter clips/explicit language, then typed-first fallback.
2. **Bulbul v4 Flash voice:** audition `chhavi_hi_kids`, `kunal_hi_kids`, `ritu_hi_kids`, `nupur_en_kids`, `aditi_en_stories`, `ishita_enhi_companion`, `simran_enhi_companion`, `simran_hi_social_energetic`; English + one Indian language, native script; pick 1 English + 1 Indian persona; p95 first audio ≤2s. Fail → companion persona, shorter lines, text with optional audio.
3. **105B structured JSON:** ladder, Phase A quotes/question, Cold Recall questions (20 varied skills); 20/20 valid after ≤1 repair; p50 ≤3s; quotes substring-valid. Fail → fallback `deepseekv4.1-flash-1214`/`glm5.3-flash`; simplify schema.
4. **Prism calibration:** 30 labelled items (English + code-mixed) across Evidence/Explain/Struggle + on_task/injection: ≥80% agreement; verify U≤1 keeps Needs Witness ≤20% and doesn’t let wrong proofs pass; test thresholds 0.70/0.75 (and 0.90 for context). Fail → lower thresholds or default more checks to neutral 1/U=1; never claim calibrated on our rubric until measured.

**Secondary (same day if time):** scoring stability (same proof ×3, range ≤1.0), duplicate-audio hash guard, scoring monotonicity (raising any proof score never lowers League; exhaustive over all 7^5 full-proof combinations and all valid full/Rescue patterns, 158,340 cases), media capture on Android + iPhone Safari, end-to-end latency, credit usage per proof (~₹0.85–1.20), email auth works, `.ics` validates.

### 13.2 E2E acceptance scenarios (run before demo)
1. New user via invite → signup → onboarding → baseline proof Day 1 (not ranked) → next day full proof Day 2 ranked on Daily + League.
2. Standard Teach It: record ≤28s → Ollie follow-up (TTS) → answer → Phase B score receipt; verify values only from valid set and grid consistent with score.
3. Cold Recall: Ollie asks 2 questions before recording; answer in one take; receipt; no post-proof follow-up; only Evidence quote required (a missing Struggle quote does not block).
4. U=1 low-confidence check → neutral 1 + ❔ tile, proof scored (no witness). U=2 or invalid/missing required quote → Needs Witness → Crew Vouch → scored using stored top tiers; unvouched has no League/Consistency credit; invalid quote hidden.
5. `on_task < 0.75` → Needs Witness; Rejected safety/injection → no score, one re-record; void by 2 flags (and 1 flag in 2-person Crew) → 0 Show Up/streak/Consistency, share card deleted, re-record allowed.
6. Rescue: auto-rescue below half target; explicit Rescue; capped 6.0; counts in Quality/Growth; not Daily board; protects streak; consistency 0.5.
7. Streak: planned rest day neutral; missed scheduled day → paused → proof next day uses U-turn (streak continues, no Comeback); second miss resets → next proof streak 1 + Comeback; U-turn across Season boundary uses missed day's Season.
8. Crew streak: scheduled denominator; members on rest excluded; all-rest day neutral carries streak; Bonus practice doesn’t count.
9. Share: Proof Card copy text matches template; hidden skill absent from landing; `/share/[cardId]` works; recipient CTA opens own event path.
10. Reminder: due banner appears only after preferred time on scheduled undone day; `.ics` recurring correct; done day hides banner.
11. Delete account → login blocked, audio objects gone, Crew boards no longer list user.
12. Season end: final standings freeze (test with fake clock), next day Season increments, new Baseline needed, Issue/event reset Day 1.
13. Duplicate audio: re-upload an earlier proof's audio file → `duplicate_audio`; re-record allowed once; upload counter increments; no score.

### 13.3 Open items / assumptions (resolve during build)
- Exact Prism thresholds and U=1 neutral rule after Day-0 labels (target Needs Witness ≤20%); if Prism pass is worse, lower thresholds or make more checks neutral; never overstate calibration.
- Best Bulbul persona pair (English + one Indian language); default pace/pitch.
- Voice UX on iOS Safari MIME (`audio/mp4`) + MediaRecorder compatibility.
- Supabase auth email/password speed; if email confirmation blocks testers, disable confirmation for beta.
- `.ics` import behavior in Google Calendar/Apple Calendar.
- Whether 28s cap feels too short for Teach It / Before & After; testers; do not exceed 28s (REST cap); a 2-chunk MediaRecorder flow is P1.
- Whether 5% Growth weight still communicates “improvement matters” in UI; Most Improved badge + Growth tile + explainer must carry that story.
- Demo script timing + whether live uses Before & After (Day 5) or a pre-seeded Crew on another day (must match Issue calendar).
- Name “Proofday” domain/handles/trademark check (not done).
- Team/track final confirmation (T4 default; T5 parked).

---

## 14. Sources used in this spec (retrieved 25 Dec 2026)

- Kidman et al., JMIR, "When and Why Adults Abandon Lifestyle Behavior and Mental Health Mobile Apps", 18 Dec 2024: https://pmc.ncbi.nlm.nih.gov/articles/PMC11694054/
- Duolingo Friend Streak blog, 20 Sep 2024: https://blog.duolingo.com/product-lessons-friend-streak/
- Duolingo streak habits/Streak Freeze blog, 31 Jan 2022: https://blog.duolingo.com/how-duolingo-streak-builds-habit
- Duolingo Q2 2026 shareholder letter (Streak Revival 15.4M; ~8M inactive): https://www.sec.gov/Archives/edgar/data/1562088/000162828026053299/q2fy26duolingo6-30x26share.htm
- Sirois & Pychyl, 2013: https://eprints.whiterose.ac.uk/id/eprint/91793/1/Compass%20Paper%20revision%20FINAL.pdf
- Steel, 2007: https://prism.ucalgary.ca/bitstream/handle/1880/47914/Steel_PsychBulletin_2007_Postprint.pdf
- Gollwitzer & Sheeran, 2006: https://doi.org/10.1016/S0065-2601(06)38002-1
- Harkin et al., 2016: https://doi.org/10.1037/bul0000025
- van Eerde & Klingsieck, 2018: https://doi.org/10.1016/j.edurev.2018.09.002
- Evidence-grounded LLM judging (ACL 2026): https://aclanthology.org/2026.emnlp-main.566.pdf
- LLM-as-a-judge design study (ACL 2026): https://aclanthology.org/2026.gem-main.19.pdf
- MLflow, "Can You Trust LLM-as-a-Judge Evaluations?", 2 Dec 2026: https://mlflow.org/articles/when-can-an-llm-judge-another-llms-output
- Peer assessment reliability with ≥3 peers (ICC single .22; Springer, 2024): https://link.springer.com/article/10.1007/s10984-024-09505-0
- Friendship bias in peer assessment (+0.164, T&F 2025): https://www.tandfonline.com/doi/full/10.1080/0969594X.2025.2570248
- Peer-awareness notification timing (UbiComp 2024): https://dl.acm.org/doi/10.1145/3675094.3677576
- DPDP Rules 2025, MeitY: https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa ; PIB release: https://www.pib.gov.in/PressReleasePage.aspx?PRID=2190014
- Vercel Cron usage & pricing (Hobby once/day): https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing
- Cloudflare Workers Cron Triggers: https://developers.cloudflare.com/workers/configuration/cron-triggers ; limits: https://developers.cloudflare.com/workers/platform/limits/
- Sarvam docs: https://docs.sarvam.ai/ (see plan.md Appendix A for page-level URLs)
- Official hackathon page, FAQ, wall: https://www.sarvam.ai/year-end-hackathon ; /faq ; /wall
