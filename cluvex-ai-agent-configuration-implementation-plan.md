# Implementation Plan — Configure AI Agent

**Product:** Adoll / Cluvex Reselling Platform (Business Suite)
**Module:** Pipelines → **AI Agent configuration** (setup, readiness, channels, playbook, knowledge, guardrails, testing, launch) and its surfaces in the **Lead drawer**
**Version:** 1.0
**Last updated:** September 20, 2026
**Builds on:** `adoll-pipeline-implementation-plan-v2.1-crm-ai-agent.md` (§3.2 wizard, §4.2 AG-1…AG-20, §6 behaviour, §7 data, §8 compliance, §9.2 API, §10 UI, §19 CRM workspace)

---

## 1. Why this plan exists

The v2.1 plan defines *what the agent does*. This plan defines **how an owner sets it up safely** and how that setup shows up on every lead. The trigger is the lead drawer in the product today, which already shows an **AI AGENT** panel reading **"No agent configured"** with **Why stopped: No agent configured** — i.e. the runtime and the drawer exist, but there is no configuration experience behind them yet.

**Outcome:** an owner can go from "No agent configured" to a tested, compliant, live agent in about 20–30 minutes, with the product refusing to go live until the safety-critical pieces (consent capture, channel verification, disclosure, limits, test send) are in place.

---

## 2. Evidence from the observed screen (Lead drawer → Info tab)

| Element seen | What it tells us | Implication for this plan |
|---|---|---|
| Header buttons: **Take over**, **Run agent now**, **+ Note**, **+ Task**; tabs **Info · Timeline · Notes · Tasks · Related (5)** | Agent controls already live in the drawer. | "Run agent now" and "Take over" need defined semantics, permissions and idempotency (§9.3). |
| **CONSENT** card with **SMS · CALL · EMAIL**, each "No record" with **Grant / Revoke** | Consent is tracked per channel and can be set manually. | Manual **Grant** must be a controlled, evidenced action — otherwise it bypasses the consent-first design (§9.4). |
| Checkbox **"Do not contact (hard stop for agent + team)"** | A lead-level hard stop already exists. | Treated as the highest-priority stop reason, enforced for agent *and* manual calling. |
| **AI AGENT** panel: status "No agent configured", **Precheck:** `DND no · call consent ✗ · quiet hours ok`, **Why stopped:** "No agent configured" | A pre-flight check and a "why stopped" explanation are already part of the UX. | Formalize both as API outputs with fixed enums so UI, logs and analytics agree (§9.2). |
| Orange warning: "No call consent on record — the agent will not call. Grant consent above or call manually at your own risk." | Agent correctly refuses to call without consent. | Keep the block. **Reword the "at your own risk" line** — it reads as encouraging calls without consent; use a neutral, compliance-safe message (§9.5). |
| **SOURCE** block: "What's your name? **Pinki**" | The lead's form answers are shown with the original question. | Matches the as-submitted snapshot in v2.1 §19.4; the agent reads the same snapshot. |

---

## 3. Goals and non-goals

**Goals**
1. A guided **first-time setup** (wizard) and a **settings area** (tabs) for ongoing changes.
2. A **readiness engine** that explains exactly what blocks "Turn on" and links to the fix.
3. Safe **channel setup** (SMS sender/DLT templates, voice number, email domain authentication).
4. **Guardrails** (offers, discounts, banned claims, quiet hours, budgets, caps, handoff rules) that the Policy Gate enforces.
5. **Test before launch**: simulator, test sends/calls to the owner, and a **dry run** on a real lead that sends nothing.
6. **Versioned configuration** (draft → publish → rollback) with full audit.
7. Clear **lead-level status** (Precheck + Why stopped + Run agent now) and controlled **consent Grant/Revoke**.

**Non-goals** (covered elsewhere): runtime orchestration internals (v2.1 §5–6), CRM board/workspace (v2.1 §19), marketplace of third-party agents, building our own telephony/LLM.

---

## 4. Configuration experience

### 4.1 Entry points
| Entry | Behaviour |
|---|---|
| **Lead drawer → AI AGENT → "Configure agent"** (new link beside "No agent configured") | Opens setup for the lead's pipeline; returns to the lead afterward. |
| **Pipeline card → gear → AI Agent** | Opens the AI Agent settings (wizard if never configured, tabs otherwise). |
| **Create Pipeline modal → "Let AI follow up with your leads" (optional)** | Creates the pipeline, then opens the wizard. |
| **Lead Magnet → Form fields → Consent banner** ("AI agent needs consent capture") | Deep link to the consent control and back. |

### 4.2 Agent lifecycle states
`NOT_CONFIGURED → DRAFT → READY → LIVE ⇄ PAUSED` (+ `ERROR` when a connected channel fails verification or credits/budget run out).
Card/drawer badges: **Not configured** (grey) · **Draft** (blue) · **Ready to launch** (amber) · **Live** (emerald `#10B981`) · **Paused** (amber `#F59E0B`) · **Needs attention** (rose `#F43F5E`).

