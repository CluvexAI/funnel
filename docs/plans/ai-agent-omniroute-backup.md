# Implementation plan: OmniRoute backup for every AI agent (v2)

> v2 adds your answers to the open questions: OmniRoute is a hosted service with an API key from the OmniRoute website; there is a new **OmniRoute** page in the Admin dashboard to manage and choose models; OmniRoute takes over on its own when an agent has no key; and `ad-offers` becomes its own agent.

## Goal

Every agent in **Admin > AI agents** gets a backup model route through OmniRoute. There are 19 slugs in `lib/agents/defs.ts` today, and 20 once `ad-offers-agent` is added.

- **The main call fails** (Claude or LM Studio is down, overloaded, rate-limited, times out, or rejects the key): the same request is sent once through OmniRoute.
- **The agent has no main key:** OmniRoute runs as the agent's model by itself.
- **OmniRoute also fails:** the agent uses its built-in fallback, as it does today.

The agent's prompt, parsing, limits and run log don't change. All OmniRoute settings live on one page: **Admin > OmniRoute**.

---

## 1. What exists today

| Area | Where | Notes |
|---|---|---|
| Model call chokepoint | `lib/agents/provider.ts`: `modelFetch(slug)` | Claude requests pass through unchanged. LM Studio requests are translated to OpenAI chat with `toChatRequest` and back. The failover goes here. |
| Keys and providers | `lib/agents/keys.ts` | `Provider = "claude" \| "lmstudio"`. Key lookup order: agent's own key, then connector library, then env var. Keys are encrypted with `makeCipher` (AES-256-GCM). |
| Store | `lib/agents/store.ts` | `providers`, the connector library, `audit(actor, …)` |
| Agent admin UI | `components/control/agents/*` (`tabs-ops.tsx` = Connectors tab, `registry.tsx` = list) | |
| Admin nav | `lib/nav/registry.ts`: `ADMIN_NAV`; `components/control/overview.tsx` cards | The new OmniRoute page is added to both. |
| Admin routes | `app/api/control/agents/route.ts`, `app/api/control/agents/[slug]/route.ts` | The new route copies their admin guard. |
| Skip-when-no-key callers | `if (!apiKey) return builtin;` in about 10 agent files | Without a change, these never reach the backup. |
| Calls that bypass `modelFetch` | `lib/client-portals/ad-offers.ts`, `lib/content-studio/llm.ts`, `lib/agents/improve.ts` (via `callClaude`) | Brought onto `modelFetch`. |

## 2. OmniRoute setup (from your answers)

- **Hosted.** An admin pastes the **API key from the OmniRoute website** and the **base URL** of the OmniRoute endpoint into Admin > OmniRoute. There is no `localhost` default, so an empty URL means "not set up". A self-hosted URL also works if it's entered.
- **Protocol:** OpenAI-compatible:
  - `POST {baseUrl}/chat/completions` with `Authorization: Bearer <key>`
  - `GET {baseUrl}/models` to list the models and combos the account can use
- **Models are chosen in the Admin dashboard,** from the list OmniRoute returns. Admins don't type model names by hand.

> **Check first** against the OmniRoute account and docs: the exact base URL, that `/models` exists and what it returns (models and/or combos), the format of model ids, and whether image inputs pass through. Phase 1 starts with a small spike that does this.

---

## 3. Design

### 3.1 Data (`lib/agents/types.ts`, `lib/agents/store.ts`)

- Add `"omniroute"` to `CONNECTOR_TYPES`. The single OmniRoute connector holds `baseUrl`, the encrypted key (`enc`, `last4`) and nothing else. Models are kept in the section below. Using the connector library means the existing key handling and audit are reused.
- New store section:
  ```ts
  interface OmniRouteSettings {
    enabled: boolean;                 // master switch: OmniRoute backup for all agents (default true once connected)
    models: { id: string; label: string; enabled: boolean }[]; // fetched from /models; admin ticks which are selectable
    modelsAt: number | null;          // when the list was last refreshed
    defaultModel: string;             // used by every agent without its own choice
    tierDefaults?: Partial<Record<"writer" | "judge" | "researcher" | "other", string>>; // optional presets
    lastTest?: { ok: boolean; at: number; latencyMs: number; error?: string };
  }
  interface AgentBackup { enabled: boolean; model: string /* "" = default */; onMissingKey: boolean; by: string; at: number }
  // db.omniroute?: OmniRouteSettings; db.backups?: Record<slug, AgentBackup>
  ```
