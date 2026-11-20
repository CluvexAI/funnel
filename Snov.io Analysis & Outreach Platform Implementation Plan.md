# Snov.io Analysis & Outreach Platform Implementation Plan

Nov 17, 2026 · @Tanmoy Mondal

## 1. How Snov.io works (teardown)

Snov.io is a lead-generation and multichannel outreach suite. The flow is: **find leads → enrich and verify → build a sequence → send from connected mailboxes and LinkedIn accounts → handle replies → track deals.**

**Home (15 tools, 3 groups)**

- Prospect discovery: Enrichment, LinkedIn automation, Find people, Browse companies, My lists, Discover employees, LinkedIn Search (Chrome extension), Verify emails.
- Sales and outreach: Build campaign, Analyze stats, Unibox (shared inbox), AI email writer, Email warm-up, Deliverability test, Deals (CRM).
- Growth hub: feature requests.

**Prospect list (list 32884682)**

- Columns: prospect (name, company, title), email with a colored verification dot, phone ("Get number" on demand), tags, date added.
- Actions: Enrich & AI tools, Add prospects, Verify Emails, Send campaign, Filters. Lists have a Trash.
- "Add prospects" sources: Search database, LinkedIn Search, Import from file, Create manually.
- Enrich & AI tools: get emails, verify emails, find phones, pull LinkedIn profile, company details, AI clean/edit data, AI fill from web, AI icebreakers/openers.

## 2. How leads are generated from LinkedIn

Three entry modes on the LinkedIn Search page, all tied to a connected LinkedIn account (or the Chrome extension):

1. **Apply filters**: job title/keyword, search type (LinkedIn Search or Sales Navigator), connection degree (1st/2nd/3rd+), location, company.
2. **Paste a LinkedIn search-results URL**: the system scrapes the result pages.
3. **Bulk import of profile links** from a file.

Options: target list, number of prospects, skip already-saved profiles, "save without email" (free). Each saved prospect that gets an email costs 1 credit. After capture, the profile is matched to a company domain and an email is found and verified through a separate email-finder and verifier pipeline. The Chrome extension (LI Prospect Finder) captures profiles while the user browses LinkedIn.

## 3. LinkedIn automation

- Account connection uses "slots" (paid). Per account the dashboard tracks Social Selling Index, Unibox link, profile views, likes, follows, connection requests, messages, InMails, endorsements.
- Also: "My network" and "Connection requests" pages.
- Actions available as campaign steps: View profile, Like posts, Follow, Send connection request (with note), Message, InMail, Endorse skills.
- Automation runs only inside a campaign. There is no standalone LinkedIn sequence tool.

## 4. Email automation campaigns

A 4-step wizard: **Sequence → Prospects → Sending → Review**.

**Step 1, Sequence (visual node canvas).** Start node picks the prospect list. Node types: Email, LinkedIn action, Condition (Yes/No branches), Delay, Goal (hot, warm, cold lead). Email nodes have subject, rich editor, variables (first\_name, company\_name, industry), unsubscribe link, Calendly link, AI writing tools, save as template, preview/test, and A/B test. Conditions: opened email, clicked link, connected on LinkedIn, connection degree, booked via Calendly. 23 starter templates: 12 multi-channel (LinkedIn-first or Email-first), 6 LinkedIn, 5 email.

**Step 2, Prospects.** Skip unverified, risky, bounced or invalid emails; first email vs all emails; skip duplicates across campaigns; do-not-contact lists (emails, domains, LinkedIn profiles); missing-variable handling; auto-create CRM deals from prospect actions. New list members join automatically.

**Step 3, Sending.** Mailbox rotation across email accounts, up to 5 LinkedIn accounts, click and open tracking, sending schedule window, stop on reply, stop on company reply (same domain), start/end dates, one-click unsubscribe header, auto-complete, auto-archive, provider matching (Gmail to Gmail), campaign priority, daily sending limit, follow-ups vs new-recipient priority, new-recipients-per-day cap.

**Step 4, Review** shows a summary and launches. Validation blocks launch until a sender, list and content exist.

## 5. Target architecture