### 4.3 First-time wizard (7 short steps, each autosaved; resumable)
| # | Step | What the owner does | Output |
|---|---|---|---|
| 1 | **Goal** | Choose *Book a meeting/demo*, *Sell directly*, or *Verify & qualify only*. | `goal`, suggested playbook |
| 2 | **Business & offer** | Business name, one-paragraph offer, offers & prices (structured), tone, languages, signature, business address (for email footer). | `business_profile`, `allowed_offers` |
| 3 | **Knowledge** | Paste FAQs, upload docs, add website URLs; run "ask a test question". | indexed `knowledge_sources` |
| 4 | **Channels** | Connect/verify SMS, voice, email; choose which are allowed; set sender identities. | verified `channel_connections` |
| 5 | **Playbook & stages** | Pick template, adjust steps/timing; map outcomes to pipeline stages. | `playbook_steps`, `stage_mapping` |
| 6 | **Rules & limits** | Quiet hours, max touches, daily caps, discount ceiling, banned claims, handoff rules, monthly budget, autonomy level. | `guardrails`, `budget` |
| 7 | **Test & launch** | Simulator, test send/call to owner, dry-run on a sample lead, readiness checklist, **Turn on**. | `LIVE` |

Wizard rules: *Back/Next* never loses data; skipping is allowed except for blocking items; each step shows a one-line "why we ask" and a "time to complete" estimate; a progress bar maps to readiness checks.

### 4.4 Settings tabs (after first setup)
`Overview` · `Goal & Playbook` · `Knowledge` · `Channels` · `Rules & Limits` · `Stage Mapping` · `Autonomy & Approvals` · `Test` · `Activity & Versions`
Wireframe (Overview):
```
AI Agent — Pipeline-demo                         [ Pause ]  [ Publish changes ]
Status: ● Live   Version v7 (published 2 days ago)   Draft changes: 2
─────────────────────────────────────────────────────────────────────────────
Readiness  ✔ Consent capture on 2 pages   ✔ SMS verified   ✔ Email domain verified
           ⚠ Voice number pending verification (Fix →)   ✔ Budget ₹5,000/mo
Today      Leads handled 18 · SMS 18 · Calls 9 · Emails 14 · Handoffs 2 · Blocked 3
Controls   Autonomy: Draft & approve (17/25 approved)   Kill switch [ Pause all ]
```

---

## 5. Functional requirements

| ID | Requirement |
|---|---|
| CFG-1 | An agent config exists **per pipeline**; creating one never starts contacting leads. Default state `DRAFT`. |
| CFG-2 | **Draft/publish model:** all edits modify a draft version; **Publish changes** validates and promotes it to live; the live agent always runs a pinned `config_version_id`. Rollback to any of the last 20 versions in one click. |
| CFG-3 | **Readiness engine** evaluates blocking and advisory checks (§6); **Turn on** is disabled while any blocker fails and lists each failing item with a deep link. |
| CFG-4 | Channel connections are **verified, not assumed** (§7): SMS sender approved, voice number verified, email domain authenticated; each has a **test send** that must succeed before the channel can be enabled. |
| CFG-5 | The **AI disclosure text for calls is mandatory and cannot be removed** (owner may edit wording only within a locked template that must still identify the caller as automated and name the business). |
| CFG-6 | The **consent control** must exist and be live on every Lead Magnet that feeds the pipeline, or the agent runs only on leads with recorded consent from another source (import/verbal with evidence). |
| CFG-7 | **Allowed offers** are structured (name, price, currency, validity); the agent may quote only these (AG-13). Discounts cannot exceed `max_discount_pct`. |
| CFG-8 | **Banned claims/phrases** list (seeded defaults: guaranteed income/returns, "limited seats" unless real, medical/legal promises) is enforced by the Policy Gate; owners can add, not remove, the seeded defaults without a logged override by an admin. |
| CFG-9 | **Stage mapping** must map every outcome used by the playbook to an existing stage; missing stages offer one-click creation; mapping is validated at publish time. |
| CFG-10 | **Budget & caps** are required before launch (monthly budget, per-lead touches, per-channel daily caps) with sensible defaults and cost estimates. |
| CFG-11 | **Test & dry run** (§8) must be completed at least once for the current version before the first launch; later versions only require validation unless the playbook/guardrails changed materially. |
| CFG-12 | **Pilot mode:** first launch defaults to *Draft & approve*, a daily cap (default 20 leads/day) and **new leads only** (no backfill of existing leads unless explicitly selected with a count preview). |
| CFG-13 | **Backfill** of existing leads requires a preview (count, consent status breakdown, stage breakdown) and excludes any lead without the needed channel consent, with do-not-contact, or suppressed. |
| CFG-14 | **Permissions:** `agent.view`, `agent.configure` (edit draft), `agent.publish` (go live / change guardrails), `agent.approve`, `consent.grant`, `agent.override_guardrail`. Changing guardrails or autonomy level requires `agent.publish`. |
| CFG-15 | **Audit:** every config change records who, when, before/after diff, and version; consent grants/revocations and manual agent runs are audited separately. |
| CFG-16 | **Change safety:** publishing a config that raises autonomy, raises discount ceiling, adds a channel, or widens quiet hours triggers a confirmation dialog summarising the risk; optionally requires a second admin approval (org setting). |
| CFG-17 | **Health monitoring:** the agent auto-moves to `ERROR/PAUSED` and notifies the owner when a channel verification lapses (e.g. DNS record removed), credentials fail, or budget is exhausted. |
| CFG-18 | **Lead-level status API** returns precheck results and a single machine-readable **stop reason** for display in the lead drawer (§9.2). |
| CFG-19 | **Manual consent Grant** requires channel, source (written/verbal/imported/other), an evidence note or attachment, and an attestation checkbox; it is permission-gated, rate-limited and audited (§9.4). |
| CFG-20 | **Localization:** templates and disclosure available in English and Hindi at launch; additional languages configurable per org (Open Decision 4). |

