# Sales Pipeline: auto-fill from Lead Finder and AI Audit

## 1. Goal

The Sales Pipeline board fills itself:

- A lead lands in **New Leads** the moment a reseller clicks **Generate Audit Report** for a business (from Lead Finder, or from the AI Audit page).
- When the report is sent to the business owner, the lead moves to **Report Sent**.
- From there the reseller drags cards across stages (Meeting Booked, Not Interested, …) or removes them.
- The empty state explains this, as in the screenshot: "Your pipeline fills up automatically… Go to Lead Finder".

## 2. What the code does today (verified by reading)

| Piece | Today | File |
|---|---|---|
| CRM data | One revisioned document per workspace (`crm`). **The browser store is the only writer**; the server only holds the document and a waiting "inbox" | `lib/crm/store.ts`, `components/pipeline/store.ts` |
| Server → CRM path | Public forms append to the `crm-inbox` document; the console drains it through `captureLead` (dedupe, lanes, consent) and acknowledges on the next save | `appendCapture`, `drainInbox` |
| Lead Finder | "Add selected" calls `captureLead` in the browser into a chosen pipeline's first lane. "Audit" calls `POST /api/ai-audit` with an optional `leadId`. "Save for AI Audit" only saves the business | `app/(console)/lead-finder/page.tsx`, `components/lead-finder/run-audit.ts` |
| AI Audit | `startAudit(biz, leadId, …)` stores `leadId` on the audit but **never creates a lead**. Starting an audit from the AI Audit page or from saved leads does not touch the pipeline | `app/api/ai-audit/route.ts`, `lib/ai-audit/store.ts` |
| "Report sent" | `PATCH /api/ai-audit/[id]` `{action:"sent"}` runs when the reseller presses **Send on WhatsApp**; it only stamps `sentTo` / `sentAt` | `app/api/ai-audit/[id]/route.ts` |
| Sales Pipeline page | A read-only board with stats and Audit / Record sale links. No drag and drop, no search, no remove | `app/(console)/sales-pipeline/page.tsx` |
| CRM board | `PipelineBoard` already has drag and drop, bulk select, bulk move and bulk delete (`deleteLead`) | `components/pipeline/board.tsx` |
| Stage presets | standard, sales_temperature, task, blank. No "New Leads → Report Sent → Meeting Booked" preset | `components/pipeline/types.ts` |
| A new workspace | `emptyDb()` has **no pipelines**, so nothing is there to receive a lead | `components/pipeline/store.ts` |

Your screenshot's stages (New Leads, Report Sent, Meeting Booked, Not Interested) and its banner text do not exist in this codebase, so they are new work.

## 3. Design decisions

1. **Leads are created on the server side of the audit flow, not in the Lead Finder page.** Audits can start from Lead Finder, the AI Audit page and saved leads, so hooking the API route covers all three. The server cannot write the CRM document without conflicting with the browser store, so it uses the **existing inbox**: it appends an event, and the console drains it. This keeps one writer for the CRM.
2. **Two kinds of inbox event:** `audit_lead` (create the lead in New Leads) and `lead_stage` (move an existing lead to a named stage). Both are written only by trusted server code, never by the public capture route.
3. **A system "Sales Pipeline"** (one per workspace) with a new preset, created automatically the first time it is needed. Events address it by key (`system: "sales"`), not by a pipeline id the server cannot know.
4. **Idempotent and manual-move safe.** One lead per business (matched by `placeId`, then phone, then website host). Generating a second report (for example a deep audit) never creates a duplicate and never pulls a card back from a stage the reseller moved it to.
5. **Lead creation happens on "Generate Audit Report", not on "Save for AI Audit"**, as you described.

## 4. Implementation steps

