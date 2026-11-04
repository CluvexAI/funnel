# Implementation Plan — Automation Section: Visual Workflow Builder with **Target = Pipeline CRM**

**Product:** Adoll / Cluvex Reselling Platform (Business Suite)
**Module:** Automation → drag-and-drop workflow builder, **Target: Pipeline CRM**, multi-channel (Call · SMS · WhatsApp · Email) with 360° scenario handling
**Version:** 3.0 (modifies and supersedes platform plan §5.8 and merges pipeline plan §20 "Nurturing Sequences")
**Last updated:** October 25, 2026
**Builds on:** `adoll-implementation-plan-v2.2.md` (§5.8 Automation, §5.9 Boards, §5.10 CRM, §5.11 Inbox), `adoll-pipeline-implementation-plan-v2.2-nurturing-crm-ai-agent.md` (§6 agent behaviour, §8 compliance, §19 CRM workspace, §20 sequences), `adoll-ai-agent-configuration-implementation-plan.md`, `adoll-voice-ai-configuration-implementation-plan.md`

---

## 1. Purpose and what changes

The Automation section today is a general workflow builder whose only observed CRM action is "Create Pipeline Item". This plan turns it into the **single engine for all follow-up logic** in the product:

1. Every workflow has a **Target**. In v1 the only target is **Pipeline CRM** (a specific pipeline and, optionally, specific stages). The target defines the data available (lead, stage, owner, form answers, consent, call history) and the actions available (move stage, assign, tag, create call task, update fields…).
2. **Everything is drag and drop**: nodes from a palette, connections between outcome ports, branches, templates, variables into text fields, reusable sub-flows, even ordering of channel fallbacks.
3. Communication nodes — **Call (AI or manual), SMS, WhatsApp, Email** — expose **explicit outcome ports** (answered, not answered, call later, not interested, bounced, replied…) so every real-world scenario is a visible branch rather than hidden logic.
4. A **360° Coverage Checker** warns when a scenario (e.g. "customer doesn't pick up", "asks to call later", "says not interested") has no path, and **Global Guards** handle universal events (STOP/do-not-contact, human takeover, stage change) once for the whole workflow.
5. **Decisions this plan makes** (closing open items from earlier plans):
   - *Two workflow engines?* → **No.** Nurturing sequences (§20) and AI-agent playbooks become **workflows** on this engine; "sequence" is a workflow template category.
   - *Builder format?* → **Node-graph canvas** with composite "ladder" nodes for readability (earlier plan proposed a vertical list; the canvas can render a linear view as a secondary mode).
   - *Safety?* → every outbound node passes the same **Policy Gate** (consent, DND/suppression, quiet hours, caps, budget, disclosure, claims).

---

## 2. Scope

**In scope:** visual builder; Target = Pipeline CRM; triggers; channel nodes (AI call, manual call task, SMS, WhatsApp, email); waits and waterfalls; conditions and routers; reply/outcome classification; CRM action nodes; AI nodes; sub-flows; templates ("recipes"); simulation and coverage checker; live run overlay; analytics; versioning; migration of sequences/playbooks; permissions; compliance.

**Out of scope (v1):** other targets (Contacts-only, Orders, Appointments — architecture is target-pluggable); building a full WhatsApp inbox (uses Inbox module); custom code nodes (webhook/HTTP only); marketplace for sharing workflows between orgs.

---

## 3. Core concepts

| Concept | Definition |
|---|---|
| **Workflow** | Named, versioned graph of nodes and edges with a Target, triggers, Global Guards and settings. |
| **Target** | The kind of object a workflow acts on. **Pipeline CRM** → subject is a **lead/opportunity in a chosen pipeline**; context schema and CRM nodes come from the target definition. |
| **Run** | One lead's journey through one workflow version (state, current node(s), variables, history). |
| **Node** | One step (trigger, action, wait, condition, channel, AI, flow-control). |
| **Port / Edge** | Typed connection between nodes. Channel nodes output **outcome ports**; conditions output branch ports; every node has `error` and `blocked` ports where relevant. |
| **Global Guards** | Workflow-level rules that fire from anywhere in the graph (e.g. STOP → exit). |
| **Composite node** | A pre-built, expandable group (e.g. **Call Ladder**) that hides repetitive wiring but exposes the same outcome ports. |
| **Sub-flow** | Reusable workflow fragment (drag from "My components"); versioned independently. |
| **Variables** | Run-scoped values (`{{lead.first_name}}`, `{{call.outcome}}`, `{{call.callback_at}}`, `{{attempts.call}}`) usable in templates and conditions. |
| **Recipe** | Ready-made workflow template (speed-to-lead, no-answer ladder, callback handler…). |

---

## 4. Builder experience (drag and drop everywhere)

### 4.1 Layout
```
┌ Automation › New-lead follow-up         Target: [Pipeline CRM ▾] [Pipeline-demo ▾]   Draft v4  [Simulate] [Publish] ┐
├────────────┬───────────────────────────────────────────────────────────────┬─────────────────────────┤
│ PALETTE    │  CANVAS (zoom · pan · minimap · snap · auto-layout)           │ INSPECTOR               │
│ ▸ Triggers │   ◉ Lead created ─▶ 📞 Call Ladder (3 tries) ─┬ connected ─▶ ◇ Outcome? │ Node settings           │
│ ▸ Channels │                                              ├ exhausted ─▶ 💬 WhatsApp  │ Template / script       │
│   📞 Call  │                                              └ blocked   ─▶ 📞 Task      │ Variables (drag chips)  │
│   💬 SMS   │   ◇ interested ─▶ 📅 Book meeting  ─▶ ➜ Move: Hot                         │ Outcome mapping         │
│   🟢 WhatsA│   ◇ call later ─▶ ⏳ Wait until {{callback_at}} ─▶ 📞 Call               │ Policy checks & cost    │
│   ✉ Email  │   ◇ not interested ─▶ 🏷 Ask reason ─▶ …                                  │ Notes / comments        │
│ ▸ Waits    │  ─ GLOBAL GUARDS (pinned bar) ──────────────────────────────────────── │                         │
│ ▸ Logic    │  STOP/DNC → Exit+Suppress · Human takeover → Pause · Stage change → Exit │                         │
│ ▸ CRM      │                                                                         │                         │
│ ▸ AI       │                                                                         │                         │
│ ▸ Flow     │  VALIDATION · 360° COVERAGE 82% (3 unhandled scenarios ▸)  · Est. cost ₹…│                         │
│ ▸ Recipes  │                                                                         │                         │
│ ▸ My comps │                                                                         │                         │
└────────────┴───────────────────────────────────────────────────────────────┴─────────────────────────┘
```

