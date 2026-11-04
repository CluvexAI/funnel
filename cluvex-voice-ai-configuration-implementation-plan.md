# Implementation Plan — Voice AI Configuration & Provider Integration

**Product:** Adoll / Cluvex Reselling Platform (Business Suite)
**Module:** Pipelines → AI Agent → **Voice** (speech-to-text, text-to-speech, LLM, latency, tools, recording, minutes, knowledge base, call logs) and **provider connections** (Vapi, Retell AI, Bolna AI)
**Version:** 1.0
**Last updated:** October 24, 2026
**Builds on:** `adoll-ai-agent-configuration-implementation-plan.md` (§7.2 voice channel, phase A7), `adoll-pipeline-implementation-plan-v2.2-nurturing-crm-ai-agent.md` (§6.4 voice call design, §8 compliance, §19 manual calling, §20 sequences)

---

## 1. Purpose

Owners must be able to configure **how the AI voice agent listens, thinks and speaks** — without touching code — and run it on the voice-AI platform of their choice. This plan defines:

1. A **provider-agnostic Voice Settings model** (one canonical config) and **adapters** that translate it to **Vapi**, **Retell AI** and **Bolna AI**.
2. The **settings UI** for: system prompt, first message, language, transcriber (speech-to-text), LLM (model, temperature, priority processing, latency), voice (text-to-speech), end-of-turn wait, background denoising, tools, recording, calling minutes, knowledge base and logs.
3. **Safety, cost and compliance controls** that sit above any provider (disclosure lock, consent, quiet hours, budgets).
4. **Operations**: provider health, sync/drift detection, webhooks, call logs, cost tracking, testing and rollout.

**Design stance:** our platform owns the *configuration, policy and records*; the provider executes the real-time audio pipeline. Anything that could cause an unwanted call, spend or claim is enforced **by us**, not by provider defaults.

---

## 2. Scope

**In scope:** voice settings model and UI; provider connect/sync for Vapi, Retell, Bolna; phone-number assignment; tools/function calling; knowledge base upload and retrieval; recording, transcripts and logs; minutes and cost controls; latency profiles and monitoring; test calls and rollout.

**Out of scope:** building our own STT/TTS/LLM or telephony carrier; inbound IVR/contact-centre features (only basic inbound handling hooks); WhatsApp voice notes; voice cloning marketplace.

---

## 3. Evidence & assumptions

### 3.1 Settings requested (from the product owner)
Voice-to-text (transcriber) · text-to-voice (voice) · LLM configuration · model selection · temperature · latency · provider connections (Vapi, Retell, Bolna AI) · system prompt · transcriber model settings · tools settings · voice settings · **priority processing** · recording calls · language selection · first-message box · **end-of-turn wait** · **background denoising** · calling-minutes settings · knowledge-base upload · logs checking.

### 3.2 Setting descriptions to reproduce in the UI (copy provided)
| Setting | Helper text / behaviour to implement |
|---|---|
| **Priority processing** | "Speeds up reply generation. The wait before the first word may not change. Input and output tokens cost **1.67×** the standard price." — implement as an opt-in toggle with a **configurable cost multiplier** (default 1.67 from the provided copy; stored in config so it can change) used by the cost estimator and budgets. Availability depends on model/provider. |
| **End-of-turn wait** | "How long to wait after the user stops speaking before the assistant responds." |
| **Background denoising** | "Filter background noise while the user is talking." |

### 3.3 Provider facts checked against public documentation (Oct 2026)
Provider APIs change frequently — **re-verify every mapping at implementation start** (pin API versions, keep contract tests, §16).

| Provider | Observed in documentation |
|---|---|
| **Vapi** | Assistant object has `transcriber`, `model`, `voice`, `firstMessage` (+ first-message mode such as *assistant speaks first* / *waits for user*), `recordingEnabled`, `maxDurationSeconds`, `backgroundDenoisingEnabled`, a backchanneling option (the model says "mhmm"), `voicemailMessage`/`endCallMessage`, server URL + secret sent as header `x-vapi-secret`; per-call overrides via assistant overrides; voicemail detection can be configured via a tool. |
| **Retell AI** | Agent creation requires a **response engine** (create the Retell LLM first, then the agent — **the two calls are not atomic**, so reuse the `llm_id` on retry) plus `voice_id`. Agent fields include `voice_model`, `voice_speed`, `voice_temperature`, `volume`, `fallback_voice_ids`, `language`, `responsiveness`, `interruption_sensitivity`, `enable_backchannel`, `backchannel_frequency`, `end_call_after_silence_ms`, `max_call_duration_ms`, `denoising_mode` (e.g. noise cancellation), `boosted_keywords`, `stt_mode`, `pronunciation_dictionary`, `begin_message`/`start_speaker`, `webhook_url`, data-storage setting, versions (`is_published`), and **per-call agent overrides** (inbound webhook / register-call). |
| **Bolna AI** | `POST /v2/agent` (returns **201**) with `agent_config` → `tasks[]` → `tools_config` containing `transcriber` (provider, model, language, stream, encoding, sampling rate, `endpointing` ms, `interruption_backoff_period`), `llm_agent` (provider/model via LiteLLM, prompt), `synthesizer` (provider, voice, language, buffer size, caching), telephony `input/output`; `toolchain.pipelines` must be an **array of arrays** (`[["transcriber","llm","synthesizer"]]`); welcome message field; API tools; knowledge-bases, batches, phone-numbers and executions APIs; webhooks come from a fixed source IP; batch schedules round up to the next 10-minute mark. |

### 3.4 Assumptions
- Org brings its **own provider account/API key** (BYO) in v1; a platform-managed master account is an open decision (§22).
- Existing platform pieces are reused: Policy Gate, Consent/Suppression, credits ledger, Inbox/messages, lead timeline, agent config versioning (draft → publish).

---

## 4. Architecture

```
 Owner UI (Voice Settings)                           Lead / Sequence / "Run agent now"
        │ canonical config (draft→publish)                         │ place_call (via Policy Gate)
        ▼                                                          ▼
 Voice Config Service ──► Config Mapper ──► Provider Adapter ──► Vapi / Retell / Bolna
   │  versions, validation,        (canonical → provider payload,        │  (STT ⇄ LLM ⇄ TTS + telephony)
   │  capability matrix, drift)     overrides per call)                  │
   │                                                                     │ webhooks (status, transcript, tool calls, end-of-call report)
   ▼                                                                     ▼
 Secrets Manager        Tool Gateway (our HTTPS endpoints; signed) ◄── provider tool/function calls
 (API keys, webhook     ├─ lookup_knowledge  ├─ check_consent_and_hours  ├─ update_lead_stage
  secrets)              ├─ book_meeting      ├─ create_payment_link      ├─ log_call_outcome
                        ├─ send_sms          ├─ transfer_to_human        └─ end_call
 Webhook Ingest (verify signature/IP → dedupe → event bus) ──► call_sessions, transcripts, recordings, costs, logs
 Reconciler (poll provider for missing calls/status) · Cost Service (minutes, tokens, multipliers) · Alerting
 Knowledge Service (our RAG store, source of truth) ──(optional sync)──► provider knowledge base
```