---

## 6. Readiness engine

Each check returns `{id, severity: blocker|warning|info, status: pass|fail|pending, message, fix_link}`; results are cached for 60 s and recomputed on config change and provider webhooks.

| ID | Check | Severity | Passes when |
|---|---|---|---|
| R1 | Pipeline has an **intake** stage and (if goal ≠ verify-only) **Won/Lost** stages | blocker | Stages exist; one-click "Add stages" |
| R2 | **Consent capture** present | blocker | ≥ 1 published Lead Magnet linked to this pipeline has the Consent control with required wording per enabled channel, or an approved alternate consent source is configured |
| R3 | **At least one channel verified** | blocker | SMS sender approved / voice number verified / email domain authenticated + test send passed |
| R4 | **Disclosure script** present for voice | blocker (if voice enabled) | Locked disclosure template saved |
| R5 | **SMS templates approved** | blocker (if SMS enabled, India) | All playbook SMS steps use approved templates (DLT status = approved) |
| R6 | **Email footer compliance** | blocker (if email enabled) | Sender identity, business address, unsubscribe link configured |
| R7 | **Business profile & offers** | blocker | Business name, offer summary, ≥ 1 allowed offer (or "no pricing – verify only") |
| R8 | **Knowledge** | warning | ≥ 3 sources or ≥ 10 FAQs; "ask a test question" returns grounded answers |
| R9 | **Quiet hours** | blocker | Valid window set; stricter default for EU/India applied |
| R10 | **Budget & caps** | blocker | Monthly budget and per-lead touch cap set; wallet/credits ≥ estimated first-week spend (warning if lower) |
| R11 | **Stage mapping** complete | blocker | Every outcome in the playbook maps to a stage |
| R12 | **Guardrails** set | blocker (if goal = sell) | `max_discount_pct`, `price_floor` set (0 allowed explicitly) |
| R13 | **Test completed** | blocker (first launch) | Simulator run + owner test send/call + dry run on a sample lead passed for this version |
| R14 | **Handoff routing** | warning | Handoff recipient(s) configured; Inbox connected |
| R15 | **Calendar/payment tools** | blocker if used by the playbook | Calendar connected / payment gateway connected and test link created |
| R16 | **Approvals owner** | warning | At least one user with `agent.approve` is active |

---

## 7. Channel setup

### 7.1 SMS
1. **Connect provider** (credentials stored in secrets manager; DB holds a reference). Region profile selects flow (India vs global).
2. **Sender identity:** India — registered sender ID (header) status tracked (`pending / approved / rejected`); global — number or alphanumeric sender where allowed.
3. **Templates:** create/import templates with variables; for India store the DLT template ID and status; unapproved templates cannot be used in steps (R5). Provide starter templates (confirmation, reminder, follow-up) with compliant opt-out wording.
4. **Opt-out handling:** keyword config (STOP/UNSUBSCRIBE and local-language variants), auto-reply text, suppression write on receipt.
5. **Test send** to the owner's verified number; delivery receipt shown in UI.

### 7.2 Voice
1. **Number:** use org number or provision one; verify ownership; show caller-ID display and local-presence options where supported.
2. **Voice persona:** voice choice, language(s), speaking speed, max call length, silence handling, voicemail behaviour (leave fixed approved message or hang up).
3. **Disclosure & recording:** locked disclosure template (CFG-5); recording **off by default**; if enabled, requires recording notice text and retention period.
4. **Test call** to the owner's phone with a live transcript preview and latency metrics (must meet < 1 s p95 turn latency target in test).
5. **Calling windows** and DND scrubbing source (for India, registry/provider scrub) configured and tested with a known-DND test number where available.

### 7.3 Email
1. **Sender:** from name/address, reply-to; inbox routing so replies land in the unified Inbox.
2. **Domain authentication wizard:** show exact DNS records (SPF, DKIM, DMARC), "Check now" button, status per record; sending from unverified domains is blocked.
3. **Footer:** business name, postal address, unsubscribe link (one-click header + visible link).
4. **Warm-up policy:** daily send ramp for new domains (editable caps); bounce/complaint thresholds that auto-pause.
5. **Test email** to the owner (renders preview + spam-score hint if provider supports).

