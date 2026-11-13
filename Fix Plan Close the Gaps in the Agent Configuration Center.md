# Fix Plan: Close the Gaps in the Agent Configuration Center

Nov 13, 2026 · @Tanmoy Mondal

## Gaps and how each closes

The build is safe to leave as it is, because nothing changes until an admin publishes a version. The work now is to widen coverage from 2 agents to all 12, and to replace three assumptions (storage, scheduler, spend) with decisions. This plan is based on the build report, not on a read of the code, so each phase starts by checking the code it names.

| # | Gap | Impact if left | Fix | Phase |
| --- | --- | --- | --- | --- |
| 1 | 10 of 12 agents ignore the config and use built-in prompts | Dashboard edits do nothing for them; admins may think they worked | Move each agent onto the same loader call used by Create Ad and Promote | C |
| 2 | Data lives in the InsForge document store, not the 14 tables | Run logs and metrics are hard to query and have no constraints as volume grows | Put a store interface in front, then move runs and suggestions to real tables once DDL is approved | B |
| 3 | Table creation was blocked on the live project | No SQL has run, so nothing is half-migrated | Keep the block; write a reviewed migration file and apply it only on your explicit approval | B |
| 4 | Content Studio LLM factory is not an agent (12 registered, 13 in the plan) | The count looks short, and its model choice may not be editable | Show it as a shared connector and make the Content Studio agents read their model from their version | C |
| 5 | No owners filled in | Nobody is accountable for review or the monthly check | Require an owner before an agent can be published | D |
| 6 | Scheduler assumed to be the platform cron tick | Missed or double runs if the tick is late or overlaps | Add a due-check, a lock and a last-run record to the tick | D |
| 7 | No spend cap | Tests and improvement runs can cost without limit | Default cap per agent and a global ceiling, checked before each model call | D |
| 8 | Nothing committed or pushed | Work exists only in one working copy | Branch, small commits per phase, pull request | All |

## Phase A: prove the pattern on Create Ad and Promote

Before copying the change to 10 more agents, confirm it holds on the two that already have it. Write these as automated tests with the model call stubbed, so they run in CI without spending credits.

1. **Parity.** With no published version, the assembled prompt equals the built-in prompt exactly. Use a snapshot test; this is the guarantee that nothing changes until a publish.
2. **Publish.** Save a draft, publish it, run the agent, and confirm the new text reaches the model request. A saved but unpublished draft must not be used.
3. **Rollback.** Roll back to v1, run again, and confirm the original prompt returns.
4. **Fallback without a key.** Unset `ANTHROPIC_API_KEY` and confirm the built-in writer still returns a result.
5. **Fallback without the store.** Make the config store fail and confirm the agent runs on its built-in prompt instead of erroring.
6. **Access.** A signed-out user, a reseller and a non-admin all get a refusal on every config route; admin idle sign-out still applies.

Done when all six pass in CI. They then become the template test that every other agent must pass in Phase C.

## Phase B: storage decision and a swappable store

You need to choose where data lives, but the code can be made indifferent first. Three options:

| Option | What it means | Good | Weak |
| --- | --- | --- | --- |
| Stay on the document store | No schema change | Works today, no approval needed | Run logs and metrics are hard to query by agent, date or cost; no constraints |
| Real tables for everything | The 14 tables from the plan | Matches the design; clean joins | Needs DDL approval and a backfill |
| Hybrid (suggested) | Config stays as documents; runs, test runs, suggestions and approvals move to tables | Config is small and read by id, while the busy, queried data gets proper tables | Two stores to run for a while |

Whatever you pick, do this in order:

1. **Add a store interface.** One module (proposed `lib/agents/store.ts`) with calls such as get live version, save draft, publish, append run and list runs. The document store becomes its only implementation, and the loader and dashboard call the interface, never the store directly.
2. **Write the migration as a file.** Put the SQL for the chosen tables in the repo and commit it. Do not run it.
3. **Approve DDL explicitly.** The permission block on the live project stays in place. Apply the migration first to a staging copy or branch of the project, and to live only after you say so.
4. **Switch over safely.** Write runs to both stores for a short period, backfill history, move reads to the tables, then remove the old writes.

Done when every read and write goes through the interface, and the migration file is reviewed. If you approve the tables, it also passes on staging with the Phase A tests unchanged.

## Phase C: move the 10 remaining agents

Six agents have a Claude prompt and four have only rules or parameters. Move them lowest risk first, one pull request per agent, so a problem is always traceable to one change.

