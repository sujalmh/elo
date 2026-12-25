# Elo

**Your daily proof, rated.**

Elo is a skill-and-habit tracker for small friend groups. Everyone picks their own skill, practises daily, gives one short voice proof, answers one question from Ollie the owl, and climbs a fair Season League with their Crew.

**Sarvam AI Year-End Hackathon 2026 · Track T4 Learn a New Skill**

- **Live app:** https://elo-lyart-ten.vercel.app
- **Repo:** https://github.com/sujalmh/elo
- **Design:** [Painted League board](design/sketch-board.webp) · [UI plan](design/ui-plan.md) · [preview](design/elo-preview.html) · [full board](design/sketch-board.html)
- **Plans (reference):** [feature plan](research/feature-plan.md) · [product spec](research/reference/product-spec.md) · [architecture](research/reference/architecture.md) · [implementation plan](research/reference/implementation-plan.md) · [research](research/reference/plan.md)

## What works today (end of Day 1)

- **Auth, consent and Crews** — email sign-up/sign-in with 18+ consent, Crew create/join by 6-character code or invite link (`/join/[code]`), 2–8 members, one active Crew per user.
- **Onboarding** (`/onboarding`) — painted skill picker → level → 5-level ladder (Sarvam 105B/fallback, with a template fallback) → weekly plan, if-then cue and reminder time → Ollie language (11 options) → baseline preview.
- **Today** (`/app/today`) — real server bootstrap: Issue, Season day, event, due-reminder banner, Season Trail, streak, 2-minute plan, cue, `.ics` download; check-in sheet with auto-Rescue threshold; works end to end into the recorder (mic + typed fallback + local drafts).
- **Marked Card receipt preview** (`/app/today/receipt/[proofId]`) — scored, Rescue-capped and Needs a Crewmate states in Painted League, with a Proof Card share-text preview.
- **Settings** (`/app/settings`) — profile, language, plan, `.ics`, invite link, leave Crew, typed-confirmation account deletion, sign out.
- **Public pages** — landing with working auth dialog, `/how-it-works` explainer, `/privacy` notice.
- **Backend (merged on `main`)** — Supabase schema with deny-all RLS and service-role-only RPCs, two-phase proof pipeline (Saaras → 105B/fallback + Prism → Bulbul → answer → Prism tiers → server gating/scoring), receipts, share cards, Vouch/Flag, Crew and Skill overview APIs, retention and account deletion. Ollie-asks, Vouch, Ladder/feed, Proof Card landing and full tracker UI wiring land next (Day 2–3).

## Scoring in one screen

- **Proof Score** = 10 × (Evidence + Explain + Struggle) / 6 → only 0.0, 1.7, 3.3, 5.0, 6.7, 8.3, 10.0. Rescue (2-minute version) is capped at 6.0.
- **Proof 5**: Show Up · Evidence · Explain · Struggle · Growth. Show Up compares minutes with your own plan; Growth is feedback only and never enters the score.
- **Season League** = 5% Growth Index + 55% Proof Quality + 40% Consistency over a 5-day Season. Baseline is your first full proof of the Season (counted in Quality, not ranked daily). Anchor = mean(Baseline + your first two scored proofs after it) − 0.5. Eligibility = Baseline + at least one ranked full proof; Most Improved requires two.
- **Worked example (Season 1, Day 5):** Aisha 85.3 (Python) · Rohan 78.5 (UPSC) · Tanvi 75.3 (Tamil) · Riya 69.5 (Guitar). Aisha wins with full consistency and the largest growth bonus, even though Rohan has the highest Quality.
- **Monotonicity:** raising any proof score never lowers a League Score across all 12⁵ full/Rescue sequences (248,832 cases, tested in `tests/scoring/league.test.ts`). Pre-Baseline Rescues do not enter League Quality/Growth (they count in Consistency and streak).

## How Sarvam is used

| Product | Model / endpoint | What it does | Fallback |
|---|---|---|---|
| Saaras v4 | `POST /speech-to-text`, `mode=codemix`, `keyterms` | Proof and answer transcription (any of 23 languages) | Typed proof/answer |
| Sarvam 105B | `sarvam-105b` via `/v2/chat/completions`, strict JSON Schema, reasoning off | Onboarding ladder (primary) | `deepseekv4.1-flash-1214` → template ladder |
| Fallback JSON model | `deepseekv4.1-flash-1214`, `reasoning_effort: none` | Phase A quotes, Ollie follow-up, share quotes, Cold Recall questions, misc JSON (105B structured output was unreliable) | 105B → Needs a Crewmate |
| Prism | `sarvam-prism` via `/v2/systemone` | Safety gates (`on_task`, `prompt_injection`, `harassment_nsfw`) and calibrated Evidence/Explain/Struggle choice tiers; server does all gating and arithmetic | Needs a Crewmate |
| Bulbul v4 Flash | `bulbul:v4-flash` via text-to-speech | Ollie's voice (English default, 11 languages; native script) | Show the question as text |

