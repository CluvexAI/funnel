# Implementation Plan — Automation Canvas: "+" Connectors & Positive / Negative Branch Strings

**Product:** Adoll / Cluvex Reselling Platform (Business Suite)
**Module:** Automation → Visual workflow builder (Target: Pipeline CRM)
**Feature:** **"+" add-next handles**, **attached strings (edges)** and **polarity branches** — *positive* (e.g. **Connected**) vs *negative* (e.g. **Not connected**) — for clearer, safer workflow handling
**Version:** 1.0
**Last updated:** October 25, 2026
**Builds on / amends:** `adoll-automation-workflow-builder-pipeline-crm-implementation-plan.md` (§4 builder experience, §4.5 visual spec, §6.2 outcome ports, §7 scenario catalog, §12 coverage checker, §15 data model, §17 frontend)

---

## 1. Purpose

In the current builder every node exposes its outcomes as separate ports, so a channel node such as **AI call** can look like a bundle of many lines going in different directions. This feature makes the flow readable and fast to build:

1. Every node gets one or more **"+" handles**. Clicking or dragging a "+" **attaches a string** (a connection) to a new or existing node.
2. Strings are split by **polarity**:
   - **Positive** — the good/expected result, e.g. **Connected**, Delivered, Replied, Interested.
   - **Negative** — the not-reached / unwanted result, e.g. **Not connected**, Failed, Bounced, No response, Not interested.
   - plus **neutral**, **wait/timeout**, **blocked** and **error** strings.
3. Each channel node first shows just **two main strings — ✓ Connected and ✗ Not connected** — and can **expand** them into the detailed outcomes (no answer, busy, voicemail, call later, not interested…). Beginners work with two branches; experts open the details.
4. Validation, coverage, simulation and the live overlay all understand polarity, so **an unconnected "+" on a negative branch is flagged** before the workflow can drop leads silently.

---

## 2. Evidence from the current screen

| Observation | Implication |
|---|---|
| Palette groups: **Triggers** (Lead created, Enters stage, Leaves stage, Inbound reply, Manual/bulk enroll, Inactivity) and **Channels** (AI call, Call task (manual), SMS, WhatsApp, …) | Same node catalog; this plan changes how nodes connect, not what they are. |
| Canvas shows two trigger nodes (**Lead created**, **Enters stage**) each with a green underline and a **Start** badge but **no outgoing connection** | Triggers need a visible output "+" handle so the first step can be attached in one click. |
| Toolbar: zoom, Reset, **Auto-layout**, **Validate (2)**, **Simulate**, **Runs (0)**, **Live counts**, **Linear view** | Auto-layout, validation, simulation, live counts and linear view must all learn polarity strings (§9–§11). |
| Guard chips: "Max duration 30 d → exit", "Budget exhausted → pause" | Guards stay as pinned chips; they are not strings (no change). |
| Right panel: Re-entry cooldown (30), Audience tags (`nurture_list`), Frequency caps (1/day, 4/week), Estimate, **Coverage 100 % — "0 unhandled scenario(s) · 2 error(s)"** | **Inconsistency to fix:** coverage shows 100 % while 2 structural errors exist (the unconnected triggers). Coverage must account for connectivity (§9.3). |

---

## 3. Concepts and terminology

| Term | Meaning |
|---|---|
| **Handle** | A connection point on a node. **Output handles** carry the "+" button; **input handle** sits on the node's left/top. |
| **"+" (plus) handle** | Circular button on an output handle. Click = quick-add menu; drag = pull a string to a target. Shows a dashed ghost until something is attached. |
| **String** | The edge (connection line) attached to a handle; carries polarity, label, and optional condition. |
| **Polarity** | Visual and logical class of a string: `positive`, `negative`, `neutral`, `timeout`, `blocked`, `error`. |
| **Outcome group** | The two headline groups on channel nodes: **Connected** (positive) and **Not connected** (negative). |
| **Detail outcome** | A specific port inside a group (e.g. under *Connected*: interested, not interested, call later, send info; under *Not connected*: no answer, busy, unreachable, voicemail, wrong number, invalid number, failed). |
| **Simple / Detailed mode** | Per-node display: *Simple* shows 2 group strings; *Detailed* shows every outcome string. |
| **Otherwise string** | Fallback string used when a detail outcome has no dedicated connection. |

---

## 4. Polarity model