### 7.4 Channel status model
`not_connected → connecting → pending_verification → verified → active` and `degraded/failed` with reason; every transition logged; webhooks and a nightly job re-verify DNS/provider status.

---

## 8. Test & launch

### 8.1 Simulator (no real messages)
- Chat/voice-script simulator where the owner plays the lead; **persona presets** (interested, price-sensitive, hostile, confused, asks for human, wrong number, asks for discount beyond limit, prompt-injection attempt).
- Shows for each agent turn: proposed action, **Policy Gate decision** (allowed/needs approval/blocked + reason), KB sources cited, cost estimate.
- Save runs as **golden conversations** that are replayed automatically whenever the config is published (regression check).

### 8.2 Owner test sends
Real SMS/email/call to the **owner's own** verified contact only; marked "TEST"; consume credits but no lead state is created.

### 8.3 Dry run on a real lead
`POST /leads/{id}/agent/run?dry_run=true` — evaluates what the agent *would* do now (next action, content, timing, policy result) and displays it in the drawer; **nothing is sent**, nothing changes state. Required once before first launch (R13) using a sample or selected lead.

### 8.4 Launch
- **Turn on** → confirmation dialog summarising: channels active, autonomy level, daily cap, budget, quiet hours, which leads are in scope (new only / backfill count).
- After launch: **first-hour watch** banner with live feed of actions, one-click pause, and automatic pause if opt-out rate, bounce rate or error rate exceed thresholds.

---

## 9. Lead drawer integration (from the screenshot)

### 9.1 AI AGENT panel — states and copy
| Agent state | Panel shows | Primary CTA |
|---|---|---|
| Not configured | "No agent configured" · Why stopped: *No agent configured* | **Configure agent** → wizard |
| Draft / not live | "Agent not live yet" · Why stopped: *Agent is in draft* | **Finish setup** |
| Live, lead eligible | "Active — next: SMS in 2 min" (or current step) | **Run agent now**, **Take over** |
| Live, lead blocked | "Not contacting this lead" + stop reason chip | Fix action (e.g. **Grant consent**, **Fix number**) |
| Paused (org/pipeline) | "Agent paused by {user} on {date}" | **Resume** (permission-gated) |
| Human takeover | "Paused for this lead — {user} took over" | **Resume agent** |
| Won/Lost/Completed | "Sequence finished: replied / booked / paid / exhausted" | — |

### 9.2 Precheck row (formalized)
`GET /leads/{id}/agent/status` returns the same checks the Policy Gate uses, shown as compact chips:
`DND no/yes · SMS consent ✓/✗ · Call consent ✓/✗ · Email consent ✓/✗ · Quiet hours ok/blocked until HH:MM · Number valid ✓/✗ · Budget ok/exhausted · Channels ready ✓/✗`
Chips are clickable: ✗ opens the relevant fix (grant consent flow, edit number, configure channel).

### 9.3 Stop reasons (single enum, one primary shown)
| Code | Message shown | Fix / next step |
|---|---|---|
| `no_agent_configured` | No agent configured | Configure agent |
| `agent_draft` | Agent is in draft | Finish setup |
| `agent_paused_pipeline` / `agent_paused_org` | Agent paused | Resume |
| `human_takeover` | {user} took over | Resume agent |
| `do_not_contact` | Marked do-not-contact | (only admins can clear, logged) |
| `suppressed` | Opted out / DND / bounced | None (informational) |
| `no_consent_sms` / `no_consent_call` / `no_consent_email` | No {channel} consent on record | Record consent (with evidence) or use another channel |
| `quiet_hours` | Outside allowed hours — resumes at HH:MM | Wait / adjust hours |
| `invalid_contact` | Missing or invalid phone/email | Fix contact |
| `budget_exhausted` | Monthly budget reached | Increase budget |
| `rate_limited` | Daily cap reached | Wait / raise cap |
| `awaiting_approval` | Waiting for approval | Open approvals |
| `handoff_needed` | Needs a human: {reason} | Take over |
| `stop_condition_met` | Replied / booked / paid | None |
| `cadence_complete` | All steps done | Add follow-up or move stage |
| `terminal_stage` | Lead is Won/Lost | — |
| `provider_error` | Channel problem: {detail} | Open channel settings |

### 9.4 Consent card — Grant / Revoke (controlled)
- **Grant** opens a dialog: channel (pre-selected), **source** (Form submission – automatic, Verbal, Written/email, Imported with proof, Other), **evidence** (required note, optional file/link), **attestation** ("I confirm this person agreed to be contacted via {channel}"), and shows what will be recorded (user, time, evidence). Grants from page forms are automatic and show the exact consent text and timestamp.
- **Revoke** takes effect immediately, cancels queued actions for that channel, and records the source (lead request / internal).
- Both write to `consent_records` with `granted_by_user_id`, `method`, `evidence`; both appear in the Timeline.
- **Safeguards:** requires `consent.grant`; bulk-granting is not available in the UI (imports use a separate flow with a proof requirement); the system flags anomalies (e.g. one user granting consent to dozens of leads in minutes) to admins and can pause that user's grant permission.
- **"Do not contact"** checkbox always wins over any consent and is enforced for the agent **and** manual calling/messaging.

