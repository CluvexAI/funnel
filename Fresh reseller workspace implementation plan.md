# Fresh reseller workspace: implementation plan

Nov 6, 2026 · @Tanmoy Mondal

Every approved reseller gets a brand-new workspace: all the tools in the dashboard, none of anyone else's data, and everything needed to build portals for their own clients. Part of this is already in the code (client portals, lead magnets, funnels, builder, pipeline and CRM). The rest is not, and one gap needs fixing first: from reading the code, Courses and Webinars are open to a reseller today and would show them the Company's data.

## The rule

Every record belongs to one workspace, and the workspace always comes from the signed-in account, never from anything the browser sends. The Company (your own account) is the original workspace and keeps all current data untouched. A reseller's workspace starts empty.

The code already follows this for some tools: the account's workspace is the reseller id, and each tool keeps a separate document per workspace, created empty the first time it is used. That pattern is what makes an account "fresh" with no copying and no clean-up, so the plan extends it to every remaining tool rather than inventing a new one.

## Tool by tool

Based on reading the code, not on running it. "Open" means the reseller can already reach the page in the console (proxy.ts allows them to) but the data behind it is not separated yet.

| Tool | State today | What is needed |
| --- | --- | --- |
| Client Portals (build portals for their own clients) | Done. A portal's agency is the reseller; the proxy lets a reseller touch only their own portals and the template library read-only | Check that every portal-owned route repeats the ownership check; make portal slugs unique across all workspaces; keep AI magic create, ad accounts and the shared credit pool admin-only until metered |
| Lead Magnets, funnels, builder pages | Done through per-workspace documents | Public pages must find the right workspace from the slug; uploaded images need workspace ownership |
| Pipeline CRM and Inbox | Done: one CRM and one inbox per workspace | Public capture forms must send each lead to the workspace that owns the form |
| Courses | **Open.** One shared store; the owner routes have no sign-in check, so a reseller (or anyone) lists the Company's academies | Sign-in check, a store per workspace, public course and student pages that resolve the workspace from the slug |
| Evergreen Webinar | **Open.** Same: one shared store, no sign-in check | Same as Courses; broadcast timers must run for every workspace |
| Link in Bio | Admin-only | A store per workspace, slug registry |
| Calendar and Booking | One store; nine routes with no sign-in check (owner and public mixed) | Split owner routes from public booking routes, then a store per workspace |
| AI Audit, Lead Finder, Digital Products | Admin-only | A store per workspace; AI features metered against the workspace's build credits |
| AI Ads Portal | One shared ads document; Facebook and Google connections are admin-only | A document per workspace; each reseller connects their own ad accounts (the connections are already stored per signed-in user) |
| Analytics, Tasks, Automation, Record Sale, Sales Pipeline | Not checked yet | Confirm where each keeps its data, then give it a workspace; visitor events need a workspace tag |
| Payments, WhatsApp and phone keys | Voice, phone and payment routes have no sign-in check | Sign-in check and per-workspace secrets, so a reseller's gateway keys are theirs |
| File uploads | One shared store; upload routes have no sign-in check | Workspace folder per upload and an ownership check on delete and download |
| Reselling Program | Done: a reseller sees only their own network | Keep |
| Settings | Admin-only | Reseller version for their own brand and keys |

## What a fresh account starts with

- **Empty tools.** No leads, funnels, courses, webinars, portals, contacts or files. No sample data.
- **Full set of tools,** limited only by what the admin allows for that reseller (tool switches, quotas, credits).
- **Dashboard in its starting state.** Zero counts, the Agency Track at step one, the credit balance the admin granted.
- **Their own owner login,** their own brand and their own client list.

**Shared, read-only for everyone:** the template library (portal snapshots, funnel and builder templates), so a new reseller can create a client portal straight away without building from nothing. A reseller who creates from a template gets their own copy.

**Shared and metered:** the platform's AI keys and build credits. Spending is recorded against the workspace that used it.

**Never shared:** records, files, ad-account connections, payment or phone keys, and anything a client submitted.

## How it is built

Five shared pieces, written once, so each tool only plugs in.