- **Defaults:**
  - Every agent: `enabled: true`, `model: ""`, and **`onMissingKey: true`**, so OmniRoute works by itself when there is no key.
  - Nothing runs through OmniRoute until a key and URL are saved and `defaultModel` is set.
- Store functions:
  - `getOmniRoute()` / `setOmniRoute(patch, actor)`
  - `getBackup(slug)` / `setBackup(slug, patch, actor)` / `setBackupAll(patch, actor)`
  - each logs an audit entry: `omniroute-set`, `backup-set`, `backup-set-all`
- **Model validation:** a model saved as a default, tier preset or agent choice must be in `models` with `enabled: true`. If the model list is refreshed and a chosen model disappears, the agent falls back to the default and the page shows a warning.

### 3.2 Settings and keys (`lib/agents/keys.ts`)

- Env fallbacks for servers without dashboard setup: `OMNIROUTE_BASE_URL`, `OMNIROUTE_API_KEY`, `OMNIROUTE_DEFAULT_MODEL`. Add the names to `.env.example`, with no values.
- `omniSettings(): { baseUrl, key, source: "connector" | "env" | "none" }`. The connector wins over env. The URL is normalised to end in `/v1` and must be `http(s)://`.
- `backupModelFor(slug)`, in this order:
  1. the agent's own choice
  2. its tier preset
  3. `defaultModel`
  4. `OMNIROUTE_DEFAULT_MODEL`
  5. `""`
- `backupFor(slug): { baseUrl, key, model } | null`. Returns null if:
  - the master switch is off, or this agent's backup is off
  - there is no key, URL or model
- `agentCanCall(slug): boolean` = there is a main key, **or** (`backupFor(slug)` and `onMissingKey`).
- `keyStatus(slug)` gains `backup: { enabled, ready, model, source, last4, reason? }`. The key itself is never returned.

### 3.3 Failover (`lib/agents/provider.ts`)

```
modelFetch(slug)(input, init):
  backup = backupFor(slug)
  if no main key:
       return backup && onMissingKey ? callBackup("missing-key") : callPrimary()   // today's behaviour when no backup
  try   res = await callPrimary(signal = share of caller's time, ~60%)
  catch err → if backup: return callBackup(reason(err)) ?? rethrow err
  if shouldFailOver(res.status) and backup: return (await callBackup(String(res.status))) ?? res
  return res
```

- **`shouldFailOver`:**
  - **yes:** network error, timeout, 401, 403, 408, 429, 500–599, 529
  - **no:** 400, 404, 413, 422 (request bugs; the backup would fail too)
- **`callBackup`:**
  - send `toChatRequest(body, model)` to OmniRoute's `/chat/completions` with Bearer auth
  - translate the answer back to Anthropic shape: `{ content: [{ type: "text", text }], usage: { input_tokens, output_tokens }, stop_reason }`
  - return `null` on failure, so the caller gets the original response or error
- **Time limit:** the caller's own signal still caps the whole call. Inside it, the main call gets about 60% of the time, set with `AbortSignal.any([init.signal, AbortSignal.timeout(share)])`, so the backup has time left.
- **Tagging:** the synthesised Response carries `x-agent-engine: omniroute-backup`, `x-agent-backup-model` and `x-agent-failover-reason` (`missing-key`, `529`, `timeout`, …).
- **Refactor:** pull today's LM Studio code into `chatCompletions(baseUrl, key, anthropicBody, model, signal)`, used by both LM Studio and OmniRoute.
- Still only one retry, with no loop. OmniRoute's own combos handle any further fallback.

### 3.4 Bring every agent onto it

