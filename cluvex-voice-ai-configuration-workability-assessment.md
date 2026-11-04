# Workability Assessment — Voice AI Configuration Plan

**Plan:** `cluvex-voice-ai-configuration-implementation-plan.md` (v1.0, Oct 24 2026)
**Codebase:** `cluvexfunnel` — Next.js 16 (App Router, client components), TypeScript, Vitest
**Assessed:** October 25, 2026

---

## 1. Verdict in one page

| Question | Answer |
|---|---|
| Is the plan workable as a product design? | **Yes.** The canonical-config + adapter design, capability matrix, two-phase publish, policy-first safety layer and cost/latency controls are sound and internally consistent. |
| Is it workable in *this* codebase as written? | **Partially.** Everything that is UI, validation, estimation, policy and state machines works and is now implemented. Everything that talks to the outside world (providers, webhooks, storage, secrets, RAG) **cannot** run in the current architecture — this app is a client-side prototype persisting to `localStorage` with **no server, no database and no outbound API calls**. |
| Can it become workable? | **Yes, without redesign.** The plan's adapter contract isolates all provider specifics; the missing piece is a thin server layer (route handlers + secrets + a real store) behind the same interfaces. Estimated effort is unchanged from §21 (≈18 engineer-weeks) **plus ~1–2 weeks** for the server/storage layer that the plan assumes but the repo lacks. |
| Biggest risks | (1) provider fields marked ◐ are unverified guesses; (2) "priority processing at 1.67×" is not a cross-provider standard; (3) browser-side provider calls are impossible (CORS + API-key exposure) — must be server-side; (4) compliance copy needs legal review before any live call. |

**Bottom line:** the plan is implementable and the configuration surface is done and tested in this repo. Do **not** attempt to ship real calls from the current client-only architecture — add a server layer first (Phase B below), verify the ◐ mappings against live provider docs, and treat the 1.67× multiplier as a config value (already done), not a promise.

---

## 2. Architecture gap: plan assumptions vs. this repo

The plan (§4) assumes: a **secrets manager**, **HTTPS webhook endpoints**, **outbound provider API calls**, **SQL tables** (§16), a **Tool Gateway**, a **reconciler**, **storage for recordings**, and **scheduled jobs**.

What the repo actually has:

| Plan assumption | Current repo reality | Workable now? |
|---|---|---|
| Secrets manager (API keys, webhook secrets) | `localStorage`; keys masked after save (last 4 kept), webhook secret reveal is role-gated | Simulated only |
| Provider API calls (create agent, place call) | Pure `toProviderPayload()` mappers; `pushVoiceSettings` fabricates ids | Logic yes, transport **no** (CORS + key exposure forbid calling Vapi/Retell/Bolna from the browser) |
| Webhook ingest `/webhooks/voice/{provider}/{id}` | Endpoint string is generated, **no route exists** | No — needs a deployed route handler with a public URL |
| SQL schema §16 (`call_sessions`, `call_turns`, …) | Typed in-memory objects in `CrmDb`, persisted to `localStorage` (`voiceConnections`, `voiceCalls`) | Equivalent shape; needs a real DB at scale (localStorage caps ~5 MB, calls are sliced to 300 rows) |
| Tool Gateway + Policy Gate | Policy Gate is **real and enforced** (consent, DND, quiet hours, caps, budgets, offers); tools are catalog toggles with a sandbox flag | Gate yes; gateway needs server routes + signatures |
| Knowledge base (RAG) | `KnowledgeSource` = title + status; simulated indexer | Upload/pipeline/retrieval need a server (or in-browser embeddings) |
| Recording storage/retention/erasure jobs | Fields + policy validation + delete affordance | No storage or jobs |
| Cost reconciliation, alerts, dashboards | Estimators + per-call cost lines + alerts on caps | Estimator yes; reconciliation needs provider-reported costs |
| Test calls | Scripted simulated sessions (scenarios incl. noise, interruption, compliance, voicemail) | Good for UX/latency drills; not a real call |