### 4.2 What is draggable
| Drag source → drop target | Result |
|---|---|
| Palette node → canvas | Adds node (snaps to grid; auto-connects when dropped on an edge — "insert between"). |
| Port → port | Creates a connection; invalid combinations are refused with a reason; one port can fan out to multiple nodes (parallel) when allowed. |
| Edge end → another node | Re-routes the connection. |
| Node(s) → select-box / shift-click | Multi-select; move, copy/paste, duplicate, delete, **group into sub-flow**. |
| **Variable chip** (from inspector or panel) → any text field | Inserts `{{variable}}` token with fallback editor. |
| **Template** (from library) → channel node | Attaches template to SMS/WhatsApp/Email node. |
| **Stage** (from mini pipeline strip) → "Move stage" node or condition | Sets stage reference. |
| **Channel chips** inside **Channel Waterfall** node | Reorder fallback order (e.g. WhatsApp → SMS → Email). |
| **Cadence steps** inside Call Ladder / Reminder Ladder | Reorder attempts, change spacing by dragging slider handles. |
| **Recipe card** → canvas | Inserts prebuilt flow (or "Create from recipe" on new workflow). |
| **Component** (My components) → canvas | Inserts sub-flow instance (linked or detached copy). |
| **Lead card from board** → "Test lead" drop zone in Simulate | Loads that lead's real data into the simulator (read-only). |
| Sticky note / comment | Free-form annotations dragged anywhere. |

### 4.3 Productivity and accessibility
Undo/redo (50 steps), auto-layout (left→right), align/distribute, minimap, search nodes (⌘/Ctrl-K), keyboard shortcuts, node color-coding, collapse/expand composites, **linear list view** (alternate read/edit view of the same graph), **keyboard-only connection mode** (select node → choose outcome → pick target from list), screen-reader labels, high-contrast edges with icons (not colour alone), responsive: mobile = view runs and pause/resume, not edit.

### 4.4 Collaboration and safety in the editor
Autosave drafts; draft/publish with diff view; optimistic locking ("Priya is editing — view only" or take over); comments on nodes; version history and rollback; template/consent/claims validation inline; publish confirmation shows estimated volume, cost and the number of leads that will enter.

### 4.5 Visual spec
Dark UI consistent with the product (`#0A0A0F` canvas, `#111118` panels, violet primary `#6366F1 → #8B5CF6`). **Node accent by category:** Trigger emerald `#10B981` · Call violet `#8B5CF6` · SMS sky `#38BDF8` · WhatsApp green `#22C55E` · Email amber `#F59E0B` · Wait zinc `#71717A` · Condition/Router slate `#94A3B8` (diamond) · CRM action rose `#F43F5E` · AI chip violet gradient · Guard bar indigo. **Edge style by outcome:** positive = green, negative = red, neutral = gray, timeout/wait = amber dashed, blocked/error = red dotted with ⚠ icon. Live counts shown as badges on nodes/edges when overlay is on.

---

## 5. Target: Pipeline CRM

### 5.1 Target definition (pluggable `TargetDefinition`)
- **Selector:** pipeline (required) + optional stage filter; "all pipelines" is not allowed in v1.
- **Context schema:** `lead` (name, phone, email, language, timezone, owner, tags, score, source, `form_snapshot` answers), `stage` (current, history, time in stage), `consent` (per channel), `dnd`, `agent` state, `calls` (attempts, last outcome, last connected), `messages` (last sent/received per channel), `tasks`, `deal` (value, offer), `meeting` and `payment` status.
- **Triggers available:** lead created · enters/leaves stage · field/tag/score changed · form answer matches · call outcome logged (manual or AI) · message received (SMS/WhatsApp/email) · task due/overdue · inactivity N days · meeting booked/no-show · payment pending/failed/succeeded · scheduled audience run (cron + filter) · manual/bulk enroll · API/webhook.
- **Actions available:** move stage (with reason/amount/date), assign owner (round-robin/rules), add/remove tag, update field, set score, add note, create call task (callback), create follow-up task, mark **do-not-contact**, pause/resume AI agent for lead, start/stop other workflow, create opportunity value, request approval.
- **Guarantees:** the engine reuses the CRM move pipeline (idempotent, version-checked, writes `lead_stage_history`), human moves always win (§19.8), and bindings from stage settings ("On enter → start workflow") live in the target.

### 5.2 Stage ↔ workflow binding
Stage settings (§19.2) gain **Workflows** (replacing "Sequences"): *On enter → Start workflow X*, *On leave → Stop / let finish*. "Apply recommended workflows" for the *Sales temperature* preset installs disabled recipes for Cold, Warm, Hot, Call Later, Not Interested and Won with a volume/cost preview.

---

## 6. Node catalog

### 6.1 Triggers
`Lead created` · `Enters stage` · `Leaves stage` · `Form answer matches` · `Tag added` · `Inbound message` · `Call outcome logged` · `Task overdue` · `Inactivity` · `Meeting no-show` · `Payment pending` · `Schedule + audience` · `Manual/Bulk` · `Webhook/API`.
Entry conditions (per workflow): required consent for ≥ 1 channel used, not do-not-contact/suppressed/terminal stage, not already active in this workflow, re-entry cooldown (default 30 days), audience filters, published + budget available.

### 6.2 Channel nodes and their outcome ports
**Mandatory ports** must be connected or mapped to the node's **"Otherwise"** path; the Coverage Checker enforces this.

#### 📞 Call (AI voice) — uses Voice AI configuration (provider, voice, prompt) and the Policy Gate
| Outcome port | Meaning |
|---|---|
| **`connected_interested`** | Spoke to the lead; wants to proceed (detail captured: wants demo / ready to buy / needs info) |
| **`connected_not_interested`** | Declined; captures **reason** (price, timing, competitor, no need, already bought, other) and strength (soft/hard) |
| **`call_later`** | Asked to be called later; captures `callback_at` (parsed from speech, confirmed back to the lead) or vague window ("evening") |
| **`send_info`** | Asked for details via WhatsApp/SMS/email; captures preferred channel |
| **`no_answer`** | Rang out |
| **`busy`** | Busy tone/declined call |
| **`unreachable`** | Switched off / out of coverage |
| **`voicemail`** | Voicemail detected (message left or not per setting) |
| **`wrong_number`** / **`wrong_person`** | Number belongs to someone else / another person answered (alternate contact captured if offered) |
| **`invalid_number`** | Not in service / malformed |
| **`hung_up_early`** | Answered, ended < N seconds with no outcome |
| **`needs_human`** | Asked for a person, complaint, legal/privacy request, low AI confidence |
| **`do_not_contact`** | Asked to stop being contacted |
| **`blocked`** | Policy Gate refused (no consent, DND, quiet hours, cap, budget) — carries `reason` |
| **`failed`** | Provider/system error after retries |
Settings: agent/voice profile, goal for this call, script variables, max duration, voicemail behaviour, retry-on-technical-failure, calling window (lead local time), disclosure (locked).