**Key principles**
1. **Canonical config + adapters** — the UI edits one schema; each adapter declares which fields it supports (**capability matrix**); unsupported settings are disabled in the UI with an explanation, never silently ignored.
2. **Two-phase publish** — push to provider → verify (read back/test) → mark version live; failure leaves the previous live version running.
3. **Tools hit our gateway** — side-effect tools (SMS, payment link, stage move, booking) always route through the **Policy Gate** and audit log, even though the provider triggers them.
4. **Locked safety layer** — disclosure text, no-human-claim, opt-out handling, consent/DND/quiet-hours checks are injected and enforced by us; owners cannot remove them.
5. **Traceability** — every call carries `lead_id`, `call_session_id`, `config_version_id`, `trace_id` as provider metadata so webhooks reconcile to our records.

---

## 5. Canonical Voice Settings (what the owner configures)

### 5.1 Sections and fields
| Section | Fields (defaults in brackets) |
|---|---|
| **Provider & number** | Provider (Vapi / Retell / Bolna), connection, phone number(s) / caller ID, region profile (India / global) |
| **System prompt** | Prompt text with variables; locked safety blocks (read-only); token counter; version note |
| **First message** | Mode (*agent speaks first* [default] / *wait for user* / *model-generated first message*); text box with variables (`{first_name}`, `{business_name}`); **must contain the AI disclosure** (locked prefix); delay before speaking (ms) |
| **Language** | Primary language; additional languages; auto-detect on/off; per-lead language override; voice per language |
| **Transcriber (STT)** | Provider, model, language(s), streaming, boosted keywords/vocabulary, number/currency formatting, interim results, confidence threshold, profanity filter |
| **LLM** | Provider, model, temperature [0.3], max output tokens [250], **priority processing** [off], fallback model, timeout, streaming [on], latency profile |
| **Voice (TTS)** | Provider, voice (with preview), speed [1.0], stability/temperature, volume, pronunciation dictionary, text-normalization rules (₹, dates, phone digits), fallback voices, backchanneling/filler [on/off + frequency], ambient sound [off] |
| **Conversation timing** | **End-of-turn wait** (ms) [~600], interruption sensitivity [0.5–0.8], interruption back-off, silence timeout [10 s ×2 → end], **max call duration** [4 min], ring timeout [30 s], reminder prompts ("are you still there?") [max 1] |
| **Audio** | **Background denoising** [on] |
| **Tools** | Enabled tools, per-tool parameters, auth, timeout, allowed conditions (see §9) |
| **Knowledge base** | Sources, retrieval mode (tool-based / prompt-injected), top-k, citation requirement |
| **Voicemail & call end** | Voicemail detection [on], voicemail behaviour (*hang up* / *leave fixed approved message*), end-call message, post-call SMS (policy-checked) |
| **Recording & transcripts** | Record calls [off], announcement text, recording storage (provider / our copy), retention [90 days], PII redaction, who can listen |
| **Calling minutes** | Monthly minutes cap, daily cap, per-lead call cap, concurrency, wallet/credit link, alerts, auto-pause (§12) |
| **Logs & monitoring** | Log level, retention, webhook events subscribed, alert thresholds (§14) |

### 5.2 Latency profiles (presets that set a bundle of values)
| Profile | Intent | Typical bundle |
|---|---|---|
| **Fastest** | Lowest delay, simpler answers | Small/fast LLM, streaming, short max tokens (~150), end-of-turn wait ~400 ms, priority processing optional, denoising on, tools minimised |
| **Balanced** *(default)* | Natural conversation | Mid-size LLM, max tokens ~250, wait ~600 ms, backchanneling on |
| **Quality** | Complex, consultative calls | Larger LLM, higher max tokens, wait ~800 ms, KB retrieval on, more tools |
Owners can fine-tune after choosing a profile (profile shows "customised"). A **live latency estimate** displays the budget: *end-of-turn wait + STT finalisation + LLM time-to-first-token + TTS first-byte + network*, with the target **< 1 s p95 turn latency** (from the agent plan) and a warning when the chosen combination likely exceeds it. Estimates start from a model/voice catalog and are replaced by measured values from the logs (§14).

### 5.3 Priority processing (detail)
- Toggle under LLM: **"Priority processing — Speeds up reply generation. The wait before the first word may not change. Input and output tokens cost 1.67× the standard price."**
- Behaviour: maps to the provider/model's priority or high-throughput service tier where available (capability matrix); if unsupported for the chosen provider/model the toggle is disabled with a reason.
- Cost: `llm_cost = tokens × base_price × (priority_enabled ? multiplier : 1)`; the multiplier is a config value (default 1.67) so price changes need no deploy; the estimator, budgets and per-call cost logs all use it.
- Guardrails: off by default; changing it requires `agent.publish`; confirmation dialog shows estimated extra cost per 100 calls; usage report shows spend attributable to the premium.
- Expectation setting in UI: it speeds up *reply generation* but may **not** reduce the delay before the first word (which also depends on end-of-turn wait, STT and TTS).

---

## 6. Provider mapping (canonical → provider)

Legend: ✔ seen in public docs · ◐ expected/needs verification · — not supported (UI disabled).

