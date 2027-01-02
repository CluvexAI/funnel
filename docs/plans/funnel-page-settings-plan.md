# Funnel page settings: implementation plan

**Goal:** in the website editor (`/website-builder/<siteId>/editor`, Page tab), funnel pages get the same Discoverability, Structured data, Custom code and Site custom code settings as the Connector AI reference, plus its "Whole funnel" section.

**Status:** Phases 0 (own domain only) and 1 (custom meta tags) are built. Phases 2 to 5 are not.

## How funnels work here

A funnel (`lib/websites/funnels/store.ts`) is a graph whose steps point at **ordinary website pages** by id. So the Page tab already edits funnel pages; no second set of screens is needed. Funnel work is: fill the gaps in those screens, and add a per-funnel section.

## What exists and what is missing

| Section | Already built | Missing |
|---|---|---|
| Discoverability | Show in search, include in sitemap, page language (14 languages) | Longer language list; **Advanced**: Preferred URL, other-language versions of this page |
| Structured data | Page type (5), last-updated date, common questions + Generate | More types; **Build structured data** blocks; **Custom structured data** (raw JSON-LD) |
| Custom code | Header and footer code for the page | **Custom meta tags** (name / content) |
| Site custom code | Header and footer code for the site | The "runs on every page, including funnel pages" notice |
| Whole funnel | Nothing | A section per funnel: tracking link, head code, body-end code |

## Phase 0: make custom code safe (do this first)

**The problem, present today.** A published site opens at `/site/<name>` on the same address as the console, with no content security policy. Custom code runs in the visitor's browser there (`components/websites/public-site.tsx`). The session cookie is `httpOnly`, so it cannot be read, but a script on that page can still call the console's APIs with it. A reseller's code could therefore act as an admin who opens their page while signed in. Meta tags, code fields and funnel code all widen this.

**Fix (pick one):**
1. **Recommended:** run custom code only on the site's own domain, never on the platform address. Show "Connect a domain to run custom code" in the editor.
2. Serve all public sites from a separate hostname (for example `sites.<platform domain>`) that never receives the console cookie.

**Done when:** a test proves a page at `/site/<name>` on the console's host emits no custom script.

**Still open:** the older lead magnet funnel pages at `/f/<slug>` also run owners' code on the console's address (`app/f/[slug]/page.tsx`, `lib/tracking/server-pixel.ts`). They have no custom domains, so this fix does not apply to them as it stands.

## Phase 1: server-rendered head tags

Today header code is added by JavaScript after the page loads. Search Console and similar verification checks read the delivered HTML, so a tag pasted into "header code" may not be found.

- Add `meta?: { name: string; content: string }[]` to `PageDoc` (max 20), cleaned in `migrateDoc`.
- Emit them from `generateMetadata` in `app/site/[slug]/[[...page]]/page.tsx`. Read the metadata guide in `node_modules/next/dist/docs/` first.
- Custom code card: add the collapsible **Custom meta tags** rows (name, content, delete, Add a tag).
- Refuse names the platform already writes (`description`, `robots`, `viewport`).

**Done when:** `curl` of a published page shows the tag.

## Phase 2: Discoverability

- Language list: add Italian, Portuguese, Dutch, Swedish, Danish, Norwegian, Finnish and others, shown in their own names.
- `PageSeo.canonical?` (https only). `resolveSeo` uses it instead of the page address, and `sitemapXml` leaves such a page out.
- `PageSeo.alternates?: { code, url }[]` (max 12), merged with the existing site-wide `languages` into hreflang links.
- UI: a collapsed **Advanced** box with "Preferred URL" and "Add a language version".

**Done when:** tests cover the canonical and hreflang output.

## Phase 3: Structured data

- Extend `PAGE_SCHEMAS` to the reference's list: Local business, Organization, Product, Service, Article or blog post, Blog post, Event, FAQ page, Recipe, Course (scroll the reference list to confirm the rest).
- `PageSeo.blocks?: { type, fields }[]` (max 10). Each type has a short fixed field list, for example Event: name, start date, place; Product: name, price, currency, image.
- A new `lib/websites/schema-blocks.ts` turns blocks into JSON-LD and skips a block missing a required field.
- `PageSeo.customJsonLd?: string` (max 20,000 characters). Accept only if `JSON.parse` succeeds and it is an object or array; output through the existing `jsonLdText` escaping.
- Never pre-fill ratings, reviews or prices with AI.

**Done when:** each type has a unit test and one published sample passes Google's Rich Results Test.

## Phase 4: Whole funnel

- `SiteFunnel.code?: { header, footer }`, copied into `published.code` on funnel publish so drafts never go live.
- `PATCH /api/websites/funnels/[id]` accepts `code` (keep `ownerRoute`).
- Injection order on a funnel page: site, then funnel, then page. An identical snippet is added once. Same Phase 0 rule applies.
- Page tab: under **Whole funnel**, one entry per funnel that contains the open page's site, opening: campaign link (`/go/<slug>`) with Copy, Head code, Body end code, Save.
- Pixels and tags from Integrations: show a link to the existing integrations screen only, until there is a per-funnel pixel store.

**Done when:** a page in two funnels gets only the code of the funnel the visitor came through (same rule as `asFunnelStep`).

## Phase 5: Site custom code wording

Add the notice: "Runs on every page of this site, including pages in funnels." Keep the current autosave + Publish instead of the reference's "Save & update pages", so every change goes live the same way.

## Order and checks

Phase 0, then 1, 2, 3, 4, 5. Each phase ends with `npx tsc --noEmit -p .`, its Vitest files, and a look at the page in the dev server.

## Decisions needed from you

1. `/f/<slug>` pages: serve them from a separate hostname, or limit what code they may run?
2. Site custom code: keep Publish (recommended), or add a separate "Save & update pages" that goes live at once?
