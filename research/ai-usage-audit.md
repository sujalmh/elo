# AI usage audit (read-only review, 29 Dec 2026)

Independent read-only review of how Elo calls AI models in `lib/ai/**`, `lib/sarvam/**`, `lib/services/**`,
`app/api/**`, `mobile/src` and config. Scope was efficiency, correctness, accuracy, and whether any AI is
used "for the hackathon" rather than because it helps the user. **No code was changed as part of this
review**; recommendations below are a backlog, not a description of shipped behaviour.

## Verdict

- Core AI is load-bearing, not decorative: **Saaras** (`saaras:v4`) for voice input, **Prism**
  (`sarvam-prism`) for safety gates + calibrated Evidence/Explain/Struggle tiers, **DeepSeek**
  (`deepseekv4.1-flash-1214`) for structured extraction/follow-ups/coaching, and **Bulbul**
  (`bulbul:v4-flash`) for Ollie/proof speech. All arithmetic and gating stay deterministic on the server.
- **DeepSeek is already the primary chat model almost everywhere.** `chatModelSpecs()` tries DeepSeek
  first (`reasoning_effort: "none"`) and 105B second. The only remaining 105B-primary call is
  **onboarding ladders** (`ladderModelSpecs()`), and 105B is the default fallback for every other strict
  JSON call. The repo's own Day-0 probe logged 105B at 11–12/20 on strict JSON vs DeepSeek 20/20.
- Most questionable AI is **over-provisioning**, not missing AI: an LLM re-ranks reading
  recommendations that already have deterministic ranking/reasons; a "give me focus ideas" LLM call
  already has a deterministic ladder fallback; TTS is regenerated under new UUIDs for identical text.

## Model map (defaults in code / `.env.example`)

| Purpose | Model | Where |
|---|---|---|
| Chat structured JSON (proof Phase A, combined pass, Ollie chat, onboarding chat, reading recs) | DeepSeek first → 105B fallback | `lib/sarvam/client.ts` `chatModelSpecs()` |
| Onboarding ladders | **105B first** → DeepSeek | `lib/sarvam/client.ts` `ladderModelSpecs()`, `lib/ai/ladder.ts` |
| Safety gates + grading tiers | `sarvam-prism` (batched questions per call) | `lib/ai/pipeline.ts`, `lib/ai/prompts.ts` |
| Speech-to-text | `saaras:v4` | `lib/ai/transcribe.ts`, `lib/sarvam/client.ts` |
| Text-to-speech | `bulbul:v4-flash` (11 language speakers) | `lib/sarvam/client.ts`, `lib/services/ollie*.ts` |
| Outbound voice calls (opt-in) | Sarvam Voice Agents Instant Outbound, behind `SARVAM_VOICE_CALLS_ENABLED=1` | `lib/services/activityCallScheduler.ts` |
| Everything else (vouch, share quotes, feedback, notebook title, 2-min plan, UI translations) | Deterministic / static dictionaries | `lib/services/*`, `lib/i18n/*` |

Provider is Sarvam only; DeepSeek is a Sarvam-hosted model ID (no separate SDK/key). Local `.env.local`
does not override any `SARVAM_*_MODEL` and keeps `SARVAM_VOICE_CALLS_ENABLED=0`.

## Call sites and judgement

| Call site | Model | Verdict | Note |
|---|---|---|---|
| Proof submit → STT | Saaras | Keep | Typed fallback exists; upload capped 3/day. |
| Proof Phase A extraction (quotes, follow-up, gap) | DeepSeek → 105B | Keep model; drop 105B fallback | Quote substrings are re-validated; some state fields are sent but unused by the prompt. |
| Prism-A safety gate | Prism | Keep | Cheap, fast, fail-closed. |
| Proof follow-up TTS | Bulbul | Keep | Per-proof path, cleaned by retention. |
| Phase B fallback (when Phase A JSON fails) | Prism | Fix | Can score a typed proof against an empty answer; Vouch then locks those tiers. |
| Proof answer → STT + Prism tiers | Saaras + Prism | Keep; add safety | Answer transcript is in state but not asked any safety question. |
| Proof retry | All of the above | Keep | Manual, once per failed proof. |
| Combined pass (Cold Recall / Rescue / Bonus) | Saaras + DeepSeek + Prism (3 tiers + 3 safety in one call) | Keep | Good consolidation. |
| Cold Recall question generation | DeepSeek → 105B + 2 TTS | Fix grounding | LLM-authored `expected_fact` becomes Prism's grading reference with no containment check. |
| Onboarding chat | DeepSeek → 105B + TTS | Keep | Genuine multi-language NLU with deterministic fallback. |
| Coach chat (+ actions) | DeepSeek → 105B + TTS | Keep; trim state | Action sanitizers are server-side. State is bloated (all shelf can-dos, long history). |
| Focus ideas ("Ask Ollie for ideas") | DeepSeek → 105B, no TTS | Simplify | Deterministic ladder picks already exist; occasional vague ideas. |
| Ollie speak (arbitrary text → TTS) | Bulbul | Cache | New UUID object per call; also accepts any text ≤400 spoken chars. |
| Daily brief | Deterministic copy + Bulbul TTS | Cache | No LLM, but re-synthesizes the same lines on every load. |
| Voice transcribe (chat/onboarding) | Saaras | Keep | Typed path exists. |
| Onboarding ladders | **105B** → DeepSeek → template | Swap to DeepSeek only | Last 105B-primary call; 5 calls in parallel during onboarding complete. |
| Reading recommendation ranking/reasons | DeepSeek → 105B | Make deterministic | Pool, scoring, guards and fallback reasons already deterministic and stricter. |
| Activity voice calls | Voice Agents | Keep (gated) | Real phone reminder use case, off by default, consent + time window + callback cap. |