#### 📞 Call (manual task)
Creates a **call task** for the owner/team (appears in My tasks and the call queue, §19.5–19.7). Outcome ports come from the **disposition** the rep logs: the same set as above (`connected_interested`, `connected_not_interested`, `call_later`, `no_answer`, `busy`, `voicemail`, `wrong_number`, `invalid_number`, `do_not_contact`) plus **`task_overdue`** (not done within SLA) and **`task_skipped`**. Settings: assignee rule (owner / round-robin / team queue), due offset, SLA, script, "skip if already contacted today".

#### 💬 SMS
| Outcome port | Meaning |
|---|---|
| `delivered` | Delivery receipt received (workflow can continue immediately after send if "don't wait" set) |
| `failed` | Undelivered (invalid number, DLT/template issue, carrier block) — carries reason |
| `replied` | Reply received → goes through **intent classification** (see §8): `positive`, `negative`, `stop`, `question`, `call_later`, `other` |
| `clicked` | Tracked link clicked |
| `no_response` | No reply/click within wait window |
| `blocked` | Policy Gate refusal (consent, DND/DLT, quiet hours, cap) |

#### 🟢 WhatsApp
Ports: `delivered`, `read` (if receipts available), `button_clicked` (per button), `replied` (+ intent), `no_response`, `failed` (not on WhatsApp, template rejected, rate/quality limits), **`window_closed`** (tried free-form message outside the customer-service window → auto-switch to template), `blocked`.
Rules built into the node: opt-in required; outside the 24-hour customer-service window only **approved template messages** may be sent (template category/pricing shown in estimate); inside the window free-form and interactive replies allowed; media supported; **automatic fallback** option to SMS/email on `failed`. *(Confirm current WhatsApp Business policy and pricing categories when implementing.)*

#### ✉ Email
Ports: `delivered`, `bounced_hard` / `bounced_soft`, `opened` (indicative only), `clicked`, `replied` (+ intent), `unsubscribed`, `complaint`, `no_response`, `blocked`. Settings: template, from identity (authenticated domain), unsubscribe footer (locked), tracking on/off.

#### 🔀 Channel Waterfall (composite)
Drag channel chips to set order (e.g. WhatsApp → SMS → Email); config: wait between attempts, stop when first channel is `delivered`/`replied`, skip channels lacking consent, max total touches. Exposes ports: `reached`, `replied` (+ intent), `exhausted`, `blocked`.

#### 📞 Call Ladder (composite)
Drag-sorted attempts (e.g. +0 min, +30 min, +4 h, next day 10:00, day 3 16:00), each with channel (AI/manual), calling window, voicemail behaviour; optional **"nudge between attempts"** (WhatsApp/SMS "tried calling you"). Exposes ports: `connected_*` outcomes, `call_later`, `not_interested`, `exhausted` (all attempts without connection), `invalid`, `do_not_contact`, `blocked`. Expands to the underlying graph for custom editing.

### 6.3 Waits and timing
`Wait duration` · `Wait until time of day / weekday` (lead time zone) · `Wait until {{variable}}` (e.g. `callback_at`) · `Wait for event` (reply/booking/payment/call outcome) with **timeout port** · `Business-hours gate` · `Rate limiter / per-lead frequency gate` · `Randomized delay` (optional jitter).

### 6.4 Logic and routing
`Condition (if/else)` · `Switch (multi-way)` on any variable (call outcome, intent, stage, tag, score, language, time since…) · `A/B split` (percent) · `Attempt counter check` (`attempts.call >= 3`) · `Loop with max iterations` · `Merge/Join` for parallel branches · `Go to node/sub-flow` · `Stop` / `Exit` (with reason) · `Goal reached`.

### 6.5 CRM action nodes (Target: Pipeline CRM)
`Move stage` · `Assign owner` · `Add/Remove tag` · `Update field` · `Set score` · `Add note` · `Create callback task` · `Create follow-up task` · `Mark do-not-contact` · `Pause/Resume AI agent` · `Start/Stop workflow` · `Set deal value` · `Request approval` · `Notify user/role` (in-app, email, push, WhatsApp to staff).

### 6.6 AI nodes
| Node | Purpose | Guardrails |
|---|---|---|
| **Classify reply/intent** | Labels inbound text/voice summaries into intents (§8) | Confidence threshold; low confidence → `needs_review` port (human) |
| **Extract details** | Pulls callback date/time, preferred channel, alternate phone/email, objection reason | Validates/normalizes; ambiguous → ask-back message or default |
| **Draft message (AI step)** | Generates SMS/email/WhatsApp text from goal + context | Claims check, template category, optional approval queue |
| **AI conversation (agent step)** | Hands a bounded conversation to the AI agent (text or voice) with goal and exit conditions | Agent guardrails, disclosure, budget, max turns |
| **Summarize** | Writes call/conversation summary into notes | PII-safe, editable |
| **Score lead** | Updates score based on signals | Explainable factors stored |

### 6.7 Integration nodes
`Book meeting` (calendar slot link / direct booking) · `Create payment link` (allowed offers/discount ceiling) · `Webhook / HTTP request` (signed, timeout, retries) · `Send to Slack/Teams` (optional) · `Wait for payment`.

---

## 7. 360° scenario catalog (what the workflow must handle)

The **Coverage Checker** (§12) uses this catalog. Each row lists detection, **recommended default path** (shipped in recipes) and key rules. Scenarios are grouped; all are configurable.

### 7.1 Customer does not connect
| Scenario | Detection | Recommended handling |
|---|---|---|
| Doesn't pick up (1st/2nd/3rd attempt) | `no_answer` | Ladder: retry at +30 min, +4 h, next day (different time of day), day 3; send **"tried to reach you"** WhatsApp/SMS (if consented) after attempt 1 and 3; after final attempt → email + move to **Cold** + start Cold nurture |
| Busy / call declined | `busy` | Retry in 15–30 min (counts as attempt); then ladder |
| Phone off / unreachable | `unreachable` | Retry later; message on WhatsApp/SMS; after N attempts → email, verify number flag |
| Voicemail | `voicemail` | Leave approved short message (no sensitive info) or hang up per setting; send WhatsApp/SMS with callback info |
| Hangs up immediately | `hung_up_early` | Don't count as "not interested"; retry once at a different time; then message |
| Wrong number / someone else answers | `wrong_number`, `wrong_person` | Stop calling this number; mark number invalid; ask alternate contact if offered; email if consented; create task "verify contact" |
| Invalid / not in service | `invalid_number` | Stop calls/SMS; switch to email/WhatsApp (if reachable); flag **Check contact details** |
| Calls blocked by policy | `blocked` (consent, DND, quiet hours, cap) | Reschedule to next allowed window; if consent missing → use consented channel or create "get consent" task; never force |

