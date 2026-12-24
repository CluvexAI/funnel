# Ruflo × CluvexFunnel: integration plan

Date: 23 December 2026. Status: plan only. No code in either project was changed.

## 1. Goal and scope

| Surface | Who | What it does |
|---|---|---|
| **Tool Library → AI Coding Agent** | Resellers and the Company | AI coding, application building, software making. Nothing else. |
| **Admin panel → Ruflo** (`/control/ruflo`) | Admins only | Everything else in Ruflo: agents, swarms, settings, memory, providers, Claude Code connection, limits, logs. |

White-label client accounts get neither in the first release.

## 2. What exists today

### 2.1 CluvexFunnel (`E:\Adoll\cluvexfunnel`)

- Next.js 16, React 19, InsForge backend. Read `node_modules/next/dist/docs/` before writing code (`AGENTS.md`).
- The AI Coding Agent is **only a "Coming soon" card** (`src/lib/tool-library/catalogue.ts`, `status: "soon"`, no `href`). There is no page, API or library for it.
- Access control already in place and to be reused:
  - `ownerRoute` / `adminRoute` (`src/lib/workspace-guard.ts`, `src/lib/admin/route.ts`)
  - per-reseller tool switches and quotas (`src/lib/admin/access.ts`)
  - credits with charge and refund (`src/lib/credits/meter.ts`)
  - audit log (`src/lib/admin/audit.ts`), encryption at rest (`src/lib/security/secrets.ts`)
  - the sign-in gate (`src/proxy.ts`)
- Admin already has an "AI agents" section (`/control/agents`). It configures Cluvex's own business agents and is separate from Ruflo. Keep them apart.
- Precedents for attached services: Dograh (AI Voice) and wacrm (WhatsApp) run as their own apps, started by a supervisor and shown in a frame.

### 2.2 Ruflo (`E:\Adoll\ruflo`, v3.88.1)

| Part | Path | Relevance |
|---|---|---|
| **Coding agent service** (local addition) | `ruflo/src/coding-agent/` | The engine for the Tool Library tool. Express router on the Claude Agent SDK. Its 26 tests pass. |
| **Coding agent web UI** (local addition) | `ruflo/src/ruvocal/src/routes/coding-agent/` | Chat, file tree, Monaco editor, terminal, preview, Git and Cloudflare publish (Svelte). |
| **Claude connection page** (local addition) | `ruflo/src/ruvocal/src/routes/claude/` | Connects the Claude Code sign-in and matches the account email. |
| Orchestration CLI and MCP tools | `v3/@claude-flow/cli/` | Agents, swarm, hive-mind, tasks, workflows, memory, config, sessions, providers, hooks, plugins. The engine for the admin panel. |
| Chat UI and MCP bridge | `ruflo/src/ruvocal/`, `ruflo/docker-compose.yml` | General chat app. Not to be exposed to resellers. |

**Commit risk.** `ruflo/src/coding-agent/`, the two web routes and `claudeAgent*.ts` are **untracked in Git**, and several other files are modified. A clean-up or an upstream update could lose them. Commit them to a branch before anything else.

### 2.3 What the coding agent already does

`POST /run` (streams newline-delimited JSON: `session`, `text`, `tool`, `changes`, `done`, `error`), `/files`, `/tree`, `/file`, `/assist` (autocomplete and inline edit), `/terminal`, `/project`, `/folders`, `/git`, `/site`, `/deploy`, `/auth/status|connect|disconnect`, `/v1/chat/completions`.

Protections present: bearer token, path containment with symlink resolution, `.env` and `.git` blocked, plan (read-only) mode, private-address refusal for web fetch, user settings and MCP servers ignored by the SDK.

### 2.4 Why it cannot be exposed to resellers as it is

