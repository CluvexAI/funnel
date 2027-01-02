# Website Builder: Funnels (implementation plan)

Bring the Connector AI funnel builder (`Websites → Funnels`) into Cluvex `/website-builder`.

Source studied: `login.connectorai.in/websites?tab=funnels`, funnel `cluvex`, read-only, 1 January 2027.

## 1. What the source does

### 1.1 Screens

- **Tabs:** My Websites · Funnels · Web Apps.
- **New funnel:** funnel name, then "New website" (creates one) or "Existing website". A new website also asks for a storage region.
- **Funnel header:** back to Funnels, **Builder · Stats · Contacts**, funnel name (rename), Preview, Share, Settings, Saved indicator.
- **Builder canvas:** dotted pan/zoom canvas with minimap, zoom in/out, fit view, lock, auto layout, personal preferences, **+ Add page** and **+ Add node**.

### 1.2 Nodes

**Campaign node** (start of the funnel): name, tracking link (`iclickgo.com/c/cluvex-ec4af5`, generated on save), number of start pages.

**Page node:** step type badge, title, path (`/landing.html`), thumbnail, hover buttons **Edit page · Preview page · QR code**, three counters (`0 · 0 · $0`, matching the views, opt-ins and earnings shown in Stats), and the form on the page ("No form on this page"). The icons above a selected node look like split test, link, duplicate and delete (inferred from the icons; not clicked).

**Edges:** arrow from one step's "next" handle to the following step.

### 1.3 Add page

Types: Landing page, Opt-in page, Sales page, Upsell, Downsell, Webinar, Thank you, Page (blank).

Each opens **Create a new page** (blank page at `/<type>.html`) or **Connect an existing page** of the same website.

### 1.4 Add node (automations)

A node palette with tabs Blocks · Enabled Tools · MCP, grouped: AI (9), Call (8), Messaging (11), Social (3), Scheduling (8), CRM (21), Logic & Flow (6), Utility (10), Integration (39, including Google, Slack, Discord, Telegram, Supabase and Brevo).

### 1.5 Settings, Share, Stats, Contacts

- **Settings:** rename; move to another website.
- **Share:** invite a member as Reviewer (view only); copy a members-only link.
- **Stats:** filters for visitors, campaign traffic, LTV and date range. Per step: page views (all, unique, scroll %), opt-ins (count, rate), sales (count, rate), earnings (value, AOV, total, per view), with a totals row.
- **Contacts:** All · Opt-ins · Buyers, with filter and columns: name, email, phone, total paid, created, updated.

### 1.6 Page editor (opened from "Edit page")

- Tabs Design · Page · Files · Domain.
- Left panel: Pages, Elements (Quick Add, Sections, Popups, Wireframes, Containers, Text, Buttons, Media, Decorative, Contact & Forms, Embed & Social, Forms, Store), Layers, Global styles, AI design agent.
- Sections: 16 categories (Hero, About, Features, Services, Pricing, Testimonials, Team, Call to Action, Stats, Logos, FAQ, Gallery, Steps, Contact, Newsletter, Footer), 35 each.
- Right panel: Style and Interactions. Top bar: device sizes, zoom, code, preview, undo/redo, history, Save, Share.

### 1.7 Data model (from its API)

```json
{
  "funnel_id": "uuid", "name": "cluvex", "step_count": 1,
  "graph": {
    "nodes": [
      { "id": "campaign-…", "type": "campaign", "position": {"x": 0, "y": 0}, "data": {"kind": "campaign"} },
      { "id": "page-…", "type": "pageStep", "position": {"x": 0, "y": 214},
        "data": {"kind": "page", "stepType": "landing", "label": "Landing page", "pagePath": "/landing.html", "pageTitle": "Landing Page"} }
    ],
    "edges": [ { "source": "campaign-…", "target": "page-…", "sourceHandle": "next", "type": "funnelEdge" } ],
    "viewport": {"x": 456, "y": 56, "zoom": 1},
    "automations": {}, "pageForms": {}, "pageBookables": {}
  }
}
```

Campaign settings hold: short link slug, domain, page **weights** and **enabled** flags (split testing), a redirect for already-converted visitors, a pixel snippet, and custom head/body code.

## 2. What Cluvex already has