### Step 1: Sales Pipeline preset and system pipeline
- `components/pipeline/types.ts`: add `PresetKey` value `"audit_outreach"` and a preset:
  - **New Leads** (open) "Fresh leads land here when you generate an audit report."
  - **Report Sent** (open) "You've sent the audit report. Follow up to start a conversation."
  - **Meeting Booked** (scheduled) "A meeting is scheduled with this lead. Prepare and show up!"
  - **Not Interested** (parked, requires a reason) "Lead declined. Archive or revisit later."
  - **Won** (won, requires an amount) and **Lost** (lost, requires a reason), so Record Sale keeps working. *The screenshot shows only the first four; the others are my assumption.*
  - Add a per-stage `hint` string so the board can show the helper line under each stage name.
- Add `system?: "sales"` to `Pipeline`. `ensureSalesPipeline()` in `components/pipeline/store.ts` finds the pipeline with `system === "sales"` or creates it with the preset. It also adopts an existing pipeline if one is already used for sales (decide in Step 0, see section 6).
- Block deleting or renaming the system pipeline's first two stages in `deleteLane` / `updateLane` (the automation depends on them). Reseller can still add stages.

### Step 2: extend the lead record
- `CrmLead` gets optional fields: `origin?: "lead_finder" | "ai_audit" | "form" | "manual"`, `placeId?`, `website?`, `city?`, `category?`, `auditId?`, `auditSlug?`, `auditScore?`.
- `hydrate()` / sanitising in `components/pipeline/store.ts` must keep these fields (it re-sanitises everything on load).
- Lead card and `lead-drawer.tsx`: show the audit score and a **View report** link (`/ai-audit/<auditId>`), and a **Maps** link when `sourceMeta.url` exists.

### Step 3: server events (inbox)
- `lib/crm/store.ts`:
  - Add `appendInternal(ws, event)` that writes `{ id, receivedAt, kind: "audit_lead" | "lead_stage", ... }` to the inbox. It is not reachable from `/api/crm/capture`.
  - Server-side dedupe: skip when an unacknowledged event for the same `auditId` or `placeId` already exists.
  - Keep `MAX_INBOX` protection. Make `sanitizeCapture` and `appendCapture` unchanged so public forms behave as before.
- `app/api/ai-audit/route.ts` (`POST_`): after `startAudit` succeeds, call `appendInternal(currentWorkspace(), { kind: "audit_lead", system: "sales", business: { name, phone, email, website, city, category, placeId, mapsUrl, rating, reviews }, auditId, score })`. Only when `leadId` was not supplied, or when it points to a lead that no longer exists (the browser decides, see Step 4).
- `app/api/ai-audit/[id]/route.ts` (`PATCH_`, action `sent`): after `markSent`, append `{ kind: "lead_stage", auditId, toStage: "Report Sent", onlyFrom: ["New Leads"] }`.
- `placeId` has to travel from Lead Finder to the audit request: `auditBusiness()` in `components/lead-finder/run-audit.ts` and `sanitizeBusiness()` in `lib/ai-audit/store.ts` currently drop it. Add it (and `mapsUrl`, `email`).

### Step 4: console drains the new events
- `components/pipeline/store.ts` `drainInbox`: branch on `kind`.
  - `audit_lead`: `ensureSalesPipeline()`, then find an existing lead by `auditId`, `placeId`, phone or website host. If found, attach `auditId` / `auditScore` and leave its stage alone. If not found, create it in **New Leads** with `origin`, the business facts, and `stageHistory` note "Audit report generated". Do not mark consent as granted (leave the existing `consent_needed` flag).
  - `lead_stage`: find the lead by `auditId`, move it with `moveLead` only if its current stage is in `onlyFrom`, record `movedByType: "automation"`. If the lead isn't there yet, retry once after the `audit_lead` event is filed (events are processed in `receivedAt` order).
- Keep `seenCaptures` / `pendingAcks` handling so each event is acknowledged once.
- Because filing needs the console open, show the new lead instantly when the report is generated from the browser: `auditBusiness()` dispatches an event after a successful POST that makes the CRM store poll the inbox once (reuse the existing sync poll; no new endpoint).

