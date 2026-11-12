# Admin control center: implementation plan

Nov 6, 2026 · @Tanmoy Mondal

One admin area where you see and control every reseller, their client portals, course owners, webinar owners and tool data; block and release accounts; switch each tool on or off per reseller; set quotas; and meter real credits. Two things in the code today make this more than a screen: the daily limits live only in server memory, and there is a single shared credit balance for the whole platform, not one per reseller.

## What exists today

From reading the code, not from running it.

| Area | State | Gap for an admin dashboard |
| --- | --- | --- |
| Account list | The Account page lists users and can reset a password, reset two-step, verify email, disable or enable | No search, filters, usage or dates; one screen for every kind of account |
| Reseller status | Pending, trial, active, expired, suspended, kept in the reselling data and changed from the Reselling page | Suspending only stops new sales and trials. It does not stop sign-in, and disabling the login does not change the reseller status. They are two separate switches |
| Client portals | The portals page filters to the signed-in agency, so as admin you see only your own agency's portals | No view across resellers |
| Courses and webinars | One shared store each; no owner or workspace on the records | No list of who owns what |
| Daily limits | Two limits (Lead Finder 100, AI Audit 10 a day per reseller) in lib/workspace-quota.ts | Held in memory, reset on every restart, constants in code, only two tools |
| Credits | A ledger with idempotency keys and refunds exists, but the balance is one number for the whole platform | Not per reseller, so no reseller can be metered or topped up separately |
| Audit log | Exists for client portals only | Nothing records admin actions on accounts |

The daily limits and the single credit pool are the "for now" pieces the plan replaces.

## The screens

One new section, **Admin**, in the console, open to admin accounts only (password and authenticator, as now).

| Screen | What you do there |
| --- | --- |
| Overview | Counts of resellers by state, trials ending in 7 days, blocked accounts, low credit balances, today's usage against limits, and a list of things that need you (new applications, failed emails, accounts over quota) |
| Accounts | Every reseller (and member) in one searchable table: state, plan, trial or paid-until date, sponsor, credits left, last sign-in. Open one for its detail panel: Access (tool switches, quotas), Credits, Activity, and the buttons Block, Release, Extend trial, Mark as paid, Reset sign-in, Resend invite |
| Client Portals | All portals from all resellers, filter by reseller; pause, resume, archive, freeze, reset the owner code, open |
| Courses | Every academy and course with its owner, student count and status; unpublish or block one |
| Webinars | Every evergreen webinar with owner, registrations and status; pause or block one |
| Apps and tools | For each remaining tool (lead magnets, link in bio, booking, AI audits, digital products, mobile apps and builds) the records per owner, with pause and remove |
| Credits | Balance per reseller, the full ledger, grants and adjustments with a reason, the price list for each costly action |
| Plans and limits | The Trial and Active presets: which tools are on, quotas, starting credits |
| Audit log | Every admin action (who, what, which account, when, why), plus blocks and quota refusals, searchable and exportable |

In this plan, "all apps" means every tool's records across all accounts. If you meant something else, for example only the mobile apps clients install, tell me and I will narrow it.

Every list needs the admin to read across all workspaces, which the tool code does not do today because each tool is being limited to one workspace. The admin screens use a separate read path that takes the workspace as an explicit parameter and is available to admin accounts only.

## Block and release

One action instead of two switches. Both levels end the reseller's sign-in at once, revoke open sessions, stop background jobs for them, and record who did it and why.

| Action | Sign-in | Their tools | Clients' public pages (portals, stores, forms, courses, webinars) | Data |
| --- | --- | --- | --- | --- |
| Pause | Refused | Locked | Stay live, so clients are not hurt | Kept |
| Block | Refused | Locked | Switched off, showing an unavailable notice | Kept |
| Release | Allowed again | Back to the saved settings | Back on | Unchanged |

Block and release also set the reseller's status and the login's state together, so the Reselling page and the Account page can never disagree. The reseller is sent an email for either, with the reason if you add one. Releasing never changes their tool switches, quotas or credits, so nothing has to be set up again.

Blocking the Company's own workspace or the last admin is refused.

## Tool switches and quotas

Each reseller has one **access record**, started from a preset (Trial or Active) and editable for that reseller alone.

| Setting | Example |
| --- | --- |
| Tool switch | Each tool on or off: Lead Magnets, Webinars, Courses, Link in Bio, Pipeline, Inbox, Calendar, AI Audit, Lead Finder, AI Ads, Digital Products, Client Portals and so on |
| Quota | A number and a period per tool: 3 active pages, 10 AI audits a day, 5 client portals in total, 2,000 contacts |
| Credits | Starting balance and whether the reseller may top up |
| Costly features | AI Ads, WhatsApp, custom domains, mobile app builds |

Periods are per day, per month or in total. The daily limits in the code today become the default rows of the Trial preset, so nothing changes for current behaviour.

**Enforcement is on the server in one place.** Every owner route calls the same check before doing work: is the account allowed, is the tool on, is there quota left, and (for costly actions) are there enough credits. The page only hides what the server would refuse. Admin changes apply on the reseller's next request.