| Need | Existing piece | Gap |
|---|---|---|
| Websites with many pages | `lib/websites/store.ts`, `FunnelDoc.pages` | No funnel graph |
| Page editor | `components/builder/editor-shell.tsx`, opened by `components/websites/website-editor.tsx` | Open a given page, return to the funnel |
| Sections and popups | `components/builder/prebuilt.ts`, `popups.ts` | Fewer section designs |
| Publish and domains | `/site/[slug]`, `api/websites/[id]/domain` | None |
| Lead capture | `api/t/lead` → `lib/crm/store.ts` | Record funnel, step and variant |
| Ad pixels and attribution | `lib/tracking/*` | None |
| Automation canvas and engine | `components/automation/*` (triggers, call/SMS/WhatsApp/email, waits, logic, CRM) | No funnel trigger; runs are driven by a browser ticker |
| Payments | `lib/payments`, offers pay page (`components/offers/pay-page.tsx`) | No checkout block for website pages, no one-click upsell |
| QR codes | `qrcode` package | None |
| Page view statistics | Not found in the website code | Must be built |

Naming note: the builder type is already called `FunnelDoc`, and `/f/[slug]` is the lead-magnet page. Call the new objects **funnel graph** in code (`SiteFunnel`), and "Funnels" in the UI.

## 3. Design decisions

1. **A funnel belongs to one website** and references pages by `PageDoc.id`, not by path, so renaming a page does not break it.
2. **Own store:** `ambientDoc("website-funnels", …)` per workspace, with `rev` for revision-checked saves (same pattern as websites).
3. **Canvas:** check what `components/automation/workflow-editor.tsx` can share (pan, zoom, edges). If it is too tied to automation, add `@xyflow/react`. Decide with a half-day spike in phase 1.
4. **Automations are reused, not rebuilt.** An "automation" node in a funnel links to a Cluvex workflow. Do not copy the source's 115 nodes.
5. **Public link:** `/go/[slug]` for campaign links (`/c/` is taken by course academies). Slugs go through `lib/slugs/registry.ts`.
6. **Money is computed on the server** from stored orders. The browser never sends a price.

### 3.1 Types

```ts
export type StepType = "landing" | "optin" | "sales" | "upsell" | "downsell" | "webinar" | "thankyou" | "page";

export type FunnelNode =
  | { id: string; kind: "campaign"; x: number; y: number; name: string; slug: string; redirectConverted?: string }
  | { id: string; kind: "page"; x: number; y: number; stepType: StepType; pageId: string }
  | { id: string; kind: "automation"; x: number; y: number; workflowId: string };

export interface FunnelEdge { id: string; from: string; to: string; port: "next" | "yes" | "no"; weight?: number; enabled?: boolean }

export interface SiteFunnel {
  id: string; siteId: string; name: string; rev: number;
  nodes: FunnelNode[]; edges: FunnelEdge[];
  customCode?: { head?: string; bodyEnd?: string };
  createdAt: number; updatedAt: number;
}
```

## 4. Files

```
src/lib/websites/funnels/{types,graph,store,stats,routing}.ts
src/lib/websites/funnels/__tests__/
src/app/api/websites/funnels/route.ts                  GET list, POST create
src/app/api/websites/funnels/[id]/route.ts             GET, PUT (rev), PATCH, DELETE
src/app/api/websites/funnels/[id]/steps/route.ts       POST add page step (create or connect)
src/app/api/websites/funnels/[id]/stats/route.ts       GET
src/app/api/websites/funnels/[id]/contacts/route.ts    GET
src/app/api/site/[slug]/event/route.ts                 POST view/scroll (public, rate limited)
src/app/go/[slug]/route.ts                             campaign link → chosen start page
src/components/websites/funnels/
  funnels-list, new-funnel-dialog, funnel-shell, funnel-canvas, campaign-node,
  page-node, add-page-menu, add-page-dialog, stats-table, contacts-table, settings-dialog
src/app/(console)/website-builder/funnels/[id]/page.tsx
```

Owner routes use `ownerRoute`, public ones `publicRoute` (`route-coverage.test.ts` enforces this). Check `src/proxy.ts` so `/go/` is reachable without signing in, including on custom domains. Read the Next.js 16 route guides in `node_modules/next/dist/docs/` first.