### Step 5: Lead Finder and AI Audit UI
- Lead Finder: rename the row button **Audit** to **Generate Audit Report**. After success, mark the row "in Sales Pipeline" (reuse the `added` badge), then go to the report as today.
- **Add selected** stays, but targets the Sales Pipeline's New Leads by default (the pipeline dropdown remains for people with several pipelines). Its leads also get `origin: "lead_finder"` and `placeId`.
- AI Audit page and saved leads: no UI change; the server hook covers them.
- Toast on success: "Added to Sales Pipeline → New Leads."

### Step 6: Sales Pipeline page (match the screenshot)
Rebuild `app/(console)/sales-pipeline/page.tsx` on top of the existing `PipelineBoard` (it already has drag and drop, bulk select and bulk delete) instead of the current read-only columns:
- Header: "Pipeline", "N total leads · drag cards to move stages", **+ Find Leads** (to `/lead-finder`).
- Search box: name, email or phone.
- Info banner "Your pipeline fills up automatically…" with **Go to Lead Finder**; show it while the pipeline has no leads, then collapse it into a small "How this fills" link.
- Lane header: select-all checkbox, icon, name, count, stage hint line, "Drop here" empty state.
- Remove: bulk delete through the existing `deleteLead` flow with the same confirmation dialog, plus a per-card remove.
- Keep the stats strip (Leads, Open, Won, Win rate, Won value) above the board if you still want it.
- Moving into Meeting Booked asks for a date/time; Not Interested asks for a reason (the existing `moveLead` prompts).
- Nav: `lib/nav/registry.ts` unlocks Sales Pipeline after "at least 1 lead". Consider unlocking it after the first audit, since that is how it fills.

### Step 7: existing data
- A one-time, console-side backfill (guarded by a flag stored in the CRM doc): for each existing audit with no linked lead, create a lead in New Leads, or in Report Sent if `sentAt` is set. Needs a `GET /api/ai-audit` list, which already exists. Show a toast with the count. Skip when the reseller has no audits.

## 5. Tests (Vitest)

- `lib/crm/__tests__/crm-store.test.ts`: `appendInternal` is not reachable through `appendCapture`; duplicate events for one audit are collapsed; the inbox cap is respected.
- New `components/pipeline/__tests__/audit-leads.test.ts`: `audit_lead` creates one lead in New Leads; a second event for the same business (a deep audit) doesn't duplicate it; a lead already in Meeting Booked stays there; `lead_stage` moves New Leads → Report Sent only; a missing lead is retried and then dropped without error.
- `ensureSalesPipeline` creates the preset once and reuses it.
- `app/api/ai-audit` route: a successful audit appends exactly one event; a failed or refunded audit appends none (the event is appended only after `metered` succeeds).
- `lib/__tests__/route-coverage.test.ts` still passes (no new unwrapped routes).
- Run `npx tsc --noEmit -p .` and `npx vitest run lib/crm components/pipeline lib/ai-audit`. Then open `/lead-finder` and `/sales-pipeline` in the dev server and run one audit end to end.

## 6. Open questions (my default if unanswered)

1. **Existing pipelines:** should the system "Sales Pipeline" be a new pipeline, or reuse the reseller's first existing one? *Default: always a separate system pipeline, so a reseller's own CRM pipelines are untouched.*
2. **"Report Sent" trigger:** today "sent" is recorded when the reseller presses Send on WhatsApp, not when WhatsApp confirms delivery. *Default: move on that press, since that is all the app can know.* Say if you also want "Copy Link" to count.
3. **Remaining stages** to the right of Not Interested in your screenshot. *Default: Won and Lost.*
4. **Leads without a phone or email:** Lead Finder businesses may have neither. *Default: still create the lead (name, website, Maps link), since the report link is how you reach them.*
5. **Opt-out of auto-fill:** a setting to turn the auto-fill off? *Default: no.*

## 7. Suggested order and effort

1. Steps 1–2 (preset, system pipeline, lead fields): 0.5 day
2. Steps 3–4 (server events, console drain, dedupe): 1–1.5 days
3. Step 5 (Lead Finder wording, placeId pass-through): 0.5 day
4. Step 6 (board page per screenshot): 1 day
5. Step 7 (backfill) and tests: 0.5–1 day

Total: about 3.5–4.5 days.