### 4.1 Polarity classes
| Polarity | Meaning | Colour (and non-colour cue) |
|---|---|---|
| **Positive** | Reached / delivered / engaged / wanted result | Emerald `#10B981`, **solid** line, ✓ chip |
| **Negative** | Not reached / failed / unengaged / unwanted result | Rose `#F43F5E`, **long-dash** line, ✗ chip |
| **Neutral** | Informational or branching without value judgement (router outputs, A/B, "Otherwise") | Slate `#94A3B8`, solid thin line, ◇ chip |
| **Timeout / wait** | Waited and nothing happened | Amber `#F59E0B`, **dotted** line, ⏱ chip |
| **Blocked** | Policy Gate refused (consent, DND, quiet hours, cap, budget) | Rose-orange `#FB7185`, **dotted** line with ⛔ chip |
| **Error** | System/provider failure after retries | Red `#EF4444`, solid thick line, ⚠ chip |

Polarity is conveyed by **line style + icon + label**, never colour alone (accessibility).

### 4.2 Outcome → group mapping (default; per node type, stored in the port catalog)
| Node | ✓ Connected / positive group | ✗ Not connected / negative group |
|---|---|---|
| **AI call** and **Call task (manual)** | **Connected** → `connected_interested`, `connected_not_interested`*, `call_later`, `send_info`, `needs_human` | **Not connected** → `no_answer`, `busy`, `unreachable`, `voicemail`, `wrong_number`, `wrong_person`, `invalid_number`, `hung_up_early` |
| **SMS** | **Delivered** → `delivered`, `clicked`, `replied` (+ intents) | **Not delivered / no response** → `failed`, `no_response` |
| **WhatsApp** | **Delivered/engaged** → `delivered`, `read`, `button_clicked`, `replied` | **Not delivered / no response** → `failed` (not on WhatsApp, template issue), `window_closed`, `no_response` |
| **Email** | **Delivered** → `delivered`, `opened`, `clicked`, `replied` | **Not delivered / no response** → `bounced_hard`, `bounced_soft`, `no_response`, `unsubscribed`†, `complaint`† |
| **Call Ladder / Channel Waterfall** (composites) | **Reached** → any connected/engaged outcome | **Exhausted** → all attempts used without reach |
| **Wait for event** | **Event happened** | **Timeout** (timeout polarity) |
| **Condition / Switch** | Branches are **neutral** by default; the author can mark a branch positive/negative |

\* *Connected* is about **reachability**, not sentiment. "Not interested" is still a **Connected** outcome, so it sits inside the green group but its detail string can be tagged **negative-sentiment** (see §4.3). † These two always also trigger Global Guards (suppression/exit).

### 4.3 Two axes: reachability vs sentiment
- **Reachability** (headline strings): Connected ✓ / Not connected ✗.
- **Sentiment** (detail strings inside *Connected*): `interested` (positive), `call_later` (neutral/timing), `send_info` (neutral), `not_interested` (negative), `needs_human` (neutral, flagged).
- In Detailed mode the strings inside *Connected* keep the green parent colour but show a small sentiment icon (👍 / ⏰ / ℹ / 👎 / 🙋) so "Connected → Not interested" is not confused with "Not connected".

### 4.4 Defaults and user overrides
- Defaults come from the node type's **port catalog** (server-provided, versioned).
- Authors can **re-classify a detail outcome** (e.g. treat `voicemail` as Connected for their business) in the inspector; classification is stored on the node instance and shown in the legend.
- The headline labels can be renamed per node (e.g. "Answered" / "Didn't answer") without changing logic.

---

## 5. Interaction design

### 5.1 Node anatomy
```
            ┌ 📞 AI call ─────────────────┐
 in ○ ──────│ Voice: Priya · Hindi        │
            │ Max 2 min · retries: 2      │
            └──────┬────────────────┬─────┘
                   │                │
         ✓ Connected (⊕)    ✗ Not connected (⊕)     ← Simple mode: 2 "+" handles
                          [ ▾ 8 detailed outcomes ]  ← expander
```
Expanded (Detailed mode):
```
 ✓ Connected ──┬ 👍 Interested (⊕)   ┬ ✗ Not connected ──┬ No answer (⊕)
               ├ ⏰ Call later (⊕)    │                   ├ Busy (⊕)
               ├ ℹ Send info (⊕)      │                   ├ Voicemail (⊕)
               ├ 👎 Not interested (⊕)│                   ├ Wrong number (⊕)
               └ 🙋 Needs human (⊕)   │                   └ Invalid / Unreachable / Failed (⊕)
   ⛔ Blocked (⊕)    ⚠ Error (⊕)  ← shown when applicable or when "Show system ports" is on
```
- **Trigger nodes** (e.g. *Lead created*, *Enters stage*) show a single **Start** output with a "+" so the first step is one click.
- **Logic nodes** show one "+" per branch label; the number of branches is editable in the inspector (add branch = new "+").