### 7.2 Customer connects — response types
| Scenario | Detection | Recommended handling |
|---|---|---|
| **Interested – wants to proceed** | `connected_interested` | Move **Hot**, notify owner, offer booking/payment link, create call task if human closing required, stop nurture |
| **Interested – needs details** | `send_info` | Send info on preferred channel (template with brochure/FAQ), wait 24–48 h, follow-up call; stage **Warm** |
| **Wants demo/meeting** | intent `book_meeting` | `Book meeting` node; confirmation + reminders; on no-show → no-show handler |
| **Call later (specific time)** | `call_later` with `callback_at` | Confirm by SMS/WhatsApp ("We'll call you on …"); create callback task; move **Call Later**; `Wait until callback_at − 10 min` → reminder to owner; at time → Call node |
| **Call later (vague: "evening", "next week")** | `call_later` with window | Convert to default slot in lead's time zone (e.g. evening = 18:30), or ask-back message to confirm; fallback to +24 h |
| **Callback missed (we didn't call / lead didn't answer)** | task overdue / `no_answer` on callback | Apologetic message + ask for a new time; reschedule once; then Cold |
| **Not interested – hard no** | `connected_not_interested` (hard) | Move **Not Interested** with reason; **stop all outreach**; no re-engagement unless lead later re-engages; (if requested, mark do-not-contact) |
| **Not interested – soft/timing ("not now")** | reason `timing` | Move **Not Interested/Parked**, set reminder in 30/60/90 days; one polite re-engage within policy (consent required) |
| **Not interested – price** | reason `price` | Optional single follow-up with allowed offer (within discount ceiling, may require approval); if declined → Not Interested |
| **Not interested – competitor / already bought** | reason `competitor` / `already_customer` | Note, tag, long-term nurture (if consent) or close; never argue |
| **Needs to consult someone** | intent `decision_maker` | Offer to share info/schedule joint call; set callback; stage **Warm** |
| **Asks for WhatsApp/email instead of call** | `send_info` | Switch channel preference on lead; stop calls; continue on preferred channel |
| **Asks for a human / complains / angry** | `needs_human` | Pause automation, create urgent task, notify manager, Inbox handoff with summary |
| **Asks to stop contact / DND** | `do_not_contact` | Immediately exit all workflows, suppress per channel/all, confirm once if allowed, audit |
| **Asks "who are you / how did you get my number"** | intent `identity_question` | Agent/script states business and form source (page title + date); offer opt-out; log |
| **Different language / language mismatch** | detected language ≠ configured | Switch language if supported, else route to human or message in lead language |
| **Abusive / harassing** | `needs_human` + flag | Stop automation, human review, optional suppression |

### 7.3 Messaging scenarios (SMS / WhatsApp / Email)
| Scenario | Detection | Recommended handling |
|---|---|---|
| Replies "STOP/unsubscribe" (any supported language) | `stop` intent / keyword | Global Guard: exit, suppress channel, confirm opt-out once |
| Replies positive ("yes", "interested", "call me") | `positive` | Move **Hot/Warm**, create call task or trigger AI call within allowed hours |
| Replies with question | `question` | AI answer from KB (if enabled) or create task; keep within WhatsApp window rules |
| Replies "call me at 5" | `call_later` | Same as call-later handler |
| Replies negative ("not interested") | `negative` | Not-interested handler (reason capture, one-time) |
| No reply | `no_response` | Next step in waterfall/ladder; escalate channel; respect caps |
| SMS undelivered / DLT or template issue | `failed` | Alert owner; try WhatsApp/email; flag template problem |
| WhatsApp: not on WhatsApp | `failed` (not_registered) | Fall back to SMS/email; mark lead `whatsapp_unavailable` |
| WhatsApp: 24 h window closed | `window_closed` | Send approved template; do not send free-form |
| WhatsApp template rejected/paused | `failed` (template) | Block node, alert, use fallback channel |
| Email hard bounce | `bounced_hard` | Suppress address, switch channels, flag contact |
| Email soft bounce / mailbox full | `bounced_soft` | Retry later (max 2) |
| Email spam complaint | `complaint` | Suppress email, exit email steps, review content |
| Link clicked but no reply | `clicked` | Create call task or send follow-up in 1 h (if cap allows); score +1 |

### 7.4 Lifecycle and system scenarios
| Scenario | Handling |
|---|---|
| Lead moved to another stage manually | Global Guard: stop stage-bound workflows, start the new stage's workflow |
| Human takes over / starts manual call | Pause run; auto-resume after pause window (default 24 h) or on **Resume** |
| Lead booked a meeting elsewhere | Close run as goal reached |
| Meeting no-show | No-show handler: message within 15 min, reschedule offer, then call task |
| Payment link sent, unpaid | Reminder ladder (24 h, 72 h) → owner call task → Not Interested/Lost after N days |
| Payment failed | Retry link + support message + task |
| Duplicate lead / already in another workflow | Priority & collision rules; merge or skip with reason |
| Consent revoked mid-run | Skip that channel's nodes; exit if no consented channel remains |
| Quiet hours / daily cap reached | Defer to next allowed window (never send late; time-sensitive steps `expire`) |
| Budget/credits exhausted | Messaging/call nodes pause (`blocked: budget`), human tasks continue; resume on top-up |
| Provider outage | Retry with backoff, fall back to alternate channel/provider, alert owner; no duplicate sends |
| AI low confidence / classification unclear | `needs_review` → human task with transcript snippet |
| Owner unavailable / unassigned lead | Route to team pool, escalate after SLA |
| Lead edits phone/email | Consent cleared for that identifier; re-verify before contact |
| Lead deleted/anonymized | Cancel all runs and jobs; keep suppression hash |
| Workflow edited while runs active | Runs stay on their version by default; optional migration at next safe node |
| Lead inactive in stage N days | Inactivity trigger → re-engagement or stage change |
| Webinar/event reminders | Time-anchored ladder (24 h, 1 h before); expire if too late |

---

## 8. Reply and outcome classification

**Intents (shared taxonomy):** `positive`, `book_meeting`, `send_info`, `question`, `call_later`, `negative_soft`, `negative_hard`, `price_objection`, `already_customer`, `competitor`, `decision_maker`, `identity_question`, `stop`, `complaint`, `wrong_person`, `language_other`, `other`.
- **Order of evaluation:** (1) hard rules for **stop/DND/complaint keywords** in supported languages (always win), (2) provider signals (bounce, undelivered), (3) AI classifier with confidence score, (4) fallback `other`/`needs_review`.
- **Confidence handling:** ≥ 0.8 auto-route; 0.5–0.8 route to *confirm* path (send clarifying message) or human review per setting; < 0.5 → `needs_review`.
- **Data extraction:** `callback_at` (natural language → timestamp in lead time zone with confirmation), preferred channel, alternate contact, objection reason; stored as run variables and optionally written to lead fields/notes.
- **Voice outcomes** come from the Voice AI `log_call_outcome` tool and transcript analysis; manual calls from the rep's disposition.
- **Learning loop:** misclassifications flagged by users feed an evaluation set; classifier prompt/version tracked per run.