| Change | Files |
|---|---|
| `if (!apiKey) return builtin` becomes `if (!agentCanCall(SLUG)) return builtin`. Still send the main key header when there is one. | `ai-ads/create-ad-server.ts`, `ai-ads/promote-server.ts`, `ai-audit/agent.ts`, `ai-audit/narrative.ts`, `client-portals/ai-content.ts`, `client-portals/ai-products-server.ts`, `client-portals/business-profile.ts`, `content-studio/video-ai.ts`, `seo-geo/ai.ts`, `outreach/lmstudio.ts` |
| **New agent `ad-offers-agent`.** Seed it in `defs.ts` (group B, Claude AI Agents) and switch both direct `fetch` calls to `modelFetch("ad-offers-agent")` plus `openAgentCall`. | `lib/agents/defs.ts`, `lib/agents/seed-files.ts` (if seeds need files), `lib/client-portals/ad-offers.ts` |
| Anthropic branch goes through `modelFetch(slug)`; OpenAI/Gemini branches fail over to OmniRoute via the same `callBackup` helper | `lib/content-studio/llm.ts` |
| Pass `fetchImpl: modelFetch(slug)` and `apiKey: agentApiKey(slug)` | `lib/agents/improve.ts` |
| Check whether each makes an LLM call. If not, mark it `backup: "n/a"` in `defs.ts`, with the reason, so the coverage test accepts it on purpose. | `ai-ads-image`, `ai-employee-roas`, `ai-sales-agent`, `ads-niche-agent` |

**Why `ad-offers` gets its own agent rather than running under `ai-product-agent`:**
- It is a different job (ad offer copy, not portal products).
- With its own slug it gets its own prompt config, run log, cost cap, test cases and backup model.
- Mixing it in would blur the product agent's stats and limits.

### 3.5 Run log and stats

- At each `call.log(...)` site, read `res.headers.get("x-agent-engine")` and log `engine: "omniroute-backup"`, `backupModel` and `failoverReason`. Add `"omniroute-backup"` to the `AgentRun.engine` union.
- `lib/agents/stats.ts`, per agent:
  - backup runs, backup rate and last failover reason
  - cost estimated with `costUsd`, labelled "OmniRoute (estimated)", because OmniRoute prices aren't known locally

### 3.6 Admin dashboard: new **OmniRoute** page

- **Navigation:**
  - add `{ href: "/control/omniroute", icon: "ads", label: "OmniRoute" }` to `ADMIN_NAV` in `lib/nav/registry.ts`, right after "AI agents"
  - add a card to `components/control/overview.tsx`
- **Page:** `app/(console)/control/omniroute/page.tsx`, rendering `components/control/omniroute.tsx`. Use the existing `components/control/ui.tsx` building blocks and the CSS variables (`--accent`, `--bg-panel`, …).