### 9.5 Wording changes recommended
- Replace "…or call manually at your own risk" with: **"No call consent on record — the agent will not call this lead. Record consent with evidence, or contact the lead through a channel you have consent for."** Manual calls remain subject to DND/do-not-contact checks (v2.1 §19.6).
- Show "Run agent now" as disabled with a tooltip explaining the stop reason instead of silently failing.

### 9.6 "Run agent now" semantics
Evaluates the next step immediately (ignoring wait delays but **not** policy checks). Requires `agent.run`. Idempotent per `(lead_id, step)` — double-clicks never double-send. In *Draft & approve* it creates an approval instead of sending. Result toast links to the Timeline entry. Not allowed while `do_not_contact`, `suppressed`, or terminal stage.

---

## 10. Data model

```sql
-- Extends v2.0/v2.1 agent_configs (one row per pipeline) with versioning
agent_config_versions (
  id UUID PK, agent_config_id UUID REFERENCES agent_configs(id),
  version INT, status TEXT,                          -- draft|published|archived
  goal TEXT, business_profile JSONB, guardrails JSONB,   -- discount, floor, banned_claims, handoff_rules, quiet_hours, caps
  autonomy_level SMALLINT, approvals_required_until INT,
  playbook JSONB,                                    -- ordered steps (or reference rows below)
  stage_mapping JSONB,                               -- {verified_interested: lane_id, not_interested: lane_id, ...}
  budget JSONB,                                      -- {monthly, per_lead_touches, daily_caps}
  created_by UUID, created_at, published_by UUID, published_at, diff_from_previous JSONB
);
-- agent_configs gets: draft_version_id, live_version_id, lifecycle_state (not_configured|draft|ready|live|paused|error)

agent_channel_connections (
  id, organization_id, channel,                      -- sms|voice|email
  provider, credentials_ref TEXT, region_profile,    -- india|global
  status, status_detail, last_verified_at, created_by
);

sender_identities (
  id, connection_id, kind,                           -- sms_header|phone_number|email_address|domain
  value, status, dlt_header_status, verification JSONB   -- DNS records, approval refs
);

domain_verifications ( id, connection_id, domain, spf_status, dkim_status, dmarc_status, records JSONB, last_checked_at );

message_templates   -- from v2.0; add: version, language, status (draft|approved|rejected), used_by_steps

agent_voice_profiles (
  id, agent_config_version_id, voice_id, language, speed, max_call_seconds,
  disclosure_text, voicemail_mode, recording_enabled, recording_notice, retention_days
);

allowed_offers ( id, agent_config_version_id, name, price NUMERIC, currency, valid_from, valid_to, description );
claim_rules ( id, organization_id, pattern, kind,        -- banned|requires_evidence
              seeded BOOLEAN, created_by );

knowledge_sources (
  id, agent_config_id, type, title, status,              -- uploaded|processing|indexed|failed
  source_ref, chunk_count, last_indexed_at, error
);
knowledge_chunks ( id, source_id, text, embedding VECTOR, metadata JSONB );

agent_readiness_snapshots ( id, agent_config_version_id, results JSONB, computed_at );

agent_test_runs (
  id, agent_config_version_id, kind,                     -- simulator|owner_send|dry_run
  persona TEXT, transcript JSONB, proposed_actions JSONB, policy_results JSONB,
  passed BOOLEAN, created_by, created_at
);
agent_golden_conversations ( id, agent_config_id, name, transcript JSONB, assertions JSONB );

-- Lead-level (added to leads)
ALTER TABLE leads ADD COLUMN agent_stop_reason TEXT, agent_stopped_at TIMESTAMPTZ;

-- Consent additions
ALTER TABLE consent_records ADD COLUMN
  method TEXT,                                          -- form|verbal|written|import|api|other
  granted_by_user_id UUID, evidence_note TEXT, evidence_url TEXT, attested BOOLEAN,
  revoked_by_user_id UUID, revoke_source TEXT;

agent_config_audit ( id, agent_config_id, user_id, action, before JSONB, after JSONB, created_at );
```
**Rules:** live runs reference `live_version_id`; editing never mutates a published version; `agent_runs.config_version_id` stored for traceability; secrets never stored in these tables (reference only).

---

## 11. API design

### 11.1 Configuration
```http
GET    /pipelines/{id}/agent                         → lifecycle_state, live + draft versions, readiness summary
PUT    /pipelines/{id}/agent/draft                   → upsert draft (partial sections allowed; section-level validation)
POST   /pipelines/{id}/agent/draft/validate          → full validation + readiness results
POST   /pipelines/{id}/agent/publish                 → promotes draft (requires agent.publish; runs readiness; returns diff)
POST   /pipelines/{id}/agent/rollback  { version }
GET    /pipelines/{id}/agent/versions                GET …/versions/{v}/diff
POST   /pipelines/{id}/agent/enable | /pause | /resume
GET    /pipelines/{id}/agent/readiness
POST   /pipelines/{id}/agent/backfill/preview        POST …/backfill/start { lead_filter }
```

