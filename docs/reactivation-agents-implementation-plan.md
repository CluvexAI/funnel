# Reactivation Agents for Resellers: implementation plan

"Win back people you have not heard from": a reseller picks old leads, we send a few messages by SMS or email, stop as soon as the person replies or taps a link, and an AI assistant handles the reply.

Reference: Connector AI, `/agents/reactivation` (looked at on 2027-01-02). We copy the behaviour, not their branding, layout code or wording.

## 1. What the reference does

Observed on the list page and the New reactivation form. Nothing was saved or launched, so the **campaign detail, reporting, launch/pause and post-save screens were not seen**. Section 5 designs those ourselves.

| Part | Behaviour |
|---|---|
| List | Empty state with one "New reactivation" button |
| Write from website | Enter a URL; messages are written in the business's voice and stay editable |
| Who to contact | Field / operator / value conditions with AND and OR. Preset "no activity in 90 days" = `Last Activity` before today minus 90 days. A match count appears once a sender is chosen |
| Automatic skips | No usable phone or email, opted out, already contacted by this reactivation in the last 180 days |
| Send from | One SMS channel and/or one email address ("Don't send email" allowed). At least one is required |
| Messages | Three by default: SMS now, SMS after 2 days, email (with subject) after 4 days. Add and remove follow-ups. Variables with fallbacks, e.g. first name or "there" |
| Send window | On by default: 09:00–18:00, Monday–Saturday, account time zone |
| Rate | 50 people an hour, inside the window |
| Reply handler | Built-in assistant, or one of the account's own agents |
| Goals | Book an appointment (pick what can be booked) / Collect information (questions, each optionally saved to a field) / Find out who is interested (Interested, Not now, Not interested, each with a tag and a description; more can be added) |
| Assistant settings | Instructions (with a suggested default per goal), knowledge base, model, "think before answering", "look things up before answering" |

## 2. Where it goes in Cluvex

A new reseller tool, key `reactivation`, page `/reactivation`, one data set per reseller workspace.

Register it in:
- `src/lib/admin/access.ts`: `TOOLS`, plus the `/reactivation` and `/api/reactivation` path maps
- `src/lib/nav/registry.ts`: app entry and menu item
- `src/lib/white-label/tools.ts`: the tool list, and `NOT_SELLABLE` if clients must not get it (decision D3)

## 3. Reuse and gaps

| Need | Already in the repo | Missing |
|---|---|---|
| Leads | CRM document, `readCrm(ws)`; leads have `phone`, `email`, `doNotContact`, `tagIds`, `lastContactedAt` | Audience filter (phase 1). The CRM also holds `consentRecords` and `suppression`, which the filter honours |
| SMS | `lib/twilio` (per-workspace keys, `sendMessage`) | Inbound SMS webhook with signature check |
| Email | `lib/outreach` mailboxes and `sendCampaignMail` | Reading replies from the mailbox |
| Timing | `lib/outreach/schedule.ts`, engine pattern with injected clock | A `reactivation` step in `lib/cron/tick.ts` |
| AI text | `generateStructured` in `lib/content-studio/llm.ts` | Reply assistant |
| Website reading | `safeFetchText` in `lib/net/safe-fetch.ts` | Message-writing prompt |
| Booking | `lib/booking/store.ts` (calendars, `createBooking`) | Offering free slots in a text conversation |
| Billing | `metered(ws, tool, …)` in `lib/credits/meter.ts` | Prices for this tool |

**Replies are the largest gap.** The only inbound webhook for messages is a WhatsApp stub, and outreach replies are marked by hand. Without inbound capture, "stop when they reply" cannot be promised.

## 4. Design

### Data (`src/lib/reactivation/`)

`store.ts` uses `ambientDoc("reactivation", "REACTIVATION_STORE_PATH", "reactivation-store.json")`.

```ts
type Status = "draft" | "running" | "paused" | "finished";
interface Reactivation {
  id: string; name: string; status: Status; createdAt: number;
  audience: { any: { all: Condition[] }[] };           // OR of AND groups
  smsFrom?: string; emailSenderId?: string;
  steps: { id: string; channel: "sms" | "email"; delayMin: number; subject?: string; body: string }[];
  window: { on: boolean; start: number; end: number; days: number[]; timezone: string };
  perHour: number;
  goal:
    | { kind: "book"; calendarId: string }
    | { kind: "collect"; questions: { text: string; field?: string }[] }
    | { kind: "interest"; outcomes: { label: string; tag: string; description: string }[] };
  assistant: { instructions: string; lookUp: boolean; knowledge?: string };
}
interface Enrollment {
  id: string; reactivationId: string; leadId: string; step: number; nextAt: number | null;
  status: "waiting" | "active" | "replied" | "clicked" | "done" | "opted_out" | "failed" | "stopped";
  outcome?: string; answers?: Record<string, string>; lastContactedAt?: number;
}
```

Also stored: message log (with provider message id), workspace suppression list, conversations. Cap and prune them, because the document is saved whole.

**Never write the CRM document from the server to tag a lead.** The browser owns it under a revision lock. Add `lead_tag` and `lead_field` events to `lib/crm/events.ts`, queue them with `appendInternal(ws, …)`, and apply them in the pipeline store.

### Engine (`engine.ts`, pure, clock and senders injected)