| Order | Agent | Code | Change | Extra check |
| --- | --- | --- | --- | --- |
| 1 | Business profile inference | `lib/client-portals/business-profile.ts` | Prompt from config | Output shape unchanged |
| 2 | AI Audit narrative writer | `lib/ai-audit/narrative.ts` | Prompt from config | Report text still builds from findings |
| 3 | AI Audit agent | `lib/ai-audit/agent.ts` | Prompt from config | Outreach scripts default to human approval |
| 4 | AI Product Agent | `lib/client-portals/ai-products.ts` | Prompt from config | JSON still validates; industry generator fallback kept |
| 5 | AI Content Agent | `lib/client-portals/ai-content.ts` | Prompt from config | Image and video keys still resolve |
| 6 | Content Studio video AI | `lib/content-studio/video-ai.ts` | Prompt and model from config | Model goes through the LLM factory |
| 7 | Ad image creative | `components/ai-ads/ad-image.ts` | Parameters (themes, icons) | Output identical with defaults |
| 8 | Instant Ad Builder niche agent | `components/ai-ads/niches.ts` | Parameters (niche templates) | Output identical with defaults |
| 9 | AI Employee (Sales / ROAS) | `components/ai-ads/employee.ts` | Parameters (target ROAS, budget, thresholds) | Proposals still need owner approval |
| 10 | AI Sales Agent | `components/pipeline/agent.ts` | Parameters (Policy Gate settings) | Read-only first; editable only after the tier gate is verified |

**Pattern for the six prompt agents**

1. Move the built-in prompt into a named constant.
2. Call the loader with the agent slug and that constant as the default.
3. Take the model from the loaded version instead of the environment variable.
4. Record the run through the store interface.
5. Run the six Phase A tests against the agent.

**Pattern for the four parameter agents**

1. Define a typed parameter schema whose defaults equal today's constants.
2. Validate on save and reject out-of-range values, such as a negative budget.
3. Return the defaults when nothing is published, so behavior is unchanged.

**The Content Studio LLM factory** is not moved as an agent. Show it in the Connectors tab as a shared connector, and keep the OpenAI, Gemini and fal.ai keys as secret references, not values in config.

Done when all 12 agents pass the template tests and an admin edit to any of them takes effect on its next run.

## Phase D: owners, spend caps and scheduler

These three can start once Phase A passes. They do not depend on the other agents being moved.

**Owners**

- Publish is disabled for an agent until its owner field is filled.
- You name one owner per agent. Until then, agents keep running on their live version; only new publishes are held.
- The Review tab lists agents with no owner first.

**Spend caps**

- Two settings: a monthly cap per agent and a global monthly ceiling.
- Before each model call, add up the month's cost for that agent from its run records. At the cap, an agent with a built-in fallback uses it; any other returns a clear "cap reached" result instead of calling the model.
- Tests and improvement runs count against the same cap, so they cannot run up cost unseen.
- The Performance tab shows spend against the cap and flags it at 80 percent.

**Scheduler**

The platform cron tick is fine as a trigger, but it needs rules so a late or overlapping tick cannot cause a double or missed run:

1. The tick route is protected by a secret header, not an admin session.
2. Each tick selects schedules that are enabled and due.
3. A schedule takes a lock with an expiry before it runs, so two overlapping ticks run it once.
4. After a run, store last run, next run and status.
5. If ticks were missed, run once, not once per missed slot.
6. After a set number of failures, disable the schedule and flag it on the dashboard.
7. Skip everything when the master switch or the agent's own kill switch is off.

Tests: two ticks fired together produce one run; a tick that arrives late produces one run; a paused agent is skipped.

Done when an unowned agent cannot be published, a capped agent stops calling the model, and the scheduler tests pass.

## Shipping and decisions needed

Nothing is committed yet, so the first step is to review what exists, then ship in small pieces.

1. **Review the working copy.** Read the full diff and run `git status`. The earlier scan covered tracked files only, so new files from this feature could be untracked and easy to leave out of a commit.
2. **Branch.** Move the work to one feature branch, never directly to the main branch.
3. **Commit in pieces.** Commit the base feature first (registry, config tabs, loader, Create Ad and Promote), then one commit per item in Phases A to D.
4. **One pull request per agent in Phase C,** each with its template tests passing in CI.
5. **Check every diff for three things:** no secrets or keys, no change to any built-in prompt text (the parity test proves this), and no migration run automatically.
6. **Merge in order:** A, then B steps 1 and 2 together with D, then C, then B steps 3 and 4 after you approve the tables.

Decisions I need from you:

- [ ] Storage: stay on documents, move everything to tables, or the hybrid (suggested).
- [ ] DDL: who applies the migration, and is a staging copy of the project available?
- [ ] Owner name for each of the 12 agents.
- [ ] Monthly spend cap per agent and a global ceiling, as amounts.
- [ ] Scheduler: the cron interval your platform allows, and how many failures disable a schedule.
- [ ] AI Sales Agent: should its Policy Gate settings become editable, or stay read-only?