Nothing in the plan's *logic* conflicts with this repo's patterns (draft→publish, audit, permissions, Policy Gate are all reused correctly). The gap is purely **infrastructure**.

---

## 3. Section-by-section workability

Legend: ✅ workable & now implemented in repo · 🟡 workable but needs server/DB/provider access · ⚠️ needs verification or a decision first

| Plan § | Item | Status |
|---|---|---|
| §5.1 | All 14 settings sections incl. priority processing, end-of-turn wait, denoising, voicemail & call end, minutes, logs & monitoring | ✅ implemented (`agent-voice.tsx`) |
| §5.2 | Latency profiles + budget bar + recommendations + live estimate | ✅ implemented (estimates; measured p95 replaces estimates after real calls 🟡) |
| §5.3 | Priority processing toggle, exact helper copy, configurable multiplier (1.67 default), cost impact, gating | ✅ implemented · ⚠️ which providers/models actually expose a priority tier must be verified (see §4.2) |
| §6 | Canonical → Vapi/Retell/Bolna mappers incl. quirks (Retell two-step + `llm_id` reuse, Bolna `toolchain.pipelines` array-of-arrays + 201, Vapi root-level fields, secret header) | ✅ golden-tested · ⚠️ field-level mapping accuracy unverified (◐ items) |
| §7 | Connection wizard, masked keys, test connection, webhook test, numbers, capability scan, compatibility report, health states | ✅ simulated end-to-end · 🟡 real calls need server-side HTTP + secrets vault |
| §8 | System prompt (locked blocks, variables, lint, token counter), first message (disclosure lock, per-language variants, spoken-duration estimate, preview), language gate | ✅ implemented · preview uses the browser speech engine (provider voice previews 🟡) |
| §9 | Tool catalog, per-tool toggles, sandbox flag, policy-gated side effects | 🟡 Tool Gateway endpoint, schema validation, idempotency keys, `call_tool_invocations` persistence need server routes |
| §10 | Model catalog, temperature, max tokens, timeout, fallback model (capability-gated), streaming, latency budget | ✅ implemented · ⚠️ catalog is hand-curated; auto-sync + deprecation policy open (§24.4) |
| §11 | STT model, keyword boost, confidence, profanity, formatting; TTS voice/speed/stability/volume/pronunciation/backchannel/ambient | ✅ implemented · voice *audio* previews 🟡 |
| §12.1–2 | End-of-turn wait (helper copy, presets, provider read-out), interruption settings, silence/max duration/ring/reminder, denoising with provider read-out | ✅ implemented · ⚠️ Vapi end-of-turn mapping (start-speaking/endpointing) unverified; `ringTimeoutS`/`reminderPrompts` have no verified provider field — kept as canonical values sent as per-call overrides once verified |
| §12.3 | Recording off by default, announcement, retention, storage, redaction, **who can listen** | ✅ implemented · storage copy + retention jobs 🟡 |
| §12.4 | Caps (monthly/daily/**per-lead**), **concurrency**, wallet, low-balance, estimator, usage bars | ✅ implemented **and enforced** (Policy Gate + auto-pause + alerts) · wallet top-up/reconciliation 🟡 |
| §13 | KB upload/URL/FAQ/offers, chunking, embeddings, retrieval modes, citations | 🟡 retrieval-mode config exists; ingestion + RAG need a server |
| §14 | Call logs list/detail (transcript, latency breakdown, tool timeline, costs, policy blocks, CSV export, delete recording), monitoring settings, alert thresholds | ✅ implemented (simulated data) · audio player, PDF export, live view, dashboards 🟡 |
| §15 | Consent-first gating, disclosure lock, risky-change confirmations, **voice publish risks** (recording / priority / duration / concurrency / denoising), permissions | ✅ implemented · legal review ⚠️ |
| §16 | Data model | ✅ typed equivalents exist; 🟡 migrate to SQL when calls exceed localStorage limits |
| §17 | API design | 🟡 no API routes exist yet (repo has only 2 upload routes) |
| §19 | Call execution flow | ✅ Policy Gate → context → (simulated) provider → logs → wallet/minutes; 🟡 real dial/webhooks |
| §20 | Tests | ✅ 85 unit/integration tests green (mappers, validation, estimators, caps, publish risks, drift) · 🟡 provider contract tests need sandbox keys; E2E/load need infra |

---

## 4. Plan-level concerns to resolve before building for real

### 4.1 Provider facts marked ◐ are guesses
§3.3/§6 mark several mappings "expected / needs verification". Concretely at risk:
- **Vapi end-of-turn wait** → "start-speaking / endpointing plan" is not a confirmed field; Retell `responsiveness` (0–1) and Bolna `transcriber.endpointing` (ms) are the documented ones. The UI already shows the converted provider value read-only, so a correction is a one-line change in `responsivenessFromWait`/`endpointingFromWait`.
- **Bolna** recording/denoising/voicemail/max-duration are marked unsupported or ◐; the capability matrix gates them, so unverified features are never silently sent.
- **Webhook auth**: Vapi `x-vapi-secret` header, Retell signature via API key, Bolna fixed source IP allow-list — the Bolna IP list must be obtained from their docs at integration time.
- **Action:** before V1, run the §20 contract tests against provider sandboxes and pin API versions. Budget ~2–3 days per provider.

### 4.2 "Priority processing" is not a standard tier
The 1.67× multiplier comes from the product owner's copy, not from a provider price sheet. In practice priority/high-throughput tiers are **model- or provider-specific** (and prices change). This is handled correctly in the build: the multiplier is a **config value** (default 1.67), the toggle is **capability- and model-gated** (`supports(provider, "priorityProcessing")` + `model.priority`), and the premium is shown per 100 calls and included in estimates, budgets and per-call cost logs. Remaining decision (§24.3): which providers/models to enable it on first.

### 4.3 Browser cannot call providers
Any real integration must move `publish` / `placeCall` / `fetchCall` behind **server route handlers** (keys in env/vault, never in the client bundle). The adapter interface (`validate · toProviderPayload · publish · readBack · placeCall · verifyWebhook · capabilities`) was designed for exactly this split — the pure mappers can stay shared.

### 4.4 Webhooks need a public endpoint
`/webhooks/voice/{provider}/{connectionId}` must be a deployed HTTPS route (with signature/secret/IP verification and dedupe by provider event id). On serverless hosts, remember Bolna batch schedules round to 10-minute marks and webhook handlers must respond <200 ms (queue the work).

### 4.5 Knowledge base and recordings need storage
PDF/DOCX extraction, chunking, embeddings, encrypted recording copies, retention/erasure jobs and signed playback URLs all require object storage + a vector index. Until then the KB panel and recording settings are configuration-only.

### 4.6 Compliance before live calls (§15)
AI-disclosure wording, recording consent (all-party-consent regions), DND/quiet-hours and opt-out handling are engineering-enforced but the **copy and per-market rules need counsel sign-off** (India, EU/UK minimum) before any real call is placed.

---

## 5. Recommended delivery path

**Phase A — done in this repo (now):** the complete configuration product: provider connection UX, canonical settings (all §5.1 sections), validation with field-level issues, capability gating ("disabled with a reason"), compatibility reports, latency budget, cost estimator with priority multiplier, minutes/concurrency/per-lead enforcement, publish risks, simulated test calls and call logs. *(This is what the current diff delivers.)*

**Phase B — server layer (≈2 weeks):** Next.js route handlers (or a small service) for `POST /voice/connections`, `/voice/publish`, `/voice/calls`, `/webhooks/voice/*`, `/voice/tools/*`; secrets in env/vault; Postgres (or Supabase) for the §16 tables; Vapi adapter doing real HTTP. This unlocks V1 of the plan (§21) with one provider.

**Phase C — plan V2–V7 as written:** settings polish → Retell/Bolna adapters with contract tests → tools & knowledge → recording/minutes/cost → logs/monitoring → test & launch tooling.

Keep the plan's order recommendation (V1 → V2 → V5 → V4 → V6 → V3 → V7); launch with **one** provider.

---

## 6. What was implemented in this pass (mapped to the plan)

| Change | Plan ref |
|---|---|
| Voicemail & call end section: detection toggle (capability-gated), behaviour + fixed approved message, end-call message, post-call SMS (approved templates only, Policy-Gated) | §5.1, §9.1 |
| Monitoring section: log level, log retention, webhook events subscribed, alert thresholds (p95 latency, error rate) | §5.1, §14.2–14.3 |
| Recording "who can listen" roles + audit/deletion note | §12.3 |
| Per-lead call cap and concurrency now **enforced** in the Policy Gate (with reschedule) | §12.4 |
| Agent-placed calls now recorded as voice sessions (transcript-less rows with full cost breakdown) — one log, one wallet, one set of caps | §14, §19 |
| Voice publish risks: recording on, priority processing on, max duration / concurrency / cap raised, denoising off | §15, §8.4 |
| Cost breakdown lines carry stable keys + unit economics (no positional indexing); reused by test calls and agent calls | §12.4 |
| Retell payload: voicemail detection + message; Vapi payload: silence timeout | §6 |
| Drift check message made honest (compares the draft to the last pushed version; read-back remains future work) | §7.7 |
| Webhook secret reveal restricted to `agent.publish` role | §15 |
| Fallback model select capability-gated ("kept but not pushed" where unsupported); Bolna marked as supporting LiteLLM fallbacks | §10.1, §18.2 |
| Real audio preview via the browser speech engine (first message + TTS panel) | §8.2, §11.2 |
| Profile "customised" flag now persists on the first tweak (was one edit behind) | §5.2 |
| Compatibility report counts only capabilities actually lost vs. the current provider | §7.6 |
| Validation additions: voicemail message, post-call SMS template, recording listener role, monitoring coverage warnings | §22 AC12/AC14 |
| **Second pass** — knowledge retrieval: chunked passages, term-overlap ranking, grounded answers **with citations**, hand-off when nothing relevant; paste-text sources + text-file extraction + chunk counts | §13 |
| **Second pass** — call logs: flag-for-review, create-task-from-call, provider + language + flagged filters | §14.1 |
| **Second pass** — erasure: deleting a lead purges its voice calls; anonymising redacts recordings/transcripts/numbers but keeps cost rows | §12.3, §22 AC12 |
| **Second pass** — retention job: purge expired recordings, redact transcripts past the log retention window | §12.3 |
| **Second pass** — cost reconciliation: provider-reported vs computed cost, budget alert above 5% variance | §12.4, §22 AC13 |
| **Second pass** — validation: knowledge-coverage warning when tool/prompt retrieval has nothing to ground on | §13 |
| **Third pass** — A/B experiments: single-variable variants, interleaved paired rounds, per-variant telemetry summaries (median/p95 turn latency, STT confidence, interruptions, cost), two-sided Mann-Whitney U verdict with α and minimum-effect rules, sample-target gating, winner application to the draft | §5.2, §12.1–2, §18.1, §20 |
| 15 new tests (`voice-settings.test.ts`) + 6 (`knowledge.test.ts`) + 15 (`ab-testing.test.ts`); suite now 111 tests, all green | §20 |

**Still open (needs infrastructure or a decision):** real provider transport, webhook routes, tool gateway execution, embeddings/vector store at scale (keyword retrieval is in place), recording object storage, live view/dashboards, provider contract tests, and the open decisions in plan §24 (provider order, billing model, recording defaults per market, languages at launch).