| # | Gap | Where | Effect |
|---|---|---|---|
| G1 | One shared token, one workspace, one session list | `router.js` | Resellers would see and edit each other's files. |
| G2 | Terminal is not limited to the workspace; `server.js` turns it on by default | `terminal.js`, `server.js` | Full command access to the server. |
| G3 | Folder browsing and switching are on by default | `server.js`, `project.js` | A user can open other folders on the machine. |
| G4 | Git push/clone and Cloudflare deploy use the machine's own credentials | `github.js`, `cloudflare.js` | A reseller would publish with your accounts. |
| G5 | Database check connects to any host given | `database.js` | Probing of your internal network. |
| G6 | Runs on the machine's claude.ai login by default | `agent.js`, `assist.js` | Not allowed for serving other people (section 3). |
| G7 | `requireEmailCheck: true` blocks every request unless a claude.ai subscription is verified, even in API-key mode | `router.js`, `claude-auth.js`, `server.js` | Reseller mode would stay locked. |
| G8 | One process-wide API key and Claude config folder; the whole server environment is passed to the agent | `agent.js` `environment()` | No per-tenant keys or session separation; secrets sit in the agent's environment. |
| G9 | Token use and cost are not returned | `agent.js` `done` event | Credits cannot be billed by use. |
| G10 | Sessions and the running count live in memory; limit of 2 concurrent runs | `router.js` | Lost on restart; no queue. |
| G11 | The Ruflo web app has no sign-in in the current setup | `docker-compose.yml` notes this | It must never be published to the internet. |

## 3. Claude authentication: a decision that shapes the design

Anthropic's Agent SDK documentation says that, unless previously approved, third-party developers may not offer claude.ai login or rate limits in their products, and should use API keys ([overview](https://code.claude.com/docs/en/agent-sdk/overview)).

So there are two separate modes:

| Mode | Who | Credential |
|---|---|---|
| **Owner mode** | You, the machine owner, on your own computer or private server | Your Claude subscription through Claude Code, confirmed by email (admin panel). |
| **Product mode** | Resellers, and any user other than the subscription owner | An Anthropic API key: the platform key (billed in Cluvex credits) or the reseller's own key (encrypted). |

"Email verification" in Ruflo today means: you sign in on claude.ai in a browser on the server machine, and the app checks that the address you typed matches the one `claude auth status` reports. No code is emailed by Ruflo. To add an emailed code, require Cluvex's own 6-digit mail (`sendAccountEmail`, same rules as `src/lib/auth/admin-otp.ts`) before an admin may connect or disconnect.

## 4. Target architecture

```
Browser
  │  Cluvex session cookie only (no Ruflo tokens ever reach the browser)
  ▼
CluvexFunnel (control plane)
  ├─ /ai-coding-agent          ownerRoute + tool switch + credits
  │     /api/ai-coding/*  ───────────────┐
  └─ /control/ruflo/*          adminRoute + audit
        /api/control/ruflo/* ───────┐    │
                                    │    │   private network, service tokens
                        ┌───────────▼─┐ ┌▼───────────────────────────┐
                        │ Ruflo Admin │ │ Coding Runner              │
                        │ ruflo MCP   │ │ (coding-agent, multi-tenant)│
                        │ over HTTP   │ │  one sandbox per workspace  │
                        │ Company only│ │  /projects/<ws>/<project>   │
                        └──────┬──────┘ └────────────┬───────────────┘
                               │ agent definitions    │
                               └──► published to Cluvex ──► sent with each run
```

Decisions:

1. **Native React screens in Cluvex**, not an iframe of the Ruflo web app. A frame would bring in Ruflo's chat, models, MCP and settings screens, which breaks the "coding only" requirement and has no sign-in. Use the Svelte pages as the behaviour reference.
2. **Cluvex is the only public door.** Both Ruflo services listen on loopback or a private network.
3. **The workspace comes from the signed-in account**, never from the request (same rule as AI Voice and WhatsApp).
4. **Admin owns agent definitions; the runner executes them.** Ruflo's `agent_spawn` and swarm tools record and coordinate; they do not edit files. For coding, pass published definitions to the Claude Agent SDK as subagents, so that "multiple AI agents" do real work.

## 5. Phase 0: preparation

1. Branch and commit the untracked Ruflo work. Keep your changes on your own fork or branch so upstream updates can be merged.
2. Confirm `ruflo/src/coding-agent/.env` stays ignored (it is today).
3. Run locally in owner mode and click through the existing UI once, to record expected behaviour.
4. Build the Ruflo CLI (`v3/@claude-flow/cli` had no built output when checked) or pin a published `ruflo` version.
5. Confirm the request path and token header of `ruflo mcp start -t http` (token support is in `mcp-server.ts`).
6. Agree the decisions in section 12.

**Done when:** the branch exists and the current agent runs a task end to end.

## 6. Phase 1: make the runner safe for more than one user