Sections:
1. **Connection.** Base URL and API key fields ("Paste the key from your OmniRoute account; it's encrypted and only the last 4 characters are shown"). Buttons: Save, **Test connection** (sends a one-line prompt and shows latency or the error), Remove key. Status: Connected / Not set up / Last test failed.
2. **Models.** **Refresh models** fetches `GET /models`. A table shows id, label, a checkbox "Available to agents" and the last-refresh time. Search and filter. Only ticked models appear in the dropdowns below.
3. **Default backup model.** A dropdown of the ticked models (required before backup is live). Optional **tier presets**: writer, judge, researcher, other (agents' tiers come from `defs.ts`).
4. **Agents.** One row per agent, 20 in all:
   - agent name
   - main provider and its key status (from `keyStatus`)
   - **Backup on/off**
   - **Model** ("Default (x)" or a specific ticked model)
   - **Use when no key** on/off
   - backup runs and rate in the last 7 days, and the last failover reason
   - a **Test** button

   Bulk actions: **Turn backup on for every agent**, **Reset all to default model**.
5. **Master switch.** "OmniRoute backup for all agents" (on/off), with the audit trail.

- **Agent > Connectors tab** (`tabs-ops.tsx`): a small read-only panel, "Backup model (OmniRoute)". It shows the status and model and links to Admin > OmniRoute, so all settings are managed in one place.
- **Agents registry** (`registry.tsx`): a "Backup" column (Ready / Off / Not set up) that links to the OmniRoute page.
- UI checks before merging:
  - hydration rule: nothing browser-only in the first render
  - the page works with light and dark themes and the accent colours

### 3.7 API

- New file `app/api/control/omniroute/route.ts`, with the same admin guard as `app/api/control/agents/route.ts`.
  - **`GET`:** returns settings (no key, only `last4`), models, agents' backup rows and stats.
  - **`POST` actions:**
    - `save-connection`, `remove-key`, `test-connection`
    - `refresh-models`, `set-models` (ticked list), `set-default`, `set-tier-defaults`
    - `set-agent-backup` (slug, patch), `set-backup-all`, `test-agent`, `set-master`
- All writes are audited. Make sure `lib/__tests__/route-coverage.test.ts` still passes, adding the route to the admin list if it keeps one.

### 3.8 Security

- **Keys:** the OmniRoute key gets the same handling as other keys.
  - It is encrypted at rest and shown only as `last4`.
  - It is never written to run logs, the audit log, versions or API responses.
  - It is never sent to the browser.
- **Requests from the server:**
  - Only admins can set `baseUrl`, and it must use `http(s)`.
  - The test call and `/models` refresh run on the server with a timeout (10 s) and a response size cap.
- **Input checks:**
  - Model ids from `/models` are cleaned (length, allowed characters) before being stored or shown.
  - `set-*` actions only accept models from the ticked list.
- Run the `security-review` skill before merging (API routes, keys, outbound requests).

---

## 4. Tests

New file: `lib/agents/__tests__/backup.test.ts`. Fetch is mocked and store paths point to a temp directory, following `.claude/rules/testing.md`.

1. **Failover on 529:** the backup is called with an OpenAI-shaped body, the Bearer key and the chosen model. The caller gets Anthropic-shaped text and `x-agent-engine: omniroute-backup`.
2. **No failover on 400 or 422:** the backup isn't called.
3. **Network error or timeout:** goes to the backup, and the backup still has time left.
4. **Missing key:** with no main key and the default `onMissingKey: true`, only OmniRoute is called and `agentCanCall` is true. With it off, `agentCanCall` is false and the built-in path runs.
5. **Backup fails too:** the original main response or error is returned.
6. **Switched off:** with the master switch off, the agent's backup off, or no connection, behaviour is exactly as today.
7. **Model resolution:** the agent's choice, then tier preset, then default, then env. A choice that isn't in the ticked list, or has disappeared after a refresh, falls back to the default.
8. **Keys:** encrypted at rest; `GET` and `keyStatus` show only `last4`; no key appears in the run log or audit log.
9. **Route:** non-admins are refused; invalid model or slug returns 400; `refresh-models` stores the cleaned list.
10. **Coverage:** for every `AGENT_SEEDS` slug (now including `ad-offers-agent`), `backupFor(slug)` resolves once a connection and default model exist, unless the slug is marked `n/a`. Future agents are covered automatically.
11. **Existing tests to update:**
    - `keys.test.ts`: the status shape
    - `agents.test.ts` / `template.test.ts`: agent count goes from 19 to 20
    - `wiring.test.ts`: connector types
    - an `ad-offers` test for the new slug

## 5. Rollout

1. **Spike (½ day).** Check the OmniRoute base URL, the `/models` response, model id format and image support against the account's API key. Update §2 if anything differs.
2. **Data and keys.** Store sections, `omniSettings`, `backupFor`, `agentCanCall`, model resolution, tests 4, 7 and 8.
3. **Failover.** The `chatCompletions` helper and the `modelFetch` failover, tests 1–3, 5 and 6.
4. **Agents.** The call sites in §3.4, the new `ad-offers-agent`, run log engine tagging, tests 10 and 11.
5. **Admin.** The API route, the OmniRoute page, nav and overview card, the Connectors tab panel and registry column, test 9.
6. **Stats.** Backup counts, rates and costs.
7. **Final checks:**
   - `npx tsc --noEmit -p .` and `npx vitest run lib/agents lib/client-portals lib/__tests__/route-coverage.test.ts`
   - in the dev server, on Admin > OmniRoute: connect, refresh models, set the default, then:
     - set an invalid Claude key on one agent, run it, and confirm the run log shows `omniroute-backup`
     - remove the key entirely and confirm OmniRoute answers by itself
8. Run `security-review`, then merge.

## 6. Decisions (from your answers)

| Question | Decision |
|---|---|
| Where OmniRoute runs | Hosted. The API key comes from the OmniRoute website; the admin enters the key and URL in Admin > OmniRoute (env vars are an optional fallback). |
| How models are chosen | A new **Admin > OmniRoute** page: fetch the model list, tick the allowed models, set a default and optional tier presets, and choose per agent. |
| Missing main key | OmniRoute works by itself (`onMissingKey` on by default; can be switched off per agent). |
| `ad-offers.ts` | Its own agent, `ad-offers-agent`, for separate config, run log, caps and backup model. |