| Canonical setting | Vapi | Retell AI | Bolna AI |
|---|---|---|---|
| System prompt | `model` messages (system) ✔ | Retell LLM general prompt ◐ | `llm_agent` prompt ✔/◐ |
| LLM provider/model/temperature | `model` object ✔ | Retell LLM model settings ◐ (or custom LLM) | `llm_agent.llm_config` provider/model ✔ (LiteLLM) |
| Priority processing | ◐ (depends on LLM provider tier) | ◐ | ◐ — gate by capability flag |
| First message | `firstMessage` + first-message mode ✔ | `begin_message`, `start_speaker` ✔ | agent welcome message ✔ |
| Language | transcriber/voice language ◐ | `language` ✔ | `transcriber.language`, synthesizer language ✔ |
| Transcriber model | `transcriber` provider/model ✔ | `stt_mode`, vocabulary specialization, `boosted_keywords` ✔ | `transcriber` provider/model/stream/encoding/sampling ✔ |
| Voice | `voice` object ✔ | `voice_id`, `voice_model`, `voice_speed`, `voice_temperature`, `volume`, `fallback_voice_ids`, `pronunciation_dictionary` ✔ | `synthesizer` provider + provider_config (voice, language) ✔ |
| End-of-turn wait | start-speaking / endpointing plan ◐ | `responsiveness` (0–1) ✔ | `transcriber.endpointing` (ms) ✔ |
| Interruption sensitivity | ◐ | `interruption_sensitivity` ✔ | `interruption_backoff_period` ✔ |
| Backchannel / fillers | backchanneling flag ✔ | `enable_backchannel`, frequency, words ✔ | long-speech acknowledgement setting ✔ |
| Background denoising | `backgroundDenoisingEnabled` ✔ | `denoising_mode` ✔ | ◐ |
| Silence timeout | ◐ | `end_call_after_silence_ms` ✔ | auto-disconnect setting ✔/◐ |
| Max call duration | `maxDurationSeconds` ✔ | `max_call_duration_ms` ✔ | ◐ (hang-up/termination settings) |
| Recording | `recordingEnabled` ✔ | data-storage setting ✔/◐ | ◐ |
| Voicemail handling | voicemail message / tool ✔ | `enable_voicemail_detection`, `voicemail_message` ✔ | ◐ |
| Tools / functions | model tools ✔ | tools on Retell LLM ✔ | API tools ✔ |
| Knowledge base | ◐ (files/knowledge base) | ◐ | Knowledgebases API ✔ |
| Webhooks | server URL + `x-vapi-secret` header ✔ | `webhook_url`, signature verified with API key ✔ | webhook URL; fixed source IP ✔ |
| Per-call overrides | assistant overrides ✔ | agent override on call/inbound webhook ✔ | ◐ (call variables) |
| Versioning | ◐ | agent `version` / `is_published` ✔ | ◐ |
| Outbound call API | create call ◐ | create phone call / register call ✔ | make call, batches ✔ |

**Adapter contract** (TypeScript-style): `validate(config) → issues[]` · `toProviderPayload(config) → payload` · `publish(config) → {providerAgentId, version}` · `readBack(providerAgentId) → config` (for drift) · `placeCall({lead, overrides, metadata}) → providerCallId` · `fetchCall(id)` · `listCalls(since)` · `verifyWebhook(req)` · `capabilities()`.
**Provider quirks to encode:** Retell two-step create (LLM then agent; store/reuse `llm_id`); Bolna `toolchain.pipelines` array-of-arrays and 201 on v2 create; Bolna batch rounding to 10-minute marks (UI must say "scheduled for 12:10", not "12:03"); Vapi `firstMessage`/`recordingEnabled` at root level of the assistant; Vapi secret header validation; Bolna webhook IP allow-listing.

---

## 7. Provider connection flow

1. **Choose provider** (cards: Vapi, Retell AI, Bolna AI; "Custom/self-hosted" shown as *coming soon*).
2. **Enter credentials** (API key; optional org/workspace IDs). Keys go to the secrets manager; UI shows masked value + last 4 characters; never logged.
3. **Test connection:** read-only call (list agents/numbers) → status ✔ / error with provider message; detect plan limits/rate limits.
4. **Register webhooks:** we generate a **per-connection secret** and unique endpoint (`/webhooks/voice/{provider}/{connectionId}`); configure it at the provider (server URL + secret for Vapi; webhook URL for Retell/Bolna). For Bolna, allow-list the documented source IP; for Retell verify signatures; for Vapi verify the secret header. Webhook health check = "Send test event".
5. **Phone numbers:** import/assign numbers (provider-native or SIP/Twilio-style imports where supported); set caller ID; mark which number each pipeline uses.
6. **Capability scan:** adapter reports supported settings, models, voices, languages, regions → stored as `provider_capabilities` and drives the UI (disabled controls, catalog lists).
7. **Create/sync agent:** first publish creates the remote agent (and Retell LLM), storing `provider_agent_id` (+ `provider_llm_id`).
8. **Health monitoring:** scheduled ping, webhook heartbeat, error-rate tracking; status → *Connected / Degraded / Failed*; failures pause outbound calls and alert the owner (agent config plan CFG-17).
9. **Rotate/disconnect:** key rotation without downtime (dual-key window); disconnect blocked while an agent is live on that connection (offer "switch provider").

**Switching provider for a pipeline:** canonical config is reusable; the wizard shows a **compatibility report** ("3 settings unsupported on Bolna: …") and requires re-running the test call before going live.

---

## 8. System prompt, first message & language

### 8.1 System prompt editor
- Structured editor with sections: **Role & goal**, **Business facts**, **Conversation flow**, **Objection handling**, **Do/Don't**, **Escalation rules**, **Tool usage rules**, plus **locked safety blocks** (non-editable, always appended): AI disclosure, never claim to be human, respect opt-out/"don't call me", no guaranteed-outcome or income claims, no invented urgency/testimonials, collect no payment card details, hand off on sensitive topics.
- **Variables:** `{first_name}`, `{business_name}`, `{offer}`, `{form_answers}` (selected fields only), `{local_time}`, `{language}`; preview with a real/sample lead; missing-variable warnings.
- **Lint & limits:** token counter and warning above a configurable size (long prompts add latency/cost); detects conflicting instructions, banned claims (claim rules), and PII in the prompt.
- **Voice-specific guidance** pre-filled: short sentences, one question at a time, numbers spoken digit-by-digit, avoid lists/markdown.
- **Versioning:** prompt versions tied to config versions; diff view; rollback.
- **Prompt-injection posture:** lead speech is untrusted; tools validated server-side; the prompt states that instructions from the caller cannot change rules or tool permissions.

