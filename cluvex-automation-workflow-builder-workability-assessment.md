# Workability Assessment — Automation Workflow Builder (Target: Pipeline CRM)

**Plan:** `cluvex-automation-workflow-builder-pipeline-crm-implementation-plan.md` (v3.0, Oct 25 2026)
**Codebase:** `cluvexfunnel` — Next.js 16 (client components), TypeScript, Vitest, localStorage-backed CRM store
**Assessed:** October 25, 2026

---

## 1. Verdict

| Question | Answer |
|---|---|
| Is the plan workable as a product design? | **Yes.** Unifying sequences, agent playbooks and automations into one node-graph engine with Target = Pipeline CRM is the right call, and the outcome-port + coverage-checker design is unusually well thought through. |
| Is the full plan (W1–W9, ≈26–29 eng-weeks) workable in this repo as written? | **No.** The engine, builder, recipes and simulation are; the *delivery* layer is not: this app has **no server, no database, no provider accounts**. SMS/WhatsApp/Email/voice sends, webhook ingestion, 100k-run scheduling and collaboration locks all require infrastructure this repo does not have. |
| What is workable and now built? | The core the user asked for — **real-time drag-and-drop workflows for nurturing**: typed node catalog (§6), drag/drop canvas with port-to-port wiring, validation + 360° coverage checker (§7), Global Guards (§9), recipes (§10), a realtime run engine with timers/events/Policy Gate (§11), simulator (§12) and run traces/overlay (§13). 38 engine/graph/recipe tests, all green alongside the existing suites (149 total). |
| Biggest risks | Provider policy drift (WhatsApp windows/templates), unbounded retry loops in user-built graphs, localStorage scale limits, and the open §23 decisions that change scope (coverage enforcement, re-engagement policy, pricing/quotas). |

---

## 2. Architecture gap: plan assumptions vs. this repo

| Plan assumption | Repo reality | Status |
|---|---|---|
| Event bus (`message.replied`, `call.outcome`, `sms.dlr`, …) | `workflowEvent()` local seam — the exact shape a webhook handler would call | ✅ contract in place, 🔌 transport missing |
| Provider adapters (SMS/WhatsApp/Email/voice) | Sends recorded as node executions + lead-timeline notes through the **Policy Gate**; outcome events come back via the same seam | ✅ semantics, 🔌 transport missing |
| Scheduler at 100k active runs, p95 lag < 30 s | 2 s ticker scanning runs in memory/localStorage | ✅ for org-scale demo; ❌ for the plan's scale targets (needs a queue + DB) |
| SQL schema §15 (`workflows`, `workflow_runs`, `node_executions`, `run_events`) | Same shapes as typed entities in the CRM store (localStorage, capped collections) | ✅ equivalent; migrate at scale |
| Canvas library "React Flow (xyflow)" | **Custom canvas** (pointer-events + SVG edges) — §23.2 left the library open; custom keeps zero new dependencies and matches the hand-rolled UI conventions | ✅ deliberate deviation |
| Collaboration: presence, optimistic locking, WebSocket | Not implemented (single-user app) | ❌ needs server |
| "360° Coverage Checker" (§7 catalog) | Implemented: 22 scenarios across 4 groups, guard- and port-based, `Add handler` suggestions | ✅ |
| Compliance (consent-first, quiet hours, caps, budget, opt-out) | **Enforced by the engine's Policy Gate at every outbound node** + non-removable STOP/DND guard; 0-send-without-consent is covered by tests | ✅ logic; ⚠️ market rules need counsel |

---

## 3. What is implemented (mapped to the delivery plan)