- **Frontend:** Next.js + React, React Flow for the sequence canvas, TipTap for the email editor, TanStack Table for lists.
- **API:** Node/NestJS (or Django) REST + WebSocket for live status.
- **DB:** PostgreSQL (workspaces, users, lists, prospects, campaigns, steps, enrollments, events, messages, mail/LinkedIn accounts, credits). Redis for queues and rate limits.
- **Workers:** BullMQ (or Celery) job queues: enrichment, verification, send scheduler, LinkedIn action runner, reply poller, warm-up.
- **Email:** Gmail and Microsoft OAuth APIs plus generic SMTP/IMAP; tracking pixel and click redirect on a custom domain; webhook handling for bounces.
- **LinkedIn:** see risk note in section 7.
- **AI:** Claude API for email generation, icebreakers, data cleaning, fill-from-web.
- **Infra:** Docker, managed Postgres/Redis, S3-compatible storage; DevOps via CI/CD you already run.

**Core data model (campaign engine)**

- `campaign` (settings JSON), `campaign_step` (type, config, next\_yes, next\_no), `enrollment` (prospect, current\_step, status, next\_run\_at), `event` (sent, open, click, reply, bounce, connected, goal), `sender_account` (type, health, daily limits).
- A scheduler picks enrollments where `next_run_at <= now`, checks sender limits and the sending window, executes the step, then advances. Conditions are evaluated after their wait period; no event by deadline means the "No" branch.

## 6. Phased implementation plan

| Phase | Weeks | Deliverables |
| --- | --- | --- |
| 0. Foundations | 1–2 | Auth, workspaces, billing/credits ledger, DB schema, CI/CD, design system |
| 1. Prospects | 3–5 | Lists, CSV import, manual create, tags, filters, trash, bulk actions, custom columns |
| 2. Email finder + verifier | 5–8 | Domain search, pattern-guess + SMTP verification, status dots, bulk verify, credit charging |
| 3. Sender accounts | 8–10 | Gmail/Microsoft OAuth, SMTP/IMAP, daily limits, DNS checks (SPF/DKIM/DMARC) |
| 4. Email campaign engine | 10–15 | Canvas builder, email editor + variables, delay/condition/goal nodes, scheduler, tracking, stop-on-reply, unsubscribe, do-not-contact, templates, 4-step wizard, reports |
| 5. Unibox | 15–17 | Reply sync, threads, labels, reply from app, auto-stop sequences |
| 6. LinkedIn lead capture | 17–20 | Chrome extension (profile/search capture), URL and file import, enrichment to email |
| 7. LinkedIn automation | 20–24 | Account connect, view/like/follow/connect/message steps, safe limits, multichannel conditions |
| 8. AI + warm-up + CRM | 24–28 | AI writer/icebreakers/fill-from-web, warm-up network, deliverability test, simple deal pipeline |

**MVP cut (about 15 weeks):** phases 0 to 4 plus a basic Unibox. This is already a sellable cold-email tool.

## 7. Key risks and decisions

- **LinkedIn terms of service.** Automating LinkedIn actions and scraping violates LinkedIn's User Agreement and can restrict customer accounts. Snov.io itself does this via extension/cloud sessions. Decide early: (a) extension-based, user-browser actions with strict daily limits, (b) a licensed third-party data/automation provider, or (c) skip LinkedIn automation and keep LinkedIn capture manual. Get legal advice before launch.
- **Email data privacy and anti-spam law.** Needed: GDPR (your EU market), CAN-SPAM, India's DPDP Act. Build in unsubscribe, suppression lists, and a lawful-basis field from day one.
- **Deliverability.** Warm-up, per-account limits, custom tracking domains, and open tracking off by default.
- **Email finder accuracy** depends on data sources; start with pattern guessing + SMTP verification and add data vendors later.
- **Reuse of your stack:** Tower (ad ops) and Cluvex already have auth, dashboards and AI integrations that can be reused for the admin and reseller layers.

## 8. Next steps

1. Confirm scope: cold email first, or LinkedIn first?
2. Decide the LinkedIn approach (section 7).
3. Choose stack and hosting, then I can produce the DB schema, API spec and a sprint-by-sprint backlog for phases 0 to 4.