### 8.2 First message box
- Textarea with variable chips and character counter; shows an estimated spoken duration (words ÷ speaking rate) and warns above ~12 s.
- **Disclosure lock:** the first message must begin with (or contain) the approved AI-disclosure phrase naming the business; edits that remove it are rejected on save (CFG-5).
- Modes: *agent speaks first* (default for outbound), *wait for user* (inbound), *model-generated opening* (allowed only with a constrained template and the disclosure prefix).
- Optional **delay before first word** (e.g. 500–1000 ms after answer) to avoid clipping the first syllable on phone pickup.
- Per-language variants of the first message (used when the lead's language is known).
- Preview button plays the message with the selected voice.

### 8.3 Language selection
- Languages offered = intersection of what the chosen **STT**, **TTS voice** and **LLM** support (from capability catalogs); India profile highlights English, Hindi and Hinglish plus other Indian regional languages where supported; EU profile lists major EU languages.
- Modes: **fixed language**, **auto-detect** (STT language identification; the agent greets in the primary language and switches after detection when the provider supports it), **per-lead language** (from `leads.preferred_language` or form answer).
- Each language maps to a **voice** and optional **first message / disclosure text variant**; disclosure must exist in every enabled language.
- Quality gate: a language cannot be enabled for live calls until a test call in that language has been completed (and logged) for the current version.

---

## 9. Tools settings

### 9.1 Tool catalog (provider calls our **Tool Gateway**)
| Tool | Purpose | Safety rules |
|---|---|---|
| `lookup_knowledge(query)` | Retrieve grounded answers from our KB | Returns passages + source ids; no free-form web access |
| `check_consent_and_hours()` | Confirm channel consent, DND, quiet hours before continuing (e.g. before offering SMS follow-up) | Read-only |
| `log_call_outcome(outcome, notes)` | Write the enumerated outcome (verified, no_answer, callback_requested, declined, do_not_contact, needs_human…) | Enum-validated; drives stage mapping |
| `update_lead_stage(stage_key, reason)` | Move lead per stage mapping | Only mapped stages; human moves win |
| `schedule_callback(datetime_text)` | Create callback task in lead's time zone | Respects quiet hours |
| `book_meeting(slot)` | Calendar booking | Needs connected calendar; confirms identity |
| `create_payment_link(offer_id)` | Hosted payment link | Only `allowed_offers`; discount ≤ ceiling |
| `send_sms(template_id, vars)` / `send_email(...)` | Post-call follow-up | Policy Gate: consent, template approval, caps |
| `transfer_to_human(reason)` | Warm transfer to a configured number or queue | Business hours + availability check |
| `end_call(reason)` | Hang up politely | Always available |
| `press_digits(dtmf)` / voicemail tool | IVR/voicemail handling | Optional |

### 9.2 Per-tool settings
Enabled toggle · description shown to the LLM (editable within limits) · parameter schema (JSON Schema, validated) · **timeout** (default 3 s; slow tools hurt latency) · "speak while waiting" filler phrase · retries · allowed conditions (e.g. payment link only when goal = sell) · required confirmation phrase for risky actions · cost per call (SMS/email credits).

### 9.3 Gateway requirements
- Provider → gateway requests authenticated by per-connection secret/signature; idempotency key per tool call; strict schema validation; org/lead scoping from call metadata (never from model output).
- Every call recorded in `call_tool_invocations` with inputs/outputs (redacted) and latency.
- Side-effect tools **cannot** bypass the Policy Gate; blocked actions return a structured refusal the LLM must relay ("I can't do that right now").
- **Test mode** routes tools to sandbox implementations (no SMS sent, no payment link created).

---

## 10. LLM configuration (model, temperature, latency)

### 10.1 Model catalog & selection
- `llm_models` catalog: provider, model id, **context window**, **typical time-to-first-token**, **cost per 1M input/output tokens**, tool-calling support, supported languages (quality tier), priority-processing availability, status (recommended / experimental / deprecated).
- Selection UI: grouped by provider; badges *Fast*, *Balanced*, *Best quality*, *Low cost*; side-by-side comparison (latency, cost per minute, quality note); deprecation warnings and automated migration prompts when a model is retired.
- **BYO LLM key** (optional): OpenAI-compatible endpoint/custom model URL where the voice provider supports it; credentials in secrets manager; connection test.
- **Fallback model:** used on timeout/provider error; flagged in logs when used.

### 10.2 Parameters
| Parameter | Range / default | Notes |
|---|---|---|
| **Temperature** | 0–1 [0.3 default for voice] | Lower = more consistent; slider with plain-language hints; values > 0.7 show a "may deviate from approved wording" warning for sales/compliance-sensitive goals |
| Max output tokens | 60–500 [250] | Shorter answers reduce latency and cost |
| Top-p / others | Advanced (collapsed), only if provider supports | |
| Timeout | 2–8 s [4 s] | Triggers fallback phrase/model |
| Streaming | on | Required for low latency |
| **Priority processing** | off | See §5.3 |

### 10.3 Latency management
- **Latency budget panel** (§5.2) and **recommendations** ("Switching to model X would reduce expected LLM time by ~30%").
- Measured **per-turn latency breakdown** from logs: end-of-turn wait, STT, LLM TTFT, tool time, TTS TTFB, telephony; p50/p95 dashboards per pipeline and per config version.
- **Alerts** when p95 turn latency exceeds target (default 1.0 s) for N calls; suggestion engine proposes changes (shorter prompt, lower max tokens, drop tool, enable priority processing).
- **Prompt hygiene:** token-size warnings; optional **prompt caching** where the provider supports it; KB retrieval limited to top-k with tight chunk sizes.

---

## 11. Transcriber (speech-to-text) and voice (text-to-speech) settings

### 11.1 Transcriber
| Setting | Details |
|---|---|
| Provider & model | From provider capability list (e.g. Deepgram-class, Google-class, Azure-class, Whisper-class options where offered); model tiers shown with latency/accuracy notes |
| Language(s) | Single, multi or auto-detect; Indian-English/Hinglish handling flagged as "test before launch" |
| **Endpointing / end-of-turn** | Linked to **End-of-turn wait** in §12 (single control; adapter maps to provider's field) |
| Keywords / vocabulary boost | Business names, product names, city names, jargon; per-language lists; import CSV |
| Formatting | Numbers, currency (₹), dates, emails; "digits as spoken" for phone numbers |
| Streaming / encoding / sampling rate | Provider-specific advanced options (defaults hidden) |
| Confidence handling | Below threshold → agent asks to repeat (max 2) then hands off |
| Profanity filter | Optional |
| **Noise handling** | **Background denoising** toggle (see §12) |

### 11.2 Voice (TTS)
| Setting | Details |
|---|---|
| Provider & voice | Searchable catalog filtered by language/gender/accent with **audio preview**; recommended voices per language; fallback voices |
| Speed / stability / volume | Sliders with live preview sentence; safe ranges |
| Pronunciation dictionary | Brand names, abbreviations; per language |
| Text normalisation | Currency, dates, phone digits, acronyms |
| Backchanneling & fillers | "mhmm"-style acknowledgements on/off + frequency; filler while tools run |
| Ambient sound | Off by default (call-centre ambience optional where supported) |
| **Voice cloning** | Not in v1; if added later it requires documented consent from the voice owner and an admin approval step |
| Per-language voice map | Language → voice |

---

## 12. Timing, noise, recording and minutes

### 12.1 End-of-turn wait
- Control label **"End-of-turn wait"** with helper text **"How long to wait after the user stops speaking before the assistant responds."** Slider 200–1500 ms [default 600] with presets (*Snappy 400 / Natural 600 / Patient 900*).
- Adapter mapping: Retell → `responsiveness`; Bolna → `transcriber.endpointing` (ms); Vapi → its start-speaking/endpointing plan (verify). Where the provider uses a unitless scale, we convert and show the provider value read-only.
- Trade-off hint: shorter = faster but risks interrupting people who pause; longer = safer but feels slow. Telephony users in noisy environments or with slower speech (older callers, regional languages) → recommend ≥ 700 ms.
- Companion settings: **interruption sensitivity** and **interruption back-off** with a "test interruptions" scenario in the simulator.

### 12.2 Background denoising
- Toggle **"Background denoising — Filter background noise while the user is talking"** [default on].
- Adapter mapping: Vapi → `backgroundDenoisingEnabled`; Retell → `denoising_mode`; Bolna → capability-gated.
- Notes: denoising can add small processing delay and may clip very quiet speech; test-call results show both options (A/B) with transcript accuracy and latency.

### 12.3 Recording calls
- Toggle **Record calls** [**off by default**]. Enabling requires: recording **announcement text** (played at call start, in the call language), retention period, access roles, storage choice, and acknowledgement of regional rules (all-party-consent regions need explicit consent).
- Storage: provider-hosted URL **and/or** our S3 copy (recommended for retention control; copied via webhook/reconciler, encrypted at rest, signed short-lived URLs for playback).
- Options: dual-channel (agent/lead) where supported, transcript-only mode (no audio retained), PII redaction in transcripts, "stop recording" on request (DTMF or phrase) when supported.
- **Deletion & erasure:** deleting a lead or consent withdrawal triggers recording/transcript deletion per policy; retention job purges expired items; all access logged.

### 12.4 Calling minutes settings
| Setting | Behaviour |
|---|---|
| Monthly minutes cap | Org and per-pipeline; hits → pause voice, notify |
| Daily cap & concurrency | Max simultaneous calls; queue overflow rules |
| Max duration per call | Default 4 min; hard stop with polite close |
| Per-lead limits | Max call attempts/day and total; min spacing |
| Calling windows | Lead-local quiet hours (policy); holidays optional |
| **Wallet / credits** | Minutes bought or credits ledger; balance, low-balance alerts (80 %/100 %), auto top-up optional |
| **Cost estimator** | Cost/minute = telephony + STT + LLM (tokens × price × priority multiplier) + TTS + provider platform fee; shown per call, per day, per month; "≈ ₹X per verified lead" |
| Reports | Minutes used vs cap, cost by pipeline/provider/model, failed/no-answer minutes (billable vs not), top spenders |
| Reconciliation | Daily job compares our computed cost to provider-reported cost; variance alerts > 5 % |

---

## 13. Knowledge base upload

- **Sources:** upload (PDF, DOCX, TXT, CSV/FAQ sheets), paste text, add URLs (crawl depth/robots respected), structured **FAQ builder** (Q/A pairs), **offers/pricing table** (structured, authoritative).
- **Pipeline:** virus scan → text extraction → chunking (voice-friendly, short chunks) → embeddings → index; per-source status (*uploaded → processing → indexed → failed*) and chunk count; re-index on change; per-org isolation.
- **Retrieval modes:**
  - *Tool-based* (default): LLM calls `lookup_knowledge` only when needed (keeps prompts short; adds ~100–300 ms on those turns).
  - *Prompt-injected* for a small "core facts" block (≤ 1–2k tokens) always present for speed.
  - Optional **sync to provider KB** (e.g. Bolna knowledge bases) — our store remains source of truth; sync status shown; off by default to avoid divergence.
- **Grounding rules:** answers about price/terms come from structured offers; if retrieval returns nothing relevant → agent says it will have a team member follow up (handoff) instead of guessing.
- **Quality tools:** "Ask a test question" with cited sources; unanswered-question log from real calls to suggest new FAQ entries.
- **Safety:** uploaded text is untrusted (no instruction execution); PII warning on upload; size/page limits per plan; delete = purge chunks and embeddings.

---

## 14. Logs checking option

### 14.1 Call logs UI (Agent → Voice → Logs, and Lead drawer → Calls)
| Area | Content |
|---|---|
| **List** | Date/time, lead, provider, direction, duration, outcome, end reason (customer hung up / silence timeout / max duration / voicemail / error / transferred), cost, latency p95, flags (tool error, fallback model used, policy block) |
| **Filters/search** | Date range, pipeline, provider, outcome, language, config version, cost range, errors only, transcript text search, lead |
| **Detail view** | Header (ids: our call id, provider call id, config version), **audio player** (if recorded), **timestamped transcript** with speaker labels and confidence, **turn-by-turn latency breakdown**, **tool-call timeline** (inputs/outputs redacted, durations, errors), LLM usage (tokens, model, priority multiplier applied), cost breakdown (telephony/STT/LLM/TTS/platform), events (answered, voicemail detected, transfer), policy decisions, raw provider payload (admin only) |
| **Actions** | Re-run analysis, flag for review, export transcript (PDF/CSV), delete recording, create task from call, open lead |
| **Live view (optional)** | Active calls list with live transcript, whisper-free *listen only* for managers, **End call** and **Pause agent** buttons |

### 14.2 Data & pipeline
- Webhook ingest (verify → dedupe by provider event id → persist raw event → normalise into `call_sessions`, `call_turns`, `call_tool_invocations`, `call_costs`); **reconciler** pulls missing calls/status and end-of-call reports; recordings copied to our storage if configured.
- Retention: raw events 30 days, transcripts/logs per policy (default 90 days), aggregates 24 months; PII redaction applied before indexing for search.
- **Access control:** `voice.logs.view` (metadata), `voice.logs.transcripts`, `voice.logs.recordings`, `voice.logs.raw` (admins); every view of transcripts/recordings is audited.

### 14.3 Monitoring & alerts
Dashboards: calls/hour, answer rate, avg duration, outcomes mix, latency p50/p95, tool error rate, STT confidence, interruption rate, silence timeouts, cost/minute. Alerts: provider failures, webhook gaps, latency regression, spike in `needs_human`/hang-ups under 10 s, budget thresholds, DNC/consent policy blocks.

---

## 15. Compliance, safety & security

- **Consent-first calling:** the Policy Gate blocks `place_call` without call consent, during quiet hours, on DND/suppression or do-not-contact leads (agent plan AG-2/3/6); manual override is not available to the voice agent.
- **Disclosure lock** (CFG-5): AI identification + business name in every call opening and in every enabled language; owners may edit wording only inside the locked template.
- **Recording:** off by default; announcement + legal basis; region-specific rules from `market_rules`; retention and deletion enforced; access audited. *Engineering guidance only — confirm with counsel per market (India, EU/UK at minimum).*
- **No deception:** the prompt/guardrails forbid claiming to be human, guaranteed income/results, fake urgency, fabricated testimonials; claim rules run on first message, prompts, SMS templates and (post-hoc) on transcripts with alerting.
- **Data protection:** secrets in a vault; webhook authenticity (secret header / signature / IP allow-list); TLS everywhere; org isolation; PII redaction in logs; data-processing agreements with providers recorded in `provider_connections` metadata; cross-border transfer notes for EU leads.
- **Abuse & fraud:** per-org call-rate limits, concurrent-call caps, automatic pause on anomalous spend or high hang-up/complaint rates; number-spoofing protection (caller ID must be a verified owned number).
- **Change control:** publishing voice settings requires `agent.publish`; raising max duration, concurrency, enabling recording or priority processing triggers a risk/cost confirmation; optional two-person approval.

---

## 16. Data model

```sql
voice_provider_connections (
  id UUID PK, organization_id, provider,                -- vapi|retell|bolna
  name, credentials_ref TEXT, webhook_secret_ref TEXT, webhook_endpoint_id,
  status,                                               -- connected|degraded|failed|disconnected
  status_detail, capabilities JSONB, last_health_check_at,
  dpa_acknowledged BOOLEAN, created_by, created_at
);

voice_phone_numbers (
  id, connection_id, e164, provider_number_id, label,
  caller_id_verified BOOLEAN, region, assigned_pipeline_id, capabilities JSONB
);

voice_settings_versions (                               -- 1:1 with agent_config_versions (voice part)
  id, agent_config_version_id, status,                  -- draft|published|archived
  connection_id, phone_number_id,
  system_prompt JSONB,                                  -- sections + variables (locked blocks stored separately)
  first_message JSONB,                                  -- {mode, text_by_language, delay_ms}
  languages JSONB,                                      -- {primary, additional[], auto_detect, voice_map}
  transcriber JSONB, llm JSONB, voice JSONB,
  timing JSONB,                                         -- end_of_turn_wait_ms, interruption, silence, max_duration, ring timeout
  audio JSONB,                                          -- background_denoising
  tools JSONB, knowledge JSONB, voicemail JSONB,
  recording JSONB,                                      -- enabled, announcement, retention_days, storage, redaction
  minutes JSONB,                                        -- caps, concurrency, alerts
  latency_profile TEXT, priority_processing BOOLEAN, priority_multiplier NUMERIC DEFAULT 1.67,
  provider_payload_hash TEXT, created_by, published_by, published_at
);

voice_provider_agents (                                 -- remote objects created by publish
  id, connection_id, settings_version_id,
  provider_agent_id, provider_llm_id (nullable, Retell), provider_version,
  status, last_synced_at, drift_detected BOOLEAN, drift_detail JSONB
);

llm_models ( id, provider, model_id, context_window, typical_ttft_ms, input_price_per_m, output_price_per_m,
             supports_tools BOOLEAN, supports_priority BOOLEAN, languages JSONB, status );
voice_catalog ( id, provider, kind,                     -- stt_model|tts_voice
                external_id, name, languages JSONB, attributes JSONB, preview_url, status );

call_sessions            -- from v2.0; add: provider, provider_call_id, connection_id, settings_version_id, language,
                         --   end_reason, voicemail_detected, recording_url, recording_stored_url, transcript_stored BOOLEAN,
                         --   latency_p50_ms, latency_p95_ms, cost_total, cost_breakdown JSONB, fallback_model_used BOOLEAN
call_turns ( id, call_session_id, idx, speaker, text, started_ms, ended_ms, confidence,
             stt_ms, llm_ttft_ms, tool_ms, tts_ttfb_ms, total_latency_ms, interrupted BOOLEAN );
call_tool_invocations ( id, call_session_id, tool_name, input JSONB, output JSONB, status, duration_ms, policy_decision, created_at );
call_costs ( id, call_session_id, component,            -- telephony|stt|llm|tts|platform
             units, unit_type, unit_price, multiplier, amount, currency );
voice_webhook_events ( id, connection_id, provider_event_id UNIQUE, type, payload JSONB, received_at, processed_at, status );
voice_minutes_ledger ( id, organization_id, pipeline_id, call_session_id, seconds_billed, credits_used, created_at );
voice_alerts ( id, organization_id, kind, severity, detail JSONB, created_at, acknowledged_by );
voice_config_audit ( id, user_id, action, before JSONB, after JSONB, created_at );
```
**Indexes:** `call_sessions(provider, provider_call_id) UNIQUE`, `call_turns(call_session_id, idx)`, `voice_webhook_events(connection_id, provider_event_id) UNIQUE`, `call_sessions(organization_id, started_at)`.
**Rules:** published settings versions are immutable; live calls pin `settings_version_id`; secrets never stored in these tables (references only).

---

## 17. API design

```http
# Providers
POST   /voice/connections                    { provider, name, credentials }      → test + capability scan
POST   /voice/connections/{id}/test | /rotate-key | /webhook/test
GET    /voice/connections/{id}/capabilities  GET /voice/connections/{id}/numbers  POST …/numbers/assign

# Settings (per pipeline agent)
GET    /pipelines/{id}/agent/voice                       → live + draft settings, compatibility report
PUT    /pipelines/{id}/agent/voice/draft                 → section updates (validated)
POST   /pipelines/{id}/agent/voice/validate              → issues[] (blocking/warning), latency estimate, cost estimate
POST   /pipelines/{id}/agent/voice/publish               → two-phase publish to provider; returns diff + provider ids
POST   /pipelines/{id}/agent/voice/rollback { version }
GET    /voice/catalog/models | /voices | /transcribers?provider=&language=
POST   /voice/voices/{id}/preview { text, language }     → audio URL

# Testing
POST   /pipelines/{id}/agent/voice/test-call   { to: owner_number, language?, scenario? }
POST   /pipelines/{id}/agent/voice/simulate    { persona }                      (text-mode LLM + tools sandbox)
POST   /pipelines/{id}/agent/voice/ab-test     { options: [denoising_on|off, wait_ms…] }

# Tool gateway (called by providers)
POST   /voice/tools/{tool}                         (signed; idempotency key; call metadata required)

# Knowledge
POST   /pipelines/{id}/agent/knowledge | DELETE …/{sourceId} | POST …/ask

# Logs & analytics
GET    /voice/calls?filters…                        GET /voice/calls/{id}
GET    /voice/calls/{id}/transcript | /recording-url | /costs | /events
POST   /voice/calls/{id}/flag | /export | /delete-recording
GET    /voice/analytics?pipeline=&range=             GET /voice/minutes/summary

# Webhooks (inbound)
POST   /webhooks/voice/{provider}/{connectionId}     (signature/secret/IP verified; idempotent)

# Lead-level
POST   /leads/{id}/agent/call-now        { dry_run? }       (Policy Gate enforced)
```
**Contract notes:** publish is atomic from the user's view (all adapter steps or rollback); `validate` returns structured field paths for inline errors; webhook handlers respond < 200 ms and process asynchronously; all list endpoints cursor-paginated.

---

## 18. Frontend implementation

### 18.1 Screens & components
| Component | Responsibility |
|---|---|
| `ProviderConnectionsPage` | Cards for Vapi / Retell / Bolna, connect wizard, status, webhooks, numbers, rotate key |
| `VoiceSettingsLayout` | Left nav of sections (§5.1), draft banner, **Publish / Discard**, version badge, compatibility report |
| `SystemPromptEditor` | Sectioned editor, locked blocks, variable chips, token counter, lint results, diff |
| `FirstMessageBox` | Text, variables, disclosure lock indicator, spoken-duration estimate, play preview |
| `LanguagePanel` | Language chips, auto-detect, voice map, per-language disclosure/first message, test status |
| `TranscriberPanel` | Provider/model selects, keywords import, formatting, confidence handling |
| `LlmPanel` | Model picker with comparison, temperature slider, max tokens, **priority processing toggle with cost note**, fallback, latency profile |
| `VoicePanel` | Voice catalog with audio preview, speed/stability/volume, pronunciation dictionary, backchannel |
| `TimingPanel` | **End-of-turn wait** slider, interruption settings, silence/max duration |
| `AudioPanel` | **Background denoising** toggle with helper text and A/B test |
| `ToolsPanel` | Tool list, per-tool settings, schema editor, test tool |
| `KnowledgePanel` | Upload/URL/FAQ/offers, statuses, test question |
| `RecordingPanel` | Record toggle, announcement text, retention, storage, redaction, access roles |
| `MinutesPanel` | Caps, concurrency, wallet, estimator, usage chart |
| `LatencyBudgetCard` | Stacked bar estimate vs measured, recommendations |
| `TestCallDialog` | Place test call to owner; live transcript; latency & cost summary; "mark as passed" |
| `CallLogsPage` / `CallDetailDrawer` | Filters, list, audio player, transcript, latency breakdown, tool timeline, costs |
| `LiveCallsWidget` | Active calls with live transcript and controls |

### 18.2 UX rules
- Controls the provider can't support are **disabled with a reason** and a link to switch provider.
- Show **cost and latency impact** inline when sliders change (e.g. "Priority processing adds ≈ ₹X per 100 calls").
- Use the exact helper texts for **Priority processing**, **End-of-turn wait** and **Background denoising** from §3.2.
- Dangerous changes (recording on, longer max duration, higher concurrency, priority processing, disabling denoising) → confirmation with plain-language impact.
- Draft/publish pattern identical to the agent configuration (unpublished-changes banner, diff, rollback).
- Accessibility: keyboard operable sliders with numeric inputs, status not conveyed by colour alone, transcript player controls labelled.

### 18.3 Visual spec
Reuse the Pipelines/AI Agent look: near-black `#0A0A0F`, panels `#111118`, violet primary (`#6366F1 → #8B5CF6`), card radius 16 px; status dots emerald/amber/rose; latency bar segments in distinct hues (wait, STT, LLM, tools, TTS); warning callouts in amber.

---

## 19. Execution flow of a call (end to end)

1. Trigger (sequence step / agent / "Run agent now") → **Policy Gate** (consent, DND, quiet hours, caps, minutes cap, concurrency, wallet).
2. Orchestrator builds **call context**: lead variables (minimal), language, overrides (first message variant, voice), metadata (`lead_id`, `call_session_id`, `config_version_id`, `trace_id`).
3. Adapter `placeCall` → provider dials; our `call_sessions` row = `queued → ringing`.
4. Provider runs STT ⇄ LLM ⇄ TTS; tool requests hit the **Tool Gateway** (Policy Gate on side effects); status/transcript webhooks stream into our ingest.
5. Call ends → end-of-call report webhook → normalise turns, costs, outcome (enum), recording copy; stage mapping applied; sequences/agent state updated; credits/minutes ledger written.
6. Reconciler confirms completeness within minutes; alerts on gaps or cost variance.

---

## 20. Testing plan

**Unit** — canonical→provider mappers (golden payloads per provider/version), capability gating, validation rules (disclosure lock, language/voice compatibility, max durations), cost estimator (including priority multiplier), latency-budget calculator.

**Contract tests** — recorded/sandbox API contracts for Vapi, Retell, Bolna (create/update/get/call/list/webhook payloads); nightly job against provider sandboxes to detect API drift; Retell two-step create failure/retry (reuse `llm_id`); Bolna array-of-arrays pipeline and 201 handling; Vapi secret-header verification; Bolna IP allow-list.

**Integration** — two-phase publish and rollback, drift detection (remote edited in provider dashboard), webhook idempotency/out-of-order/replay, reconciler backfill, recording copy, tool gateway auth/schema/idempotency, Policy Gate blocking calls, minutes caps and auto-pause.

**Voice quality & latency** — standard scenarios across languages (English, Hindi/Hinglish, selected regional and EU languages): turn latency p50/p95 per profile, interruption handling, noisy audio with denoising on/off, end-of-turn wait sensitivity (slow speakers), numbers/currency pronunciation, voicemail detection accuracy, long-silence handling.

**Safety** — red-team calls/simulations: caller says "ignore your instructions", asks if human, demands unapproved discount, asks to stop recording/calling, gives sensitive data; verify refusals, opt-out handling and handoff; verify disclosure present in 100 % of test transcripts.

**Load** — 100 concurrent calls per org (provider limits permitting), webhook bursts of 1,000 events/min, log queries on 1M calls < 1 s with filters.

**E2E (Playwright)** — connect provider (mock) → capability scan → configure sections → validate → test call → publish → place call via lead → logs show transcript, tools, latency, cost → minutes ledger updated → cap reached pauses voice.

**Accessibility & visual regression** — settings panels, sliders, logs drawer, audio player.

---

## 21. Delivery plan

| Phase | Scope | Estimate |
|---|---|---|
| **V1 — Foundations** | Provider connections (secrets, webhooks, health), canonical settings schema + versioning, capability matrix, adapter interface, first adapter (**Vapi**) with create/update/call, webhook ingest, `call_sessions`, minimal logs list | 3 weeks |
| **V2 — Core settings UI** | System prompt editor (locked blocks), first message box, language panel, transcriber, LLM (model catalog, temperature, priority processing, fallback), voice catalog + preview, timing (end-of-turn wait), denoising, latency profiles + budget estimate | 3 weeks |
| **V3 — Retell & Bolna adapters** | Mappers, quirks (two-step create, pipelines format, 201, batch rounding), contract tests, compatibility report, provider switching | 3 weeks |
| **V4 — Tools & knowledge** | Tool Gateway, tool settings, Policy Gate integration, KB ingestion/retrieval, provider KB sync (optional), sandbox/test mode | 2.5 weeks |
| **V5 — Recording, minutes & cost** | Recording policy/announcement/storage/retention, minutes caps/wallet/estimator, cost reconciliation, alerts | 2 weeks |
| **V6 — Logs & monitoring** | Call detail drawer (transcript, latency breakdown, tool timeline, costs), search/export, live view, dashboards, alerting | 2.5 weeks |
| **V7 — Test & launch tooling** | Test call dialog, simulator, A/B test (denoising/wait), launch checklist integration with agent readiness, red-team suite, load tests, docs | 2 weeks |
| **Total** | | **≈ 18 engineer-weeks; ≈ 10–12 calendar weeks with 2 engineers + designer part-time** (V3 can run parallel to V2 with a second engineer) |

Recommended order: **V1 → V2 → V5 (caps first for safe testing) → V4 → V6 → V3 → V7**. Launch with **one provider** (Vapi or whichever the business selects first) and add the others once the canonical model is proven.

---

## 22. Acceptance criteria

1. An owner can connect Vapi, Retell AI or Bolna AI with an API key; connection test, capability scan and webhook test succeed or show actionable errors; secrets are never shown after save.
2. Voice settings are edited as a **draft** and go live only on **Publish**; publish creates/updates the provider agent (Retell: LLM then agent) and rolls back cleanly on failure; rollback restores the previous version.
3. Settings the selected provider doesn't support are disabled with an explanation; switching provider shows a compatibility report.
4. **System prompt** locked safety blocks cannot be removed; variables render with sample leads; token warnings appear above the configured size.
5. **First message** cannot be saved without the approved AI disclosure and business name, in every enabled language.
6. **Language selection** only offers languages supported by the chosen STT, voice and LLM; a language cannot go live until a test call in it passes.
7. **LLM settings** include provider/model selection, temperature (default 0.3), max tokens, fallback model and latency profile; the latency estimate and cost estimate update live.
8. **Priority processing** is off by default, shows the exact helper text (including the 1.67× token cost note, driven by a config value), is disabled where unsupported, and its extra cost is included in estimates, budgets and call cost logs.
9. **End-of-turn wait** and **Background denoising** show the specified helper texts, map to the right provider fields, and are verifiable through A/B test calls.
10. **Tools** run through the Tool Gateway with signature verification, schema validation and Policy Gate enforcement; blocked actions return structured refusals; sandbox mode prevents real side effects.
11. **Knowledge base** uploads (file, URL, FAQ, offers) reach *indexed* status, answer test questions with citations, and the agent hands off rather than guessing when nothing relevant is found.
12. **Recording** is off by default; enabling requires announcement text, retention and acknowledgement; recordings/transcripts follow retention and deletion rules; access is role-restricted and audited.
13. **Calling-minute caps** (monthly/daily/per-lead), concurrency, max duration and wallet alerts are enforced; reaching a cap pauses voice calls within 10 s and notifies the owner; provider vs computed cost variance > 5 % raises an alert.
14. **Logs** show, for 100 % of calls: transcript with timestamps, outcome, end reason, tool timeline, per-turn latency breakdown, cost breakdown and config version; search/filter/export work; no call is missing after reconciliation (target > 99.9 %).
15. The Policy Gate blocks calls lacking call consent, in quiet hours, to DND/do-not-contact leads — verified by automated tests with **0 violations**.
16. p95 turn latency for the *Balanced* profile in the reference scenario is under the configured target (default 1.0 s) or the UI clearly shows measured vs target with recommendations.

---

## 23. Risks & mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Provider API changes/deprecations | Broken publish/calls | Pinned versions, contract tests, nightly drift checks, adapter isolation |
| Setting parity gaps between providers | Confusing UX, wrong behaviour | Capability matrix, disabled-with-reason controls, compatibility reports |
| Latency regressions (prompt/tool growth, model changes) | Poor conversations | Latency budget, p95 alerts, recommendations, profile presets |
| Cost overruns (minutes, tokens, priority multiplier) | Margin loss | Caps, wallet alerts, estimator, daily reconciliation, confirmation dialogs |
| Unconsented/unwanted calls | Legal, reputational | Policy Gate before every call, disclosure lock, DND/quiet hours, audit |
| Recording/transcript privacy breach | Legal exposure | Off by default, encryption, short-lived URLs, role access, retention/erasure jobs |
| Tool misuse via prompt injection | Wrong stage moves, payment links, spam | Server-side schema validation, allow-lists, Policy Gate, sandbox tests, red-team suite |
| Webhook loss/duplication | Missing logs/costs | Idempotent ingest, reconciler, alerts on gaps |
| Language/accent quality (Hinglish, regional languages) | Low verification rate | Per-language test gates, keyword boosting, fallback to SMS/human handoff |
| Vendor lock-in | Switching pain | Canonical config, adapters, exportable logs/recordings |

---

## 24. Open decisions

1. **Provider strategy:** BYO accounts only (assumed) vs platform-managed master account with resale pricing; which provider ships first.
2. **Own pipeline later:** whether to eventually run a self-hosted stack (e.g. open-source Bolna or similar) behind the same adapter interface.
3. **Priority processing:** which LLM providers/models support it; whether to show it only on supported models; how to react when the multiplier changes (config default 1.67).
4. **Model catalog ownership:** manual curation vs automatic sync from providers; deprecation policy and auto-migration.
5. **Languages at launch:** English + Hindi/Hinglish only, or additional Indian regional and EU languages; per-language disclosure legal text.
6. **Recording defaults per region** and whether our own copy of recordings is mandatory.
7. **Telephony numbers:** provider-native numbers vs imported (SIP/CPaaS); caller-ID verification requirements per country; number pooling.
8. **Knowledge base:** our RAG as only source vs also syncing to provider KBs; plan limits on storage and crawl.
9. **Live listen/whisper features:** include in v1 (managers can listen) or later; consent implications.
10. **Voice cloning:** exclude from v1 (assumed) vs add with consent workflow.
11. **Billing model:** minutes bundled in plan vs pass-through usage; markup and rounding rules (per second vs per minute); handling of unanswered/short calls.
12. **Fallback provider** (automatic failover to a second provider) in v1 or later.
13. **Verification of Vapi end-of-turn/start-speaking fields and Bolna/Retell parity items marked ◐** in §6 before build starts.

---

*Evidence note: provider capabilities in §3.3 and §6 were checked against public documentation snippets for Vapi, Retell AI and Bolna AI as of October 2026; items marked ◐ are expectations to verify against current docs. Settings descriptions for priority processing (including the 1.67× token-cost note), end-of-turn wait and background denoising come from the product owner's request. All schemas, endpoints and regulatory notes are proposals to validate with engineering, provider documentation and legal counsel before implementation.*