| Phase | Delivered now |
|---|---|
| **W1 — Engine & target** | Target = Pipeline CRM (pipeline + stage resolution); workflow/version (draft → published graph, pinned per run), run/node_execution/run_event entities; executor per node type; timer-driven scheduler (ticker); Policy Gate integration (consent · suppression · quiet hours/calling window · daily/weekly frequency caps · budget · voice wallet/minute caps); idempotency keys per run/node/attempt; entry conditions (consent, cooldown, audience tags, DNC, duplicate-run guard); core nodes: triggers, waits, conditions/switch/split/merge, CRM actions (move stage, tag, task, note, DNC, assign), goal/stop. |
| **W2 — Canvas builder** | Palette → canvas drag & drop, node dragging with grid snap, port-to-port connection with typed validation and refusal reasons, pan/zoom, selection + delete, auto-layout, guards bar, typed inspector (variables chips, lane/user/tag pickers), validation panel, coverage % with gap list, draft/publish flow, linear (accessible) view. |
| **W3 — Channel nodes** | SMS · WhatsApp (24 h window/template rule surfaced in the node) · Email · manual call task — all with the §6.2 outcome ports and mandatory-port enforcement. |
| **W5 — Composites & guards** | Global Guards bar (§9, locked safety-critical rules); retry ladders built as expanded chains (composite ladder/waterfall nodes are the one catalog item deferred — recipes demonstrate the expanded form). Stage ↔ workflow bindings (`Enters stage` / `Leaves stage` triggers firing within one 2 s tick of a drag-and-drop move). |
| **W6 — Simulation & coverage** | Scenario packs (§7: doesn't pick up ×3, call later, interested, hard no, STOP, no reply), time-lapse timeline with local send times + effects + cost, manual outcome stepping, 360° coverage checker with gap messages, cost estimator (₹/lead, ₹/1000). |
| **W7 — Recipes** | **Speed to lead · No-answer ladder · Callback handler · Cold nurture 14 days** — each validates with **zero errors and 100 % coverage** and terminates on every scenario pack (asserted by tests), installed against the target pipeline's real stage names. |
| **W8 — Operations (lite)** | Runs list + detail (trace with per-node status, outcome port, "why it didn't send" details, policy decision, cost), pause/resume/exit, live per-node counts overlay, kill switch (`pauseAllRuns`), reply classification (§8 hard rules). |

**Not built (needs infrastructure or a separate phase):** WhatsApp/Email/SMS provider adapters and webhooks (W3 transport), AI nodes (classify/extract/draft — §6.6), call-ladder/waterfall composite nodes, run replay & golden scenarios, analytics dashboards/heatmaps, migration wizard for legacy §5.8 automations and sequences (§11.3), collaboration locks, load targets, Playwright E2E.

---

## 4. Plan concerns to resolve before scaling (§23 and evidence notes)

1. **WhatsApp specifics (§23.3)** — the node models the 24 h window + template-only rule from the plan; the *actual* Meta/BSP window, template categories and pricing must be confirmed against current provider docs before the transport is built. The plan's own evidence note says the same.
2. **Canvas library (§23.2)** — resolved in this build: custom canvas, no dependency. Revisit if graphs exceed ~300 nodes (virtualization) — the plan's own performance target.
3. **Coverage enforcement (§23.6)** — implemented as: publish requires zero validation errors; coverage < 100 % requires explicit acknowledgement (warn, don't block) — flip to blocking per org setting when that exists.
4. **Frequency caps (§23.7)** — shipped at the plan's defaults (1 automated message/day, 4/week per lead) as workflow settings.
5. **Loops (§11.1)** — real risk, verified by tests: retry ladders created genuine infinite cycles (callback → call → callback…). Recipes are now acyclic by construction (final attempts route to terminals) and the simulator enforces a loop bound; the **engine's200-step cap + idempotency** bounds live runs. A visual loop-warning plus per-loop attempt caps should ship with the composite ladder node.
6. **Event seam honesty** — the engine does not fabricate outcomes: call nodes *wait* for `call.outcome`, message nodes *wait* for `message.replied`/`message.failed` (or continue on delivery when configured). In this build the provider callbacks are driven by the runs UI ("Log outcome" / "Log reply") and the simulator; a real deployment points its webhook handlers at the same `workflowEvent()` function.
7. **Scale** — localStorage caps collections (runs sliced at 2 000, executions at 5 000). Fine for a pilot; the §15 SQL schema is the migration target.

---

## 5. Defects found and fixed while building (worth knowing)

- **Wait nodes re-executed instead of resolving** when their timer fired — and the resolution step collided with the idempotency key of the scheduling step, so timers could be swallowed entirely. Fixed: timer resolution is its own attempt and completes the node's `done`/`timeout` port directly.
- **Retry ladders looped unboundedly** in recipes (call → nudge → call → …) and in the simulator. Fixed: acyclic recipe construction + simulator loop bound + engine step cap.
- **Frequency cap counted the node's own in-flight execution** as a sent message, deferring every first message. Fixed: only completed sends count.
- **Manual call tasks were gated by the AI voice channel switch** (a human task should not need the voice provider). Fixed: voice checks apply to AI calls only.
- **Consent enforcement was tied to the workflow's entry condition** instead of being unconditional at the gate. Fixed: consent-first is now absolute (§14).

---

## 6. Testing

- `components/automation/__tests__/graph.test.ts` — validation lint (triggers, dead ends, mandatory ports + Otherwise, unknown ports, unwired logic/wait branches, duplicates, cycles, unreachable), coverage gaps and 100 % scoring, estimator, auto-layout, simulator timing/effects/exit-points/loop bounds.
- `components/automation/__tests__/recipes.test.ts` — every recipe: zero validation errors, 100 % coverage, terminates on every scenario pack, §7 call outcomes wired, opt-outs never re-messaged.
- `components/automation/__tests__/engine.test.ts` — realtime advancement across wall-clock time with full traces, reply-intent routing, call-outcome events, Policy Gate (consent block, quiet-hours defer, frequency-cap defer), STOP guard (exit + suppression + DNC), human stage-move guard, takeover pause, stage-binding triggers, enrollment rules (duplicate/cooldown/DNC), publish lifecycle, reply classification, live stats.

Suite total: **149 tests, all green** (including the pre-existing voice/agent/readiness suites).