### 5.2 Ways to attach a string
| Gesture | Result |
|---|---|
| **Click "+"** on a handle | Quick-add menu opens at the handle: search box, **Suggested next steps** for that polarity, categories (Channels, Waits, Logic, CRM, AI, Flow). Choosing an item creates the node, places it below/right, and **attaches the string**. |
| **Drag from "+" to empty canvas** | Release opens the quick-add menu at the drop point; the new node appears there with the string attached. |
| **Drag from "+" to an existing node** | Attaches the string to that node's input; invalid targets (cycles without a wait/loop cap, triggers as targets) show a "not allowed" tooltip. |
| **Drag a palette node onto a "+"** | Snaps and attaches. |
| **Hover a string → "+" at its midpoint** | **Insert step in between** (e.g. add a Wait or Template send on an existing string). |
| **Drag a string's end** | Re-routes to another node/handle; dropping on empty canvas removes it (confirm via undo toast). |
| **Select string → Delete** (or trash icon) | Detaches the string; the "+" returns to the dashed ghost state. |
| **Alt/Option + drag "+"** | Duplicates the target node chain ("copy branch"). |
| **Right-click "+"** | Menu: *Attach to existing…*, *Paste branch*, *Add recommended handler*, *Mark as…* (polarity), *Rename label*. |
| **Keyboard** | Tab to a handle → **Enter** opens quick-add; **↑/↓** choose; **Enter** confirm; **Shift+Enter** "attach to existing" picker; **Delete** detaches. |

### 5.3 Quick-add menu ("Suggested next steps by polarity")
Rule-based suggestions (optionally re-ranked by org usage and, later, by AI):
- **After ✓ Connected / 👍 Interested:** Move stage → Hot · Book meeting · Send info (WhatsApp) · Create owner task · Notify owner.
- **After ⏰ Call later:** Confirm message · Wait until callback time · Create callback task.
- **After 👎 Not interested:** Capture reason · Move stage → Not Interested · Stop workflow · Park for 60 days (re-engage).
- **After ✗ Not connected / No answer:** Wait 30 min → **Retry call** · Send "tried calling you" (WhatsApp/SMS) · Channel Waterfall · Create manual call task.
- **After ✗ Not delivered (SMS/WhatsApp):** Fall back to another channel · Flag number · Notify owner.
- **After ⏱ Timeout:** Escalate channel · Create task · Move to Cold.
- **After ⛔ Blocked:** Defer to next allowed window · Use another consented channel · Create "get consent" task.
- **After ⚠ Error:** Retry · Notify owner · Pause run.
A **"Recommended handler"** option on any unconnected negative "+" inserts the scenario-catalog handler (§7 of the platform plan) with correct wiring in one click.

### 5.4 Layout and readability
- **Polarity lanes (optional):** auto-layout places *positive* strings **to the right/upward** and *negative* strings **downward** so the eye reads "good path across, problems below". Toggle: **Layout → Group by polarity**.
- **Lane bands:** faint green/rose background bands behind positive/negative branches (toggle) for large flows.
- **Collapse branch:** a ▾ on any string collapses everything downstream into a single "⋯ 7 steps" pill (still validated/simulated), keeping big flows tidy.
- **Join nodes:** strings from positive and negative branches can converge into a **Join** (neutral) node; the join shows how many incoming strings and from which polarities.
- **Legend:** small legend (✓ Connected, ✗ Not connected, ⏱, ⛔, ⚠) in the canvas corner; click an item to **highlight** all strings of that polarity and dim others.
- **Label chips on strings:** always shown at ≥ 60 % zoom; below that, only icons (performance + clarity).

### 5.5 Linear view (accessible alternative)
The same graph renders as an indented outline:
```
1. When Lead created
2. AI call (Priya)
   ✓ If Connected
       👍 Interested → Move stage: Hot → Book meeting
       ⏰ Call later → Confirm message → Wait until callback → AI call
       👎 Not interested → Capture reason → Move stage: Not Interested
   ✗ If Not connected
       No answer → Wait 30 min → WhatsApp "tried calling" → AI call (2nd try)
       Voicemail → …   Wrong number → …   Otherwise → Create call task
```
Add/attach/detach via buttons ("Add step under ✗ Not connected"), mirroring the "+" actions.

---

## 6. Functional requirements

