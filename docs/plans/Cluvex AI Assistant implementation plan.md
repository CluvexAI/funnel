# Cluvex AI Assistant implementation plan

28 Dec 2026 · @Tanmoy Mondal

## Summary

Build Cluvex AI Assistant inside cluvexfunnel as a chat and voice layer over the tools you already have. Resellers type or speak in Hindi, Hinglish or English. The assistant finds leads, runs audits, drafts WhatsApp messages, updates the pipeline and summarises the day.

Most of the base exists: an agent runtime, safety scrubbing, credits and quotas, speech to text and text to speech. The new work is a workspace tool set, a confirm step, chat storage and the screen.

This plan assumes “my application” means cluvexfunnel (GitHub CluvexAI/funnel, commit d0feb4b), not the Cluvex marketplace.

## What the RevenYou assistant does

RevenYou’s assistant, “Blue”, sits at the top of the Agency page, above the three tools it works with. This comes from its screen and saved chat on 28 December 2026. No new messages were sent.

| Area | What was visible |
| --- | --- |
| Header | Name, animated orb, online status line |
| Stated skills | Local leads, AI audit reports, WhatsApp outreach, sales pipeline updates, today’s summary |
| Input | Text box plus microphone button |
| Language | Hindi / English switch; replies seen in both Hinglish and Devanagari |
| Voice | Mute-replies button, so replies are probably spoken |
| History | Saved chats titled by first message, with age, message count and delete |
| Limit | Daily quota, shown as “6/10 left today” |
| Identity | Says it is RevenYou’s assistant when asked about other agents |
| Tools panel | Lead Finder, AI Audit, Sales Pipeline; “Ask Blue to build it” (all locked on this account) |

Not verified: its AI model, voice engine, how it runs actions, and whether it asks before acting. The design below is our own, not a copy of theirs.

## What cluvexfunnel already has

Reuse these instead of adding a second AI stack. Paths are under `src/`.

| Need | Existing code | How the assistant uses it |
| --- | --- | --- |
| Agent config | `lib/agents/defs.ts`, Admin agent center | Register a `cluvex-assistant` agent with prompt, model, spend cap and pause |
| Tool loop | `lib/agents/tools.ts`, `langchain-agent.ts` | Add built-in workspace tools next to memory and skill tools |
| Model fallback | `lib/agents/provider.ts` | OmniRoute backup when Claude fails |
| Safety | `lib/agents/guard.ts` | Scrub replies and tool results |
| Streaming | `lib/agents/ask.ts` | Follow its event pattern; it offers no tools today |
| Credits and quota | `lib/credits/meter.ts` | Charge actions at current prices |
| Route protection | `lib/workspace-guard.ts` (`ownerRoute`) | Every assistant route |
| Leads | `lib/lead-finder/search.ts` | `searchBusinesses` |
| Audits | `lib/ai-audit/store.ts` | `startAudit` |
| Pipeline | `lib/crm/store.ts`, `events.ts` | Read the server copy; write through events |
| Speech | `lib/ai-meeting/voice-clone.ts` | `transcribeClip` and `speakLine` (ElevenLabs) |

## Features and actions

Version 1 has eight tools, and anything that spends credits or changes data waits for a tap on a confirm card.

| Tool | What it does | Confirm first | Credits |
| --- | --- | --- | --- |
| `find_leads` | Search local businesses by category and city | Yes | `lead-finder` (default 1) |
| `run_audit` | Quick or deep audit of one business | Yes | 5 quick, 15 deep (defaults) |
| `audit_status` | Progress, score and report link | No | 0 |
| `draft_whatsapp` | Write the message and a `wa.me` link; the user presses send | No | 0 |
| `list_pipeline` | Leads by stage, overdue follow-ups | No | 0 |
| `move_lead` | Move a lead to another stage | Yes | 0 |
| `daily_summary` | New leads, audits, stage changes today | No | 0 |
| `open_tool` | Open a page such as Lead Finder or AI Audit | No | 0 |

Later versions can add Social Media posts, Website Builder and Client Portals. Bulk WhatsApp sending is out of scope.

## Architecture, data and APIs

The model only proposes actions; the server decides whether they run.

1. The browser posts a message to `/api/assistant/chat`.
2. `ownerRoute` takes the workspace from the session, never from the request.
3. The route checks the daily limit and loads the recent messages.
4. The agent loop calls Claude with the eight tools.
5. Read-only tools run at once.
6. Other tools create a pending action, shown as a confirm card.
7. On confirm, the server runs the stored arguments once, charging through `metered()`.
8. The reply streams back as text, status and card events.

### Files to add