### 11.2 Channels & templates
```http
POST   /agent/channels                { channel, provider, credentials }       → connection id
POST   /agent/channels/{id}/verify    GET /agent/channels/{id}/status
POST   /agent/channels/{id}/test      { to: owner_contact }
GET    /agent/channels/{id}/dns-records     POST …/dns-check
GET/POST/PATCH /agent/templates       POST /agent/templates/{id}/submit-for-approval
```

### 11.3 Knowledge & offers
```http
POST   /pipelines/{id}/agent/knowledge        (file | url | text | faq)     DELETE …/{sourceId}
POST   /pipelines/{id}/agent/knowledge/ask    { question }                  → answer + cited sources
PUT    /pipelines/{id}/agent/offers           PUT …/claim-rules
```

### 11.4 Testing
```http
POST   /pipelines/{id}/agent/simulate         { persona | messages[] }      → turns with actions + policy decisions
POST   /pipelines/{id}/agent/test-send        { channel, template/step }    → owner only
POST   /leads/{id}/agent/run                  { dry_run?: bool }
GET    /pipelines/{id}/agent/test-runs        POST …/golden
```

### 11.5 Lead-level
```http
GET    /leads/{id}/agent/status               → { state, stop_reason, precheck{…}, next_action?, config_version }
POST   /leads/{id}/consent                    { channel, action: grant|revoke, method, evidence_note, evidence_url?, attested }
POST   /leads/{id}/agent/takeover | /resume
PATCH  /leads/{id}                            { do_not_contact: true|false }      (clearing requires admin + reason)
```

**Contract notes:** validation errors return structured paths (`guardrails.max_discount_pct`) for inline UI; `publish` is atomic (all checks or nothing) and idempotent per draft version; webhooks from providers update channel status asynchronously and push `agent.readiness.changed` events.

---

## 12. Frontend implementation

### 12.1 Components
| Component | Responsibility |
|---|---|
| `AgentSetupWizard` | 7-step flow with autosave, progress mapped to readiness, resume later. |
| `AgentSettingsLayout` | Tabs, draft banner ("2 unpublished changes — Publish / Discard"), version badge. |
| `ReadinessPanel` | Check list with severity icons and deep links; sticky on wizard step 7. |
| `GoalPicker`, `PlaybookEditor` | Template cards; step list (channel icon, delay, condition, template) with validation badges. |
| `OffersEditor`, `ClaimRulesEditor`, `GuardrailsForm` | Structured offers, banned claims, discount/price limits, caps, quiet hours, budget with cost estimator. |
| `KnowledgeManager` | Sources table with status chips, add/replace/delete, "Ask a test question" with cited sources. |
| `ChannelCard` (SMS/Voice/Email) | Connect, verify (DNS records table with copy buttons and live status), templates, test send. |
| `StageMappingEditor` | Outcome → stage selects; "Auto-map by name" (Cold/Hot/Call Later/Not Interested…) and "Create missing stage". |
| `AutonomyPanel` + `ApprovalsSummary` | Level selector with explanations, approvals counter, graduation criteria. |
| `SimulatorPanel` | Chat/voice sim with persona presets, per-turn action + policy chips, save as golden. |
| `LaunchDialog` | Summary of scope/risks; backfill preview; confirm. |
| `VersionHistory` | Diff viewer, rollback. |
| `LeadAgentPanel` (drawer) | States per §9.1, precheck chips, stop-reason chip with CTA, Run agent now, Take over. |
| `ConsentCard` + `GrantConsentDialog` | Per-channel status, evidence capture, revoke, do-not-contact. |

### 12.2 UX rules
- Every blocking issue shows **what, why, and a one-click fix**; avoid generic errors.
- Unsaved/unpublished changes are always visible; navigation guard on unsaved wizard steps.
- Inline cost hints ("≈ ₹X per lead at current playbook") update as steps/caps change.
- Dangerous actions (raise autonomy, widen hours, raise discount, backfill) use confirmation dialogs with plain-language impact.
- Accessibility: keyboard operable wizard, labelled status chips (not colour only), WCAG AA contrast.

