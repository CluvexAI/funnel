# Implementation Plan: Agent Configuration Center (Admin Dashboard)

Nov 13, 2026 · @Tanmoy Mondal

## Goal and scope

Build one Admin Dashboard area, the Agent Configuration Center, where an admin registers every AI agent and AI employee, uploads its skill files, and sets 13 controls that the running code then reads and obeys.

Today each agent's role, prompt, model and limits are hard-coded in its own `lib/` file. After this work, those values live in the database, are editable by an admin, and are versioned and reviewable.

**In scope**

- A registry covering all 13 agents and employees found in the scan, plus any added later.
- Skill file upload (SKILL.md plus supporting files) per agent.
- The 13 controls you listed: role, instructions, workspace files (`CLAUDE.md`, `MEMORY.md`, `TASKS.md`, SOP folder, project context), guardrails and brand voice, approval tiers, connectors, memory settings, scheduling, testing, performance, self-improvement from data, skill improvement, and review.
- A runtime loader and an approval-tier gate that every agent calls.

**Out of scope for v1**

- Training or fine-tuning models.
- Letting an agent publish its own skill changes without a human approving them.
- Editing the coding-agent files `AGENTS.md` and `CLAUDE.md` in the repo root. They are developer instructions, not product agents.

**Done means**

- An admin can change an agent's instructions, tier or connector in the dashboard and the next run reflects it with no deploy.
- No agent runs a high-risk action without passing the tier gate.
- Every change, run and improvement suggestion is logged and can be rolled back.

## Current state: 13 agents in three classes

The codebase scan found 13 units to register. Their prompts, models and limits are hard-coded in `lib/` files, and the model is set per area by the `CLAUDE_MODEL` environment variable (`CS_ANTHROPIC_MODEL` for Content Studio). Ads defaults to `claude-sonnet-5-5`; Audit, Portals and Content Studio default to `claude-sonnet-4-5`.

| Class | Agent | Code | Runs on |
| --- | --- | --- | --- |
| A. Claude AI Employee | Create Ad | `lib/ai-ads/create-ad.ts` | Claude, fallback writer |
| A. Claude AI Employee | Promote | `lib/ai-ads/promote.ts` | Claude, fallback writer |
| A. Claude AI Employee | Ad image creative | `components/ai-ads/ad-image.ts` | Brief from Create Ad |
| B. Claude AI Agent | AI Audit agent | `lib/ai-audit/agent.ts` | Claude |
| B. Claude AI Agent | AI Audit narrative writer | `lib/ai-audit/narrative.ts` | Claude |
| B. Claude AI Agent | AI Product Agent | `lib/client-portals/ai-products.ts` | Claude, industry generator fallback |
| B. Claude AI Agent | AI Content Agent | `lib/client-portals/ai-content.ts` | Claude, plus OpenAI images and fal.ai video |
| B. Claude AI Agent | Business profile inference | `lib/client-portals/business-profile.ts` | Claude |
| B. Claude AI Agent | Content Studio LLM factory | `lib/content-studio/llm.ts` | Claude, OpenAI, Gemini |
| B. Claude AI Agent | Content Studio video AI | `lib/content-studio/video-ai.ts` | Claude |
| C. Non-Claude | AI Employee (Sales / ROAS) | `components/ai-ads/employee.ts` | Rules only |
| C. Non-Claude | AI Sales Agent | `components/pipeline/agent.ts` | Simulated playbooks, real Policy Gate |
| C. Non-Claude | Instant Ad Builder niche agent | `components/ai-ads/niches.ts` | Deterministic rules |

Three existing pieces are controls, not agents, so they become configuration rather than registry entries: the AI agent master switch in `settings/page.tsx`, the consent capture in the lead-magnet editor, and the pipeline kill switch.

Two things to keep in mind. The Content Studio LLM factory is a provider layer, so it is registered as a shared connector and not as its own agent. The scan read tracked files only, so untracked files and `node_modules` were not covered.

## Target design

The Configuration Center is two screens: an Agent Registry that lists all 13 agents, and an Agent Profile with one tab per control. Everything an admin saves goes to one versioned store that every agent reads at run time.

&#91;embedded content: architecture · 9 components, 1 review loop\]

An admin edit lands in the config store, the loader turns it into the agent's prompt, and any action the agent proposes passes the tier gate before it runs. Run results feed the improvement step, which can only suggest changes to the review queue.

**Design rules**

- One source of truth: the database wins over hard-coded prompts. The current `lib/` text becomes the seed value for each agent.
- Fallbacks stay: where an agent today falls back to a built-in writer when `ANTHROPIC_API_KEY` is missing, that behavior is kept.
- Every save creates a new version, so any change can be rolled back from the dashboard.
- Existing controls are reused, not duplicated: the master switch, kill switches, action log, undo and the Policy Gate.

## Data model

Fourteen tables cover all 13 controls. Config is split from history so a version is a frozen snapshot and runs always point at the version they used.

