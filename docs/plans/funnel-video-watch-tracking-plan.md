# Funnels: per-lead video watch tracking (implementation plan)

Where it lives: **Website & Funnel Builder → Funnels** (`/website-builder/funnels/[id]`).
Goal: for each lead in a funnel, show how much of each video they watched.
Extends Phase 4 (stats and contacts) of `docs/website-builder-funnels-implementation-plan.md`.

## 1. What exists today

| Piece | Where | State |
|---|---|---|
| Funnel graph, publish, campaign link, split test | `lib/websites/funnels/*`, `app/go/[slug]` | Code present (the older plan's Phase 3 boxes are still unticked; not re-tested here) |
| Video element: self-hosted `<video>`, YouTube and Vimeo iframes | `VideoWidget` in `components/builder/registry.tsx` | No watch tracking |
| Visit counter | `lib/websites/views.ts` | Per site per day, nothing about the visitor |
| Anonymous video counts (25/50/75 %, finished) | `lib/vsl/watch.ts`, `api/audit/[slug]/video/event` | VSL tool only, not per person |
| Lead capture | `components/pipeline/store.ts` → `api/t/lead` → `lib/crm/store.ts` | See the gaps below |
| Funnel Stats and Contacts screens | none | Not built |

## 2. Fix first: website leads can be lost

Found by reading the code; not yet reproduced. Per-lead tracking needs a stored lead, so these come first.

1. **No pipeline, no lead.** `FormWidget` calls `submitLead` only when `doc.pipelineId` is set, and website and funnel templates create it as `null`. The visitor still sees success. The publish dialog warns about this (`formsUnsaved`), but I found no control in the website editor that links a pipeline.
2. **Reseller routing.** `appendCapture` finds the owner with `workspaceOfPage`, which looks at lead-magnet pages and builder documents, not website slugs. A reseller's website lead would go to the agency inbox, or be refused with 404 and dropped from the browser outbox.

## 3. Design

**Opt-in per funnel, off by default.** A switch "Track how much of each video leads watch", with a short visitor notice next to tracked videos. With it off, no cookie is set and no player script loads.

**Identity.** The first watch report sets a first-party `HttpOnly` cookie `fnl_v` (random id, 180 days). When that browser sends a form, `api/t/lead` links `fnl_v` to the lead's `eventId`. Watching before and after opt-in both count. Names, emails and phones are **not** copied: the screen joins on `sourceMeta.eventId` in the CRM and inbox. A visitor who watches on one device and opts in on another shows as not identified.

**What "watched" means.** Each video is split into 100 parts. A part counts once it has actually played; skipping over it does not, and replaying it does not add more. `watched % = parts played / 100`.

**Players.**

| Source | How | Phase |
|---|---|---|
| Uploaded or direct file | `timeupdate` on `<video>` | 1 |
| YouTube | IFrame Player API (`enablejsapi=1`) | 2 |
| Vimeo | Vimeo Player SDK | 2 |
| Other embeds | Not measurable; say so in the editor | none |

**Storage.** InsForge tables, not `ambientDoc`: one JSON document cannot take a write every few seconds per viewer.

```sql
video_watches (
  workspace text, site_id text, page_id text, node_id text, visitor_id text,
  funnel_id text, video_url text, duration_s int,
  parts bit(100), first_at bigint, updated_at bigint,
  primary key (workspace, site_id, page_id, node_id, visitor_id, video_url))

video_visitor_leads (
  workspace text, visitor_id text, lead_event_id text, linked_at bigint,
  primary key (workspace, visitor_id, lead_event_id))
```

Row-level security on, no policies, admin key only (same as `linkedin_records`). Reports merge with one SQL function (`parts | excluded.parts`) so two overlapping reports cannot erase each other. `video_url` is in the key so that swapping the video starts a fresh count.

**Reporting endpoint.** `POST /api/site/[slug]/watch` with `{ pageId, nodeId, duration, ranges }`:

- `publicRoute`, rate limited, bots ignored, always answers 204.
- Accepts only if the site is published, the node is a video on that page (page or popup), and the page is a step of a published funnel with tracking on.
- The browser sends every 10 s of playback, on pause, on end and on page hide (`keepalive`).
- Never runs in editor or preview mode, or in exported HTML.

**Retention.** The platform cron deletes rows older than 180 days. Deleting a funnel or website deletes its rows.

## 4. Phases

Rough estimates for one developer.

### Phase 0: Leads reach the pipeline (1–2 days)
Built and unit-tested; not yet checked on a published site in the browser.
- [x] Pipeline picker in funnel Settings or the publish dialog, saved to `doc.pipelineId`; publishing puts it live.
- [x] Resolve the lead's workspace from the website slug or custom domain.
- [x] Send `funnelId` in `sourceMeta` and keep it in `sanitizeCapture` (it is stripped today).
- [x] Tests: agency and reseller website leads land in the right inbox.

**Done when:** a form on a published reseller funnel shows up in that reseller's pipeline.

### Phase 1: Track self-hosted video (3–4 days)
Built and tested. `migrations/014_video_watches.sql` is applied to the **local** InsForge only (2027-01-02): apply it to the deployed database before deploying.
- [x] Migration for both tables and the merge function.
- [x] `lib/websites/funnels/watch.ts` (clean ranges, turn into parts, percent) and `watch-store.ts`.
- [x] Add `nodeId` and an optional watch reporter to `RenderCtx`; use them in `VideoWidget`.
- [x] `api/site/[slug]/watch`, the funnel switch and the visitor notice.
- [x] Link visitor to lead in `api/t/lead`. A failure there must never block the lead.

**Done when:** watching half a video, then opting in, stores about 50 % against that lead.

### Phase 2: YouTube and Vimeo (2–3 days)
Built and unit-tested; both adapters checked against the real YouTube and Vimeo players. Not yet checked on a published funnel page.
- [x] Player adapters with one interface (position, duration, playing), loaded only on tracked pages.
- [x] Keep the current centre play button and autoplay behaviour.

### Phase 3: Funnel screens (3–4 days)
Built and unit-tested; layout checked with sample data. Not yet checked signed in, on a real funnel.
- [x] Tabs **Builder · Stats · Contacts** in `funnel-shell.tsx`.
- [x] Contacts: name, email, phone, opted in, and watched % per video; filter "watched under / over X %"; lead detail with a 100-part watch bar.
- [x] Stats: per video, viewers, identified leads, average watched %, drop-off curve.
- [x] `GET api/websites/funnels/[id]/watch` with `ownerRoute`.
- [x] Use the existing CSS variables; empty states that say why there is no data.

### Later
- Watched % on the CRM lead card.
- Automation trigger "watched at least X %" (needs the funnel automation phase of the older plan).
- CSV export.

**Total for phases 0–3:** about 9–13 working days.

## 5. Tests and checks

- Unit (`lib/websites/__tests__/funnel-watch.test.ts`): seeking is not counted, replays do not add, merge keeps both reports, bad ranges are rejected.
- API: drafts and tracking-off funnels store nothing; one workspace cannot read another's data; rate limit works; `route-coverage.test.ts` passes.
- UI: publish → watch → opt in → the Contacts row shows the expected percentage.
- `npx tsc --noEmit -p .`, then `npm test` for the touched folders.
- Before coding: read the route guides in `node_modules/next/dist/docs/`, and use the `insforge` skills for the migration and SDK calls.
- Local development shares the production InsForge project, so apply the migration deliberately and use clearly named test data.

## 6. Decisions for you

| Question | This plan assumes |
|---|---|
| Build it, or embed Wistia? | Build: watch data stays beside the lead, and no per-customer Wistia account |
| Tracking outside funnels (any website page)? | Funnels only for now |
| How long to keep watch data? | 180 days |
| Is the on-page notice enough, or is a consent checkbox needed? | Notice; confirm against your privacy obligations |