| ID | Requirement |
|---|---|
| PS-1 | Every node type exposes output handles defined by the **port catalog**; each handle has `polarity`, `group`, `label`, `mandatory`, `kind` (primary/detail). |
| PS-2 | Every output handle renders a **"+"**; unattached handles show a dashed ghost; mandatory unattached handles show a warning marker. |
| PS-3 | Clicking "+" opens the quick-add menu with polarity-aware suggestions; selecting creates the node **and** attaches the string in one undoable action. |
| PS-4 | Dragging from "+" to empty space or an existing node attaches a string; invalid targets are refused with an explanatory tooltip. |
| PS-5 | A midpoint "+" on any string inserts a node in-between and re-wires both strings atomically. |
| PS-6 | Channel nodes default to **Simple mode** (✓ Connected / ✗ Not connected + system ports hidden unless relevant) and can expand to **Detailed mode** per node (and a global "expand all"). |
| PS-7 | In Simple mode, a string attached to a **group** handles **all outcomes in that group** that have no dedicated string. In Detailed mode, dedicated detail strings take precedence; the group string acts as fallback. |
| PS-8 | Strings carry **polarity** styling (colour + line style + icon + label); polarity can be overridden per outcome with a visible override badge. |
| PS-9 | Routing precedence at runtime: **detail string → group string → Otherwise string → unhandled-outcome safety path** (§8.2). |
| PS-10 | **Mandatory ports:** every channel node's *Not connected* group (and *Blocked* when policy can block) must be attached or explicitly set to **"Stop here"**, otherwise validation errors. |
| PS-11 | **Triggers** must have an attached outgoing string; an unconnected trigger is an error and counts against coverage. |
| PS-12 | Validation and **Coverage** are polarity-aware (§9). Coverage cannot display 100 % while structural errors exist. |
| PS-13 | Auto-layout supports **Group by polarity**; collapse/expand branch; join nodes; legend with highlight-by-polarity. |
| PS-14 | **Live counts** show volume on every string (and ratio bar per node: "62 % ✓ / 38 % ✗"); clicking a string lists the leads that took it (with permissions). |
| PS-15 | **Simulate** highlights the path with polarity styling and lets the author pick Connected / Not connected (or a detail outcome) at each channel node. |
| PS-16 | Full **keyboard and screen-reader** support for attaching/detaching strings; **Linear view** parity; touch support for tablets. |
| PS-17 | All string operations (attach, insert, re-route, detach, re-classify) are **undo/redo-able**, autosaved and audited with the draft version. |
| PS-18 | Existing workflows migrate automatically: edges inferred to polarity by port name; no behaviour change; unattached legacy ports get ghost "+" handles. |
| PS-19 | Strings are never created between incompatible handles (e.g. trigger as target; node into itself without wait + loop cap). |
| PS-20 | Performance: 300 nodes / 600 strings pan and zoom at ≥ 50 fps; attaching a string < 100 ms perceived latency. |

---

## 7. Data model and graph schema (v2)

```jsonc
// workflow_versions.graph (graph_schema_version: 2)
{
  "graph_schema_version": 2,
  "nodes": [
    {
      "id": "n_call1", "type": "ai_call", "position": {"x": 320, "y": 160},
      "config": { "voice_profile": "priya_hi", "max_duration_s": 120 },
      "ui": { "outcome_mode": "simple", "collapsed": false },
      "port_overrides": { "voicemail": { "group": "connected" } },            // optional re-classification
      "labels": { "group_connected": "Answered", "group_not_connected": "Didn't answer" }   // optional
    }
  ],
  "edges": [
    {
      "id": "e1", "from": "n_trigger1", "from_handle": "start",
      "to": "n_call1", "to_handle": "in",
      "polarity": "neutral", "kind": "primary", "label": null
    },
    {
      "id": "e2", "from": "n_call1", "from_handle": "group:connected",
      "to": "n_router1", "to_handle": "in",
      "polarity": "positive", "kind": "group", "label": "Connected"
    },
    {
      "id": "e3", "from": "n_call1", "from_handle": "group:not_connected",
      "to": "n_wait1", "to_handle": "in",
      "polarity": "negative", "kind": "group", "label": "Not connected"
    },
    {
      "id": "e4", "from": "n_call1", "from_handle": "outcome:call_later",
      "to": "n_confirm", "to_handle": "in",
      "polarity": "neutral", "kind": "detail", "group": "connected", "sentiment": "timing", "label": "Call later"
    }
  ],
  "groups_ui": { "lanes": true, "collapsed_edges": ["e9"] }
}
```