Changes in `ruflo/src/coding-agent/`.

| Task | Detail |
|---|---|
| Tenant context (G1) | Each request carries a short-lived signed assertion from Cluvex: `{ws, userId, projectId, mode, limits, exp}`, HMAC with `CODING_RUNNER_SECRET`. The runner derives the folder from it. Ignore any path in the body. |
| Projects layout | `PROJECTS_ROOT/<ws>/<projectId>/`. `ws` is validated like `safeWs`. |
| Disable for tenants (G2, G3, G4, G5) | `allowTerminal`, `allowProjectSwitch`, `allowPublish` all false; `/folders`, `/project` POST, `/git`, `/deploy`, `/v1/chat/completions`, `/auth/*` not mounted; database save without the network check. |
| Auth mode (G6, G7) | `auth: "api-key"`, `requireEmailCheck: false` for tenants. Owner mode is a separate configuration. |
| Per-run environment (G8) | Add an `env` option to `runAgent` and `assist`: that tenant's key, its own `CLAUDE_CONFIG_DIR` and `HOME`, and no other server variables. |
| Usage (G9) | Add `usage` and `total_cost_usd` from the SDK result message to the `done` event, including on failure. |
| State and queue (G10) | Store session ids per project; per-workspace limit of 1 run, global limit set by server size, with a queue position event. |
| Limits | `maxTurns`, a run time limit, project disk quota, file count. |
| Isolation | One container per active workspace (non-root, read-only root, dropped capabilities, memory, CPU and process limits, only that project mounted). Use gVisor or a VM if tenants may run commands. Keep the API key outside the sandbox behind a proxy that adds it. See the [secure deployment guide](https://code.claude.com/docs/en/agent-sdk/secure-deployment). |
| Tests | Cross-tenant access refused; expired or forged assertion refused; disabled endpoints return 404; environment holds no platform secrets. |

**Terminal and "run the app".** Leave both off in the first release. File tools plus static preview cover websites and front-end apps. Add them only after container isolation is proven (Phase 5).

**Done when:** two test workspaces cannot reach each other by any endpoint or prompt.

## 7. Phase 2: AI Coding Agent in the Tool Library

### 7.1 New files in Cluvex

| File | Purpose |
|---|---|
| `src/lib/ai-coding/runner.ts` | Runner URL and token, signed assertion, health check (model on `src/lib/whatsapp/wacrm.ts`). |
| `src/lib/ai-coding/store.ts` | Projects and run history per workspace (`ambientDoc`). |
| `src/lib/ai-coding/keys.ts` | Platform or own API key, encrypted with `makeCipher`; never returned to the browser. |
| `src/lib/ai-coding/usage.ts` | Credit hold and settle. |
| `src/lib/ai-coding/supervisor.ts` | Start on first use in local development (model on `src/lib/ai-voice/supervisor.ts`). |
| `src/app/(console)/ai-coding-agent/page.tsx` | The page. |
| `src/components/ai-coding/*` | Project list, chat, tool steps, file tree, editor, diff with Keep/Undo, preview, download. |
| `src/app/api/ai-coding/*` | `status`, `projects`, `projects/[id]/run`, `tree`, `file`, `upload`, `assist`, `export`. All `ownerRoute`. |

The `run` route streams the runner's response through and passes `request.signal`, so Stop works.

### 7.2 Existing Cluvex files to edit

| File | Edit |
|---|---|
| `src/lib/tool-library/catalogue.ts` | `status: "active"`, `href: "/ai-coding-agent"`. |
| `src/lib/tool-library/__tests__/catalogue.test.ts` | It currently asserts "soon"; update. |
| `src/lib/admin/access.ts` | Add `ai-coding-agent` to `TOOLS`, `OFF_BY_DEFAULT` (it spends your API budget), `PAGE_TOOLS` and `API_TOOLS`. |
| `src/proxy.ts` | Add `/ai-coding-agent` to `CONSOLE_PREFIXES` and the reseller `allow` list. |
| `src/lib/__tests__/route-coverage.test.ts` | Add the page and `/api/ai-coding`. |
| `src/lib/white-label/tools.ts` | Keep the entry "soon" for clients; add `/ai-coding-agent` to `CLIENT_DENIED_PAGES`, and `ai-coding-agent` to the key list in `accessFor` so client accounts get it explicitly off. |
| `src/components/apps/tool-visuals.tsx` | Add the card icon if it has none. |
| `src/lib/credits/store.ts` | Price and label for `ai-coding`. |
| `deploy/production.env.example` | New variables (section 10). |

Gate the card with an environment flag (`AI_CODING_ENABLED`) until the pilot passes.

### 7.3 User flow

1. Open Tool Library → AI Coding Agent.
2. New project: blank, website, web app with database, or upload.
3. Describe it. Choose Plan (read only) or Edit.
4. Watch tool steps; review changes; Keep or Undo.
5. Preview in a sandboxed frame (`sandbox="allow-scripts allow-forms allow-modals"`, without `allow-same-origin`).
6. Download as ZIP. Publishing comes in Phase 5.

### 7.4 Keeping it to software work only

- A server-held system instruction: software building only; politely decline anything else. Append it to `DATABASE_RULES`; users cannot edit it.
- Tools limited to file read/write/search. Web access off by default.
- No Ruflo MCP tools in tenant runs.
- A prompt instruction is a strong guide, not a hard barrier. The hard limits are the tool list, the sandbox, the quotas and the run logs.

### 7.5 Credits

Hold an estimate when a run starts (`holdCredits` pattern), settle on actual `total_cost_usd` times your margin, and refund runs that fail before producing output. `holdCredits` words its ledger reason in terms of leads, so give it a reason parameter or add a coding-specific function. With a reseller's own key, charge a flat platform fee or nothing.

**Done when:** a test reseller builds a small app, is charged correctly, and cannot open the tool once the admin switches it off.

## 8. Phase 3: Ruflo control in the admin panel

### 8.1 Ruflo Admin service

Run `ruflo mcp start -t http` on loopback with `RUFLO_MCP_HTTP_TOKEN`, from a dedicated folder (Ruflo keeps state under `.claude-flow/` in its working directory). `src/lib/ruflo/admin-client.ts` calls it with a **fixed allowlist of tool names**. Never build a generic "run any tool or command" endpoint.

### 8.2 Screens

| Screen `/control/ruflo/...` | Controls | Ruflo tools |
|---|---|---|
| Overview | Health, running work, spend | `system_status`, `system_health`, `mcp_status` |
| Agents | Create, edit, stop, logs; role, prompt, model, allowed tools; publish to the coding agent | `agent_spawn`, `agent_list`, `agent_status`, `agent_update`, `agent_terminate`, `agent_logs`, `agent_health` |
| Swarms | Topology, max agents, strategy, consensus | `swarm_init`, `swarm_status`, `swarm_health`, `swarm_shutdown`, `hive-mind_*` |
| Tasks and workflows | Create, assign, cancel, retry; templates | `task_*`, `workflow_*` |
| Memory | Search, view, delete, export | `memory_search`, `memory_list`, `memory_delete`, `memory_export` |
| Settings | Ruflo configuration, providers, routing | `config_get`, `config_set`, `config_list`, `config_reset` |
| Claude Code connection | Status, connect by email, disconnect (owner mode only) | Runner `/auth/status`, `/auth/connect`, `/auth/disconnect` |
| Coding Agent policy | Models, effort, turns, web access, concurrency, prices, system instruction, kill switch | Stored in Cluvex, sent with each run |
| Projects and runs | All tenants' projects, run log, stop a run, delete | Cluvex store and runner |
| Sessions, hooks, plugins | Later: read-only first | `session_*`, CLI |

"All other control of Ruflo" is large (26 CLI commands, well over a hundred tools). Ship the screens above first and add the rest by allowlist as needed. Shell, terminal, plugin install and deployment tools stay off until each is reviewed.

Ruflo's agent execution (`agent_execute`) calls model APIs with its own key, so set a separate, capped key for this service.

### 8.3 Cluvex edits

- `src/lib/nav/registry.ts`: add `{ href: "/control/ruflo", label: "Ruflo" }` to `ADMIN_NAV`.
- `src/components/control/overview.tsx`: add the card.
- New: `src/app/(console)/control/ruflo/*`, `src/app/api/control/ruflo/*` (all `adminRoute`), `src/components/control/ruflo/*`.
- Every change calls `recordAudit`. `/api/control` is already admin-only in `proxy.ts`.

### 8.4 Claude Code connection screen

1. Admin opens the screen; it shows connected or not, the plan, and the confirmed email.
2. Admin passes the emailed Cluvex code, then enters the Claude account email.
3. The runner starts `claude auth login`; the admin approves on claude.ai.
4. The page polls status until verified.

This works when the browser opens on the runner machine (your computer). On a headless server the sign-in step needs testing in Phase 0. Product mode does not need it. Disconnect only forgets the confirmation in the app; it does not sign Claude Code out on that machine.

**Done when:** every action is admin-only and audited, and a reseller session gets 401 or 403 on all of them.

## 9. Phase 4: connect admin agents to the coding agent

1. An agent definition in Cluvex: `name, description, prompt, model, tools[], version, status`.
2. Seed from useful definitions in `ruflo/.claude/agents/` (coder, reviewer, tester, architect). Review each; many assume shell and MCP access.
3. Publish makes a version live. Cluvex sends live definitions with each run.
4. `runAgent` passes them as SDK subagents and enables the subagent tool.
5. Server rule: a definition's tools are intersected with the run's allowed tools, and the guard hook applies to subagent calls too. Test this.
6. Show which subagent did each step, and count its cost.

**Done when:** publishing a "reviewer" agent in admin changes what a reseller's next run can delegate to.

## 10. Configuration

| Variable | Where | Purpose |
|---|---|---|
| `AI_CODING_ENABLED` | Cluvex | Feature flag |
| `CODING_RUNNER_URL`, `CODING_RUNNER_TOKEN`, `CODING_RUNNER_SECRET` | Cluvex and runner | Address, service auth, assertion signing |
| `AI_CODING_ANTHROPIC_API_KEY` | Key proxy or runner | Platform key, with a spend limit set at the provider |
| `AI_CODING_KEY_SECRET` | Cluvex | Encrypting reseller keys |
| `PROJECTS_ROOT` | Runner | Tenant project storage |
| `RUFLO_ADMIN_URL`, `RUFLO_MCP_HTTP_TOKEN` | Cluvex and admin service | Admin control |
| `AGENT_AUTH`, `AGENT_TERMINAL=0`, `AGENT_PROJECT_SWITCH=0`, `AGENT_PUBLISH=0` | Runner | Safe defaults. `server.js` currently treats anything but `"0"` as on. |

Production adds runner and admin containers with no public ports, a volume for projects with backups, and CI for the runner tests. Cluvex currently expects one instance (`doc-store.ts`), so keep run history small there and move it to real InsForge tables with row-level security before scaling.

## 11. Phase 5 and release

Later features, each behind its own switch: run and test commands in the sandbox; live preview server on a separate domain; GitHub with each tenant's own authorisation; deploy with each tenant's own Cloudflare token.

Release order:

1. Owner only, local.
2. Admin screens.
3. Two internal test resellers.
4. A small paid pilot.
5. General availability, still off by default per reseller.

Rollback: turn off `AI_CODING_ENABLED` or the reseller switch. Project files remain.

### Test checklist

- [ ] Workspace A cannot read, list or resume anything of B
- [ ] Path traversal, symlink, `.env` and `.git` attempts refused
- [ ] Prompts asking to read server files or secrets fail
- [ ] Terminal, folder, git and deploy endpoints absent for tenants
- [ ] No service token or API key in any browser response
- [ ] Switched off, held, expired and client accounts refused
- [ ] Credits: success, failure, stop, restart mid-run
- [ ] Preview cannot read the Cluvex session
- [ ] Every admin action appears in the audit log
- [ ] `npx tsc --noEmit -p .` and Vitest pass; runner `node --test` passes

## 12. Decisions for you

| Question | Recommendation |
|---|---|
| Who pays for reseller model use? | Platform key billed in credits; own key optional. |
| May resellers run commands in the first release? | No. |
| Native screens or frame the Ruflo UI? | Native screens. |
| May white-label clients use it? | Not in the first release. |
| Where does the runner live? | A separate machine or VM from Cluvex and InsForge. |

## 13. Not verified

- Ruflo's admin MCP tools were identified from their source names. Their inputs, outputs and behaviour over HTTP were not exercised.
- The web UI and a live model run were not tried; only the coding agent's unit tests were run.
- Claude sign-in on a headless server was not tested.
- Passing subagent definitions through the installed Agent SDK version needs a short trial before Phase 4.
- Check Anthropic's current commercial terms before selling the tool.
