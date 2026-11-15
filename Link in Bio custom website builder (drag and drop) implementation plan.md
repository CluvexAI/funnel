# Link in Bio: build a custom website with the drag-and-drop builder

## 1. Goal

Inside **Link in Bio**, a reseller gets an **Edit website** option that opens the full drag-and-drop page builder (the Quick Add / Layers / Pages panel in your screenshot) and lets them build a real, multi-page website. It publishes at the page's address and, with the custom-domain feature, on their own domain.

I read "bold a custom website" as **"build a custom website"**. If you meant something else, tell me and I'll adjust.

## 2. What already exists (verified by reading the code)

- **The builder in your screenshot is already in the app**, as `app/(console)/lead-magnets/[id]/builder/page.tsx` (about 2,850 lines) plus `components/builder/*` (about 9,700 lines): Quick Add categories (Sections, Rows, Elements, Prebuilt Sections, Widget Marketplace, Store, Buttons, Forms/Surveys/Quizzes, Social Media Icons), Layers and Pages tabs, section/row/column/element tree, per-device styles (desktop, tablet, mobile), popups, undo/redo, pointer drag and drop with keyboard alternatives, and Design / Focus / Preview modes.
- **The document model is clean and reusable:** `FunnelDoc` = pages, each with a tree (section → row → column → element), global styles, tracking, popups (`components/builder/model.ts`). Pure functions, versioned (`migrateDoc`).
- **But it is welded to lead magnets:** it takes a `magnetId` and reads funnel state (`useFunnel`), the funnel slug (`getMagnetSlug`/`setMagnetSlug`), "Back" goes to `/lead-magnets/<id>/editor`, Publish saves under `/f/<slug>`, and the preview URL is `/f/<slug>?preview=true`.
- **Storage:** documents live in the per-workspace `builder-docs` remote key (client-side sync, 8 MB cap shared by all of a reseller's funnels) (`components/builder/storage.ts`, `lib/sync/store.ts`).
- **Public rendering is client-side only:** `/f/[slug]` is a client component that fetches the doc from `/api/public/page/<key>` after load (`app/f/[slug]/page.tsx`, `components/funnel/public-cache.ts`). Visitors and search engines get an empty shell first. That is not good enough for a website.
- **Forms:** widgets post leads with `submitLead` to `/api/crm/capture`, into the pipeline set in the document (`pipelineId`). The server picks the owning workspace from the page key (`workspaceOfPage(pageKeyFor(sourcePageId, url))` in `lib/crm/store.ts`).
- **Link in Bio today:** a links-and-template page at `/bio/<slug>` (just rebuilt in `components/link-in-bio/*`, `lib/link-in-bio/*`), with the first version of custom domains and a proxy branch that rewrites `/` on a verified host to `/bio/<slug>`.
- **Tracking scripts** (header/footer snippets) are injected into the page in the browser on published pages.

## 3. Findings that shape the plan

1. **Extraction, not rebuilding.** The editor must become a reusable `BuilderWorkspace` that talks to a small "host" adapter instead of lead magnets. That is the biggest and riskiest part (a 2.8k-line file).
2. **Websites need server-side rendering** for search, speed and AI-search readiness (you work on AEO/SEO). A server component can render the existing `DocRenderer` (a client component is still rendered to HTML on the server) from a document the server loads itself.
3. **Published content must be server-owned and validated.** Today the browser writes documents and the server hands them out. For a site on a customer's domain, the server should store a validated snapshot on Publish.
4. **Leads from a custom domain would go to the wrong workspace.** On `theirdomain.com/contact` the page key resolves to nothing, so `appendCapture` falls back to the agency workspace. The site's forms must carry a key the server can map to the reseller.
5. **Scripts are a security risk on the platform origin.** The Code widget and tracking snippets run arbitrary JavaScript. A site served at `/bio/<slug>` on the main host would run reseller scripts in the platform's origin. Resellers' funnel pages already have this exposure; I would not extend it to websites in the first release.
6. **The custom-domain proxy rules must change.** The current branch only serves `/` and 404s other paths, and (per my domain plan) restricts `/api`. A multi-page site needs `/<page-slug>` and the few APIs its forms and widgets use.

## 4. Design

### 4.1 Two modes per Link in Bio page
- `BioPage.mode: "links" | "website"` (default `links`, so nothing existing changes).
- **Links** keeps the designer built earlier (templates, blocks). **Website** serves the built site at the same address and custom domain. The links page stays stored; switching back is one click.
- In the editor header: a **Links page | Website** switch and **Edit website** (opens the builder).

### 4.2 Data
- `BioPage.site?: { draft: FunnelDoc; draftRev: number; published: FunnelDoc | null; publishedAt: number | null }`, stored in the Link in Bio document (server-side, per workspace).
- Limits: 20 pages, 1.5 MB per document, images only as uploads or https links (no embedded data images).
- `PageDoc` gets an optional `seo { title, description, image, noindex }` (read through `migrateDoc`, so old documents stay valid).

### 4.3 Editing and publishing
- Draft autosave: `PUT /api/link-in-bio/[id]/site` with `{ doc, baseRev }` (optimistic revision, same pattern as the CRM store). Debounced about 700 ms like the builder's autosave.
- Publish: `POST /api/link-in-bio/[id]/site/publish` validates the **server's** draft (not a body from the browser), sanitises it, and stores it as `published`. The public page reads only `published`.
- Preview: `/link-in-bio/[id]/website/preview` (signed-in only) renders the draft with the same server renderer.

### 4.4 Public serving (server-rendered)
- `/bio/[slug]` and `/bio/[slug]/[...path]` (server components): load the page; in website mode render the matching built page through a thin client wrapper around `DocRenderer`, with metadata from `seo`, canonical link and Open Graph tags.
- Unknown path → 404. Unpublished or unpublished-domain → 404 as today.
- Custom host: the proxy rewrites `/` and `/<page-slug>` to `/bio/<slug>[/<page-slug>]` (the earlier one-page rewrite becomes this).

## 5. Implementation steps

### Step 1: make the builder reusable (the big one)
- Move the body of `BuilderContent` into `components/builder/builder-workspace.tsx`. Replace every lead-magnet dependency with a `BuilderHost` prop:
  `{ docId, load(): FunnelDoc | null, save(doc), publish(doc), previewHref, backHref, backLabel, publishLabel, publicUrl(page), pipelineChoices, capabilities }`.
- `capabilities` switches off what a website must not have: guided funnel starters (the redirect to `/lead-magnets/<id>/editor`), thank-you/opt-in page types, the Store module, Widget Marketplace, the Code widget and the tracking-scripts dialog (see Step 6).
- The lead-magnet route becomes a thin wrapper that supplies today's adapter (same behaviour as now, checked with the existing builder tests and by hand).
- Keep Quick Add, Layers, Pages, popups, undo/redo and drag and drop exactly as they are.

### Step 2: Link in Bio adapter and route
- `app/(console)/link-in-bio/[id]/website/page.tsx` renders `BuilderWorkspace` with the Link in Bio adapter (loads and saves through the new site API; Back returns to the Link in Bio editor; the Publish button says "Publish website").
- Starting points when the site is empty: **Blank**, **From my links page** (Step 3), a starter design (`STARTER_DESIGNS`), or a prebuilt section set (`PREBUILT_SECTIONS`).

### Step 3: "from my links page" converter
- Pure function `blocksToSite(page)`: heading → Headline, text → Paragraph, link → Button, banner → Image (linked), video → Video; profile logo, name and bio become a hero section; the template's colors become `global` styles. Tested.

### Step 4: server store and routes
- `lib/link-in-bio/shared.ts`: add `mode` and `site` types. `store.ts`: `getSite`, `saveDraft(pid, doc, baseRev)`, `publishSite(pid)`, `unpublishSite(pid)`; keep `updatePage` clicks and counts server-owned as today.
- `app/api/link-in-bio/[id]/site/route.ts` (GET draft, PUT draft) and `.../site/publish/route.ts` (POST publish, DELETE unpublish), both `ownerRoute`-wrapped (so `route-coverage` keeps passing).
- `lib/link-in-bio/site-validate.ts`: run `migrateDoc`, enforce limits, keep only allowed element types, check every URL-like prop (links, images, embeds) against safe schemes and hosts, clamp text lengths, drop unknown props. Derive "which props are URLs" from the widget registry's prop schemas.

### Step 5: public rendering and SEO
- Server components as in 4.4; client wrapper `SiteView` renders `DocRenderer` in published mode with the page's popups.
- Per-page SEO fields editable in the Pages tab (title, description, social image, hide from search). Generate `robots` and `sitemap.xml` for a custom host.
- Optional later: JSON-LD for local business from a small "Business info" panel.
- Check hydration for widgets that read the clock or browser state (timers, recent-signups); project convention is to gate them behind a mounted flag.

### Step 6: security decisions for a site on customer-facing hosts
- First release: **no Code widget and no header/footer tracking scripts.** Offer ready-made, ID-only integrations instead (Google Analytics 4, Meta Pixel, Google Tag IDs) that the platform renders itself.
- Embeds (video, maps) restricted to an allow-list of hosts with `sandbox` and `referrerpolicy`.
- Forms: send `sourcePageId = "bio-site:<pageId>"`; teach `workspaceOfPage` / `appendCapture` to resolve that key to the page's workspace through the Link in Bio store, so leads land in the reseller's pipeline (not the agency's). The builder's existing "link a pipeline before publishing" check stays.
- Custom-host proxy allow-list: `/_next`, `/api/uploads`, `/api/bio/<slug>/*`, `/api/crm/capture`, `/api/book/*` and `/api/pay/*` only when the site uses those widgets (computed at publish and stored with the snapshot), nothing else.

### Step 7: routing and domains
- `proxy.ts` custom-host branch: rewrite `/` and `/<page-slug>` to the site routes; keep the 404 for everything not on the allow-list; keep the blocked-reseller 503.
- Reserve page slugs that collide with platform paths inside the site (`api`, `_next`, `bio`, …); validate in `uniqueSlug` for bio sites.
- Editor "Copy" / "Open page" keep using the live host (verified domain) when there is one.

### Step 8: Link in Bio editor changes
- Header switch **Links page | Website**, **Edit website**, and a status line (Draft saved, Published on <date>, Unpublished changes).
- **Publish** in the builder publishes the site; the Link in Bio **Publish** keeps controlling whether the page is public at all.
- Show a clear note when the page is in Website mode and the links page is hidden.

### Step 9: docs and limits
- Short in-app help ("Websites built here are public at your address and your custom domain; scripts are not allowed").
- Per-reseller limits through the existing workspace quota helpers: number of website-mode pages (default 3), pages per site (20).

## 6. Tests (Vitest)

- Builder host adapter: the lead-magnet wrapper behaves as before (existing `components/builder/__tests__` keep passing); a fake host adapter saves, publishes and respects `capabilities`.
- `blocksToSite`: every block type maps; empty page gives a valid document.
- `site-validate`: rejects `javascript:` and `data:` URLs, unknown element types, the Code widget, oversize documents and too many pages; keeps valid trees unchanged; `migrateDoc` round-trip.
- Store: revision conflict on `saveDraft`; publish copies the server's draft; unpublish; counts untouched.
- Rendering: published site renders on the server with the right title, description and canonical link; unknown path returns 404; unpublished returns 404.
- Leads: a form on a bio site lands in the owning workspace's inbox, including when the request arrives on a custom host.
- Proxy: custom host serves `/` and a page slug; blocks other paths and APIs not on the allow-list.
- `npx tsc --noEmit -p .`, `npx vitest run components/builder lib/link-in-bio lib/crm`, then by hand: build a three-page site, publish, open on the main address and on a connected domain, submit a form, check the lead appears in the right pipeline.

## 7. Phasing and effort

- **Phase A (about 5 days):** Steps 1, 2, 4 and the minimal part of 5 (extract the builder, edit and publish a one-page-or-more website at `/bio/<slug>` with server rendering).
- **Phase B (about 3 days):** Steps 3, 6, 7 (converter, form routing, scripts policy, custom-domain serving, SEO fields).
- **Phase C (about 2 days):** Steps 8, 9, hydration fixes, QA on all widgets, polish.

Total: about **9–11 days**. The extraction in Step 1 is the main risk; I would do it first and keep the lead-magnet builder working throughout.

## 8. Open questions (my default if unanswered)

1. **Did you mean "build a custom website"?** *Default: yes.*
2. **Scripts and the Code widget** for websites: blocked in the first release, with ID-based Analytics and Pixel integrations. Do you need custom scripts earlier? *Default: blocked.*
3. **Store, checkout and Widget Marketplace** inside a Link in Bio website: hide for now? *Default: hidden; landing-page payments can be added through payment links.*
4. **One website per Link in Bio page** (a reseller can have up to 50 pages): fine? *Default: yes, with a limit of 3 website-mode pages per reseller.*
5. **Should website mode replace the links page at the root, or sit next to it** (for example the links page at `/links`)? *Default: replace, with the links page one click away to switch back.*
6. **Free-trial resellers:** can they use Website mode? *Default: yes.*