```sql
-- Port catalog (server-owned, versioned; consumed by UI, validator, engine)
automation_node_types (
  key PK, version INT, name, category,
  ports JSONB,        -- [{id:'group:connected', kind:'group', polarity:'positive', mandatory:true, label:'Connected'},
                      --  {id:'outcome:no_answer', kind:'detail', group:'not_connected', polarity:'negative', mandatory:false}, …]
  default_mode TEXT,  -- simple|detailed
  suggestions JSONB   -- polarity → recommended next-step node keys
);

-- Normalized edge table (already exists from plan §15) gains:
ALTER TABLE workflow_edges ADD COLUMN
  polarity TEXT NOT NULL DEFAULT 'neutral',     -- positive|negative|neutral|timeout|blocked|error
  kind TEXT NOT NULL DEFAULT 'primary',         -- primary|group|detail|otherwise
  from_handle TEXT, to_handle TEXT,
  edge_group TEXT,                              -- connected|not_connected|null
  sentiment TEXT,                               -- positive|negative|timing|info|human|null
  label TEXT;

-- Analytics
workflow_stats_daily ADD COLUMN edge_counts JSONB;   -- {edge_id: n}
node_executions.outcome_port already stores the detailed outcome; add outcome_group (connected|not_connected|…) for ratios.
```
**Migration:** `graph_schema_version 1 → 2`: infer `polarity/kind/group` for each edge from `from_port` using the port catalog; create group edges only when all detail ports of a group point to the same target; keep everything else as detail edges (no behaviour change). Provide dry-run diff and automatic rollback.

---

## 8. Execution semantics

### 8.1 Routing algorithm (per node completion)
1. The node executor emits `outcome_port` (e.g. `no_answer`) and `outcome_group` (derived from catalog + overrides).
2. **Resolve edge:** (a) detail string for `outcome:no_answer`; else (b) group string for `group:not_connected`; else (c) **Otherwise** string; else (d) unhandled-outcome path.
3. Write `node_executions.outcome_port/outcome_group`, `run_events` (edge taken) and update edge counters.
4. If multiple strings attach to one handle (fan-out), execute branches in parallel tokens (allowed only on neutral/positive handles unless explicitly enabled for negative).

### 8.2 Unhandled-outcome safety path
If no string resolves (should be blocked by validation, but possible after runtime catalog changes), the engine **never drops the lead silently**: it pauses the run with reason `unhandled_outcome`, creates an owner task ("Decide next step for {lead}: {outcome}"), emits an alert and records it in coverage analytics.

### 8.3 Blocked, timeout and error strings
- **Blocked** (Policy Gate): routed to the *Blocked* string if attached; otherwise default **defer** to the next allowed window (consent-missing blocks default to "create get-consent task" if attached or pause with reason).
- **Timeout** (Wait for event / no response): routes to the timeout string; unattached → run continues to the next sequential default or ends per node setting.
- **Error**: after retries routes to the error string; unattached → pause run + alert.

### 8.4 Classification overrides
Overrides stored in `port_overrides` are applied when computing `outcome_group` and for analytics ratios; they never change the underlying detailed outcome recorded.

---

## 9. Validation, coverage and simulation

### 9.1 Structural validation (blocking unless noted)
| Rule | Severity |
|---|---|
| Trigger has no outgoing string | Error |
| Node unreachable from any trigger | Error |
| Mandatory output (✗ Not connected, ⛔ Blocked where possible, ⏱ Timeout on Wait-for-event) unattached and not set to "Stop here" | Error |
| Cycle without wait/delay or without loop cap | Error |
| String connects incompatible handles | Error |
| Dead end (node with no outgoing string and not terminal/"Stop") | Warning→Error on publish |
| Positive and negative strings from the same node both pointing to the same node with no join | Info |
| Detail string and group string both point to the same target (redundant) | Info |

### 9.2 Quick fixes
Every issue offers a one-click fix: **Add recommended handler**, **Set to "Stop here"**, **Connect to existing…**, **Insert wait + retry**. Fixes use the "+" machinery so they are undoable.

### 9.3 Coverage recalculation (fixes the "100 % with 2 errors" inconsistency)
- Coverage % = handled scenarios ÷ applicable scenarios from the catalog **for the graph as wired** (strings considered, not just node presence).
- If structural errors exist, the panel shows **"Coverage: not reliable — fix 2 errors"** (or caps at the share of connected triggers); it cannot show 100 % until errors are cleared.
- Panel layout: **Errors (n) · Warnings (n) · Coverage (x %)** with polarity breakdown: *Positive paths handled*, *Negative paths handled*, *Blocked/timeout/error handled*.
- Publish gate: errors block publishing; coverage < 100 % requires acknowledgement (org setting may block).

### 9.4 Simulation
- Scenario packs pick outcomes automatically (e.g. "Doesn't pick ×3" walks Not connected → retry → Not connected → …); manual mode lets the author click **✓ Connected / ✗ Not connected** (or a detail outcome) at each channel node.
- The traversed strings animate and are highlighted with polarity styling; the timeline lists node, chosen string, local send times, policy decisions and estimated cost.
- Results can be saved as **golden scenarios** (see platform plan §12).

---

## 10. Live overlay and analytics