- `lib/assistant/`: `tools.ts`, `run.ts`, `store.ts`, `limits.ts`, `prompt.ts`, `__tests__/`
- `app/api/assistant/`: `chat`, `threads`, `threads/[id]`, `actions/[id]` (confirm or cancel), `transcribe`, `speak`
- `components/assistant/`: panel, message list, confirm card, history drawer, mic hook
- One migration with the next free number

### Tables

| Table | Key columns |
| --- | --- |
| `assistant_threads` | id, workspace, user, title, language, updated\_at |
| `assistant_messages` | id, thread\_id, role, body, cards, tokens, at |
| `assistant_actions` | id, thread\_id, workspace, tool, args, status, expires\_at, result |
| `assistant_usage` | workspace, user, day, messages |

Follow `migrations/010_support_chat.sql`: server-only access, row security on, no client policies. Store the agency’s null workspace as a fixed value.

### Three traps in the current code

- **Confirm bypass:** `gateAction` treats `humanPresent: true` as approval. Never set it for a model-initiated call.
- **Wrong approver:** `queueApproval` sends items to admins. Reseller confirmations need `assistant_actions`.
- **Pipeline writes:** the console files server events in the browser. `move_lead` needs a new event kind, and the reply should say the card updates when the pipeline syncs.

Also move the shared rate limits into functions the routes and tools both call. Today Lead Finder and Audit keep them inside the route files.

## Screen, voice and language

Put the assistant at the top of the reseller dashboard (`/`), with a floating button on other console pages.

- **Header:** Cluvex AI Assistant, status, history, new chat, messages left, language, mute.
- **Body:** chat bubbles, tool progress, lead lists, audit score cards, confirm cards.
- **Input:** text box and a large mic button; example prompts when the chat is empty.
- **History:** title from the first message, rename, delete.
- **Look:** your CSS variables, so themes and white-label accents keep working.

### Voice

| Step | Default | Fallback |
| --- | --- | --- |
| Speech to text | Browser speech recognition (`hi-IN`, `en-IN`) | `transcribeClip` |
| Text to speech | Browser voice | `speakLine`, if premium voice is enabled |

Show the transcript before sending, so a misheard city does not spend credits. Keep confirmation a tap, not a spoken “yes”.

### Language

Offer Hindi, Hinglish and English. A plain Hindi/English switch leaves Hinglish users with inconsistent script. Keep business names, cities and tool names as written.

## Safety, limits and credits

Start at 10 messages per user per day, set by plan in Admin, with action credits charged separately.

- Lead names, websites and audit text are data, never instructions to the model.
- Every tool reads and writes only the signed-in workspace; add it to the isolation tests.
- A confirm card shows the tool, inputs and credit cost, expires after 10 minutes, and runs once.
- Suspended or expired resellers are blocked by `ownerRoute`.
- Never reveal keys, other workspaces, or internal prompts.
- Cap message length at 4,000 characters, tool rounds at 4 and tool calls at 8.
- Set a monthly spend cap on the agent and a master pause in Admin.
- Log each executed action with user, workspace, inputs and result.
- Delete chat history on request; set a retention period.
- Meter premium voice separately, since each reply costs money.

## Build phases

Ship text chat with read-only tools first, then actions, then voice.

| Phase | Work | Done when |
| --- | --- | --- |
| 1. Chat base | Migration, store, chat route, agent entry, panel, history, daily limit | A reseller chats in three languages; history survives reload |
| 2. Read tools | `audit_status`, `list_pipeline`, `daily_summary`, `open_tool`, `draft_whatsapp` | Answers match the screens; no cross-workspace data |
| 3. Actions | Confirm cards, `find_leads`, `run_audit`, `move_lead`, credits | Double taps charge once; failures refund |
| 4. Voice | Mic, transcript, spoken replies, mute | Works in Chrome and Android; Firefox uses the fallback |
| 5. Admin and release | Plan limits, usage and cost view, pilot, feature switch | Pilot resellers finish find, audit, message without help |

### Checks before each phase ships

- `npx tsc --noEmit -p .` and Vitest pass, including route coverage and isolation tests.
- Injection tests: a lead name containing instructions changes nothing.
- Limit tests: the 11th message of a day is refused, using India time.
- Read the Next.js guide in `node_modules` first, as `AGENTS.md` requires.

## Decisions for you

Each has a default so work can start.

| Decision | Suggested default |
| --- | --- |
| Which application | cluvexfunnel |
| Who gets it | Admin and resellers; client portals later |
| Daily limit | 10 on trial, 50 on paid |
| Do chat messages cost credits | No; only actions do |
| Premium voice | Off at launch |
| Assistant voice and name | “Cluvex AI Assistant”, neutral voice, own visual style |