Usage counts must survive a restart. They are stored in a per-reseller usage record with one bucket per day, kept for 35 days, instead of the in-memory table used now.

## Real credit metering

Credits become per reseller. The existing ledger design (append-only entries, balance after each, idempotency key per charge, admin-only adjustments with a reason) is good and is kept. What changes is where the balance lives.

| Part | Design |
| --- | --- |
| Balance | One per workspace. Today's platform pool becomes the Company workspace's balance, so nothing is lost |
| Price list | An admin-editable table of credits per costly action (AI audit, Lead Finder search, AI creative, portal creation, app build, renewal), with the effective date, so old charges stay explainable |
| Charge before work | The server reserves the credits, runs the action, and refunds the entry if the action fails, using the idempotency key so a retry never charges twice |
| Out of credits | The action is refused with a clear message and a Top up or Ask admin button; nothing starts partway |
| Grants | You grant credits from the reseller's Credits tab with a reason; trials start with the preset's amount |
| Daily limits | Kept as an extra safety cap on top of credits, so a runaway loop cannot spend a whole balance in an hour |
| Alerts | Low balance (for example under 20%) shows on the reseller's dashboard and on your Overview |
| Top up and buy | Phase after the metering works: the reseller's Top Up and Buy Credits buttons from the dashboard screenshot connect to payment |

The credit costs already in the code (portal creation, app builds, renewal, AI products) move onto the same per-workspace charge function, so there is one way to spend credits.

## Build phases

This depends on the workspace work in the fresh-workspace plan: each tool must know its owner before an admin can list it.

| Phase | Delivers | Main files |
| --- | --- | --- |
| A0. Foundations | A workspace registry (one record per reseller workspace), the access record, an admin audit log, an admin-only route check | lib/admin/workspaces.ts, access.ts, audit.ts (new), lib/workspace.ts |
| A1. Accounts, block and release | Accounts table and detail panel; the one Block, Pause and Release action that sets reseller status, login state, sessions and jobs together; emails | app/(console)/admin (new), app/api/admin/accounts (new), lib/auth/service.ts, the Reselling page |
| A2. Switches and quotas | The Access panel and the two presets; the shared server check; usage record replacing the in-memory table | lib/workspace-quota.ts, every owner route, proxy.ts |
| A3. Credits | Per-workspace balance and ledger, price list, charge with refund, grant screen, low-balance alerts, move today's pool to the Company | lib/client-portals/billing.ts, creation.ts, android-build.ts, ai-products.ts, magic.ts, lib/credits (new) |
| A4. Oversight screens | All client portals, Courses, Webinars and the other tools across workspaces, with pause and remove | app/api/admin/\*, the client-portals overview route |
| A5. Overview and audit | The Overview counts and alerts, the audit log viewer and export | app/(console)/admin |
| A6. Support extras | Optional view-as-reseller, bulk actions, scheduled expiry emails | later |

A0 to A2 give you blocking, switches and quotas. A3 adds true metering. A4 can start as soon as a tool has its workspace split.

## Tests and risks

Tests:

- Block ends sign-in and open sessions immediately, stops background jobs for that reseller, and Release restores everything as it was.
- Reseller status and login state always agree after Block, Pause and Release.
- A tool switched off is refused on its page and on its API, including when the address is typed by hand.
- A quota at its limit refuses the next use and resets at the period boundary; counts survive a server restart.
- Credits: a charge is applied once even if retried; a failed action refunds; a balance never goes below zero; two resellers' balances never mix.
- Only admin accounts reach any admin route; every admin action writes an audit entry.

Risks:

- **Admin sees client data.** Lists show names and counts, not contents. Opening a record's contents is a separate, logged action.
- **Credit race.** Two actions at once must not overspend. Charges run inside one write of the reseller's ledger, as the current ledger does.
- **Jobs after a block.** Scheduled posts, webinar timers and billing jobs must check the account state each run, or a blocked reseller's content keeps publishing.
- **Usage storage size.** A usage record per reseller per day is small, but it is a write on every metered action. If it grows heavy, it moves to a database table, as the earlier plans noted.
- **Single server.** Switches, quotas and credits assume one running server, which is how the app is run today.

## Decisions I need from you

1. **What "all apps" means.** Every tool's records across accounts (my reading), or the mobile apps clients install, or both?
2. **Pause versus Block.** Is the difference above right: Pause keeps clients' pages live, Block switches them off?
3. **Credit price list.** How many credits should each costly action cost (AI audit, Lead Finder search, AI creative, portal creation, app build)?
4. **Starting credits.** How many credits for a 15-day trial, and for a paid year?
5. **Daily limits.** Keep them as an extra cap on top of credits (recommended), or drop them once credits work?
6. **Admin roles.** Only you, or also a support role that can view and pause but not grant credits or block?
7. **Alerts.** Should low-credit and expiring-trial alerts also go by email to you, or only show in the Overview?