- **String counts and thickness** reflect run volume; hover shows count, % of node outputs and median time to next step.
- **Node ratio bar:** green/rose split "✓ Connected 62 % · ✗ Not connected 38 %", expandable to detail outcome distribution.
- **Filter by polarity:** toggle chips (Positive / Negative / Other) to dim others; "Show only negative paths" quickly finds leakage.
- **Click string → leads list** (permissioned): which leads took this path and where they are now.
- **Metrics:** connect rate per channel node and per attempt number, attempts-to-connect, recovery rate (negative path → eventually positive), drop-off after ✗ strings, time spent on negative branches, cost per connected lead, best time-to-call heatmap (from `outcome_group` × local hour).
- **Alerts:** a negative branch with high volume and no downstream step ("leak"), sudden shift in connect ratio, unhandled-outcome events.

---

## 11. Recipes updated with pre-attached strings

| Recipe | Pre-attached strings (summary) |
|---|---|
| **Speed to lead** | Lead created → WhatsApp confirm → AI call → ✓ Connected → router (👍 Hot + book · ⏰ callback handler · 👎 reason handler) ; ✗ Not connected → wait 30 min → WhatsApp "tried calling" → call → ✗ → wait 4 h → call → ✗ → email + Cold nurture |
| **No-answer ladder** | Call → ✗ No answer/Busy/Unreachable (negative strings) → ladder of waits/retries with cross-channel nudges; each *✗ Not connected* ends in "Move to Cold + start nurture" so nothing dead-ends |
| **Callback handler** | ⏰ Call later → confirm message → wait until time → call → ✓ Connected → continue · ✗ Not connected → apology + reschedule once → Cold |
| **Not-interested handler** | 👎 Not interested → capture reason → router (hard no → stop; timing → park 60 d; price → single approved offer; competitor → tag + close) |
| **Message cascade** | SMS/WhatsApp/Email nodes with ✓ Delivered/engaged → continue/goal; ✗ Not delivered/no response → next channel in waterfall |
Each recipe ships at **100 % coverage with 0 errors**, validated in CI.

---

## 12. Frontend implementation

### 12.1 Components (React Flow / xyflow based)
| Component | Responsibility |
|---|---|
| `PlusHandle` | Custom handle: renders "+", ghost/attached states, polarity ring, tooltip, drag-to-connect, click to open menu, a11y role=button. |
| `PolarityEdge` | Custom edge: path routing (smooth-step), polarity style (colour, dash, icon chip), label chip, midpoint "+" button, hover count, collapsed-branch pill. |
| `OutcomeExpander` | Node footer control to switch Simple ↔ Detailed; renders group and detail handles with sentiment icons. |
| `QuickAddMenu` | Popover/command-palette: search, suggestions by polarity, categories, keyboard navigation, "Add recommended handler". |
| `BranchLaneOverlay` | Optional polarity lane bands behind branches. |
| `PolarityLegend` | Legend + highlight/dim by polarity. |
| `EdgeInspector` | Inspector tab for a selected string: label, polarity override, condition, priority, delete. |
| `CoveragePanel` (updated) | Errors / warnings / coverage with polarity breakdown and quick fixes. |
| `LinearView` (updated) | Indented outline with "Add step under ✗ Not connected" buttons. |

### 12.2 Store actions (undoable, batched)
`addNodeFromHandle(nodeId, handleId, nodeType, position)`, `attachEdge(from, to)`, `insertOnEdge(edgeId, nodeType)`, `rerouteEdge(edgeId, newTarget)`, `detachEdge(edgeId)`, `setOutcomeMode(nodeId, mode)`, `reclassifyOutcome(nodeId, outcomeId, group)`, `collapseBranch(edgeId)`, `applyRecommendedHandler(nodeId, handleId, handlerKey)`. Each pushes **one** undo step (e.g., create node + attach string = one step).

### 12.3 Behaviour details
- Handles are generated from the **port catalog** + node overrides; adding a new port type needs no UI code.
- Connection validation runs on hover (valid/invalid cursor) using shared rules with the server validator.
- Auto-layout (dagre/elk): left-to-right; **group-by-polarity** applies vertical ordering (positive above, negative below) and keeps strings from crossing where possible.
- Edge labels hidden below 60 % zoom; edges simplified (no label, thinner) beyond 300 nodes.
- Touch: long-press "+" to open menu; drag with two-finger pan separation.
- Dark theme tokens as per product (`#0A0A0F` canvas, `#111118` nodes, violet primary); node top bar colour = node category; "+" handle ring = polarity colour; ghost "+" = dashed ring.

---

## 13. API changes