| Table | Holds | Key fields |
| --- | --- | --- |
| `agents` | One row per registered agent | slug, name, class, code path, status, live version |
| `agent_versions` | Frozen snapshot of role, instructions and model | agent, version number, role, instructions, model, status (draft, live, archived), author |
| `agent_files` | Skill files and workspace files | agent, kind (skill, claude\_md, memory\_md, tasks\_md, sop, project\_context), path, storage key, content hash |
| `guardrails` | Brand voice and hard rules | agent, brand voice, banned terms, never-do rules |
| `action_tiers` | Approval tier per action | agent, action key, tier (automate, human approval, never autonomous), limits |
| `connectors` | Shared tool and data-source definitions | type, name, secret reference, health |
| `agent_connectors` | Which connector an agent may use | agent, connector, access (read or write), scope |
| `memory_settings` | Capabilities and retention | agent, past-chat search, memory generation, size cap, retention days |
| `agent_schedules` | Recurring tasks | agent, cron, task, enabled, last run |
| `test_cases` and `test_runs` | Test suite and results | agent, type (refusal, context-heavy, out-of-scope, golden), input, expected, score |
| `agent_runs` | Every execution | agent, version, input, output, tokens, cost, latency, tier outcome, rating |
| `improvement_suggestions` and `reviews` | Proposed changes and the decision on each | agent, source, target file, diff, evidence run ids, status, reviewer |

Storage notes:

- Skill and workspace files go in object storage; the table keeps the key and a content hash so the loader can cache.
- Connector secrets are stored by reference to a secret store, never in these tables and never sent to the browser.
- `agent_runs` keeps a version id, so a result can be traced to the exact instructions that produced it.
- All writes also append to the existing audit log.

## Runtime: loader and approval gate

A new module, `lib/agents/runtime.ts`, replaces the hard-coded prompt in each agent with two calls: `loadAgentConfig(slug)` before the model call and `gateAction(agent, action)` before any side effect. A run goes like this:

1. Check the workspace master switch and the agent's own kill switch. If either is off, stop.
2. Load the live version, its files, guardrails and connectors. Cache by version id and content hash; clear the cache when a new version is published.
3. Assemble the system prompt in a fixed order: role, instructions, guardrails and brand voice, `CLAUDE.md`, matching SOP and project-context files, `MEMORY.md`, then the skill files. `SKILL.md` loads when the task matches; supporting files load on demand.
4. Call the model set on the version. If no key is set or no config exists, fall back to today's built-in behavior.
5. Offer the agent only the connectors it is allowed to use, at the access level set (read or write).
6. Send each proposed action through the gate, then record the run with its version id, cost, latency and tier outcome.

The gate applies one of three outcomes. It sits in front of the existing Policy Gate and action log, which keep running unchanged.

| Tier | What happens | Suggested starting use |
| --- | --- | --- |
| Automate | Runs at once, logged, undoable where possible | Drafting copy, offers, audit text, catalog drafts |
| Human approval | Queued for an admin; runs only after approval | Publishing ads, budget or campaign changes, store content going live, any customer-facing send |
| Never autonomous | Draft only; the agent cannot execute | Pricing, refunds, legal claims, contracts, outbound sends outside the offer allow-list |

The three classes plug in differently:

- **Claude agents and employees (10):** prompt and model come from the loaded config; their existing fallback writers stay.
- **AI Employee (Sales / ROAS):** it has no prompt, so Role and Instructions are documentation. Its target ROAS, monthly budget and scale, hold, improve or pause rules become editable parameters, and its proposals use the human-approval tier it already follows.
- **AI Sales Agent:** the simulated playbooks stay, and its Policy Gate settings (consent, quiet hours, rate and budget limits, offer allow-list, autonomy) are surfaced on the Guardrails and Approval tabs rather than duplicated.

## Admin UI and API routes

The Agent Registry page lists every agent with its class, owner, status, live version, last run, pending approvals and test pass rate, plus a pause toggle and an Add agent button. Opening an agent shows the Agent Profile with 14 tabs: skill files plus the 13 controls.

Proposed paths, to be matched to the existing admin layout: `app/(console)/admin/agents/page.tsx` for the registry, `app/(console)/admin/agents/[slug]/page.tsx` for the profile, and `app/api/admin/agents/[slug]/...` for the routes. Every page and route is admin-only and sits behind the same sign-in and idle sign-out already used for the admin dashboard.

| # | Tab | What the admin does | Saved to |
| --- | --- | --- | --- |
| 1 | Skill files | Upload `SKILL.md` and supporting files; the form checks the name and description, shows a preview, and keeps versions | `agent_files` |
| 2 | Role | Fill a one-page spec: responsibilities, inputs, output standard, stop rules, handoff points | `agent_versions` |
| 3 | Instructions | Set tone, naming, safety and escalation rules; choose model and token limit | `agent_versions` |
| 4 | Workspace files | Edit `CLAUDE.md`, `MEMORY.md`, `TASKS.md`, the SOP folder and project context | `agent_files` |
| 5 | Guardrails | Set brand voice, banned terms, never-do rules, confirm-before-delete | `guardrails` |
| 6 | Approval tiers | Choose automate, human approval or never autonomous for each action | `action_tiers` |
| 7 | Connectors | Pick tools and data sources, read-only or write, with a scope | `agent_connectors` |
| 8 | Memory | Turn past-chat search and memory generation on or off; set size cap and retention | `memory_settings` |
| 9 | Scheduling | Add recurring tasks, enable or pause them, see last run | `agent_schedules` |
| 10 | Testing | Keep test cases and run the suite against a draft before publishing | `test_cases`, `test_runs` |
| 11 | Performance | View runs, success rate, approval rate, cost and latency by version | `agent_runs` |
| 12 | Learn from data | See suggestions built from feedback, human edits and rejected approvals | `improvement_suggestions` |
| 13 | Improve skills | Compare a proposed change to a skill or SOP file side by side | `improvement_suggestions` |
| 14 | Review | Approve or reject suggestions and drafts, name the owner, roll back a version | `reviews`, `agent_versions` |