---

## 9. Global Guards (apply to the whole workflow)

Shown as a pinned bar on the canvas; each guard is a mini rule *(event → action)*, editable but **default-on and non-removable for safety-critical ones**:
| Guard | Event | Action |
|---|---|---|
| **Stop/DND** | Opt-out keyword, DND hit, complaint, do-not-contact set | Exit run; suppress per scope; audit (non-removable) |
| **Consent revoked** | Consent withdrawn for a channel | Skip/disable that channel's nodes; exit if none remain (non-removable) |
| **Human takeover** | Take over / manual call started | Pause run; resume after window |
| **Stage changed by human** | Lead moved to a stage outside the workflow's allowed stages | Exit (or switch via binding) |
| **Terminal stage** | Won/Lost/Not Interested | Exit with reason |
| **Goal reached** | Booking/payment recorded | Exit with goal |
| **Max duration** | Run age > N days | Exit `timeout` |
| **Budget exhausted** | Org/workflow budget hit | Pause messaging/call nodes; notify |
| **Reply received (optional)** | Any inbound reply | Route to classifier then branch / pause |
Guards eliminate the need to draw "STOP" edges from every node while remaining visible and testable.

---

## 10. Recipes (ready-made workflows, all disabled until enabled)

| Recipe | Flow summary |
|---|---|
| **Speed to lead** | Lead created → consent check → instant WhatsApp/SMS confirmation → **Call Ladder** (AI or manual) → outcome router (interested → Hot + booking; call later → callback handler; not interested → reason handler; exhausted → Cold nurture) |
| **No-answer ladder** | Call → (no answer) wait 30 min → WhatsApp "tried calling" → call → wait 4 h → call → next day SMS → call → email → move **Cold** + start Cold nurture |
| **Callback handler** | Call-later → confirm message → wait until `callback_at − 10 min` → reminder to owner → call → if no answer → apology message + new-time request → reschedule once → Cold |
| **Not-interested handler** | Capture reason → router: *hard no* → Not Interested + stop; *timing* → park + reminder in 60 days; *price* → single offer (approval) ; *competitor/bought* → tag + close |
| **Hot lead rapid response** | Enter Hot → notify owner + call task (15 min SLA) → if SLA missed → escalate to manager → +1 h WhatsApp → +1 day offer/payment link → +2 days call task → no outcome → Call Later/manager review |
| **Cold nurture 14 days** | Email → SMS → email (FAQ) → conditional call task if engaged → final email → tag `nurture_completed` |
| **Warm nurture 10 days** | Email with proof → WhatsApp booking link → call task → offer email → reminder → owner review |
| **Meeting reminders & no-show** | Confirmation → 24 h & 1 h reminders → no-show: message in 15 min → reschedule offer → call task |
| **Payment recovery** | Link sent → 24 h reminder → 72 h reminder + call task → close after N days |
| **Re-engagement (default off)** | Parked 60/90 days → one consented email/WhatsApp; stop on any negative |
| **Won onboarding** | Welcome → check-in → feedback request |
Each recipe includes sample templates, recommended caps and a coverage score of 100 % against §7.

---

## 11. Execution engine

### 11.1 Model
- **Run** = lead × workflow version. Runs can have multiple **active tokens** (parallel branches); join nodes wait for required tokens.
- **Node executor interface:** `execute(context, config) → {status, outcome_port, outputs, next_run_at?}`; executors for each node type; channel executors call provider adapters via the **Policy Gate**.
- **Waits & events:** persisted timers (UTC) with fire-time revalidation; event subscriptions (reply, call outcome, booking, payment, stage change) resolve waiting tokens.
- **Idempotency:** `idempotency_key = run_id + node_id + attempt` for all external effects; duplicate webhooks deduped.
- **Concurrency:** per-lead lock shared with AI agent and manual calling; **max one outbound action in flight per lead**; workflow priority and global frequency caps (default 1 automated message/day, 4/week; calls governed by attempt caps) resolve collisions.
- **Loops:** loop nodes require `max_iterations`; global max steps per run (default 200) prevents runaways.
- **Failure handling:** node retries with exponential backoff (max 3), then `failed` port; dead-letter queue; alert when failure rate > 5 % per workflow/hour; stuck-run detector (> 15 min overdue).
- **Versioning:** runs pinned to the version they started on; publish affects new runs; optional "migrate at next safe node" with compatibility check.
- **Scale targets:** 100k active runs/org, scheduler lag p95 < 30 s, trigger-to-first-node latency < 2 s for stage moves, 10k due executions/min burst.