## Main findings

1. **Swap ladders to DeepSeek and drop 105B from active duty.** `ladderModelSpecs()` is the last place
   105B leads, with a different `reasoning_effort` setting from the other path. After a DeepSeek schema
   failure the code still spends two attempts on the known-unreliable 105B before falling back
   deterministically. Note the cost table lists both chat models at the same rate, so the win is
   accuracy/fewer retries rather than an encoded price difference.
2. **Retry fan-out can exceed route timeouts.** `callChatJson` can make up to 2 models × 2 schema attempts
   × 2 network attempts = 8 HTTP calls (Ollie chat timeout 10s, route `maxDuration=30`; ladders 12s × 5 in
   parallel, route `maxDuration=45`). 429/5xx retries re-hit the same provider/model; a 429 still advances
   to the second model.
3. **TTS is regenerated and orphaned.** `ollie/chat`, `ollie/speak` and `ollie/brief` each write a new
   UUID MP3 with no content cache, and retention only cleans proof-question and recall-prompt audio.
   Mobile Receipt auto-calls `/api/ollie/speak` on mount; web Today calls `/api/ollie/brief` on every load
   or state change, re-synthesizing deterministic copy.
4. **Reading recommendations put an LLM in a hot path.** Called on every reading-overview cache miss
   (including Log Practice sheet current-book lookup and post-mutation refreshes); the 30-minute cache is
   in-memory per server instance. Same-author hallucination had to be patched after the fact.
5. **Correctness / safety / accounting defects.**
   - Typed standard proofs still generate and wait for an Ollie follow-up that typed Phase B ignores.
   - Cold Recall `expected_fact` is fed to Prism without grounding validation against earlier transcripts.
   - Answer transcript is never safety-gated (Phase B asks only tiers).
   - STT cost logs ₹0 for webm/m4a because duration is null and only MP3 frames are estimated.
   - `PRISM_VERIFY_THRESHOLD` is parsed in `lib/env.ts` but gates use hardcoded thresholds.
   - Ladder template fallbacks are cached indefinitely (no TTL); `completeOnboarding` lacks a rate limit
     and does not enforce the shelf cap on newly inserted skills.
   - In-memory rate limits are per warm serverless instance; budget guard scans `api_usage` and is
     non-atomic (concurrent calls can overshoot), and outbound voice calls bypass `api_usage`.

## Prioritized recommendations (backlog, not implemented)

| Priority | Recommendation |
|---|---|
| P0 | Make DeepSeek the only chat model (ladders included, `reasoning_effort: "none"`); drop 105B from default fallback chains; deterministic fallback after one failed repair instead of a second weak model. |
| P0 | Cap retry fan-out (one repair total, no fallback model on 429/5xx/network) and keep worst case under route `maxDuration`; serialize/limit ladder generation. |
| P0 | Content-address TTS by hash(text, language, speaker, model) and reuse; pre-render fixed lines (brief, greeting, receipt prompt); clean up orphaned `ollie/*` audio; stop mobile auto-fetching receipt speech on mount. |
| P0 | Rate-limit `/api/onboarding/complete`, `/api/onboarding/ladder`, `/api/proofs/recall-questions`, `/api/reading/overview`; enforce shelf cap; reuse unexpired recall prompts; add a per-user daily AI quota and atomic budget accounting. |
| P0 | Fix STT duration/cost logging, log outbound voice calls, and either wire `PRISM_VERIFY_THRESHOLD` or remove it. |
| P1 | Typed standard proofs skip the follow-up/awaiting phase; remove unused Phase A state fields; shrink coach state. |
| P1 | Ground Cold Recall `expected_fact` in supplied transcripts/quotes and require non-empty sources; allow timeline fallback under `AI_DISABLED`. |
| P1 | Safety-gate the answer transcript and avoid Vouch locking tiers from the empty-answer fallback path. |
| P1 | Replace reading-recommendation LLM with the deterministic ranking/reasons (or persist LLM output per user/day off the hot path); replace focus ideas with deterministic rotation or a tiny dedicated prompt. |
| P1 | Validate native script across all ladder levels/cheat-sheet; give template ladders a TTL or cache only AI ladders. |
| P2 | Standardize guard behaviour (`AI_DISABLED` / budget) across chat, ladder, reading and recall; restrict `/api/ollie/speak` to known server copy or cached hashes; add per-route/model cost dashboards and fallback/repair-rate alerts. |

## What to keep

- Prism separated from chat: safety gates + calibrated tiers, batched questions, fail-closed gating, and
  deterministic score arithmetic in `lib/scoring/`.
- Strict JSON schemas + one repair + degenerate-repeat detection; quote substring and native-script checks.
- Deterministic fallbacks and reuse: Ollie onboarding/coach regex fallback, ladder template, recall warm-up,
  reading deterministic reasons, deterministic feedback/2-min plan/notebook title, Vouch reusing stored
  tiers, custom quote blocklist, static translated dictionaries (no paid translate API).
