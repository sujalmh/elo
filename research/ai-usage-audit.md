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

## Implementation (batch 25)

Implemented on branch `backend-ai` in incremental commits (migration 0010 has since been applied to Elo's
Supabase project and its 5 tables, `api_usage.meta`, RLS and RPCs were verified live; runtime code still
fails open when any of these objects is missing so previews/older environments stay deploy-safe).

| Area | What changed |
|---|---|
| Model + retry/deadline policy (P0) | Structured chat is DeepSeek-only (`deepseekv4.1-flash-1214`, `reasoning_effort: "none"`); `chatModelSpecs()` skips `sarvam-105b` in all slots and `ladderModelSpecs()` aliases it. `callChatJson` makes at most 2 HTTP calls on one model: initial + one strict schema repair OR one transport retry (network/timeout/5xx only); 429 is never retried and there is no second model; 402 maps to `credits_exhausted`. Per-route deadlines keep chat/ladders/proofs inside `maxDuration` (Ollie chat 10s×2 + backoff ≤ 30s; ladders share a 28s onboarding budget with concurrency ≤2; proofs 45s). Prism/STT/TTS each allow one network/5xx retry, no 429 retry, with deadlines. |
| Guards, quota, rate limits, shelf cap (P0/P2) | `0010_ai_governance.sql` adds `ai_budget_holds` + `ai_budget_reserve`/`release_ai_budget_hold`, `rate_limits` + `check_rate_limit`, `tts_cache`, `ladder_cache`, `reading_recommendation_cache`, `api_usage.meta`; all deny-all RLS service-role-only, security definer with pinned `search_path`, idempotent SQL. `assertAiAllowed` order: `AI_DISABLED` → atomic hold (`AI_USER_DAILY_BUDGET_INR=25`, `AI_USER_DAILY_REQUEST_LIMIT=120`, global budget) → key check; holds released in `finally`; RPC/table errors fail open. New `user_budget_guard` / `user_quota_guard` codes (429 non-retryable). DB-backed rate limits with in-memory fallback: `/api/onboarding/complete` 6/10m, `/api/onboarding/ladder` 10/min, `POST /api/skills` 10/min, recall-questions 10/min, reading overview 60/min, Ollie chat 20/min, speak/brief/transcribe 30/min. `completeOnboarding` enforces existing+new shelf ≤5, skips AI for same-name updates, bounds ladder concurrency ≤2 and uses one 28s budget; templates are never cached; only AI ladders use a 30-day cache. Cold Recall reuses the latest unexpired unconsumed prompt for a check-in (re-signs stored audio, same id/expiry/questions/sourceProofIds, no LLM/TTS). Guard semantics standardized: deterministic degrade for Ollie chat, ladders, reading recs, Cold Recall warm-up/null question TTS; errors surface for STT and proof submit/answer/retry (proof failed/refunded). |
| TTS cache, retention, speak allowlist (P0/P2) | `synthesizeAndStoreCached` content-addresses Bulbul audio by `sha256(model|language|speaker|text)` at `tts/cache/<hash>.mp3` for Ollie chat/speak/brief; hits sign URL + bump `last_used_at`/`use_count` with no provider call, budget hold or `api_usage` row; misses synthesize→upload→cache row→sign. Proof follow-ups and recall prompts keep per-record paths. Retention adds `tts_cache` >45d objects+rows, legacy `ollie/chat|speak|brief/*.mp3` >30d via Storage pagination, previous-Proof-Day budget holds, expired rate-limit windows, `ladder_cache` >30d, expired `reading_recommendation_cache`; new steps tolerate missing tables/prefixes. `/api/ollie/speak` now rejects unknown text with `403 forbidden` and only allows known greeting lines, recorder prompt templates for the user's shelf skills (+ "this skill"), or exact trimmed `ollieLines` from the user's own proof feedback. |
| Cost accounting + Prism calibration (P0/P1) | `estimateAudioDurationSec` parses WAV, M4A/MP4, OGG/Vorbis/Opus, WebM/Matroska and MP3, with a bytes/bitrate fallback; STT cost logs duration for proof submit/answer/retry/voice route (`durationMs` or estimated, including failed provider attempts). Outbound voice calls log `api_usage` rows: dial attempt cost 0; webhook completion stores duration + cost using `SARVAM_VOICE_INR_PER_MINUTE` (default 0); dialing is gated by `assertVoiceCallAllowed` with hold release and guard errors mark the job `skipped` with the error code. `PRISM_VERIFY_THRESHOLD` is wired into `applyGates` via `verifyThreshold` (called by proof gating); default remains 0.70. |
| Proof pipeline + recall + coach state (P1) | Typed standard proofs skip follow-up/`awaiting_answer`, run typed Phase B immediately alongside Phase A + Prism-A safety, merge safety and finalize to a resolved receipt. Phase A state is trimmed to `event`/`ollie_lang`/`transcript`/`reference_proof`; `PROMPTS_VERSION` bumped to `batch25-v1`. `runPhaseB` asks `phaseBQuestions()` (tiers + safety nouls) and returns `safetySignals`; Phase A/Phase B safety merge takes `on_task` min, injection/nsfw max and fails closed on missing nouls while preserving known rejection signals; `prism_json` persists `phaseA`, `phaseB`, `merged_safety` and raw payloads with compatible top-level fields. Voice Phase A JSON-failure/no-follow-up uses `runProofOnlyPrism` (`tierQuestions('rescue') + safetyQuestions()`) for fair stored tiers then forces `needs_witness` (old empty-answer `runPhaseB` path removed). Cold Recall validator requires non-empty subset `source_proof_ids`, expected_fact ≥8 chars, ≥60% content-token coverage and ≥2 overlapping tokens in cited proofs' transcripts/quotes; violations trigger repair then warm-up fallback. Coach state shelf entries omit `canDo`; target `ladder_can_do` is sent once; messages trimmed to last 8 × 800 chars. Focus ideas use deterministic ladder rotation (no LLM call); ladder native-script validation covers every level, scaffold and cheat-sheet item. |
| Reading + observability (P1/P2) | Reading recommendations no longer call an LLM: deterministic `selectRecommendations(..., aiPicks: null)` with grounded reasons, L1 in-memory cache + persistent `reading_recommendation_cache` by user + sha256 fingerprint with expiry (read/write failures skipped); `getReadingOverview(..., includeRecommendations=true)` and `?recommendations=0` skip the lookup. `api_usage.meta` stores only whitelisted small primitives and `logUsage` retries without `meta` if the column is not applied yet; `callChatJson` logs each HTTP attempt after validation with `{attempt, repair, schema_valid, model_role}`. `lib/services/aiUsage.ts` exports `summarizeAiUsage` (`totals`, `byRoute`, `byModel`, `byUser` top 20 by cost then requests with `'anonymous'` fallback, `byDay`, `topErrors`, telemetry incl. `retiredModelHits`/`retiredModelRate` for `sarvam-105b`, budget context from `getEnv()` with today's IST Proof Day spend/fraction and user daily limits, and alert thresholds: `invalid_json_rate` >10% when chat attempts exist, `repair_rate` >20%, `ai_error_rate` >5% of requests, `retired_105b_hits` >0, `daily_budget_80pct` at >=80% daily budget); `GET /api/admin/ai-usage?days=7` (paginated `.range()` batches up to 50k rows) and `bun run ai:usage` report it using shared constant-time Bearer `CRON_SECRET` auth (`lib/auth/cron.ts`). The report script prints By user, budget, retired-105B telemetry, and ALERTS, exiting 1 when any alert fires. README/.env.example record DeepSeek-only policy, Prism threshold wiring and migration notes. |

### Migration 0010 objects (applied live; idempotent SQL kept in repo)

Tables: `ai_budget_holds`, `rate_limits`, `tts_cache`, `ladder_cache`, `reading_recommendation_cache`; additive column `api_usage.meta jsonb` with `api_usage_meta_is_object` check. Functions: `release_ai_budget_hold(uuid, timestamptz)`, `ai_budget_reserve(uuid, text, numeric, numeric, numeric, int, text, timestamptz, timestamptz)`, `check_rate_limit(text, int, int, timestamptz)`, `touch_tts_cache(text, timestamptz)`, `touch_ladder_cache(text, timestamptz)`. All tables have RLS enabled with zero policies and grants/revokes limited to `service_role`.

### Post-migration smoke queries

```sql
-- Structure + RLS
select table_name from information_schema.tables
 where table_schema = 'public'
   and table_name in ('ai_budget_holds','rate_limits','tts_cache','ladder_cache','reading_recommendation_cache')
 order by table_name;
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'api_usage' and column_name = 'meta';
select relname, relrowsecurity from pg_class
 where relnamespace = 'public'::regnamespace
   and relname in ('ai_budget_holds','rate_limits','tts_cache','ladder_cache','reading_recommendation_cache');
select proname, pg_get_function_identity_arguments(oid) as args
  from pg_proc where pronamespace = 'public'::regnamespace
   and proname in ('ai_budget_reserve','release_ai_budget_hold','check_rate_limit','touch_tts_cache','touch_ladder_cache')
 order by proname;

-- Safe function smoke tests (no FK dependency; no persistent writes)
select * from public.ai_budget_reserve(null, 'chat', 0.1, 25, 150, 120, 'smoke', now() - interval '1 day', now());
select * from public.check_rate_limit('smoke:rate', 100, 60, now());
select public.release_ai_budget_hold(gen_random_uuid(), now());
select public.touch_tts_cache('0000000000000000000000000000000000000000000000000000000000000000', now());
select public.touch_ladder_cache('smoke', now());

-- Row-level check after applying (service role writes; expect 0 initially)
select (select count(*) from public.tts_cache) as tts_cache_rows,
       (select count(*) from public.ladder_cache) as ladder_cache_rows,
       (select count(*) from public.reading_recommendation_cache) as reading_cache_rows;
```

### Tests

Unit tests added/updated across `tests/ai/transport.test.ts`, `tests/services/rateLimit.test.ts`, `tests/ai/ttsCache.test.ts`, `tests/ai/speakAllowlist.test.ts`, `tests/ai/audioDuration.test.ts`, `tests/ai/transcribeCost.test.ts`, `tests/ai/pipelineBatch25.test.ts`, `tests/ai/recallGrounding.test.ts`, `tests/proofs/pipelineJson.test.ts`, `tests/services/ollieState.test.ts`, `tests/services/voiceDuration.test.ts`, `tests/services/speakAllowlistService.test.ts`, `tests/services/activityCallAccounting.test.ts`, `tests/services/retention.test.ts`, `tests/services/retentionRun.test.ts`, `tests/services/recallReuse.test.ts`, `tests/services/readingRecommendations.test.ts`, `tests/services/readingOverviewFlags.test.ts`, `tests/services/aiUsage.test.ts` (byUser/alerts/retired hits/budget), `tests/services/aiUsageQuery.test.ts`, `tests/auth/cron.test.ts`, plus scoring/gates and ladder native-script coverage. Full `bun run typecheck`, `bun run test`, `bun run build` are run before the final local commit (no deploy/prod smoke).

### Residual notes

- Migration `0010_ai_governance.sql` has been applied to Elo's Supabase project (tables, `meta`, RLS and RPCs verified live). Runtime code remains fail-open for environments where it has not been applied yet (budget/rate-limit RPCs fail open, caches are skipped, `api_usage` logs retry without `meta`, retention skips missing new tables/prefixes).
- Historical Day-0 105B probe numbers remain in the README table as pre-batch-25 evidence; `sarvam-105b` is no longer called from any active chain.
- Prism prompts, thresholds and model were not changed in batch 25; `applyGates` now honors `PRISM_VERIFY_THRESHOLD` (default 0.70, invalid/missing → 0.70). Re-run `scripts/day0-probes.ts` / Prism calibration before changing any Prism prompt, threshold or model.
- Mobile Receipt no longer auto-fetches or auto-plays Ollie's voice on mount: `HearOllieButton` calls `/api/ollie/speak` only on tap (then replays the loaded URL); server-side `/api/ollie/speak` is allowlisted (greeting lines, the user's recorder prompts, the user's own receipt `ollieLine`) and content-cached, so repeats are free and arbitrary TTS is rejected with `403 forbidden`. The unused `useOllieBrief` hook (client fallback text) was deleted. Live API smoke after deploy: greeting line 200 (cache key reused on repeat, one synthesis), arbitrary text 403, demo scored-proof receipt line 200.