```http
GET  /automation/node-types                         → catalog with ports (polarity, group, mandatory), suggestions
GET  /automation/suggest-next?workflow=&node=&handle=   → ranked next-step suggestions for a handle
PUT  /automation/workflows/{id}/draft               → graph v2 (validated against catalog; returns normalized edges)
POST /automation/workflows/{id}/validate            → issues with {node_id, handle_id, edge_id, severity, fix_options[]}
POST /automation/workflows/{id}/apply-fix          { issue_id, fix }       → returns updated graph patch
POST /automation/workflows/migrate-graph-v2        { workflow_ids[], dry_run }
GET  /automation/workflows/{id}/overlay?by=edge    → counts, ratios, timings per string
GET  /automation/runs?edge={edgeId}                → leads that traversed the string
```
`validate` and `overlay` payloads reference **handle ids** (`group:connected`, `outcome:no_answer`) so the UI can highlight the exact "+" that needs attention.

---

## 14. Edge cases

| Case | Behaviour |
|---|---|
| Node switched Simple → Detailed after strings attached | Group strings stay as fallbacks; detail handles appear as ghost "+" (inherit fallback; no behaviour change). |
| Detailed → Simple with divergent detail strings | Confirmation: choose *keep details hidden (still active)* or *merge into one group string* (shows target conflict). |
| Port catalog gains a new outcome (e.g. `busy`) | Falls into its group; existing group strings handle it; validator shows info "new outcome handled by group". |
| User sets `voicemail` as Connected | Re-routes via override; analytics ratios reflect override; legend shows override badge. |
| Fan-out on negative handle (two next steps) | Allowed only if flagged "parallel"; otherwise suggest a Join or sequential wait. |
| Deleting a node with attached strings | Prompt: *bridge* (connect its input to its positive output), *detach all*, or *cancel*. |
| Pasting a branch onto a "+" with incompatible types | Paste refused with explanation. |
| Two strings to the same handle from different nodes | Allowed at **input** (merge); **output** handles keep their single-target rule unless parallel. |
| Workflow with 500+ strings | Label simplification, optional minimap-only mode, collapse branches recommended. |
| Collaboration conflict (two editors attach the same "+") | Optimistic lock on draft; second editor sees "Priya just connected this — refresh". |
| Live workflow edited | Runs stay on previous version; overlay shows version selector; string counts are per version. |

---

## 15. Testing plan

- **Unit:** port catalog resolution (group/detail/override), routing precedence (detail → group → otherwise → unhandled), validation rules, attach/insert/re-route/detach reducers (undo/redo atomicity), migration v1→v2, coverage calculator with structural errors.
- **Integration:** save/load graph v2, server validation parity with client rules, overlay counts per edge, unhandled-outcome safety path, blocked/timeout/error routing, analytics ratios with overrides.
- **Scenario/simulation:** every scenario in the platform plan §7 mapped to a polarity path; verify each recipe handles all with 0 errors and 100 % reliable coverage.
- **E2E (Playwright):** drop *Lead created* → click its "+" → add AI call → see ✓/✗ strings with "+" → attach "Move stage: Hot" to ✓ and "Wait 30 min" to ✗ → expand details and attach "Call later" handler → validate (0 errors) → simulate "Doesn't pick ×3" → publish; keyboard-only variant; Linear view parity.
- **Accessibility:** focus order for handles, announcements ("Not connected branch — no next step attached"), non-colour cues, contrast on dark canvas, reduced-motion (no flowing-dash animation).
- **Visual regression:** nodes in Simple/Detailed mode, polarity styles, ghost vs attached "+", lane bands, collapsed branches, legend highlight.
- **Performance:** 300 nodes/600 strings pan/zoom ≥ 50 fps; attach < 100 ms; validation < 300 ms on 300 nodes.

---

## 16. Delivery plan

| Phase | Scope | Estimate |
|---|---|---|
| **P1 — Catalog & schema** | `automation_node_types` port catalog (polarity/group/mandatory), graph schema v2, edge columns, migration tool with dry-run, routing semantics in engine (detail → group → otherwise → unhandled path) | 1.5 weeks |
| **P2 — Canvas handles & strings** | `PlusHandle`, `PolarityEdge`, quick connect/drag, insert-on-edge, re-route, detach, undo/redo, trigger "+" handles | 2 weeks |
| **P3 — Simple/Detailed outcomes** | Group handles, `OutcomeExpander`, overrides, labels, sentiment icons, Linear view parity | 1.5 weeks |
| **P4 — Quick-add & suggestions** | `QuickAddMenu`, polarity suggestions, "Recommended handler" insertion, suggest-next API | 1.5 weeks |
| **P5 — Validation & coverage** | Polarity-aware validator, quick fixes, coverage recalculation (no 100 % with errors), publish gate | 1.5 weeks |
| **P6 — Layout, overlay & simulate** | Group-by-polarity auto-layout, lane bands, collapse/legend, live counts/ratios, string-click lead list, simulator highlighting | 2 weeks |
| **P7 — Migration & hardening** | Migrate existing workflows/recipes, a11y pass, performance tuning, docs, pilot | 1 week |
| **Total** | | **≈ 11 engineer-weeks; ≈ 6–7 calendar weeks with 2 engineers + designer part-time** |