## Day-0 probe results (measured 25 Dec 2026)

Raw evidence is git-ignored in `research/probes/day0-results.json` (synthetic fixtures only; no keys stored). Estimated spend across probes and fallback run: ₹7.62.

| Probe | Target | Measured | Verdict |
|---|---|---|---|
| Saaras v4 STT (8 clips) | key-term ≥80%, p95 ≤3s | 8/8 clips ≥80% (avg 97.5%), p95 460ms — Bulbul-synthetic speech, not phone mic | PASS |
| Bulbul v4 Flash (8 auditions + 11 languages) | audio returns, low latency | 8/8 auditions + 11/11 language smoke HTTP 200; en-IN `nupur_en_kids`, hi-IN `ishita_enhi_companion`; TTFB p50 154ms / p95 164ms | PASS |
| Sarvam 105B structured JSON (20 cases) | 20/20 valid after ≤1 repair | 11–12/20 valid (ladder 3/3, phase_a 3–4/10, cold_recall 2–4/5) | FAIL → fallback |
| Fallback `deepseekv4.1-flash-1214` (same 20 cases) | 20/20 valid after ≤1 repair | 20/20 valid (19 first try + 1 repair); p50 913ms, p95 4.6s | PASS |
| Prism calibration (30 labelled items) | ≥80% agreement, Needs a Crewmate ≤20%, no unsafe escape | 95% agreement (171/180); gates @0.70: 23 scored, 3 Needs a Crewmate (10%; 4.2% of legit on-task), 4 rejected, 0 unsafe/off-task escaped; p50 109ms / p95 132ms | PASS |
| Browser `MediaRecorder` → Saaras | browser webm/opus accepted | 10.0s webm/opus (167KB) from our recorder with Chrome fake mic fed a TTS clip → HTTP 200, 654ms, transcript accurate for recorded span | PASS (synthetic input; physical phone mic still a Day-2 gate) |

## Run locally

```bash
bun install
cp .env.example .env.local   # fill Supabase URL/keys, Sarvam key, secrets
# Apply supabase/migrations/0001_init.sql → 0002_rls.sql → 0003_functions.sql
# Create the private storage buckets (proof-audio, tts-audio):
bun scripts/setup-storage.ts
bun run dev                  # http://localhost:3000
bun run verify               # typegen + tsc + vitest + next build
bun scripts/day0-probes.ts --section=stt,tts,chat,prism,chat-fallback
VERIFY_BASE_URL=http://localhost:3111 bun scripts/verify-proofs.ts   # live proof-pipeline smoke
```

Stack: Next.js 16 (App Router, TypeScript strict), CSS Modules on Painted League tokens, Supabase (Postgres + Auth + private Storage, BFF with service-role server access and deny-all RLS), Sarvam AI, Vitest, Vercel (`bom1` project).

## Honest limits (as of Day 1)

- **Physical device QA is not done yet.** Mic capture, MIME handling and playback have been verified only in desktop Chrome (including a fake-mic MediaRecorder run); Android Chrome and iPhone Safari are the Day-2 hard gate.
- **105B structured JSON is unreliable** (11–12/20). Ladders still try 105B first; Phase A, Cold Recall and other JSON use `deepseekv4.1-flash-1214` first with 105B as fallback. If both fail, the proof becomes Needs a Crewmate rather than a fake score.
- **Email confirmation** is still ON at the Supabase project level (`mailer_autoconfirm=false`); beta signup creates already-confirmed accounts through the server's admin path, and the confirm-email notice UX remains as a fallback.
- **UI still being wired:** Ollie asks + answer screen, Vouch review, Crew Ladder/feed, Proof Card landing (`/share/[cardId]`), full Skill tracker (ladder, stats, log, Notebook) and live receipt fetch are next. In production, Today is live; `/app/today/record` works after a real check-in; `/app/today/receipt/[proofId]` is still a development preview until Day 2 wiring.
- Notifications are in-app due banner plus `.ics` only; no push.
- No clinical claims; 18+ only.