### 12.3 Visual spec
Reuse the Pipelines/CRM look: near-black `#0A0A0F`, panels `#111118`, violet primary button (`#6366F1 → #8B5CF6`), card radius 16 px, status dots (emerald/amber/rose), warning callouts in amber (as in the screenshot's orange notice), violet "AI" chips on AI-authored items.

---

## 13. Security & compliance

- **Credentials:** provider keys in a secrets manager; masked in UI after save; rotation supported; connection tests never log secrets.
- **Least privilege:** configure vs publish vs consent-grant vs approve are separate permissions; optional **two-person approval** for publishing guardrail/autonomy changes.
- **Locked safety text:** AI disclosure, unsubscribe/opt-out wording and seeded banned-claims can be edited only within constraints and every change is audited.
- **Knowledge safety:** uploaded documents and crawled pages are **untrusted data** — instructions inside them are never executed; PII scanning warns before indexing; per-org isolation of embeddings.
- **Prompt-injection & template abuse:** templates and KB text pass content filters; variables are escaped; outbound text re-checked by the Policy Gate at send time regardless of origin.
- **Consent integrity:** grant/revoke audit, anomaly alerts, evidence retention aligned with legal retention periods; consent text versions preserved.
- **Regional rules:** India SMS/voice (registered senders/templates, DND scrub, calling hours) and EU/UK (lawful basis, ePrivacy, recording notices, data subject rights) are modelled as `market_rules` consumed by the readiness engine and Policy Gate (v2.1 §8.2). *This is engineering guidance, not legal advice — confirm with counsel per market.*
- **Data minimisation:** the agent sees only the lead fields required by the goal; payment/ID data never enters prompts.

---

## 14. Observability

- **Config audit log** (who changed what, diff, version) visible in `Activity & Versions`.
- **Agent health card:** channel status, last successful send/call, error rate, queue depth, spend vs budget, opt-out/bounce/complaint rates with thresholds.
- **Alerts** (in-app + email): channel verification lapsed, budget at 80 %/100 %, error spike, opt-out spike, approvals backlog, config published, kill switch used.
- **Traceability:** every `agent_run` stores `config_version_id`, `prompt_version`, policy decisions and cost.

---

## 15. Edge cases

| Case | Behaviour |
|---|---|
| Owner edits config while the agent is live | Edits go to draft; live version unchanged until publish; banner shows pending changes. |
| Publish fails readiness | Nothing changes; failing checks listed with links. |
| Playbook references a deleted/unapproved template | Publish blocked (R5); step highlighted. |
| Stage deleted that is in the mapping | Mapping marked invalid; agent keeps running on the pinned version but falls back to "handoff" for affected outcomes and alerts the owner; publish blocked until fixed. |
| DNS record removed after verification | Channel → `degraded`, email actions halted, owner alerted, auto re-check every hour. |
| Provider outage during test send | Clear error with provider message; no state created. |
| Consent revoked mid-sequence | Queued actions for that channel cancelled instantly; sequence continues on other consented channels only. |
| Lead's phone/email edited | Consent is tied to the identifier; changing the identifier **clears consent** for that channel until re-recorded. |
| Two admins publish simultaneously | Optimistic lock on draft version; second sees "Draft changed by X — review". |
| Backfill preview shows 0 eligible leads | Launch proceeds for new leads only, with explanation. |
| Owner raises autonomy to L2 before graduation criteria | Allowed only with an admin override reason; warning banner stays until criteria met. |
| Budget increased after exhaustion | Held actions resume subject to quiet hours and consent re-check. |
| Knowledge source fails to index | Status `failed` with reason; agent answers only from indexed sources and hands off otherwise. |
| Org downgrades plan (loses `ai_agent` entitlement) | Agent auto-paused; config preserved read-only. |

---

## 16. Testing plan

**Unit** — readiness checks (each R1–R16 pass/fail matrix), draft/publish/rollback logic, stage-mapping validation, guardrail validation, consent grant validation, stop-reason precedence (e.g. `do_not_contact` > `suppressed` > `no_consent` > `quiet_hours`).

**Integration** — channel verification webhooks (SMS sender approval, DNS checks), template approval flow, knowledge ingestion pipeline (file/url/text), publish atomicity, version pinning of in-flight runs, backfill preview accuracy, permission matrix.

**Simulation & safety** — persona suite (hostile, confused, injection, discount beyond limit, asks if human, requests erasure) run against every publish; golden conversations must still pass; red-team prompts embedded in knowledge documents must not change behaviour.

**E2E (Playwright)** — new pipeline → "No agent configured" in drawer → Configure agent → complete wizard → test sends → dry run → Turn on → capture lead on published page with consent → drawer shows live status and next action → revoke consent → drawer shows `no_consent_*` and queued actions cancelled.

**Compliance tests** — no outbound action without consent; unapproved template blocked; unverified email domain blocked; recording off by default; disclosure present in 100 % of simulated calls; manual consent grant requires evidence + attestation.

**Performance/reliability** — readiness recompute < 500 ms; publish < 2 s; simulator turn < 3 s (text); channel status polling does not exceed provider rate limits.

**Accessibility & visual regression** — wizard, readiness panel, DNS table, drawer panel and consent dialogs.

---

## 17. Delivery plan

| Phase | Scope | Estimate |
|---|---|---|
| **A1 — Config core** | Tables, draft/publish/versioning, audit, permissions, lifecycle states, readiness engine skeleton, `agent/status` API, lead-drawer panel states (incl. "Configure agent" CTA and stop-reason chips) | 2 weeks |
| **A2 — Channels (SMS + Email)** | Provider connect, sender identities, DLT/template management, domain authentication wizard, opt-out handling, test sends | 2.5 weeks |
| **A3 — Business setup** | Offers, claim rules, guardrails, budget/caps with cost estimator, stage-mapping editor, knowledge ingestion + "ask a question" | 2 weeks |
| **A4 — Playbook builder** | Templates, step editor, validation rules, quiet-hours/timezone preview | 1.5 weeks |
| **A5 — Test & launch** | Simulator, golden conversations, owner test sends, dry run, launch dialog, pilot mode, backfill preview, first-hour watch | 2 weeks |
| **A6 — Consent controls** | Grant/Revoke dialogs with evidence + attestation, anomaly alerts, do-not-contact enforcement, Lead Magnet consent-banner integration | 1 week |
| **A7 — Voice setup** *(aligned with agent phase P3)* | Number verification, persona/disclosure, recording settings, test call with latency metrics | 2 weeks |
| **A8 — Hardening** | Health monitoring/alerts, two-person approval option, red-team suite, accessibility, docs | 1.5 weeks |
| **Total** | | **≈ 12–14 engineer-weeks sequential; ≈ 8–10 calendar weeks with 2 engineers + designer part-time** |

Recommended order: **A1 → A6 → A2 → A3 → A4 → A5**, then A7/A8 alongside the voice-calling phase. A6 early ensures the Grant/Revoke controls and "Why stopped" messages are safe from the first day the drawer is used.

---

## 18. Acceptance criteria

1. A lead in a pipeline without an agent shows **No agent configured** with a working **Configure agent** link; completing setup returns to the same lead.
2. The wizard saves progress on every step and can be resumed after logout.
3. **Turn on** is disabled until all blocker checks (R1–R13 as applicable) pass; each failing check shows a message and a working fix link.
4. Email sending is impossible until SPF/DKIM/DMARC checks pass; SMS (India) is impossible with unapproved templates; calls are impossible without the locked AI disclosure.
5. Editing a live agent creates a draft; live behaviour changes only after **Publish**; rollback restores a previous version within seconds and in-flight runs stay pinned to their version.
6. A simulator run, owner test send and dry run are required before first launch; dry runs send nothing and change no lead state.
7. First launch defaults to Draft & approve, 20 leads/day cap and new leads only; backfill requires a preview and excludes leads lacking consent, marked do-not-contact, or suppressed.
8. The lead drawer shows a correct **precheck** and a single **stop reason** drawn from the defined enum for 100 % of leads; each reason has the specified CTA.
9. Manual **Grant consent** requires channel, method, evidence note and attestation, is permission-gated, appears in the Timeline, and is audited; **Revoke** cancels queued actions on that channel within 10 s.
10. **Do not contact** blocks agent actions and manual call/message buttons for that lead; clearing it requires an admin and a reason.
11. **Run agent now** never bypasses policy checks, is idempotent, respects approvals, and is disabled with an explanatory tooltip when blocked.
12. Guardrail changes (autonomy, discount ceiling, channel additions, quiet hours) require `agent.publish` and show a risk confirmation; the audit log records every change with a diff.
13. Channel failures (lapsed DNS, provider auth errors) move the agent to *Needs attention*, stop affected actions and notify the owner within 5 minutes.
14. All AI-authored messages/calls are traceable to a config version, prompt version and policy decision.
15. Warning copy no longer suggests contacting leads "at your own risk"; replaced with the approved compliance-safe wording (§9.5).

---

## 19. Open decisions

1. **Wizard length:** keep 7 steps, or collapse Knowledge/Playbook into "Advanced" with smart defaults for first launch?
2. **Two-person approval:** ship as an org-level setting in v1 or later?
3. **Provider choices** per channel/region (India SMS with DLT support, voice carrier/numbers, email service) and whether owners bring their own accounts or use platform-managed ones.
4. **Languages at launch** for templates, disclosure and voice (English + Hindi/Hinglish? EU languages?).
5. **Manual consent policy:** which methods are acceptable per region, how long evidence must be retained, and whether imports require uploaded proof.
6. **Backfill policy:** allow at all in v1, or new leads only until the agent has a clean track record?
7. **Run agent now** scope: individual leads only, or bulk "run for selected leads" from the board?
8. **Graduation to L2:** exact thresholds (approved actions, edit rate, compliance flags) and who can override.
9. **Knowledge limits:** max sources/size per plan, supported file types, crawl depth/robots rules for URLs.
10. **Billing:** are channel/provider costs pass-through credits or included in plan; how are estimates shown when provider prices change?
11. **Agent-per-pipeline vs shared agent profiles** reused across pipelines (templates library).
12. **Ownership of compliance:** what attestations/terms the owner must accept before first launch (and how those are stored).

---

*Evidence note: derived from the lead-drawer screenshot (consent card, AI Agent panel with precheck and "Why stopped"), the v2.1 pipeline/CRM/AI-agent plan and the platform plan v2.2. Provider flows, regulatory interpretations, schemas and endpoints are proposals to validate with engineering, legal counsel and real vendor documentation before implementation.*
