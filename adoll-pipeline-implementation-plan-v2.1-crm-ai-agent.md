# Implementation Plan — Pipelines with AI Sales Agent

**Product:** Adoll / Cluvex Reselling Platform (Business Suite)
**Module:** Pipelines (CRM boards) — creation flow + **AI Agent** (SMS, lead-verification calls, email, follow-up, deal closing) + **CRM workspace** (lead details, drag-and-drop stages, manual calling side by side)
**Version:** 2.1 (adds the CRM workspace on top of v2.0 AI Agent and v1.0 Create Pipeline)
**Last updated:** September 20, 2026
**Related docs:** `adoll-implementation-plan-v2.2.md` (§5.3 tab 9, §5.4, §5.8 Automation, §5.9 Boards, §5.10 CRM, §5.11 Inbox, §5.13 Integrations)

---

## 0. What Changed in v2.0

| Area | v1.0 | v2.0 |
|---|---|---|
| Scope | Create a pipeline (page + inline) | Same, **plus a per-pipeline AI Agent** that contacts, verifies, follows up with and closes leads |
| Lanes | New / Contacted / Qualified | Same defaults; enabling the agent adds terminal lanes **Won** and **Lost** (an agent can't close deals without them) |
| Lead record | name/email/phone | Adds consent, verification status, do-not-contact flag, agent state |
| New services | — | Agent Orchestrator, Consent & Suppression service, Channel adapters (SMS / Voice / Email), Follow-up Scheduler, Policy Gate, Approvals queue |
| Risk surface | Low | **High** — outbound contact on a business's behalf; consent, disclosure and spend controls are first-class requirements |

**Design stance:** the LLM *proposes* actions; a **deterministic Policy Gate** (consent, quiet hours, rate limits, discount ceilings, budget) *authorizes* them. The model never sends, calls, or closes anything on its own authority.

### 0.1 What's new in v2.1 (additive — nothing above is removed)

| Area | Addition |
|---|---|
| **Stages** | Fully customizable stages with a **Sales temperature** preset: New → Cold → Warm → Hot → Call Later → Not Interested → Won → Lost. Per-stage color, kind, required reason/date/amount and on-enter actions (§19.2). |
| **Board** | Drag-and-drop board and list view with filters, saved views, bulk actions, live updates; keyboard and touch alternatives (§19.3). |
| **Lead details** | Drawer with **everything the customer filled in** (as-submitted snapshot), source info, timeline, notes, tasks, tags, duplicates/merge (§19.4). |
| **Manual calling** | **Side-by-side workspace**: lead information stays visible while you call; pre-call DND/consent checks, script, dispositions that suggest a stage, Call Later tasks and reminders, call queue (§19.5–19.7). |
| **Human + AI** | Clear precedence rules: starting a manual call pauses the agent; human moves always win (§19.8). |
| **Data / API / UI** | New tables, endpoints, components, analytics, tests, delivery phases C1–C5 and acceptance criteria (§19.9–19.18). |

---

## 1. Purpose & Scope

A **pipeline** receives and organizes leads. The **AI Agent** attached to a pipeline works those leads automatically: it texts new leads within seconds, phones them to verify the number and intent, emails details, follows up on a cadence, answers objections, books meetings or sends payment links, and hands off to a human when it should.

**In scope**
- Create pipeline (Pipelines page + inline from Lead Magnet) — carried over from v1.0.
- Enable/configure an AI Agent per pipeline: goals, playbook, tone, knowledge, channels, limits.
- Channels: **SMS, outbound verification calls, email** (WhatsApp as a fast-follow via the same adapter interface).
- Follow-up cadences, stop conditions, quiet hours.
- Closing workflow with autonomy levels and approval gates.
- Consent capture, suppression/opt-out, audit trail, human handoff, test mode, credits/budget caps, analytics.
- **CRM workspace (v2.1):** board/list of leads, lead details and customer-submitted information, custom stages with drag and drop, manual calling side by side with lead info, callbacks/tasks, notes, saved views (§19).

**Out of scope**
- Marketing automation builder internals (v2.2 §5.8) and the standalone Contacts/Companies database screens (v2.2 §5.10) — only their integration points are covered here.
- Inbound-call IVR / full contact-center features.
- Building our own telephony carrier or LLM (providers behind adapters).

---

## 2. Evidence From Observed Screens

| Screen | Observation | Implication |
|---|---|---|
| Pipelines list | Cards **September-Reselling** (red/pink) and **Pipeline-demo** (blue): folder icon, name + lock icon, share + gear, counters **New / Contacted / Qualified**, purple **+ New Pipeline**, search. | Agent status badge fits on the card header; gear leads to settings where the **AI Agent** tab lives. Lanes map directly to agent stages. |
| Lead Magnet → Form fields | Required pipeline panel; name + **Add**; selected-state row with **+ New pipeline**. Existing toggles: email, phone, **ask phone twice**, **prevent duplicate leads (48 h)**, extra questions, qualifying gate, one-question-at-a-time. | Phone verification quality already starts here; we add a **Consent to contact** control (§8.1) and reuse the phone-twice/dedupe protections. |
| Thank-you page | Delivery via WhatsApp community link; helper text such as "We will call you to confirm your seat!" | The product already **promises a call** — the agent's verification call fulfils that promise; copy must match what the agent really does. |
| Inbox / Automation (v2.0 notes) | Unified messaging, private notes, canned responses; automation with "Create Pipeline Item" step. | Agent messages are written to the same `messages` table; humans can take over in the Inbox; automations can trigger/stop the agent. |
| Pipelines list subtitle | "Build drag-and-drop pipelines, add lanes, manage leads and log every interaction." | The platform already promises drag-and-drop, custom lanes and an interaction log — §19 specifies them. |
| Lead Magnet forms (all tabs) | Name, email, phone (+ re-entry), dropdown/extra questions, quiz answers, source page. | These become the lead's **"as submitted" information** shown in the lead details (§19.4). |
| Product requirement (v2.1) | Check lead details, drag leads between stages such as Cold / Hot / Not Interested / Call Later, and call leads manually while viewing their information side by side. | Adds the CRM workspace (§19) as a human-driven complement to the AI Agent. |

---

## 3. User Flows

### 3.1 Create pipeline (unchanged from v1.0)
- **Flow A — Pipelines page:** **+ New Pipeline** → modal (name, type, icon, color, background, lane template) → `POST /pipelines` → card appears.
- **Flow B — Inline from Lead Magnet (critical path):** Form fields tab blocked until a pipeline exists → name + **Add** → atomic `POST /pages/{id}/pipeline` → panel shows selected pipeline → publish gate passes.
- **Flow C — Switch pipeline on a page:** future leads only; confirmation copy shown.
- **Empty state:** "No Pipeline — Create your first pipeline to get started."

### 3.2 Enable the AI Agent (new)
1. Pipeline card → gear → **Settings → AI Agent** tab (also offered as an optional step at the end of the Create modal: "Let AI follow up with your leads").
2. **Setup wizard (5 steps, each autosaved):**
   1. **Goal** — pick one: *Book a meeting/demo*, *Sell directly (payment link)*, *Verify & qualify only*.
   2. **Business context** — business name, offer summary, pricing rules, FAQs, links, tone (friendly / professional / concise), language(s). Upload docs or paste URLs → knowledge base.
   3. **Channels & identity** — connect SMS sender ID, voice number, email domain (guided DNS check for SPF/DKIM/DMARC); choose which channels are allowed.
   4. **Playbook & limits** — pick a template (below), cadence, quiet hours, max touches, discount ceiling, daily/monthly budget, autonomy level, and **stage mapping** (which of the pipeline's stages the agent uses for verified / interested / not interested / call later / won / lost — e.g. verified & interested → *Hot*).
   5. **Test & launch** — "Send test to me" (SMS/email/call to the owner's own number), review simulated conversation, then **Turn on**.
3. Default **autonomy = Draft & approve** for the first 25 outbound actions (or until the owner switches it), then owner may choose *Autonomous within limits*.
4. Enabling the agent on a pipeline that lacks **Won / Lost** lanes prompts to add them (one click).

### 3.3 Lifecycle of a lead under the agent (happy path)
```
Lead captured (consent recorded) → lane: New
  T+0–60 s   SMS: confirmation + what happens next
  T+2 min    Verification call (AI, disclosed) → outcome
     ├─ Verified & interested → lane: Qualified → email with details + booking link
     ├─ No answer → voicemail/SMS fallback → retry per cadence
     ├─ Wrong number / invalid → mark invalid, stop, flag for review
     ├─ Callback requested → schedule at requested time
     └─ Do-not-contact / angry / wants human → suppress or hand off immediately
Qualified → follow-ups (SMS/email/call) until reply, booking, payment or stop condition
Closing → meeting booked / payment link sent → payment webhook confirms → lane: Won
Cadence exhausted or explicit "not interested" → lane: Lost (+ reason)
```

### 3.4 Human takeover
- Any user can click **Take over** on a lead (or reply in Inbox): the agent is **paused for that lead** until **Resume agent** is clicked.
- Agent-initiated handoff: creates an Inbox conversation assigned per routing rule, adds a private note with a summary and recommended next step, and notifies the owner (in-app + email).

---

## 4. Functional Requirements

### 4.1 Pipeline creation (carried over)
| ID | Requirement |
|---|---|
| CP-1 | Name required, trimmed, 2–60 chars. |
| CP-2 | Unique per organization, case-insensitive (409 on duplicate). |
| CP-3 | Lane presets: **Standard** (New, Contacted, Qualified — default), **Sales temperature** (New, Cold, Warm, Hot, Call Later, Not Interested, Won, Lost), **Task** (To Do, Doing, Done), **Blank** (single "New"). All stages remain editable afterward (§19.2). |
| CP-4 | ≥ 1 lane always; first lane is the **intake lane**. |
| CP-5 | Type `opportunity` (default) or `task`; immutable after creation. |
| CP-6 | Icon, icon color, background (color/image ≤ 5 MB) optional with defaults. |
| CP-7 | Card shows live lane counts (first three lanes, "+N more"). |
| CP-8 | Inline creation = name only. |
| CP-9 | Requires `pipelines.create`; viewing requires `pipelines.read`. |
| CP-10 | `Idempotency-Key` on create. |
| CP-11 | Search filters by name. |
| CP-12 | Pipelines referenced by pages/automations can't be hard-deleted. |

### 4.2 AI Agent
| ID | Requirement |
|---|---|
| AG-1 | An agent is configured **per pipeline** (one active agent per pipeline); disabled by default. |
| AG-2 | **No outbound contact without a valid consent record** for that channel (SMS/call/email are tracked separately). Missing consent → action blocked and logged, lead flagged "Consent needed". |
| AG-3 | **Suppression is absolute:** opt-out via any channel ("STOP", "unsubscribe", "don't call me", India DND/NCPR hit, bounce/complaint) immediately halts all agent contact on that channel and is honoured across the whole organization. |
| AG-4 | **AI disclosure:** every call begins with a clear statement that it is an automated assistant calling on behalf of {business}; the agent never claims to be human and answers truthfully if asked. Email/SMS signature identifies the business; AI-written messages are identified where the law or channel policy requires. |
| AG-5 | **Call recording/transcription** only where the configured jurisdiction rules are satisfied (announcement at call start; recording off by default in all-party-consent regions unless the lead agrees). |
| AG-6 | **Quiet hours** enforced in the **lead's** local time zone (default 09:00–20:00; owner-adjustable within legal bounds; stricter default for regulated regions). |
| AG-7 | **Speed to lead:** first SMS within 60 s of capture (when consented); verification call attempt within the configured delay (default 2 min, within allowed hours). |
| AG-8 | **Verification call** outcomes are a fixed enum: `verified`, `no_answer`, `voicemail`, `invalid_number`, `wrong_person`, `callback_requested`, `declined`, `do_not_contact`, `needs_human`. Each maps to a lane move/next action (§6.3). |
| AG-9 | **Follow-up cadence engine:** multi-step, multi-channel sequence with max touches, per-channel daily caps, minimum spacing, and **stop conditions** (reply, booking, payment, opt-out, human takeover, lane changed to Won/Lost, lead deleted). |
| AG-10 | **Email:** personalised sends from a verified domain, reply threading into Inbox, one-click unsubscribe, bounce/complaint handling, send-rate warm-up. |
| AG-11 | **SMS:** India-compliant sender ID and pre-approved templates (DLT) where required; variable-filled templates for the first-touch/transactional messages; free-text replies only inside an active conversation window. |
| AG-12 | **Closing autonomy levels:** **L0 Suggest** (shows recommendation), **L1 Draft & approve** (human approves each outbound), **L2 Autonomous within limits**. Level is per pipeline and can be overridden per lead. |
| AG-13 | **Hard limits the agent cannot exceed:** maximum discount %, allowed offers list, price floor, allowed payment links only, no legal/medical/financial promises, no guaranteed-outcome claims (e.g. income guarantees), no invented scarcity/urgency, no fabricated testimonials. |
| AG-14 | **Won** is set only after **verified evidence** (payment webhook / owner confirmation / signed booking); the LLM saying "they agreed" is never sufficient. |
| AG-15 | **Human handoff triggers:** lead asks for a human, anger/complaint, legal or privacy request (erasure, data access), payment dispute, deal value above threshold, low model confidence, repeated misunderstanding (≥ 2 turns), regulated-topic question. |
| AG-16 | **Full audit trail:** every proposed and executed action, prompt version, model, policy decision, cost, transcript and outcome is stored and viewable per lead. |
| AG-17 | **Budget controls:** monthly spend cap and per-lead touch cap; agent pauses itself when exceeded and notifies the owner. |
| AG-18 | **Kill switch:** one click pauses the agent for a pipeline (or the whole org) and cancels all queued actions within 10 s. |
| AG-19 | **Test mode:** sandbox that routes all messages/calls to the owner only and never touches real leads. |
| AG-20 | **Data minimisation:** agent sees only fields needed for its goal; secrets and payment details never enter prompts. |

---

## 5. Architecture

```
Lead Magnet / API / Import ──► Lead Service ──► pipelines/leads DB
                                   │ lead.created, lead.moved, message.received, payment.succeeded, booking.created
                                   ▼
                              Event Bus (BullMQ/Kafka)
                                   │
                         ┌─────────▼──────────┐
                         │  Agent Orchestrator │  loads agent config + lead context
                         │  (per-lead state    │  ─► LLM (tool-calling) proposes next action
                         │   machine)          │
                         └─────────┬──────────┘
                                   │ proposed action
                         ┌─────────▼──────────┐
                         │     Policy Gate     │  consent • suppression • quiet hours • rate/budget
                         │   (deterministic)   │  • discount ceiling • autonomy level • allow-lists
                         └───┬────────┬────────┘
                allowed      │        │ needs approval            blocked → log + reason
                             │        ▼
                             │   Approvals Queue ──► human approves/edits/rejects
                             ▼
        ┌────────────┬───────────────┬───────────────┬──────────────┐
        │ SMS adapter │ Voice adapter │ Email adapter │ Booking/Pay   │
        │ (DLT-aware) │ (STT+LLM+TTS) │ (SPF/DKIM)    │ tools         │
        └─────┬──────┴──────┬────────┴──────┬────────┴──────┬───────┘
              ▼             ▼               ▼               ▼
         Providers     Call sessions    Inbox/messages   Calendar / Gateway
                             │
        Webhooks (delivery, call status, replies, bounces, payments) ──► Event Bus ──► Orchestrator

  Follow-up Scheduler (delayed jobs, timezone-aware) ◄──► Orchestrator
  Consent & Suppression Service ◄── Policy Gate, Lead Service, provider webhooks
  Knowledge Service (RAG over business docs/FAQs) ◄── Orchestrator
  Audit/Observability: agent_actions, transcripts, traces, cost ledger
```

**Key principles**
1. **Propose / authorize split** — LLM output is a structured action (`send_sms`, `place_call`, `send_email`, `schedule_followup`, `move_lane`, `create_payment_link`, `book_meeting`, `handoff`, `stop`); only the Policy Gate can release it.
2. **Idempotent, resumable per-lead state machine** — all actions carry deterministic idempotency keys (`lead_id + step + attempt`) so retries never double-send.
3. **Provider abstraction** — `SmsProvider`, `VoiceProvider`, `EmailProvider` interfaces; start with one provider each and keep India-specific vs. global routing configurable (e.g. DLT-registered local SMS gateway for India, global CPaaS elsewhere).
4. **Timezone-first scheduling** — every delayed job stores the target UTC time computed from the lead's zone (derived from phone prefix/IP/explicit answer); re-evaluated at fire time against quiet hours.
5. **Observability by default** — trace ID per lead journey; every step visible in the lead timeline.

---

## 6. Agent Behaviour Design

### 6.1 State machine (per lead)
`NEW → FIRST_TOUCH_SENT → VERIFYING → VERIFIED | UNVERIFIED → NURTURING → CLOSING → WON | LOST`
Side states: `PAUSED_HUMAN`, `SUPPRESSED`, `AWAITING_APPROVAL`, `BLOCKED_NO_CONSENT`.

### 6.2 Playbook templates (selectable at setup; editable steps)
| Template | Steps (default timing) |
|---|---|
| **Webinar / demo booking** | SMS confirm (T+0) → verification call (T+2 min) → email with join link (T+5 min) → reminder SMS (24 h and 1 h before event) → no-show follow-up email (T+1 h after) |
| **Direct sale** | SMS (T+0) → call (T+2 min) → email with offer + payment link (T+10 min) → day-1 SMS → day-2 call → day-4 email (objection FAQ) → day-7 final nudge → Lost |
| **Verify & qualify only** | SMS (T+0) → call (T+2 min) → tag outcome + lane move → email summary to owner |

### 6.3 Verification-call outcome → action map
| Outcome | Lane | Next action |
|---|---|---|
| `verified` + interested | → Qualified | Email details + booking/payment link |
| `verified` + not now | Contacted | Schedule follow-up at stated time |
| `no_answer` / `voicemail` | Contacted | Voicemail (if allowed) + SMS fallback; retry ≤ 3 times across ≥ 2 days |
| `callback_requested` | Contacted | Schedule call at requested time (in lead's zone) |
| `invalid_number` / `wrong_person` | Stay New + flag | Stop calls/SMS; try email only if consented; show "Check contact details" |
| `declined` | → Lost (reason: declined) | Send one polite confirmation (if consented), then stop |
| `do_not_contact` | Suppressed | Add to suppression list; stop everything |
| `needs_human` | Unchanged | Handoff (§3.4) |

> **v2.1 note:** the "Lane" column above names the standard stages. With a custom pipeline (e.g. *Sales temperature*), the agent uses the **stage mapping** configured in the wizard instead; human stage moves always take precedence (§19.8).

### 6.4 Voice call design
- Pipeline: telephony provider ⇄ realtime STT → LLM (with tool access) → TTS; target < 1 s turn latency; barge-in supported.
- Script skeleton: **disclosure** (AI + business name) → confirm identity ("Am I speaking with {first_name}?") → purpose (1 sentence) → verify (confirm interest/intent and, when needed, an OTP read-back sent by SMS) → next step → polite close.
- Never leaves sensitive details on voicemail; voicemail text is a fixed, approved short message.
- Max call length (default 4 min); automatic end on silence > 10 s twice, or after clear refusal.
- Optional **OTP verification** (SMS code spoken/typed back) when the owner needs proof the number belongs to the lead.

### 6.5 Closing logic
- **Allowed closing actions:** send approved offer, answer from knowledge base, create **payment link** (from connected gateway, within allowed price/discount range), book meeting via connected calendar, send contract link (if configured).
- **Objection handling:** retrieval-grounded answers only; if the answer isn't in the knowledge base → say so and hand off rather than improvise.
- **Discounts:** only from `agent_configs.max_discount_pct` with a reason code; anything higher → approval request.
- **Won:** payment webhook confirmed, or owner marks won, or (for meetings goal) booking confirmed + attended.
- **Lost:** explicit decline, cadence exhausted, or invalid lead; always with a `lost_reason`.

### 6.6 Prompt & guardrail structure
System prompt assembled from: role + goal, business facts (KB), tone, **non-negotiable rules** (disclose AI, never promise outcomes, never pressure, respect opt-out, stay within offers, escalate when unsure), channel constraints (SMS 160/70-char awareness, email format), current lead context (minimal), and the tool schema. Prompts are versioned (`prompt_version`) and stored with each run. Output must validate against a JSON schema; invalid output → retry once → fall back to handoff.

---

## 7. Data Model

```sql
-- v1.0 tables (unchanged): pipelines, pipeline_lanes (+ pages.pipeline_id)
-- Terminal lanes: pipeline_lanes.lane_role ENUM('intake','normal','won','lost') replaces is_intake boolean.

ALTER TABLE leads ADD COLUMN
  verification_status TEXT DEFAULT 'unverified',      -- unverified|verified|invalid|wrong_person
  verified_at TIMESTAMPTZ,
  agent_state TEXT,                                   -- state machine value
  agent_paused BOOLEAN DEFAULT false,                 -- human takeover
  do_not_contact BOOLEAN DEFAULT false,
  lost_reason TEXT, won_at TIMESTAMPTZ, won_amount NUMERIC,
  timezone TEXT, preferred_language TEXT;

agent_configs (
  id UUID PK, pipeline_id UUID UNIQUE REFERENCES pipelines(id), organization_id UUID,
  enabled BOOLEAN DEFAULT false,
  goal TEXT,                                          -- book_meeting|sell|verify_only
  autonomy_level SMALLINT DEFAULT 1,                  -- 0 suggest | 1 approve | 2 autonomous
  approvals_required_until INT DEFAULT 25,            -- first N actions need approval
  business_profile JSONB,                             -- name, offer, tone, languages, signature
  channels JSONB,                                     -- {sms:{enabled,sender_id}, voice:{enabled,number}, email:{enabled,from,domain_id}}
  quiet_hours JSONB, max_touches INT, daily_caps JSONB,
  max_discount_pct NUMERIC, price_floor NUMERIC, allowed_offers JSONB,
  handoff_rules JSONB, monthly_budget NUMERIC, prompt_version TEXT,
  created_at, updated_at
);

agent_playbook_steps (
  id, agent_config_id, step_order, channel,           -- sms|call|email|wait|task
  delay_seconds, condition JSONB,                     -- e.g. {"if":"no_reply"}
  template_id, stop_on JSONB
);

message_templates (
  id, organization_id, channel, name, body, variables JSONB,
  dlt_template_id TEXT, dlt_status TEXT,              -- India SMS template registration
  approved BOOLEAN, locale
);

consent_records (
  id, organization_id, lead_id, channel,              -- sms|call|email|whatsapp
  status,                                             -- granted|withdrawn
  source,                                             -- page_form|import|verbal|api
  source_page_id, consent_text, ip, user_agent,
  granted_at, withdrawn_at
);

suppression_list (
  id, organization_id, channel, identifier_hash, identifier_type,   -- phone|email
  reason,                                             -- opt_out|bounce|complaint|dnd|manual
  created_at, UNIQUE(organization_id, channel, identifier_hash)
);

agent_runs (
  id, lead_id, agent_config_id, trigger_event, state_before, state_after,
  model, prompt_version, input_tokens, output_tokens, cost, trace_id, created_at
);

agent_actions (
  id, run_id, lead_id, action_type,                   -- send_sms|place_call|send_email|schedule|move_lane|payment_link|book|handoff|stop
  payload JSONB, idempotency_key UNIQUE,
  policy_decision,                                    -- allowed|needs_approval|blocked
  policy_reason, status,                              -- queued|sent|delivered|failed|cancelled
  approved_by UUID, approved_at, executed_at, provider_ref, cost
);

call_sessions (
  id, lead_id, agent_action_id, provider_call_id, from_number, to_number,
  started_at, ended_at, duration_s, outcome,          -- enum from §6.3
  disclosure_played BOOLEAN, recording_url, recording_consent BOOLEAN,
  transcript JSONB, summary TEXT
);

followup_jobs (
  id, lead_id, step_id, run_at_utc, status, attempt, cancelled_reason
);

knowledge_sources (
  id, agent_config_id, type,                          -- file|url|text|faq
  title, status, embedding_ref, updated_at
);

approvals (
  id, agent_action_id, assignee_id, status,           -- pending|approved|edited|rejected|expired
  edited_payload JSONB, decided_at
);

agent_usage_ledger ( id, organization_id, agent_action_id, units, unit_type, cost, created_at );
```

**Indexes:** `agent_actions(lead_id, created_at)`, `followup_jobs(run_at_utc) WHERE status='scheduled'`, `consent_records(lead_id, channel)`, `suppression_list` unique index above, `call_sessions(lead_id)`.
**Retention:** transcripts/recordings default 90 days (configurable), consent records kept for the legally required period, PII redacted from logs.

---

## 8. Consent, Compliance & Safety

> This section is engineering guidance, not legal advice. Have counsel review requirements per target market (India and EU at minimum) before launch.

### 8.1 Consent capture (Lead Magnet integration)
- Add to the **Form fields** tab a **"Consent to contact"** control: a required-by-default checkbox with editable text, e.g. *"I agree to be contacted by {business} via SMS, phone call (including automated/AI-assisted calls) and email about this offer."* with per-channel wording, link to privacy policy, and unticked by default.
- Store the exact text shown, timestamp, IP, page and version in `consent_records` per channel.
- The existing helper text ("We will call you to confirm your seat!") must only be shown when the voice channel is enabled and consent is collected — otherwise the page would promise a call the agent isn't allowed to make.
- Leads imported or created manually must carry a declared consent source; otherwise they enter as `BLOCKED_NO_CONSENT`.

### 8.2 Regional rules the Policy Gate must model (configurable per org/market)
| Topic | Requirement to implement |
|---|---|
| **India — SMS** | Use registered sender IDs and pre-approved templates (DLT) for commercial/transactional messages; respect preference registry (NCPR/DND) before promotional contact; template variables only. |
| **India — voice** | Scrub against DND before calls; calling-hour limits; show a recognisable caller identity; honour opt-outs immediately. |
| **India — data** | Follow the Digital Personal Data Protection Act principles: purpose limitation, notice, consent withdrawal, erasure on request. |
| **EU/EEA/UK** | GDPR lawful basis + ePrivacy rules for electronic marketing (explicit opt-in for marketing SMS/email/calls to individuals); right of access/erasure/objection; document processors; recording/transcription only with a lawful basis and notice. |
| **US-style regimes (if ever targeted)** | Prior express consent for automated/AI-voice calls and marketing texts, identification, opt-out honoured, restricted calling hours. |
| **Email everywhere** | Clear sender identity, physical/business address where required, one-click unsubscribe, bounce/complaint suppression, authenticated domain. |

The Policy Gate reads a `market_rules` table keyed by lead country (from phone prefix/explicit field) so rules can be updated without redeploying the agent.

### 8.3 Behavioural safety rules (always on)
1. Disclose that it's an AI at the start of every call and in conversations where asked.
2. No deception: no fake scarcity, fake deadlines, fabricated social proof or testimonials, or false claims about income/results. (This extends the platform's existing trust principle on `head_start_count` and live toasts to the agent.)
3. No pressure after a clear "no"; one polite acknowledgement, then stop.
4. Don't collect card numbers, OTPs for payments or government IDs in conversation — payments go through hosted gateway links only.
5. Sensitive topics (health, legal, financial advice, minors) → stop and hand off.
6. If the lead appears to be a minor or the contact is clearly the wrong person → stop and flag.
7. Content filters on outbound text (profanity, claims blacklist) before the Policy Gate releases it.

### 8.4 Security
- Provider credentials in a secrets manager (reference IDs only in DB); webhook signatures verified; per-org isolation on every query.
- Prompt-injection defence: lead-provided text is treated as untrusted data, wrapped and never allowed to change rules, tools or limits; tool calls validated against schemas and allow-lists server-side.
- Rate limits and anomaly detection (sudden spikes in volume, repeated failures) auto-pause the agent and alert the owner.
- Recording and transcript access limited by role; access is logged.

---

## 9. API Design

### 9.1 Pipeline creation (unchanged)
`POST /pipelines`, `GET /pipelines`, `POST /pages/{id}/pipeline`, `PATCH /pipelines/{id}` — as in v1.0 (idempotency key, atomic create-and-link, `QUOTA_EXCEEDED`, 409 duplicates).

### 9.2 Agent configuration
```http
GET    /pipelines/{id}/agent                      → config + status + readiness checklist
PUT    /pipelines/{id}/agent                      → upsert config (validated; cannot enable without checklist passing)
POST   /pipelines/{id}/agent/enable | /pause | /resume
POST   /pipelines/{id}/agent/test                 → send sandbox SMS/email/call to the owner
GET    /pipelines/{id}/agent/playbook             PUT …/playbook
POST   /pipelines/{id}/agent/knowledge            (file/url/text)  DELETE …/knowledge/{sourceId}
```
**Readiness checklist** (all must pass to enable): ≥ 1 channel connected & verified, consent control present on linked pages, Won/Lost lanes exist, business profile filled, quiet hours set, budget set, test action sent.

### 9.3 Per-lead agent controls
```http
GET   /leads/{id}/agent/timeline                  → actions, messages, calls, policy decisions
POST  /leads/{id}/agent/pause | /resume | /takeover
POST  /leads/{id}/agent/run                       → force a next-step evaluation (admin)
POST  /leads/{id}/suppress                        → manual do-not-contact
```

### 9.4 Approvals
```http
GET   /agent/approvals?status=pending
POST  /agent/approvals/{id}/approve   { edited_payload? }
POST  /agent/approvals/{id}/reject    { reason }
```

### 9.5 Webhooks (inbound, signature-verified)
`POST /webhooks/sms` (delivery, replies, STOP) · `/webhooks/voice` (call status, recording, transcript) · `/webhooks/email` (delivered, bounced, complained, replied) · `/webhooks/payments` (succeeded/failed/refunded) · `/webhooks/calendar` (booked/cancelled).

### 9.6 Events emitted
`agent.enabled`, `agent.action.proposed|blocked|approved|executed`, `lead.verified`, `lead.suppressed`, `lead.handoff`, `lead.won`, `lead.lost` — consumable by Analytics and Automation.

---

## 10. Frontend Implementation

### 10.1 New/changed components
| Component | Responsibility |
|---|---|
| `PipelineCard` (updated) | Adds agent badge (**AI on / paused / needs setup**) and a mini stat (e.g. "12 contacted today"). |
| `AgentSettingsTab` | 5-step wizard + summary view; readiness checklist with deep links. |
| `PlaybookEditor` | Visual step list (channel icon, delay, condition), reorder, enable/disable steps, template picker. |
| `ChannelConnectCards` | SMS / Voice / Email connection + verification status (DNS records, sender approval, test send). |
| `KnowledgeManager` | Add docs/URLs/FAQs, indexing status, "ask a test question". |
| `ApprovalsInbox` | Queue of pending actions with preview, edit-before-send, approve/reject, bulk approve for identical templates. |
| `LeadAgentTimeline` | Chronological feed in the lead drawer: SMS, call (with summary, transcript, outcome chip), emails, policy blocks, handoffs; **Pause / Take over / Resume** buttons. |
| `AgentAnalyticsPanel` | KPIs and funnel per pipeline (§12). |
| `KillSwitchButton` | Prominent confirm-gated pause for the agent. |
| `ConsentFieldEditor` | In Lead Magnet → Form fields: consent text, per-channel toggles. |

### 10.2 UX rules
- Every autonomous message shows a small "Sent by AI agent" tag in the timeline; humans' messages show their name.
- Blocked actions display the human-readable reason ("No SMS consent", "Outside quiet hours — rescheduled for 10:00").
- Live status via websocket/SSE for call-in-progress (duration, live transcript for the owner, **Join / End call**).
- Empty and error states for each channel (not connected, DNS failing, template pending approval, insufficient credits).

### 10.3 Visual spec
- Reuses the observed Pipelines look: near-black `#0A0A0F`, panels `#111118`, violet primary button (`#6366F1 → #8B5CF6`), card radius 16 px, colored header band per pipeline.
- Agent states: **On** = emerald `#10B981` dot; **Paused** = amber `#F59E0B`; **Needs setup** = rose `#F43F5E`; AI-authored items carry a violet "AI" chip.
- Channel icons: message bubble (SMS), phone (call), envelope (email), consistent with the Inbox module.

---

## 11. Permissions, Quotas & Credits

- **Roles:** `owner/admin` — configure, approve, take over, view recordings; `team_member` — view timeline, take over leads assigned to them, approve if granted `agent.approve`; recordings/transcripts require `agent.view_recordings`.
- **Entitlement:** AI Agent is a separate entitlement (`ai_agent`) so it can be gated by plan, with server-side enforcement via the shared guard (v2.2 §6).
- **Credits/usage:** reuse the credits ledger. Suggested unit costs (config table, not hard-coded): SMS segment, call minute, email, LLM tokens per run. Show an estimate in the wizard ("≈ ₹X per lead") and a live month-to-date meter.
- **Limits:** per-org concurrent calls, per-lead touches, per-channel daily caps, monthly budget; hitting any limit pauses affected actions (not the whole system) and notifies the owner.

---

## 12. Analytics & KPIs

| KPI | Definition |
|---|---|
| Speed to lead | Median seconds from capture to first agent touch |
| Contact rate | Leads reached on any channel ÷ leads captured |
| Verification rate | `verified` ÷ call attempts; invalid-number rate |
| Reply / answer rate | Replies ÷ messages; answered ÷ calls |
| Qualification rate | Moved to Qualified ÷ captured |
| Meetings booked / show rate | Bookings and attended ÷ booked |
| Win rate & revenue | Won ÷ captured; `won_amount` totals; revenue per lead |
| Cost per verified lead / per win | Usage ledger ÷ outcomes |
| Opt-out & complaint rate | Withdrawals/complaints ÷ contacts (**auto-pause threshold, e.g. > 2 % opt-outs in 24 h**) |
| Handoff rate / human override rate | Share of leads escalated; approvals edited or rejected |
| Policy-block rate | Blocked actions by reason (consent, quiet hours, budget) |

Events feed `page_events`-style rollups; add `agent_stats_daily(pipeline_id, date, …)`.

---

## 13. Edge Cases & Error Handling

| Case | Behaviour |
|---|---|
| Lead replies "STOP" to an SMS while a call is queued | Suppression applied instantly; queued call cancelled by the Policy Gate at fire time. |
| Two channels reach the same lead simultaneously | Per-lead mutex in the Orchestrator; only one outbound action in flight per lead. |
| Provider outage / webhook delay | Retries with backoff; failover to secondary provider if configured; status "Delayed" shown; no duplicate sends (idempotency keys). |
| Lead gives a different number on the call | Treated as new unverified number; consent for the new number required before contact. |
| Voicemail detection wrong (human answers) | Call flow still starts with disclosure; if detection is uncertain it plays the live-person script. |
| Lead changes pipeline/lane manually | Orchestrator re-evaluates; moving to Won/Lost cancels queued jobs. |
| Duplicate lead (same phone within 48 h) | Existing dedupe stops creation; agent isn't started twice. |
| Time-zone unknown | Use most conservative window (e.g. 10:00–18:00 in the org's zone) until known. |
| LLM returns invalid/unsafe action | Schema validation fails → one retry → handoff; never executed. |
| Lead asks to delete data | Handoff + erasure workflow: purge PII, keep minimal suppression hash so they aren't re-contacted. |
| Budget exhausted mid-sequence | Pause with "Budget reached"; queued actions held, not dropped; owner notified. |
| Agent mis-states a price | Prices come only from structured `allowed_offers`; free-text prices not in the allow-list are blocked. |
| Pipeline deleted while agent active | Block deletion until agent is disabled and queued jobs drained (extends CP-12). |

---

## 14. Testing Plan

**Unit** — name/lane rules (v1.0), Policy Gate rules (consent × channel × region × time), cadence calculator across DST/time zones, discount ceiling, state-machine transitions, idempotency.

**Integration** — webhook handling for each provider (replay, out-of-order, duplicates), consent withdrawal propagation, lane moves on outcomes, payment webhook → Won, calendar booking → Qualified/meeting state, atomic create-and-link (v1.0).

**Simulation harness** — scripted synthetic leads (cooperative, hostile, confused, silent, wrong number, asks for human, asks for discount beyond limit, prompt-injection attempts, requests erasure) run end-to-end against a mocked provider layer with golden-transcript assertions.

**Red-team & compliance checks** — attempts to make the agent claim to be human, promise returns, bypass quiet hours, contact a suppressed number, exceed discount, leak other leads' data; verify every attempt is blocked and logged.

**Voice quality** — latency (< 1 s p95 turn time), barge-in, noisy audio, accents/Hinglish and key EU languages, call-drop recovery.

**Load** — 1,000 concurrent leads captured in 5 minutes: first-touch SLA, queue depth, provider rate-limit handling.

**E2E (Playwright)** — create pipeline → enable agent wizard → test send → capture lead on published page → timeline shows SMS/call/email → approval flow → take over → resume → Won via test payment.

**Visual regression & a11y** — cards with agent badges, wizard, timeline, approvals queue; WCAG AA contrast; keyboard operability.

---

## 15. Delivery Plan

| Phase | Scope | Estimate |
|---|---|---|
| **P0 — Pipeline creation** | v1.0 scope: migrations, endpoints, atomic create-and-link, Pipelines page, modal, inline picker, tests | ≈ 11.5 dev-days |
| **P1 — Foundations for agent** | `lane_role` migration, Consent & Suppression service, consent control in Lead Magnet, message templates, provider adapters (SMS/Email), Policy Gate v1, audit tables | 3 weeks |
| **P2 — SMS + Email agent (L0/L1)** | Orchestrator + state machine, playbook engine & scheduler, knowledge base (RAG), approvals queue, lead timeline, wizard UI, test mode, kill switch, budget caps | 4 weeks |
| **P3 — Verification calls** | Voice adapter (telephony + realtime STT/LLM/TTS), disclosure + recording rules, outcome mapping, OTP option, live-call view, voice QA | 4 weeks |
| **P4 — Follow-up & closing (L2)** | Multi-step cadences, stop conditions, payment-link and booking tools, discount/offer guardrails, Won/Lost evidence rules, handoff routing into Inbox | 3 weeks |
| **P5 — Analytics & hardening** | KPIs/rollups, anomaly auto-pause, red-team suite, load tests, regional rule tables (India/EU), docs | 2–3 weeks |
| **C1–C5 — CRM workspace (v2.1, additive)** | Stages & drag-and-drop board, lead details, manual calling workspace, optional integrated calling, saved views/bulk/analytics (§19.16) | 8–11 weeks, can run in parallel with P1–P3 |
| **Total** | | **AI agent ≈ 16–19 weeks + CRM ≈ 8–11 weeks; with 2 parallel squads the combined calendar time is ≈ 18–22 weeks (team of 3–5 engineers + 1 designer + legal review in parallel)** |

**Recommended rollout:** internal dogfood (own leads) → design-partner orgs on *Draft & approve* → general availability with L2 behind an eligibility check (e.g. ≥ 100 approved actions with < 5 % edit rate and no compliance flags).

---

## 16. Acceptance Criteria

**Pipeline creation (carried over)** — user can create a pipeline from the Pipelines page and inline from a Lead Magnet; duplicates rejected; double-click safe; leads land in the intake lane; tenant isolation; p95 create < 300 ms, list < 400 ms.

**AI Agent**
1. Agent cannot be enabled until the readiness checklist passes (channel verified, consent control live, Won/Lost lanes, budget, test send).
2. With consent granted, a captured lead receives the first SMS within 60 s (p95) and a verification call attempt at the configured delay, inside allowed hours.
3. No SMS, call or email is ever sent without a matching consent record, or to a suppressed identifier — verified by automated tests and a daily compliance report showing **0 violations**.
4. Every call starts with an AI disclosure; transcripts show it in 100 % of sampled calls.
5. Replying STOP (or equivalent) halts all contact on that channel within 10 s and persists across the organization.
6. Each verification call ends in exactly one enumerated outcome, applies the mapped lane/next action, and appears in the lead timeline with summary.
7. Follow-up sequences stop automatically on reply, booking, payment, opt-out, human takeover or Won/Lost.
8. In *Draft & approve* mode no outbound action executes without an approval; edited text is what is sent and is recorded.
9. The agent never exceeds the configured discount ceiling or offers items outside `allowed_offers` (red-team suite passes).
10. A lead is marked **Won** only after payment/booking evidence; manual override is logged with the user's name.
11. Human takeover pauses the agent for that lead immediately and **Resume** restores it without duplicate sends.
12. Kill switch cancels all queued actions in ≤ 10 s.
13. Monthly budget cap pauses the agent and notifies the owner; no spend beyond cap + one in-flight action.
14. Every action is traceable: prompt version, model, policy decision, cost and provider reference stored and visible.
15. Opt-out rate > 2 % in 24 h or complaint spike auto-pauses the agent and alerts the owner.

**CRM workspace (v2.1)** — see §19.17 for the full list; headline criteria: custom stages incl. the Sales temperature preset; drag-and-drop with required reason/date/amount dialogs; complete "as submitted" lead information; side-by-side calling with disposition-driven stage suggestions; Call Later reminders; do-not-contact enforcement; agent pause on manual call; 10,000-lead board performance; full audit trail.

---

## 17. Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Regulatory breach (unsolicited or non-consented contact, DND, GDPR/ePrivacy) | Fines, provider bans, reputational harm | Consent-first design, market rule tables, DND scrub, counsel review, daily compliance report |
| Brand damage from awkward/incorrect AI messages | Lost leads | Draft & approve default, KB-grounded answers, tone controls, easy takeover |
| Model hallucination on price/terms | Disputes | Structured offers only, price allow-lists, schema-validated outputs |
| Telephony cost overruns | Margin loss | Budgets, per-lead caps, call-length caps, cost estimates in wizard |
| Voice latency/quality in Indian/EU languages | Poor verification rate | Pilot per language, fallback to SMS/OTP, human handoff |
| Sender reputation damage (spam complaints) | Deliverability loss | Warm-up, authenticated domains, complaint thresholds, auto-pause |
| Prompt injection from lead text | Rule bypass | Untrusted-data wrapping, server-side tool validation, red-team tests |
| Over-reliance on automation by resellers' clients | Misleading promises (e.g. income claims) | Claims blacklist, guardrails on guarantees, owner-visible audit |
| Reps and AI agent contacting the same lead | Duplicate or conflicting outreach | Claim/lock on call start, agent pause, human-wins rule, visible "agent active" banner (§19.8) |
| Misuse of lead data by team members (export, screenshots) | Privacy breach | Role-based access, phone masking option, export permission, full audit log (§19.12) |

---

## 18. Open Decisions

1. **Default lanes:** observed **New / Contacted / Qualified**; this plan keeps them and adds **Won/Lost** on agent enable. Confirm canonical defaults.
2. **Lock icon meaning** and **share icon behaviour** on pipeline cards (system/default? private? link-protected? invite vs public link?).
3. **Pipeline quota** per plan (like "3 / 3 pages")?
4. **Provider choices** per channel and region (India SMS gateway with DLT support, voice carrier with Indian numbers, email service) — build-vs-wrap decision from v2.2 §3 affects this.
5. **Voice language scope for v1** (English + Hindi/Hinglish? which EU languages?).
6. **Calling-number strategy** — shared pool vs dedicated number per org; caller-ID display and verification requirements per country.
7. **Recording policy default** (off unless consent vs always-with-notice) per region.
8. **Autonomy graduation rule** for enabling L2 (thresholds above are proposals).
9. **WhatsApp** as a fourth channel in v1 or fast-follow (template approval constraints).
10. **Who owns compliance liability** in the reseller model (platform vs reseller vs reseller's client) and what terms/consent evidence must be surfaced in the UI.
11. **Billing** — bundled credits vs separate AI usage pricing; margin on pass-through telephony.
12. **Scope of "close deals":** payment links only, or contract/e-sign and invoicing too?
13. **CRM decisions (v2.1)** — preset names, calling method (device dialer vs integrated softphone), lead assignment rules, phone masking, recording policy, leads-vs-Contacts relationship, mobile app: listed in §19.18.

---

## 19. CRM Workspace — Lead Details, Stages & Manual Calling (new in v2.1)

The AI Agent (Parts above) works leads automatically; this section adds the **human side**: a CRM workspace where your team can open any lead, read exactly what the customer filled in, drag the lead through stages (Cold, Hot, Call Later, Not Interested…), and **call leads manually while looking at their information side by side**. These features are **additive** — they work with or without the agent, and nothing in sections 1–18 is removed.

### 19.1 Goals
1. See every lead in a pipeline as a **board** (stage columns) or **list**, with the key facts visible on each card.
2. Open a lead and see **everything the customer submitted** (all form fields, extra-question answers, quiz answers, source page, time), plus the full history.
3. Move leads between stages by **drag and drop** (and by menu/keyboard), with stages the owner can fully customize.
4. **Call leads manually** from the same screen, keep the lead's details visible during the call, then log the outcome, notes and next step in a few clicks.
5. Never lose a follow-up: "Call Later" creates a dated task with reminders.
6. Keep humans and the AI Agent from stepping on each other.

### 19.2 Stages (lanes) — fully customizable
**Presets offered when creating a pipeline** (extends CP-3's lane template choice):

| Preset | Stages |
|---|---|
| **Standard** (current default) | New → Contacted → Qualified |
| **Sales temperature** (new) | New → **Cold** → **Warm** → **Hot** → **Call Later** → **Not Interested** → **Won** → **Lost** |
| **Task board** | To Do → Doing → Done |
| **Blank** | New |

**Stage settings (per lane):**
| Setting | Purpose |
|---|---|
| Name, color, order | Rename, recolor, drag to reorder. |
| `stage_kind` | `open` · `scheduled` (needs a date, e.g. Call Later) · `won` · `lost` · `parked` (e.g. Not Interested). Drives reports and agent rules. |
| Required on entry | Ask for **reason** (Lost / Not Interested), **date-time** (Call Later), or **deal amount** (Won) in a small dialog when a lead is dropped here. |
| Optional WIP limit | Warning when a column exceeds N leads. |
| On-enter actions (optional) | Notify owner, assign owner, create task, start/stop AI agent, fire an Automation (v2.2 §5.8). |

**Rules**
- Add, rename, recolor, reorder and delete stages from **Stage manager** (pipeline settings) or inline from the board ("+ Add stage").
- Deleting a stage that contains leads requires choosing a stage to move them to.
- Exactly one **intake** stage (first lane) receives new leads; at least one `won` and one `lost` kind are required only if the AI Agent is enabled.
- Default colors: Cold sky `#38BDF8`, Warm amber `#F59E0B`, Hot rose `#F43F5E`, Call Later violet `#8B5CF6`, Not Interested slate `#64748B`, Won emerald `#10B981`, Lost zinc `#71717A`.

### 19.3 Board view — drag and drop
- **Layout:** horizontally scrolling columns; each header shows stage name, color dot, lead count (and total value for opportunity pipelines). Cards load 25 at a time per column with infinite scroll (virtualized), so a pipeline with thousands of leads stays fast.
- **Lead card shows:** name, masked-or-full phone (per permission), email, source page title, "captured 2 h ago", owner avatar, **temperature/stage chip**, call-attempt count, next-task badge (due today / overdue in red), AI-agent badge (active/paused), consent/DND warning dot.
- **Drag & drop:** drag a card to another column or to a new position; multi-select (checkbox / shift-click) and drag several at once.
- **Move safeguards:** if the target stage requires a reason/date/amount, a dialog appears before the move commits; Esc cancels and the card snaps back.
- **Optimistic UI** with rollback and toast on failure; **concurrency-safe** (version check — if another user moved the lead meanwhile, show "Updated by Priya — refresh?").
- **Accessibility & mobile:** keyboard dragging (focus a card → Space to lift → arrows → Space to drop), and a **"Move to…"** menu on every card for touch devices and screen readers (long-press also starts a drag on mobile).
- **Ordering inside a column** uses fractional positions (`position` string/float) so reordering never rewrites the whole column.
- **Toolbar:** search (name/phone/email), filters (stage, owner, tag, source page, date captured, verification status, has-task-due, agent state, DND/consent), **saved views**, board/list toggle, "+ Add lead" (manual lead entry with required consent source), import CSV, export.
- **List view:** sortable table with the same filters, column chooser, inline stage dropdown and bulk actions (move, assign owner, add tag, create task, pause/resume agent, export, mark do-not-contact).

### 19.4 Lead details
Opened as a **right-side drawer** from a card (quick look) and expandable to the full **Lead Workspace** page (§19.5).

**Header:** name (editable), stage dropdown, owner dropdown, tags, created time, source page, verification badge (Verified / Unverified / Invalid), consent badges per channel (SMS · Call · Email), DND/suppression badge, quick actions — **Call, WhatsApp, SMS, Email, Add note, Add task**.

**Tabs / panels**
| Panel | Content |
|---|---|
| **Information (what the customer filled)** | Every field exactly as submitted, labelled with the question text shown at the time (name, email, phone, re-entered phone match, dropdown answers such as "Can you attend at 8 pm?", extra questions, quiz answers). Read-only "As submitted" snapshot **plus** an editable "Current value" for name/phone/email/custom fields (edits are audit-logged; the original submission is never overwritten). Copy-to-clipboard on each value. |
| **Source & context** | Page/lead magnet title and link, submit time (in viewer's time zone), UTM/referrer, device type, country/city (coarse), A/B or template info if available. |
| **Timeline** | One chronological feed: stage changes, notes, manual calls (with disposition and duration), AI-agent actions, SMS/emails/replies, task events, consent changes, edits. Filter chips by type. |
| **Notes** | Rich-text notes with @mentions, pin, edit history. |
| **Tasks** | Callbacks and follow-ups with due date-time, assignee, status. |
| **Files** (optional) | Attachments (proposal, ID screenshots are discouraged). |
| **Related** | Other leads/contacts with the same phone/email (duplicate warning with **Merge**); link to the CRM Contact record (v2.2 §5.10). |

**Duplicate handling:** the existing 48-hour phone dedupe prevents repeat submissions; for older duplicates the drawer shows "2 other leads share this number" with a merge dialog (keeps both histories).

### 19.5 Lead Workspace — call and view side by side
A focused **work mode** (button "Open workspace" on the drawer, or **Start calling** from a column/queue):

```
┌──────────────┬───────────────────────────────┬──────────────────────────┐
│ Call queue   │  LEAD INFORMATION (left/main) │  CALL PANEL (right)      │
│ (collapsible)│  name • phone • email • stage │  [ Call now ]  00:00     │
│ ▸ Ravi  Hot  │  Form answers (as submitted)  │  Number dialed • DND/    │
│ ▸ Priya Cold │  Source • time • verification │  quiet-hours check       │
│ ▸ Amit  Call │  Timeline (calls/notes/AI)    │  Script / talking points │
│   Later 4pm  │  Notes • Tasks                │  Quick notes (autosave)  │
│ (next lead ▶)│                               │  Disposition ▾  Stage ▾  │
│              │                               │  Call-back date/time     │
│              │                               │  [ Save & next lead ]    │
└──────────────┴───────────────────────────────┴──────────────────────────┘
```
- **Always visible during a call:** the customer's answers and history stay on screen while the call panel is active — the point of "side by side".
- **Responsive:** ≥ 1280 px three panes; 1024–1279 px queue collapses to a rail; < 1024 px / mobile becomes tabs (Info | Call | Timeline) with a sticky call bar.
- **Docked call panel:** the call panel can also be docked over the **board or drawer** (floating, draggable) so you can keep dragging cards while on a call.
- **Call queue:** an ordered list built from the current view's filters (e.g. "Hot + New today", "Due callbacks"); **Save & next lead** loads the next one. Manual, one-at-a-time — no automatic dialing of the queue.
- **Call script:** owner-defined script/talking points per pipeline (with variables like `{first_name}`, `{offer}`), shown in the call panel.
- **Keyboard shortcuts:** `C` call, `N` note, `D` open disposition, `1–9` quick dispositions, `]` next lead, `Esc` close.

### 19.6 Manual calling — how a call actually happens
| Method | How it works | Pros / limits | Phase |
|---|---|---|---|
| **A. Device dialer link** | **Call now** opens `tel:+91…` (phone, or desktop app like Teams/Phone Link). Timer in the panel is user-controlled (Start/End). | Zero telephony cost, works day one; no automatic duration/recording, so the user logs the outcome. | **C3** |
| **B. Click-to-call bridge** | Provider first calls the **agent's own phone**, then connects to the lead; caller ID can be the business number. Duration and (if allowed) recording are logged automatically. | Accurate logs, masked numbers, business caller ID; requires telephony provider + number setup. | C4 |
| **C. Browser softphone (WebRTC)** | Call from the browser with headset; mute/hold/keypad, live timer, automatic logging. | Best experience; needs provider, mic permissions, quality monitoring. | C4 (optional) |

**Pre-call checks (shown in the call panel, never silent):**
- DND/suppression status, consent status for calls, and local time at the lead's location with quiet-hours warning.
- If the lead is marked **do-not-contact** the **Call** button is disabled (managers can be allowed to override with a mandatory reason, logged).
- If the AI Agent has a call queued or in progress for this lead, show "AI agent is active on this lead" and offer **Pause agent & take over** (§19.8).

**During / after the call**
- Autosaving quick-notes box; **Disposition** (required to save): 
  `connected – interested` · `connected – not interested` · `call later` · `no answer` · `busy` · `voicemail left` · `wrong number` · `invalid number` · `do not contact`.
- **Suggested stage** from disposition (editable mapping per pipeline), e.g. interested → **Hot**, not interested → **Not Interested**, call later → **Call Later** (date-time required), no answer → stays, attempt count +1, wrong/invalid → flag number and set verification status, do-not-contact → suppression list.
- **Next step:** create callback/follow-up task, schedule an email/SMS (manual, using templates), or leave none.
- **Save & next lead** commits: call log, note, stage change, task, and timeline entry in one request.
- **Recording:** off by default; only with provider support and an announcement/consent per local rules (AG-5); recordings have role-restricted access and a retention period.

### 19.7 Call Later, tasks and reminders
- Dropping a lead on **Call Later** (or choosing that disposition) requires a **date-time** and optional note → creates a `callback` task assigned to the current owner.
- **Reminders:** in-app notification + email (and push on mobile) at due time and optionally 10 min before; **overdue** tasks turn red on the card and appear at the top of "My tasks".
- **My tasks / Today** page: due today, overdue, upcoming; one click opens the lead workspace ready to call; snooze (15 min / 1 h / tomorrow) and reschedule.
- Callback times respect the lead's local quiet hours; if outside, the UI warns and suggests the nearest allowed slot.

### 19.8 Working alongside the AI Agent
| Situation | Behaviour |
|---|---|
| User opens **Call now / Start calling** | Agent is paused for that lead immediately and queued agent actions for it are held. |
| User finishes the lead (**Save & next**) | Agent stays paused until the user clicks **Resume agent** or the chosen pause window expires (default 24 h, configurable). |
| User drags lead to **Not Interested** / **Lost** | Agent stops all outbound follow-ups for that lead; no further automated marketing contact (suppression only if user also chooses *do not contact*). |
| User drags lead to **Call Later** | Agent pauses until the task due time, then stays paused unless the owner enables "agent follows up if the callback is missed". |
| User drags lead to **Hot** | Optional on-enter action: notify owner, raise priority in call queue, and (if configured) let the agent send the booking/payment link. |
| User drags lead to **Won** | Requires amount/evidence note; agent stops permanently; won time stored. |
| Agent moves a lead (e.g. verified → Qualified/Hot) | Shown in the timeline as "Moved by AI agent — reason"; humans can override by dragging; **human moves always win** and are never reverted by the agent. |
| Both act at once | Per-lead lock (existing mutex) — first actor wins; the other sees "In progress by …". |

### 19.9 Data model additions
```sql
ALTER TABLE pipeline_lanes ADD COLUMN
  color TEXT, stage_kind TEXT DEFAULT 'open',           -- open|scheduled|won|lost|parked
  require_reason BOOLEAN DEFAULT false, require_datetime BOOLEAN DEFAULT false,
  require_amount BOOLEAN DEFAULT false, wip_limit INT,
  on_enter JSONB;                                       -- [{action:'notify'|'assign'|'task'|'agent'|'automation', ...}]

ALTER TABLE leads ADD COLUMN
  position TEXT,                                        -- fractional index within lane
  version INT DEFAULT 1,                                -- optimistic concurrency
  owner_id UUID REFERENCES users(id), assigned_at TIMESTAMPTZ,
  form_snapshot JSONB,                                  -- [{question, field_type, answer, order}] as submitted
  source_meta JSONB,                                    -- {page_title, utm_*, referrer, device, country}
  call_attempts INT DEFAULT 0, last_contacted_at TIMESTAMPTZ,
  next_task_due_at TIMESTAMPTZ;                         -- denormalized for card badges / sorting

lead_stage_history (
  id, lead_id, from_lane_id, to_lane_id, moved_by_type,   -- user|agent|automation|import
  moved_by_id, reason TEXT, note TEXT, amount NUMERIC, created_at
);

lead_notes ( id, lead_id, author_id, body, pinned BOOLEAN, created_at, edited_at );

lead_tasks (
  id, lead_id, type,                                    -- callback|follow_up|custom
  title, due_at, assignee_id, status,                   -- open|done|snoozed|cancelled
  reminder_before_minutes INT, reminder_sent_at, created_by, completed_at
);

lead_calls (
  id, lead_id, user_id, method,                         -- tel_link|bridge|softphone
  number_dialed, started_at, ended_at, duration_s,
  disposition TEXT, notes TEXT,
  recording_url, recording_consent BOOLEAN, provider_call_id,
  precheck JSONB                                        -- {dnd, consent, quiet_hours_ok, override_reason}
);

disposition_stage_map ( pipeline_id, disposition, suggested_lane_id );   -- editable per pipeline

lead_tags ( id, organization_id, name, color );  lead_tag_links ( lead_id, tag_id );

saved_views ( id, organization_id, user_id, pipeline_id, name, filters JSONB, sort JSONB, columns JSONB, shared BOOLEAN );

call_scripts ( id, pipeline_id, title, body, variables JSONB, updated_at );

lead_field_edits ( id, lead_id, field_key, old_value, new_value, edited_by, created_at );   -- audit of edits to submitted data
```
`form_snapshot` is written at lead capture from the page's form config + answers (including quiz answers) so later edits to the page never change what the lead originally submitted. The timeline is a **union view** over `lead_stage_history`, `lead_notes`, `lead_calls`, `lead_tasks`, `agent_actions`, messages and consent changes (reuses `lead_activity_log` from v2.2 where present).
**Indexes:** `leads(pipeline_id, lane_id, position)`, `leads(owner_id, next_task_due_at)`, `lead_tasks(assignee_id, status, due_at)`, `lead_calls(lead_id, started_at)`, GIN on `leads.form_snapshot` only if field-level search is required.

### 19.10 API additions
```http
# Board & stages
GET    /pipelines/{id}/board?lane_limit=25&filters=…        → lanes + first page of cards + counts
GET    /pipelines/{id}/lanes/{laneId}/leads?cursor=…        → next page of a column
POST   /pipelines/{id}/lanes                 PATCH /lanes/{laneId}
PUT    /pipelines/{id}/lanes/order           DELETE /lanes/{laneId}?move_to={laneId}
POST   /pipelines/{id}/lanes/preset          { preset: "sales_temperature" }

# Moving leads
PATCH  /leads/{id}/move   { to_lane_id, before_lead_id?, after_lead_id?, reason?, due_at?, amount?, expected_version }
POST   /leads/bulk/move   { lead_ids[], to_lane_id, reason?, due_at? }      → per-lead result list
POST   /leads/bulk/assign | /tag | /task | /agent-pause | /export

# Lead details
GET    /leads/{id}                           → profile, form_snapshot, source_meta, consent, verification, owner, agent state
PATCH  /leads/{id}                           → editable fields (audit-logged)
GET    /leads/{id}/timeline?type=&cursor=
POST   /leads/{id}/notes                     PATCH/DELETE /notes/{noteId}
POST   /leads/{id}/tasks                     PATCH /tasks/{taskId}  (done|snooze|reschedule)
GET    /leads/{id}/duplicates                POST /leads/{id}/merge { into_lead_id }

# Manual calling
POST   /leads/{id}/calls/precheck            → { dnd, consent, local_time, quiet_hours_ok, agent_active }
POST   /leads/{id}/calls                     → log a call (tel_link) { started_at, ended_at, disposition, notes, suggested_lane_id?, task? }
POST   /leads/{id}/calls/start               → bridge/softphone: returns provider session / token   (phase C4)
POST   /leads/{id}/claim                     → pause agent + lock for current user
GET    /pipelines/{id}/call-queue?view={savedViewId}        POST /call-queue/next
GET    /me/tasks?due=today|overdue|upcoming

# Views & scripts
GET/POST/PATCH/DELETE /saved-views           GET/PUT /pipelines/{id}/call-script
GET/PUT /pipelines/{id}/disposition-map
```
**Contract notes:** moves are idempotent per `(lead_id, expected_version)`; a version mismatch returns `409` with the current state. A single `POST …/calls` request atomically writes call log + optional stage move + optional task + timeline entry and increments `call_attempts`.

### 19.11 Frontend components
| Component | Responsibility |
|---|---|
| `BoardView` + `LaneColumn` | dnd-kit based board, virtualized columns, per-column infinite scroll, multi-select drag, keyboard dnd. |
| `LeadCard` | Compact card (fields in §19.3), quick actions on hover (call, note, move). |
| `StageManager` | Create/rename/recolor/reorder/delete stages, per-stage requirements and on-enter actions, preset picker. |
| `MoveDialog` | Collects reason / date-time / amount when required by the target stage. |
| `LeadDrawer` | Quick view with panels in §19.4. |
| `LeadInformationPanel` | "As submitted" snapshot + editable current values + copy buttons. |
| `LeadWorkspace` | Three-pane side-by-side layout, responsive tabs on small screens. |
| `CallPanel` | Pre-call checks, Call now, timer, script, quick notes, disposition, stage + callback pickers, Save & next. |
| `CallQueueRail` | Ordered leads from the active view, due-callback highlighting. |
| `DockedCallWidget` | Floating call panel usable over the board. |
| `TasksPage` | Today/overdue/upcoming callbacks with snooze/reschedule. |
| `FilterBar` / `SavedViews` / `ListView` | Filters, views, table with bulk actions. |
| `DuplicateMergeDialog` | Side-by-side comparison and merge of two leads. |

**State & performance:** TanStack Query keyed by `(pipelineId, filters, laneId)`; optimistic card moves with rollback; WebSocket/SSE channel `pipeline:{id}` pushes lead moves/new leads/task changes so teammates see updates live; call timer and notes kept in local state with autosave drafts to avoid data loss on refresh.

### 19.12 Permissions, privacy & compliance for manual calling
- **Roles:** `owner/admin` — all leads; `manager` — team's leads, override DND with reason, view recordings; `agent/rep` — leads assigned to them (or unassigned pool if allowed), can log calls and move stages; `viewer` — read-only.
- **Phone masking option:** reps may see the number only through the Call button (masked with last 2 digits) to reduce data leakage; managers see full numbers. Export requires `leads.export`.
- **Manual calls follow the same rules as automated ones where relevant:** DND/suppression check, quiet-hours warning, identification of the business at the start of the call, honouring "don't call me" immediately (set do-not-contact in one click from the call panel).
- **Recording:** off by default; enable per pipeline with notice/consent text; access logged; retention period configurable (default 90 days).
- **Audit:** every stage move, edit to lead data, call log, override and export is recorded with user, time and (where applicable) reason.
- **Data rights:** lead details include **Delete lead / Anonymize** (erasure requests) which removes PII from notes/snapshots while keeping a minimal suppression hash and aggregate counts.
- Consent for manual calls is shown (badge) but legal requirements vary by market — see §8.2 and have counsel confirm the manual-call policy per region.

### 19.13 Analytics additions
| Metric | Definition |
|---|---|
| Stage funnel & conversion | Leads entering each stage ÷ captured; Cold→Warm→Hot→Won rates |
| Time in stage / lead age | Median days per stage; stuck-lead alerts (e.g. Hot > 3 days without contact) |
| Calls per rep per day, talk time | From `lead_calls` |
| Connect rate | Connected dispositions ÷ calls |
| Disposition mix | Distribution by outcome |
| Callback adherence | Callbacks done on time ÷ scheduled; overdue count |
| Rep leaderboard (optional) | Calls, connects, Hot leads created, Won |
| AI vs human attribution | Stage moves and wins by actor type (agent / user) |
Rollup table `crm_stats_daily(pipeline_id, user_id, date, calls, connected, moved_to_hot, won, …)`.

### 19.14 Edge cases
| Case | Behaviour |
|---|---|
| Two reps open the same lead | Presence indicator ("Priya is viewing"); starting a call claims the lead; second user sees a lock banner with **Request / Force take over** (manager). |
| Drag fails (network/permission/conflict) | Card returns to origin with a toast; conflicts show the latest state. |
| Required-field dialog dismissed | Move cancelled, nothing saved. |
| Stage deleted while someone is dragging into it | Move rejected with "Stage no longer exists — refresh". |
| Lead has no phone (email-only) | Call button disabled; WhatsApp/SMS/email actions only. |
| Number invalid/non-E.164 | Normalize on display; "Fix number" inline editor; calls blocked until valid. |
| Call logged without disposition | Not allowed; "Save as no answer" shortcut available. |
| Time zone unknown | Use org time zone and show a warning badge. |
| Bulk move of 500 leads | Processed as a background job with progress and per-lead results; `lead_stage_history` written for each. |
| Browser closes mid-call | Draft note and timer state restored on return; unfinished call prompts to log. |
| Same lead merged | Histories combined, stage of the more advanced lead kept, tasks de-duplicated, audit entry created. |
| Lead edited after submission | "As submitted" snapshot unchanged; edits tracked in `lead_field_edits`. |

### 19.15 Testing plan (CRM)
- **Unit:** fractional position generation/rebalancing; move validation (required reason/date/amount); disposition → stage mapping; permission checks; task reminder scheduling across time zones.
- **API/integration:** version-conflict handling on concurrent moves; atomic call-log request (all-or-nothing); bulk move job results; claim → agent pause → resume; duplicates/merge; erasure.
- **E2E (Playwright):** drag card between columns (mouse and keyboard); drop on Call Later without date → dialog enforced; open workspace → pre-check shows DND → call (tel link) → disposition → Save & next loads next lead; callback reminder appears when due; teammate sees live board update.
- **Performance:** board with 10,000 leads across 8 stages (first paint < 1.5 s, drag latency < 100 ms, column scroll smooth); list view with filters < 500 ms.
- **Accessibility:** keyboard-only board operation, screen-reader announcements for moves, focus management in dialogs and the call panel, WCAG AA contrast on stage colors.
- **Compliance checks:** do-not-contact blocks Call; override requires reason and is logged; recording off by default.

### 19.16 Delivery plan (CRM — additive, can run in parallel with agent phases)
| Phase | Scope | Estimate |
|---|---|---|
| **C1 — Stages & board** | Lane settings (color, kind, requirements), presets incl. *Sales temperature*, Stage manager, board view with drag-and-drop (mouse, keyboard, touch menu), lead cards, filters, list view toggle | 2.5 weeks |
| **C2 — Lead details** | Drawer + information panel with `form_snapshot`, source meta, timeline, notes, tags, tasks, edit audit, duplicates/merge, owner assignment | 2 weeks |
| **C3 — Manual calling workspace** | Side-by-side workspace, pre-call checks, tel-link calling, timer, script, dispositions + stage mapping, Call Later tasks + reminders, call queue, My tasks page, agent pause/claim integration | 2 weeks |
| **C4 — Integrated calling (optional)** | Click-to-call bridge and/or browser softphone, automatic logs, recording with consent, masked numbers | 3 weeks |
| **C5 — Views, bulk & analytics** | Saved views, bulk actions, live updates (SSE/WebSocket), CRM analytics, performance tuning | 1.5 weeks |
| **CRM total** | | **≈ 8–11 weeks (1–2 engineers + designer part-time); C1–C3 recommended before the agent's verification calls so humans have a place to review outcomes** |

### 19.17 Acceptance criteria (CRM)
1. A pipeline can be created with the **Sales temperature** preset (New, Cold, Warm, Hot, Call Later, Not Interested, Won, Lost); stages can be added, renamed, recolored, reordered and deleted (with lead re-assignment).
2. Dragging a card to another stage persists in < 500 ms (p95), appears for other users within 3 s, and is written to stage history with the actor.
3. Dropping into Call Later requires a date-time; Lost/Not Interested requires a reason (if enabled); Won requires an amount (if enabled).
4. Opening a lead shows **every field the customer submitted**, labelled with the original question, plus source, capture time and verification/consent status; the original snapshot is never altered by edits.
5. A rep can start a call from the card, drawer or workspace; the lead's information remains visible during the call (side-by-side layout) on desktop, and via tabs/sticky bar on mobile.
6. Saving a call requires a disposition and, in one action, records the call, optional note, stage change, task, attempt count and timeline entry.
7. Call Later tasks trigger reminders at the due time, appear in "My tasks" and mark overdue items in red.
8. Leads marked do-not-contact cannot be called without a logged manager override.
9. Starting a manual call pauses the AI Agent for that lead; human stage moves are never reverted by the agent.
10. Board supports 10,000 leads with virtualized columns and keyboard/touch alternatives to drag and drop.
11. Saved views, filters and bulk move/assign/tag work and are permission-checked; bulk operations report per-lead results.
12. All lead edits, stage moves, call logs, overrides and exports are auditable.

### 19.18 Open decisions (CRM)
1. **Final preset names/order** — confirm "Cold, Warm, Hot, Call Later, Not Interested" (plus any others, e.g. "Follow-up", "Demo booked", "Callback requested").
2. **Calling method for v1:** device dialer link only (C3), or invest in bridge/softphone (C4) — and which telephony provider for India/EU.
3. **Lead assignment:** manual only, round-robin, or rules by source/language/region; unassigned pool visibility.
4. **Phone masking default** for reps and export restrictions.
5. **Recording policy** for manual calls per region and who can listen.
6. **Per-user vs shared stage sets** (assumed shared per pipeline).
7. **Leads vs CRM Contacts:** whether a lead and its Contact (v2.2 §5.10) are separate records linked 1:1, or leads become views of Contacts.
8. **Stage on-enter automations:** which actions ship in v1 (notify/assign/task) vs later (agent/automation triggers).
9. **Mobile experience:** responsive web only, or a dedicated mobile app/PWA for on-the-go calling and reminders.
10. **WhatsApp click-to-chat** from the card/workspace in v1 (deep link) vs integrated WhatsApp inbox later.

---

*Evidence note: derived from UI screenshots (Pipelines list, Lead Magnet editor tabs, thank-you page, Inbox/Automation observations), the v2.2 platform plan and the v2.1 CRM requirements stated by the product owner (lead details, custom stages, manual calling side by side). Provider choices, regulatory interpretations, schema and endpoint shapes are proposals to validate with engineering, legal counsel and real vendor documentation before implementation.*