| Piece | What it does |
| --- | --- |
| Workspace helper for owner routes | One function every owner-side route calls first. It checks sign-in, reads the workspace from the account, checks the admin's tool switch and quota for that tool, and returns the workspace. A route that forgets to call it is caught by a test that lists every route |
| Per-workspace document | The existing CRM pattern turned into one helper: a document named by tool and workspace, created empty on first use, with its own file name for tests. Courses, webinars, link in bio, booking and the rest use it instead of their single document |
| Slug and domain registry | One global list of public names (course, webinar, funnel, bio page, booking page, store, client portal) with the workspace that owns each. Public pages look the owner up here. Reserved words and duplicates are refused |
| Public routes stay public | Student pages, webinar rooms, booking pages and forms need no sign-in. They find the workspace from the slug, then read only that workspace's document |
| Background jobs per workspace | Billing, content scheduling, webinar broadcasts and run-jobs loop over every workspace, and webhooks (payments, WhatsApp, phone) find the workspace from the payload before touching data |

Every lookup by id also checks that the record is in the caller's workspace. A reseller who guesses another reseller's id gets "not found", the same answer as for an id that does not exist.

One limit to know: the data layer loads every stored document into the server's memory and rewrites a whole document on each change. Per-workspace documents are fine for the first hundreds of resellers. Past that, the tools with the heaviest data (CRM, courses) should move to row-level tables, which the earlier plans also called for.

## Build phases

| Phase | Delivers | Why this order |
| --- | --- | --- |
| 0. Stop the exposure | Add the sign-in check to the owner routes of Courses, Webinars, Booking, voice and phone keys, content studio and uploads. Until each tool is separated, take it off the reseller's allowed pages so they see "Coming soon" | Needed now: these routes answer anyone today, and resellers can already open the pages |
| 1. Shared pieces | The workspace helper, the per-workspace document, the slug registry, and a test harness that makes two resellers and tries to cross them | Everything after is small once these exist |
| 2. Courses, Webinars, Link in Bio | Each moved to its own workspace document with public pages resolving through the registry | The tools you named, and the most visible to clients |
| 3. Booking, Digital Products, AI Audit, Lead Finder | Same pattern; AI features charge the workspace's credits | Depends on the credit ledger |
| 4. Ads, payments, phone and settings | Per-workspace ad document and keys; each reseller connects their own accounts | Secrets need the most care, so they come after the pattern is proven |
| 5. Analytics, Tasks, Automation, Record Sale, dashboard numbers | Per-workspace data and real figures on the dashboard tiles | These read the data the earlier phases create |
| 6. Uploads and jobs | Workspace folders for files; background jobs loop over workspaces | Can overlap with phases 2 to 5 |
| 7. Review | Isolation audit of every route, a look at memory use, a staging run with two real reseller accounts | The final check before opening to resellers in bulk |

Phase 0 is a day or two of work and should happen before any reseller is approved. Phases 2 and 3 are one tool per step, each shipped with its own isolation test.

## Tests and risks

For every tool, one isolation test: create reseller A and reseller B, let A add records, then as B list, open, change and delete A's records by id and expect empty lists and "not found" every time. Add the same check against the Company's data. Also test:

- A public page for A's slug shows only A's content, and a lead or enrolment submitted there lands in A's workspace.
- A route-list test that fails if any owner route lacks the workspace helper.
- Background jobs and webhooks touch only the workspace named in the work item.
- A reseller who is suspended or expired is refused on every tool, not only on the dashboard.

**Risks.**

- **Missed route.** One owner route without the check leaks a whole tool. The route-list test is the safeguard.
- **Slug clashes.** Two resellers choosing "academy" or "bio"; the registry refuses duplicates, and a prefix per reseller is an option below.
- **Shared secrets.** A reseller must never be able to use the Company's payment or phone keys; per-workspace keys with no fallback to the Company's.
- **Server memory and write size.** Covered under How it is built.
- **Existing data.** It stays as the Company workspace with no migration, which is the lowest-risk choice.

## Decisions I need from you

1. **Take Courses and Webinars off the reseller menu now?** Recommended yes, until phase 2 is done.
2. **Public web addresses.** Keep short global names (recommended, with duplicate checks) or put the reseller in the address (for example /c/reseller-name/academy)?
3. **Which tools must be ready for the first resellers?** Client Portals, Lead Magnets and Pipeline are ready; do Courses and Webinars have to be in the first release?
4. **Payment and phone keys.** Does each reseller connect their own gateway, or do their clients pay the Company and you pay them out?
5. **Starter content.** Completely blank (recommended), or one sample course and one sample funnel from the template library?
6. **AI spending.** Which AI tools open to resellers, and how many credits does a trial get?
