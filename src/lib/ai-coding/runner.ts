// Calls to the Ruflo coding runner. Every call carries the service token and a fresh signed assertion. The browser never
// talks to the runner, never sees its address, token or secret, and never names a folder: the workspace comes from the
// signed-in account (see the routes), so one reseller cannot reach another's project.

import { AGENCY_TENANT, signTenant, tenantId, type TenantLimits } from "./assertion";
import { runnerConfig } from "./config";

export class RunnerDown extends Error {
  constructor(message = "The coding agent is not running. Try again in a moment.") {
    super(message);
  }
}

export interface RunContext {
  /** null = the agency's own workspace. */
  ws: string | null;
  userId: string | null;
  projectId: string;
  mode?: "plan" | "edit";
  limits?: TenantLimits;
}

export interface CallOptions { method?: "GET" | "POST" | "PUT"; body?: unknown; signal?: AbortSignal; timeoutMs?: number }

/** One call to the runner. Throws RunnerDown when it cannot be reached; HTTP errors come back as the Response. */
export async function callRunner(ctx: RunContext, path: string, opts: CallOptions = {}): Promise<Response> {
  const cfg = runnerConfig();
  if (!cfg) throw new RunnerDown("The AI Coding Agent is not set up yet. Ask your admin to connect the coding runner.");
  const assertion = signTenant(
    {
      ws: ctx.ws ? tenantId(ctx.ws) : AGENCY_TENANT,
      userId: tenantId(ctx.userId, "owner"),
      projectId: tenantId(ctx.projectId),
      mode: ctx.mode,
      limits: ctx.limits,
    },
    cfg.secret,
  );
  const signals = [opts.signal, opts.timeoutMs ? AbortSignal.timeout(opts.timeoutMs) : undefined].filter((s): s is AbortSignal => !!s);
  try {
    return await fetch(`${cfg.url}/agent${path}`, {
      method: opts.method ?? "GET",
      headers: {
        authorization: `Bearer ${cfg.token}`,
        "x-tenant-assertion": assertion,
        ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: signals.length ? AbortSignal.any(signals) : undefined,
      cache: "no-store",
    });
  } catch (error) {
    // A caller who left is not an outage
    if (opts.signal?.aborted) throw error;
    throw new RunnerDown();
  }
}

/** Is the runner up? Used by the status route; never throws. */
export async function runnerStatus(): Promise<{ up: boolean; running?: number; queued?: number; sandbox?: "off" | "unavailable" | "ready" }> {
  try {
    const res = await callRunner({ ws: null, userId: null, projectId: "status" }, "/status", { timeoutMs: 3000 });
    if (!res.ok) return { up: false };
    const body = (await res.json()) as { running?: number; queued?: number; sandbox?: unknown };
    const sandbox = body.sandbox === "ready" || body.sandbox === "unavailable" ? body.sandbox : "off"; // an older runner has none
    return { up: true, running: body.running, queued: body.queued, sandbox };
  } catch {
    return { up: false };
  }
}
