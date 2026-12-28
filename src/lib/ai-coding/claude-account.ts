// The admin's Claude Code sign-in, kept by the Ruflo coding runner (it runs the `claude auth login` flow on claude.ai on the computer the
// runner runs on). Cluvex only asks the runner for the status and tells it to start or end the sign-in; no password or token is ever
// seen, stored or logged here. The agency's own coding work uses that sign-in; resellers always run on the platform's API key, because a
// claude.ai subscription may not be used to serve other people.

import { callRunner, RunnerDown } from "./runner";

export interface ClaudeAccount {
  /** The runner can manage a sign-in (an older runner, or one with CODING_CLAUDE_LOGIN=0, cannot). */
  available: boolean;
  /** Signed in on claude.ai with the email the admin gave, on a paid plan. */
  connected: boolean;
  /** Only shown once the sign-in is confirmed. */
  email?: string;
  plan?: string;
  /** The platform has an API key, which the agency's runs fall back to while nobody is signed in. */
  apiKey: boolean;
}

export type ClaudeResult<T> = { ok: true; value: T } | { ok: false; error: string; status: number };

// Strict on purpose: the runner puts this address on a command line, so it must be a plain address
export const EMAIL = /^[A-Za-z0-9._+-]{1,64}@[A-Za-z0-9-]{1,63}(\.[A-Za-z0-9-]{1,63}){1,4}$/;

const ctx = { ws: null, userId: null, projectId: "auth" } as const;

async function ask(path: string, method: "GET" | "POST", body?: unknown): Promise<ClaudeResult<Record<string, unknown>>> {
  try {
    const res = await callRunner(ctx, path, { method, body, timeoutMs: 45_000 });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status === 404 || res.status === 503) return { ok: false, error: "This coding agent cannot manage a Claude sign-in. Update it, or check that it is not started with CODING_CLAUDE_LOGIN=0.", status: 503 };
    if (res.status === 429) return { ok: false, error: "Too many sign-in attempts. Wait a minute and try again.", status: 429 };
    if (!res.ok) return { ok: false, error: "The coding agent did not accept that.", status: 502 };
    return { ok: true, value: data };
  } catch (error) {
    return { ok: false, error: error instanceof RunnerDown ? error.message : "The coding agent could not be reached.", status: 503 };
  }
}

export async function claudeStatus(): Promise<ClaudeResult<ClaudeAccount>> {
  const r = await ask("/auth/status", "GET");
  if (!r.ok) return r;
  const v = r.value;
  return {
    ok: true,
    value: {
      available: v.available === true,
      connected: v.verified === true,
      ...(v.verified === true && typeof v.email === "string" ? { email: v.email } : {}),
      ...(v.verified === true && typeof v.plan === "string" ? { plan: v.plan } : {}),
      apiKey: v.apiKey === true,
    },
  };
}

/** Starts the sign-in. It finishes on claude.ai in a browser window on the runner's computer, so the answer is only "started". */
export async function claudeConnect(email: string): Promise<ClaudeResult<{ started: boolean }>> {
  if (!EMAIL.test(email)) return { ok: false, error: "Enter the email address of your Claude account.", status: 400 };
  const r = await ask("/auth/connect", "POST", { email });
  if (!r.ok) return r;
  return r.value.reason === "login-started" ? { ok: true, value: { started: true } } : { ok: false, error: "The sign-in could not be started.", status: 502 };
}

export async function claudeDisconnect(): Promise<ClaudeResult<{ done: true }>> {
  const r = await ask("/auth/disconnect", "POST", {});
  return r.ok ? { ok: true, value: { done: true } } : r;
}