## 5. Phases

Estimates are rough, for one developer, and assume no surprises in payments.

### Phase 1: Funnel list and canvas (4–5 days)
- [x] Canvas decision: a small in-house canvas (`funnel-canvas.tsx`), so no new dependency.
- [x] Types, graph validation (no cycles between pages, one page node per page, edges only between existing nodes), store and tests.
- [x] "My Websites · Funnels" tabs on `/website-builder`.
- [x] New funnel dialog: new or existing website, respecting the website quota.
- [x] Canvas: campaign node, page nodes, connect, drag, delete, auto layout, minimap, autosave with "Saved" state.

**Done when:** a funnel survives reload, and a stale tab cannot overwrite newer work.

### Phase 2: Page steps (3–4 days)
- [x] Add page menu (8 types) and "Create new / Connect existing" dialog.
- [x] One starter layout per step type, built from existing prebuilt sections, with "Add your …" placeholders only.
- [x] Edit page opens the website editor on that page; Exit returns to the funnel.
- [x] Preview, QR code, duplicate, delete (ask whether to keep the page).
- [x] Rename, move and delete rules; a deleted page shows as "Missing page" on its node.

### Phase 3: Publish, campaign link and split test (3–4 days)
- [ ] `/go/[slug]`: pick a start page by weight, keep the visitor on the same variant (cookie), pass UTM and click ids through.
- [ ] Buttons and forms can target "Next step in funnel", resolved on the server at render time.
- [ ] Split test: weights and on/off per page.
- [ ] Converted-visitor redirect and custom head/body code.

**Done when:** on a published site, the link opens the landing page and a form submit reaches the next step.

### Phase 4: Stats and contacts (4–5 days)
- [ ] Event endpoint for views and scroll depth; daily aggregates per step and variant, unique by visitor id, bots ignored.
- [ ] Opt-ins from `api/t/lead`, with funnel, step and variant added.
- [ ] Stats table with date range and campaign-traffic filters; counters on page nodes.
- [ ] Contacts tab (All · Opt-ins · Buyers) from CRM captures and orders.

Before this phase, decide where events are stored. A JSON document per workspace will not cope with real traffic, so use an InsForge table with row-level security and daily roll-ups.

### Phase 5: Automations (3–4 days)
- [ ] Triggers "Funnel opt-in" and "Funnel purchase" in the automation catalog.
- [ ] Automation node on the canvas that links or creates a workflow.
- [ ] Run workflows on the server (cron). Today they advance only while the automation screen is open.

### Phase 6: Sales, upsell, downsell (6–8 days)
- [ ] Checkout block for sales pages using the configured gateway.
- [ ] Yes/No ports on upsell and downsell steps.
- [ ] Order records, confirmed by verified webhooks, feeding Sales and Earnings.
- [ ] One-click upsell only where the gateway supports saved payment consent; otherwise a second checkout.

### Later
Webinar step wired to `/webinars`, reviewer sharing, LTV, more section designs, AI "build me a funnel".

**Total for phases 1–6:** about 23–30 working days.

## 6. Tests and checks

- Unit: graph validation, routing and weights, revision conflicts, stats aggregation.
- API: another workspace cannot read or change a funnel; public routes never return drafts; event and lead routes are rate limited.
- UI: create funnel → add landing and thank-you pages → publish → submit the form → see 1 view, 1 opt-in, 1 contact.
- Before finishing each phase: `npx tsc --noEmit -p .`, the relevant Vitest folders, and a check in the browser.

Note: local development shares the production InsForge project, so test funnels and events will appear there. Use clearly named test data.

## 7. Open questions

1. Should phase 6 (payments) be in the first release? Phases 1–4 are already a usable lead funnel.
2. Which payment gateways must upsells support?
3. Should resellers' clients see funnels (reviewer access)?
4. Is the existing `automation` canvas the one to keep long term?

## 8. Not verified in the source

- Node configuration panels inside "Add node".
- Behaviour of the four icons above a page node, and the split-test screen.
- The Web Apps tab, the "Add node" tabs Enabled Tools and MCP, and the editor's Page, Files and Domain tabs.
- Anything needing live traffic or a payment.