Two behaviors matter across all tabs. Edits save to a draft version and go live only when an admin presses Publish. Scheduled tasks run from a server-side job, not from anyone's computer, so they keep running when no one is signed in.

## Testing, performance and self-improvement

Agents may suggest improvements to themselves, but only a human can publish them. The loop is:

1. **Test before publish.** Each agent has a suite with four case types: refusal, context-heavy, out-of-scope and golden output. The suite runs on a draft version, and Publish is blocked below a pass rate the admin sets. The no-API-key fallback path is tested too.
2. **Measure every run.** Each run stores version, cost, latency, tier outcome and fallback use. The Performance tab adds approval rate (approved over queued) and human-edit rate (how often a person changed the output), plus one outcome metric per agent, such as ad published, recommendation accepted or audit report sent.
3. **Learn from data.** A scheduled job reads recent runs, ratings, human edits, rejected approvals and failed tests. It asks Claude to propose a change, then saves it as a suggestion with the run ids as evidence.
4. **Improve skills.** If the evidence points at a skill, SOP or instruction gap, the suggestion is a diff to that file, shown side by side.
5. **Review.** An admin approves or rejects. Approval creates a draft version, which runs the test suite and then waits for Publish. Rejections are kept and fed back so the same idea is not proposed again.

What the improvement step may and may not touch is fixed in code, not in the prompt:

| Item | Improvement step may propose a change | Who can change it |
| --- | --- | --- |
| Instructions, role text | Yes | Admin, after review |
| Skill files, SOPs, project context | Yes | Admin, after review |
| `MEMORY.md` lessons | Yes | Admin, after review |
| Approval tiers | No | Admin only |
| Guardrails and brand voice | No | Admin only |
| Connectors and access level | No | Admin only |

The job reads redacted run data only, with customer personal details and secrets stripped before they reach the model.

Each agent has one named human owner. For the first 90 days, customer-facing output stays on the human-approval tier. A 15-minute monthly review checks connector permissions, prunes unused schedules, updates `CLAUDE.md` and confirms the model version still suits the job.

## Delivery phases

Build in five phases and move agents over one at a time, so the old behavior is always one rollback away.

&#91;embedded content: roadmap · 5 phases, 5 gates\]

Create Ad goes first because it is already on the newest model, has a clear fallback and sits in a screen you can check by eye. The Claude agents in Audit, Portals and Content Studio follow in the same phase, one per release.

No durations are given because none were agreed. Phase 1 is the best sizing exercise: once Create Ad is moved, the remaining agents are repeats of the same pattern and can be estimated from it.

## Risks, security and open questions

The largest risk is that moving prompts into a database lets one bad edit change many customer-facing outputs. The controls below are built into the phases above, not added later.

| Risk | Control |
| --- | --- |
| A bad edit changes live behavior | Draft then Publish, tests gate Publish, one-click rollback to any version |
| Regression while migrating | v1 is today's exact prompt, fallback writers stay, one agent moves per release |
| Self-improvement drifts or repeats a mistake | It can only suggest, cannot touch tiers, guardrails or connectors, and every change needs review and passing tests |
| Secret exposure | Connector secrets stored by reference, resolved server-side, never sent to the browser |
| Unsafe uploaded skill files | Accept text files only, cap size, validate the `SKILL.md` header; treat contents as prompt text and never execute scripts |
| Customer details in run logs | Redact before the improvement job reads them; set a retention limit |
| Test and improvement runs raise cost | Monthly spend cap per agent, shown on the Performance tab |
| Mixed model defaults (`claude-sonnet-5-5` and `claude-sonnet-4-5`) | Model becomes a per-version setting, so each change is visible and reversible |

Open questions that change the build:

- [ ] Should skills be a shared library assigned to many agents, or a separate copy per agent? This plan assumes per-agent copies with a copy-from-agent button.
- [ ] Is there one admin role, or do you need roles (for example editor and approver) on the Review tab?
- [ ] Where do server-side scheduled jobs run today, and is there an existing queue or cron to reuse?
- [ ] Should the three ads employees keep the name "Claude AI Employee" in the UI, or be renamed to match the other agents?
- [ ] The scan covered one repository. Should Tower and the other projects (such as `Social-ops`) join the same registry later?
- [ ] What monthly spend cap per agent is acceptable for tests and improvement runs?