### 11.2 Policy Gate at every outbound node
Checks (in order): do-not-contact → suppression/DND → channel consent (and marketing vs transactional category) → quiet hours (lead local) → frequency/attempt caps → budget/credits → template approval (DLT/WhatsApp) → disclosure & claims rules → approval requirement (AI-authored content in *Draft & approve*) → provider health. Result is **allowed**, **deferred** (rescheduled with reason), or **blocked** (emits the node's `blocked` port with reason code). Every decision is logged.

### 11.3 Migration and unification
| Existing thing | Becomes |
|---|---|
| Platform plan §5.8 automations (Form submission → Create Pipeline Item) | Workflows with Target = Pipeline CRM (trigger: form submission/lead created; action: create item/lead) — import wizard converts them 1:1 |
| Pipeline plan §20 sequences, bindings, templates | Workflows (recipe category *Nurture*), stage bindings point to workflows; `sequence_*` tables migrated into `workflow_*` (read-only for one release) |
| `agent_playbook_steps` (AI agent) | Workflow with AI nodes / Call Ladder; agent config references a workflow id |
| Manual "call task" logic | Call (manual task) node |

---

## 12. Simulation, coverage and testing UX

1. **Scenario tester:** choose a real/sample lead and a **scenario pack** (e.g. "Doesn't pick up ×3", "Asks to call later tomorrow 5 pm", "Hard no", "Price objection", "Replies STOP", "WhatsApp window closed"); the simulator walks the graph with fake provider responses, highlighting the path and showing a **time-lapse timeline** (messages with exact local send times, tasks, stage moves) without sending anything.
2. **Manual outcome stepping:** at each channel node pick the outcome yourself to explore branches.
3. **360° Coverage Checker:** for each channel node verifies mandatory ports are connected or covered by "Otherwise"; scans graph for **dead ends**, unreachable nodes, missing **exhausted** paths, loops without caps, channel nodes without consent/template, and scenarios from §7 that are not handled. Output: **coverage %**, list of gaps with "Add handler" buttons that drag in a suggested sub-flow. Publishing with < 100 % coverage requires acknowledgement (setting can enforce 100 %).
4. **Cost & volume estimator:** expected messages/calls/minutes and ₹ cost per lead and per 1,000 leads, by branch probability (configurable assumptions).
5. **Test mode on live data:** run on up to N chosen leads with all outbound routed to the **owner only**.
6. **Replay:** re-run a past run's trace against a new draft to see what would change.
7. **Golden scenarios:** save simulator runs as regression tests executed on every publish.

---

## 13. Live operations: runs, logs and analytics

- **Run overlay on canvas:** counts per node/edge (entered, completed, waiting), outcome distribution on channel nodes, bottleneck highlighting, filter by date/segment.
- **Runs list:** lead, status (active/waiting/paused/completed/exited/failed), current node, next run time, started, exit reason; bulk pause/resume/exit (permissioned).
- **Run detail:** step-by-step trace with node outcome, policy decision, message content/call summary, costs, variables snapshot; "Why didn't it send?" explanations (e.g. *No SMS consent*, *Quiet hours – deferred to 10:00*).
- **Analytics:** funnel by node; outcome mix per channel; **attempts-to-connect** and best-time-to-call heatmap; reply/click rates (email opens indicative); intent mix; stage progression and win rate attributable to workflow; time in node; cost per connected/won lead; opt-out/complaint rates with auto-pause thresholds; human vs AI performance; A/B variant results.
- **Alerts:** failure spike, stuck runs, high opt-out/complaint rate, provider degradation, budget thresholds, template rejections.

---

## 14. Compliance, safety and security

- **Consent-first:** no automated call/SMS/WhatsApp/email without per-channel consent; marketing vs transactional categories; DND/NCPR (India) and ePrivacy/GDPR (EU/UK) rules via `market_rules`; WhatsApp opt-in tracking and template-only outside the service window; quiet hours in lead local time. *(Engineering guidance, not legal advice — confirm per market.)*
- **Disclosure & honesty:** AI calls disclose automated caller and business; AI-authored messages obey claims rules (no guaranteed income/results, no invented urgency/testimonials); "not interested" handling respects the lead's decision (no pressure; one policy-allowed follow-up for soft reasons only).
- **Approvals:** AI-drafted content and any workflow sending marketing content require review/approval per org setting; publishing marketing workflows requires `workflows.publish` (optional two-person approval).
- **Rate limits & kill switch:** per-workflow and org kill switch halts pending sends within 10 s; anomaly detection pauses workflows on spikes (volume, opt-outs, failures).
- **Security:** provider secrets in vault; webhook signature verification; sandboxed webhook nodes (timeouts, allow-list, no internal network access); prompt-injection defence (lead text is untrusted data; extraction outputs validated against schemas); org isolation; role-based access; full audit (who edited/published/paused, what was sent and why).
- **Data protection:** PII minimisation in node payloads/logs; retention per policy (runs 24 months, message bodies per template policy, recordings/transcripts per voice plan); erasure requests cancel runs and redact history.

---

## 15. Data model

```sql
-- Target registry (pluggable)
automation_targets ( key PK,                         -- 'pipeline_crm'
                     name, context_schema JSONB, trigger_catalog JSONB, action_catalog JSONB );

workflows (
  id UUID PK, organization_id, name, description,
  target_key REFERENCES automation_targets(key), target_ref JSONB,     -- {pipeline_id, stage_ids?}
  category,                                         -- nurture|callback|speed_to_lead|reminder|recovery|custom
  owner_type,                                       -- human|agent|mixed
  status,                                           -- draft|live|paused|archived
  live_version_id, draft_version_id, priority SMALLINT,
  folder, created_by, created_at, updated_at
);

workflow_versions (
  id, workflow_id, version INT, status,             -- draft|published|archived
  graph JSONB,                                      -- {nodes:[…], edges:[…], viewport, groups, notes}
  triggers JSONB, entry_conditions JSONB, guards JSONB, settings JSONB,
  coverage_report JSONB, estimate JSONB,
  created_by, published_by, published_at, diff_from_previous JSONB
);

workflow_nodes (                                    -- denormalized from graph for querying/validation
  id, version_id, node_key, type, config JSONB, position JSONB, ports JSONB
);
workflow_edges ( id, version_id, from_node_key, from_port, to_node_key, to_port, label );

workflow_components ( id, organization_id, name, graph JSONB, version, shared BOOLEAN );
workflow_recipes ( key PK, name, category, graph JSONB, description, coverage_score );

stage_workflow_bindings ( id, lane_id, workflow_id, event, action, delay_seconds, condition JSONB, enabled );

workflow_runs (
  id, workflow_id, version_id, lead_id,
  status,                                           -- active|waiting|paused|completed|exited|failed
  tokens JSONB,                                     -- active node positions
  variables JSONB,                                  -- run variables (callback_at, intents, counters)
  enrolled_by_type, enrolled_by_id, trigger_ref JSONB,
  pause_reason, paused_until, exit_reason, goal_reached BOOLEAN,
  started_at, ended_at,
  UNIQUE (workflow_id, lead_id) WHERE status IN ('active','waiting','paused')
);

node_executions (
  id, run_id, node_key, attempt, status,            -- scheduled|running|waiting|completed|failed|skipped|expired
  outcome_port, outcome_detail JSONB,               -- e.g. {reason:'no_consent_sms'}
  scheduled_for_utc, started_at, finished_at,
  channel, message_id, call_session_id, task_id, agent_action_id,
  policy_decision JSONB, cost NUMERIC, idempotency_key UNIQUE
);

run_events ( id, run_id, lead_id, type, payload JSONB, created_at );     -- replied, clicked, delivered, intent, stage_changed…
intent_classifications ( id, run_id, source, text_excerpt, intent, confidence, extracted JSONB, model_version, reviewed_by, corrected_intent );
workflow_stats_daily ( workflow_id, node_key, date, entered, completed, outcome_counts JSONB, cost, … );
simulation_runs ( id, workflow_version_id, scenario, trace JSONB, passed BOOLEAN, created_by, created_at );
workflow_audit ( id, workflow_id, user_id, action, before JSONB, after JSONB, created_at );

-- Migrations: sequence_* → workflow_* (read-only for one release); agent_playbook_steps → workflow nodes
```
**Indexes:** `workflow_runs(status, … )`, `node_executions(scheduled_for_utc) WHERE status='scheduled'`, `workflow_runs(lead_id, status)`, `node_executions(run_id, started_at)`, `run_events(lead_id, created_at)`.

---

## 16. API design

```http
# Workflows
GET/POST /automation/workflows?target=pipeline_crm&pipeline=…       POST …/from-recipe {recipe_key}
GET      /automation/workflows/{id}                                  PUT /…/draft           (graph + settings)
POST     /…/validate     → graph lint + coverage report + estimate
POST     /…/simulate     { lead_id|sample, scenario_pack|manual_outcomes }
POST     /…/publish | /pause | /resume | /archive | /duplicate | /rollback {version}
GET      /…/versions     GET /…/versions/{v}/diff
POST     /…/import | GET /…/export                                   (JSON)

# Components, recipes, templates
GET/POST /automation/components          GET /automation/recipes
GET/POST/PATCH /templates (sms|whatsapp|email) + submit-for-approval + check (claims/spam/length)

# Stage bindings
GET/PUT  /lanes/{laneId}/workflow-bindings        POST /pipelines/{id}/workflows/apply-recommended

# Runs
POST   /leads/{id}/workflows/{wfId}/enroll      POST /automation/workflows/{id}/enroll-bulk
GET    /leads/{id}/workflow-runs                 GET /automation/runs?filters…        GET /automation/runs/{id}
POST   /automation/runs/{id}/pause | /resume | /exit | /skip-node | /run-node-now

# Analytics & coverage
GET    /automation/workflows/{id}/analytics?range=       GET /automation/workflows/{id}/overlay
GET    /automation/coverage/catalog                       (scenario catalog §7)

# Inbound events (internal bus + webhooks)
message.received | call.outcome | email.event | sms.dlr | whatsapp.status | booking.* | payment.* | lead.stage_changed | consent.changed
```
**Contract notes:** publish is atomic and idempotent per draft version; graph saves are validated server-side (types, ports, cycles); `409` on concurrent draft edits; bulk operations return per-lead results.

---

## 17. Frontend implementation

| Component | Responsibility |
|---|---|
| `AutomationListPage` | Workflows table (status, target, pipeline, runs, goal rate), folders, recipe gallery, "New workflow" (Blank / Recipe / Import). |
| `WorkflowEditor` | React Flow–style canvas (xyflow), custom nodes/edges, zoom/pan/minimap, snap, multi-select, undo/redo, keyboard map. |
| `NodePalette` | Searchable, categorized, draggable catalog; "recently used", "My components". |
| `NodeInspector` | Typed forms per node, variable chips (drag/drop), template picker, outcome mapping, policy preview, cost, comments. |
| `GlobalGuardsBar` | Pinned guards with toggles and edit dialogs. |
| `OutcomePorts` | Port rendering with labels/icons/colors, mandatory-port indicators. |
| `CallLadderEditor`, `ChannelWaterfallEditor` | Drag-sortable attempts/channels with spacing sliders and expand-to-graph. |
| `ValidationPanel` + `CoverageCheckerPanel` | Lint issues, 360° coverage %, "Add handler" suggestions (drag-in sub-flows). |
| `SimulatorDrawer` | Scenario packs, manual outcomes, time-lapse timeline, cost estimate, golden scenario save. |
| `RunOverlay` | Live counts, heatmap, outcome donut per node. |
| `RunsPage` / `RunDetailDrawer` | Run list, filters, trace, "why not sent" explanations. |
| `TemplateLibrary` | SMS/WhatsApp/Email templates with approval states and previews; drag to nodes. |
| `VersionHistory` | Diff (visual graph diff), rollback. |
| `StageBindingEditor` | In Stage Manager: assign workflows to stage enter/leave. |
| `LinearView` | Alternate accessible list rendering/editing of the same graph. |

**State:** Zustand/Redux graph store with immutable snapshots for undo/redo; autosave draft every 2 s (debounced); server-authoritative validation; presence/locking via WebSocket; performance target: 300 nodes at 60 fps panning, graph save < 500 ms.

---

## 18. Permissions

`automation.view` · `automation.edit` (drafts) · `automation.publish` · `automation.enroll` (manual/bulk; > 50 leads needs manager confirm with consent preview) · `automation.runs.control` (pause/exit) · `templates.edit` / `templates.approve` · `caps.configure` · `guards.override` (admin). Marketing/AI-content workflows may require two-person approval (org setting). Reps can enroll/pause only for leads they own.

---

## 19. Delivery plan

| Phase | Scope | Estimate |
|---|---|---|
| **W1 — Engine & target** | `automation_targets` + Pipeline CRM target definition, workflow/version/run tables, executor interface, scheduler, event bus subscriptions, Policy Gate integration, idempotency, per-lead lock, core nodes (trigger, wait, condition, move stage, tag, assign, task, notify) | 4 weeks |
| **W2 — Canvas builder** | Palette, canvas, ports/edges, inspector, variables drag/drop, undo/redo, autosave, versioning, validation, linear view, recipes gallery shell | 4 weeks |
| **W3 — Channel nodes** | SMS, Email, manual Call task, WhatsApp (templates, window logic, fallbacks), outcome ports, templates library with approvals | 3.5 weeks |
| **W4 — AI call & AI nodes** | AI Call node via Voice AI plan, outcome mapping, classify/extract/draft/summarize nodes, confidence & review path, approvals queue | 3 weeks |
| **W5 — Composites & guards** | Call Ladder, Channel Waterfall, sub-flow components, Global Guards bar, stage bindings | 2.5 weeks |
| **W6 — Simulation & coverage** | Scenario packs (§7), simulator timeline, Coverage Checker with gap suggestions, estimator, test-on-live-leads, golden scenarios | 3 weeks |
| **W7 — Recipes & migration** | All recipes with templates, migration of §5.8 automations, sequences and agent playbooks, deprecation of old tables | 2 weeks |
| **W8 — Operations & analytics** | Run overlay, runs list/detail, analytics, alerts, kill switch, auto-pause thresholds | 2.5 weeks |
| **W9 — Hardening** | Load/chaos tests, compliance & red-team suites, accessibility, docs, pilot rollout | 2 weeks |
| **Total** | | **≈ 26–29 engineer-weeks; ≈ 14–16 calendar weeks with 2–3 engineers + 1 designer** |

**Recommended order:** W1 → W2 → W3 (manual/SMS/email workflows usable) → W5 → W6 → W4 → W7 → W8 → W9. Pilot with **Speed to lead**, **No-answer ladder** and **Callback handler** recipes first.

---

## 20. Acceptance criteria

1. A user can create a workflow, choose **Target: Pipeline CRM** and a pipeline, and build it entirely by **drag and drop** (nodes from the palette, port-to-port connections, variable chips into fields, template drops, reorder of ladder attempts and channel fallbacks); a keyboard-only/linear alternative exists.
2. Channel nodes (AI call, manual call task, SMS, WhatsApp, Email) expose the outcome ports in §6.2; mandatory ports must be connected or covered by "Otherwise" before publish.
3. The **Coverage Checker** reports gaps against the §7 catalog; each recipe achieves 100 % coverage; publishing below 100 % requires acknowledgement (or is blocked by org setting).
4. Scenarios *customer doesn't pick up*, *busy/unreachable/voicemail*, *wrong number*, *call later (specific and vague time)*, *not interested (hard/soft/price/competitor/already bought)*, *asks for WhatsApp/email*, *asks for human*, *asks to stop*, *no reply*, *STOP reply*, *bounce*, *WhatsApp window closed* are demonstrably handled by the shipped recipes in simulation and in live pilot tests.
5. **Call later** captures a callback time (with confirmation), creates a callback task/wait, and calls/reminds at the right moment in the lead's time zone, rescheduling once if missed.
6. **Global Guards** (stop/DND, consent revoked, human takeover, human stage change, terminal stage) work from any node without per-branch wiring and cannot be removed for the safety-critical ones.
7. Every outbound node passes the Policy Gate; blocked/deferred results appear as explicit reasons (e.g. *No SMS consent*, *Quiet hours — rescheduled for 10:00*); automated tests show **0** sends without consent, in quiet hours, to suppressed leads or above caps.
8. WhatsApp nodes never send free-form messages outside the allowed window and fall back as configured on `failed`/`window_closed`.
9. Runs are idempotent (no duplicate sends on retries/webhook replays), pinned to their published version, and pause/resume correctly on human takeover.
10. Stage bindings start/stop workflows within 2 s of a drag-and-drop move, and human moves are never reverted by automation.
11. The simulator walks any scenario pack without sending anything, shows exact local send times and estimated cost, and golden scenarios run on each publish.
12. Run overlay and analytics show per-node counts, outcome mix, bottlenecks, cost and goal rate within 5 minutes of activity; "why didn't it send?" is answerable for 100 % of skipped steps.
13. Existing automations (platform §5.8), sequences (§20) and agent playbooks are migrated without losing active enrollments; no second engine remains in use.
14. Editing is safe: autosave, draft/publish, diff, rollback, collaboration lock, audit log; kill switch halts pending sends within 10 s.
15. Performance: canvas handles 300 nodes smoothly; trigger-to-first-node < 2 s; scheduler lag p95 < 30 s at 100k active runs.

---

## 21. Testing plan

- **Unit:** graph validation (ports, cycles, loop caps), outcome-port contracts per node type, condition/expression evaluator, time-window calculator (time zones, DST, quiet hours), Policy Gate matrix, intent rule engine (multi-language STOP), callback-time parser (explicit and vague phrases), collision/priority resolution.
- **Integration:** provider adapters with mocked webhooks (delivery, replies, bounces, call outcomes, WhatsApp status/window), idempotency under duplicate/out-of-order events, version pinning, stage-binding triggers from drag-and-drop/bulk moves, takeover pause/resume, migration scripts (sequences, playbooks, §5.8 automations).
- **Scenario/simulation suite:** automated run of every §7 scenario against each recipe asserting the exact path, timing and side effects (time-travel harness).
- **Compliance & red-team:** attempts to bypass consent/quiet hours/caps via graph tricks (loops, parallel branches, sub-flows), prompt-injection in replies, forged "STOP", extremely long loops; webhook-node SSRF tests.
- **E2E (Playwright):** build "Speed to lead" via drag and drop from scratch → connect outcomes → run coverage → simulate "doesn't pick up ×3" and "call later 5 pm" → publish → enroll a test lead → observe run on canvas overlay → pause on takeover → resume.
- **Performance/load:** 100k runs, 10k executions/min, canvas with 300 nodes, analytics queries on 10M node executions.
- **Accessibility/visual:** keyboard-only editing, linear view parity, colour-independent edge semantics, contrast on dark canvas.

---

## 22. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Graph complexity overwhelms users | Errors, abandoned adoption | Composites (ladders/waterfalls), recipes, coverage suggestions, linear view, guards instead of repeated edges |
| Unhandled scenarios cause silent drop-offs | Lost leads | Mandatory ports, "Otherwise" paths, 360° checker, dead-end lint, stuck-run alerts |
| Over-contacting leads via parallel flows | Opt-outs, complaints, reputation damage | Global caps, priority/collision rules, per-lead lock, auto-pause thresholds |
| Regulatory breach (consent, DND, WhatsApp policy) | Fines, number/template bans | Policy Gate on every node, template approvals, window logic, counsel review, daily compliance report |
| AI misclassification (call later vs not interested) | Wrong action/pressure | Confidence thresholds, confirm-back messages, human review path, correction feedback loop |
| Time-zone/date parsing errors for callbacks | Missed or ill-timed calls | Confirmation message, explicit time zone, default safe slots, tests across DST/regions |
| Engine bugs causing duplicate sends | Reputation, cost | Idempotency keys, outbox pattern, replay tests, per-lead single in-flight rule |
| Migration disrupts running sequences | Customer impact | Dual-run period, read-only legacy tables, migration dry run, rollback plan |
| Cost overruns (calls, WhatsApp templates) | Margin loss | Estimators, budgets, caps, approvals for high-volume publishes |
| Performance of large canvases/analytics | Poor UX | Virtualized rendering, node-count lint (soft limit 300), pre-aggregated stats |

---

## 23. Open decisions

1. **Target roadmap:** after Pipeline CRM, which targets next (Contacts, Appointments, Orders/Payments, Task boards)?
2. **Canvas library & licensing** (xyflow vs custom) and whether a vertical "simple mode" becomes the default for new users.
3. **WhatsApp specifics:** provider (Meta Cloud API vs BSP), template ownership/approval workflow, pricing pass-through, interactive message support in v1.
4. **Call-later parsing:** accept AI-extracted times automatically vs always confirm by message; default slots for vague phrases ("evening", "next week").
5. **Re-engagement policy** for Not Interested leads (allowed? minimum waiting time, max touches, regional restrictions).
6. **Coverage enforcement:** warn only vs block publish below 100 %.
7. **Frequency caps** (1/day, 4/week) and attempt caps for calls per lead, differing by market.
8. **Intent taxonomy ownership:** fixed set vs org-customizable intents; who can edit classifier prompts and how changes are evaluated.
9. **Manual vs AI call default** in recipes (human-first for high-value leads?) and SLA/escalation rules for call tasks.
10. **Migration timing** for existing automations/sequences/playbooks and how long to keep legacy tables.
11. **Pricing/quotas:** limits on workflows, active runs, nodes per workflow, executions per month; AI node pricing.
12. **Sharing & marketplace:** future ability to share/sell workflow templates across organizations.
13. **Human-in-the-loop defaults:** which AI-authored nodes require approval by default and how approvals scale at volume.

---

*Evidence note: derived from the product owner's requirements (Automation with drag-and-drop visual builder, Target = Pipeline CRM, call/SMS/WhatsApp/email workflows and 360° scenarios such as no-answer, not interested and call-later), the platform plan v2.2 (§5.8 Automation Workflow Builder, §5.9–5.11), the pipeline plan v2.2 (§19 CRM workspace, §20 sequences), and the AI-agent and voice configuration plans. Provider policies (notably WhatsApp Business messaging windows/templates/pricing), regulatory interpretations, schemas and endpoints are proposals to validate with engineering, provider documentation and legal counsel before implementation.*