1. Match the audience, then apply the skips: no usable address, `doNotContact`, suppressed, contacted in the last 180 days, already enrolled in another running reactivation.
2. Release new people at `perHour`, only inside the window.
3. Before every send, recheck reply, opt-out, `doNotContact`, status and credits.
4. Save "sending" with an idempotency key before calling the provider, so a repeated tick cannot send twice.
5. Retry temporary failures up to 3 times; permanent ones stop that person.
6. A reply, link tap or opt-out cancels all remaining steps.

"Last activity" = latest of `lastContactedAt`, `updatedAt`, `createdAt` and the last inbound message. `updatedAt` changes on any edit, so some quiet leads will be missed. That is the safer error.

**One sender instance only.** Local development shares the production InsForge data, so a dev server could send real messages. Send only when `REACTIVATION_SENDING=1`; leave it unset locally and use a fake sender in tests. Check workspaces with `heldKind(ws)` and skip held ones, as outreach does.

### Replies

- **SMS:** `POST /api/webhooks/twilio/[token]` with `publicRoute`, verifying `X-Twilio-Signature`. The token identifies the workspace. Set the number's SMS webhook when it is chosen, after warning the reseller that this replaces any existing one. STOP, UNSUBSCRIBE and similar suppress at once, without AI.
- **Email:** poll the sending mailbox over IMAP (new dependency and mailbox settings) and match on `In-Reply-To`. Bounces and auto-replies are not replies.
- **Link taps:** tracked short link per enrollment, following the outreach `link("c", …)` pattern. Ignore link-scanner prefetches.

### Assistant (`assistant.ts`)

- Inputs: instructions, goal, the sent message, conversation so far, knowledge text, free slots for booking.
- Structured output: `{ reply, action, outcome?, answers?, slot? }`. The server validates every field; booking goes through `createBooking`, never from model text.
- Treat the lead's message as data. The assistant has no tools that read other leads.
- Hand over to a person on low confidence, complaints or requests for a human, and notify the reseller.
- Limit replies per conversation (for example 10) and per day, to stop bot loops and cost.

### API (all `ownerRoute`, except the webhook and link routes)

| Route | Purpose |
|---|---|
| `/api/reactivation` | List, create |
| `/api/reactivation/[id]` | Read, update, delete |
| `/api/reactivation/[id]/status` | Launch, pause, resume |
| `/api/reactivation/preview` | Match count, skip reasons, sample |
| `/api/reactivation/write` | Messages from a website URL (metered, throttled) |
| `/api/reactivation/[id]/people` | Enrollments, outcomes, conversations |

## 5. Screens (`src/components/reactivation/`)

1. **List:** empty state, then cards with status, contacted, replied, booked or interested.
2. **Editor:** one page, collapsible sections: Name and website, Who to contact, Send from, Messages, When they reply. Warn before leaving unsaved changes.
3. **Review and launch** (our design): match count, skips by reason, sample messages with real names, estimated credits and finish date, send a test to yourself, and a box confirming these people agreed to be contacted.
4. **Detail** (our design): totals, people table, conversation view, take over, pause.

Use the existing CSS variables. Keep browser-only data behind a mounted flag.

## 6. Phases

| # | Delivers | Done when |
|---|---|---|
| 1 | Store, types, audience filter, editor, drafts, tool registration | Resellers cannot see each other's drafts; route-coverage test passes |
| 2 | Write from website, preview with counts | Private network URLs are refused; each skip reason is tested |
| 3 | Engine, SMS and email sending, window, rate, opt-out, unsubscribe, test send | Fake-clock tests show correct timing and no duplicate sends |
| 4 | Inbound SMS, IMAP email, link taps | A reply stops follow-ups; a forged signature is rejected |
| 5 | Assistant with the three goals, CRM tags and fields | A real test conversation books a slot and tags the lead |
| 6 | Detail and reporting, credits, limits, notifications | Out of credits pauses with a clear reason |

Do not open it to resellers before phase 4: until then nothing stops follow-ups when someone replies.

Each phase ends with `npx tsc --noEmit -p .`, `npx vitest run src/lib/reactivation` and a check in the dev server. Read the relevant guide in `node_modules/next/dist/docs/` first.

## 7. Risks

- **Law and deliverability:** messaging old contacts needs consent. Rules differ by country (TCPA and A2P 10DLC in the US, DLT registration for SMS in India, GDPR in the EU). Add sender identity and unsubscribe to email, and STOP wording to the first SMS.
- **Reseller ends or is blocked:** leads move to the host in `lib/reselling/transfer.ts`. Stop that reseller's reactivations there too, and move suppressions with the leads.
- **Twilio limits:** check the daily limits in `lib/twilio/activity.ts` against 50 an hour before reusing that path.
- **Concurrent writes:** webhook and tick update the same document. Apply changes through one mutate function and never hold a stale copy across a network call.

## 8. Decisions needed

| # | Question | Recommendation |
|---|---|---|
| D1 | Channels in version 1 | SMS and email; WhatsApp later (needs approved templates) |
| D2 | "One of my agents" option | Leave out: agents here are admin-only. Add it with Part 9 |
| D3 | May resellers sell this to their own clients? | Not in version 1 |
| D4 | Email reply capture | IMAP polling; an inbound-parse provider is the alternative |

## 9. Later: the agent builder

Your screenshots also show the wider builder (create from website, use case or scratch; prompt builder with model, channel, language and voice choices; tools and integrations; knowledge base; website widgets; workflow canvas). It is a much larger product than reactivation and is not designed here. It needs its own survey of what `ai-voice`, `automation` and `agents` already cover, then its own plan. Suggested order: create-from-website and prompt builder, knowledge base, chat widget, tools, workflows, voice.