Recommended order: **P1 → P2 → P3 → P5 → P4 → P6 → P7** (strings and validation first, suggestions and layout after).

---

## 17. Acceptance criteria

1. Every node output handle shows a **"+"**; clicking it opens a quick-add menu and the chosen node is created **with its string attached** in one undoable action; dragging from "+" to empty space or an existing node attaches a string.
2. **Trigger nodes** (Lead created, Enters stage, …) have a "+" Start output; an unconnected trigger is flagged as an error.
3. Channel nodes show **✓ Connected** and **✗ Not connected** strings by default; an expander reveals detail outcomes; strings are visually distinct by **colour, line style and icon** (verified by an accessibility check with colour removed).
4. A string attached to a group handles every outcome of that group without a dedicated detail string; dedicated detail strings override it; **Otherwise** and the **unhandled-outcome safety path** guarantee no lead is dropped silently (tested by fault injection).
5. Mandatory negative/blocked/timeout strings must be attached or set to "Stop here" before publish; the Validate panel lists each missing "+" with a one-click fix.
6. **Coverage never shows 100 % while structural errors exist**; the panel shows errors, warnings and coverage with polarity breakdown; the screenshot case (two unconnected triggers) reports errors and "coverage not reliable".
7. Midpoint "+" on a string inserts a step in between and keeps polarity and labels; re-routing and detaching work with undo/redo.
8. **Group by polarity** auto-layout, lane bands, collapse branch and legend highlighting work on a 300-node workflow at ≥ 50 fps.
9. Simulate lets the author choose Connected/Not connected (or a detail outcome) per channel node and animates the traversed strings; scenario packs follow the polarity paths.
10. Live overlay shows counts on strings and a ✓/✗ ratio per channel node; clicking a string lists leads that took it (permission-checked).
11. All recipes migrate to graph v2 with **0 errors and 100 % reliable coverage**; existing workflows migrate with unchanged behaviour (verified by replaying historical runs in a dry run).
12. Keyboard-only users can attach, insert, re-route and detach strings; Linear view offers equivalent actions; screen readers announce unattached branches.

---

## 18. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Users confuse reachability (Connected) with sentiment (Interested) | Wrong routing | Two-level model, sentiment icons inside *Connected*, tooltips, simulator explanations |
| Too many "+" handles clutter the canvas | Poor readability | Simple mode default, system ports hidden unless relevant, collapse branches, zoom-based simplification |
| Colour-only differentiation | Accessibility failure | Line styles, icons, labels, Linear view |
| Overrides (e.g. voicemail as Connected) distort analytics | Misleading metrics | Overrides visible with badges; analytics store raw outcome + group; filter by raw outcome |
| Migration alters behaviour of live workflows | Customer impact | Dry-run diff, replay tests, version pinning, rollback |
| Group fallback hides missing detail handling | Weak workflows | Coverage panel reports "handled by group fallback" distinctly; recipes use detail strings for key outcomes (call later, not interested) |
| Performance with many labelled edges | Laggy editor | Label culling, edge simplification, collapse branches, virtualization |

---

## 19. Open decisions

1. **Headline labels:** keep "Connected / Not connected" for all channels, or channel-specific defaults ("Delivered / Not delivered", "Answered / Didn't answer")? (Plan uses channel-specific defaults with renaming allowed.)
2. **Voicemail classification:** default under *Not connected* (plan) or under *Connected*?
3. **Parallel fan-out on negative strings:** disallow by default (plan) or allow with warning?
4. **Group-by-polarity layout:** default on for new workflows or opt-in?
5. **AI-ranked suggestions** in the quick-add menu in v1, or rule-based only?
6. **Publish gate:** block publish when a mandatory "+" is unattached (plan: yes for errors) and whether "Stop here" counts as handled for coverage.
7. **Polarity for "No response":** negative (plan) vs separate "Timeout" polarity depending on whether the node waits internally.
8. **Branch copy/paste across workflows** and shared sub-flows with polarity handles — v1 or later?
9. **Edge conditions** (extra rules on a string, e.g. "only if attempts ≥ 3") — in v1 or keep conditions in Condition nodes only?
10. **Mobile/tablet editing** scope for the "+" interactions.

---

*Evidence note: derived from the product owner's request (a "+" handle that attaches a string, with positive "connected" and negative "not connected" strings to handle workflows better) and the current Automation builder screenshot (trigger nodes with Start badges, palette of triggers/channels, toolbar, guard chips, coverage/validation panel). Schemas, endpoints and layout algorithms are proposals to validate with engineering before implementation.*
