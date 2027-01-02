// "Ask this agent": send one message to an agent from the admin screen and read its reply, the way a playground does. The reply comes from the
// agent's own provider (Claude, OpenAI or LM Studio), its own key, model and prompt (rules, duties, files, guardrails), and the OmniRoute backup
// when it is set up. Unlike a test case there is nothing to pass or fail: it shows the reply, which model answered, and what it cost.
// Tools are not offered here, so asking can never change anything. The call is logged as a test run (it counts toward the spend cap).
// Server only.

import { CLAUDE_API_URL, costUsd } from "./model";
import { agentApiKey, agentCanCall, PROVIDERS, providerFor } from "./keys";
import { ENGINE_HEADER, MODEL_HEADER, modelFetch, PROVIDER_ENGINE } from "./provider";
import { promptForVersion, recordAgentRun } from "./runtime";
import { FALLBACK_RUNNERS } from "./testing";
import { capStatus, draftVersion, getAgent, liveVersion } from "./store";

import { MAX_ASK_CHARS } from "./ask-limits";
export { MAX_ASK_CHARS };

export interface AskResult {
  /** What the agent answered; empty when it could not. */
  reply: string;
  /** Why there is no reply, in words an admin can act on. */
  error: string;
  /** "model": a model answered. "fallback": the agent's built-in path (no model reachable). "none": nothing answered. */
  mode: "model" | "fallback" | "none";
  provider: string;
  providerLabel: string;
  model: string;
  /** The model that actually answered, when the OmniRoute backup did. */
  backupModel: string;
  /** Which backup answered: the agent's Decision chain ("provider") or OmniRoute. Empty when the main model answered. */
  backupVia?: "" | "provider" | "omniroute";
  version: number | null;
  which: "draft" | "live";
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  latencyMs: number;
}

/** What an ask reports while it runs (streaming): the steps, then the reply as it is written. */
export type AskEvent =
  | { type: "status"; step: "checking" | "waiting" | "writing"; text: string; at: number }
  | { type: "start"; provider: string; providerLabel: string; model: string; version: number | null; which: "draft" | "live" }
  | { type: "text"; delta: string }
  | { type: "usage"; tokensIn: number; tokensOut: number };
export type AskOutcome = { ok: true; result: AskResult } | { ok: false; error: string; status: number };

/** The message a provider's error body carries (Anthropic and OpenAI both use error.message). */
export function apiMessage(text: string): string {
  try {
    const j = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
    const m = typeof j.error === "string" ? j.error : j.error?.message ?? j.message;
    if (m) return String(m).slice(0, 300);
  } catch { /* not JSON */ }
  return text.replace(/\s+/g, " ").trim().slice(0, 200);
}

export const reasonFor = (status: number, label: string, detail: string): string => {
  const base = status === 401 || status === 403 ? `${label} refused the key (${status}). Check the agent's API key on its Connectors tab.`
    : status === 404 ? `${label} does not know that model (404). Check the model name on the Role tab.`
    : status === 429 ? `${label} says the rate or quota limit was reached (429). Try again later or check the account's billing.`
    : status >= 500 ? `${label} had a problem on its side (${status}). Try again in a moment.`
    : `${label} refused the request (${status}).`;
  return detail ? `${base} ${detail}` : base;
};

export async function askAgent(slug: string, input: { message: string; which?: "draft" | "live" }, deps: { fetchImpl?: typeof fetch; now?: () => number; onEvent?: (e: AskEvent) => void } = {}): Promise<AskOutcome> {
  const emit = (e: AskEvent) => { try { deps.onEvent?.(e); } catch { /* a closed stream never stops the ask */ } };
  const agent = getAgent(slug);
  if (!agent) return { ok: false, error: "That agent doesn't exist.", status: 404 };
  const message = input.message.replace(/\r\n/g, "\n").trim();
  if (!message) return { ok: false, error: "Type a message for the agent.", status: 400 };
  if (message.length > MAX_ASK_CHARS) return { ok: false, error: `Keep the message under ${MAX_ASK_CHARS} characters.`, status: 400 };
  const which: "draft" | "live" = input.which === "live" ? "live" : draftVersion(slug) ? "draft" : "live";
  const version = which === "live" ? liveVersion(slug) : draftVersion(slug) ?? liveVersion(slug);
  if (!version) return { ok: false, error: "This agent has no version to ask.", status: 404 };

  const provider = providerFor(slug);
  const label = PROVIDERS[provider].label;
  const now = deps.now ?? Date.now;
  const base: AskResult = { reply: "", error: "", mode: "none", provider, providerLabel: label, model: version.model, backupModel: "", version: version.n, which, tokensIn: 0, tokensOut: 0, costUsd: 0, latencyMs: 0 };

  // A rules-based agent (or the ad drawer) has no model to ask: show its built-in answer when it has one.
  if (agent.cls === "C" || version.model === "—" || version.maxTokens <= 0) {
    const run = FALLBACK_RUNNERS[slug];
    if (run) return { ok: true, result: { ...base, mode: "fallback", model: "", reply: run(message) } };
    return { ok: true, result: { ...base, model: "", error: "This agent runs on rules and does not call a model, so there is nothing to ask. Use the test suite to check it." } };
  }
  if (capStatus(slug, now()).stoppedBy) return { ok: true, result: { ...base, error: "This agent's monthly spend cap has been reached. Raise it on the Performance tab to ask again." } };
  if (!deps.fetchImpl && !agentCanCall(slug)) {
    return { ok: true, result: { ...base, error: `No ${label} key is set for this agent. Add one on its Connectors tab, in the Shared connector library, or as ${PROVIDERS[provider].env} on the server.` } };
  }

  let wrote = false;
  const started = now();
  emit({ type: "start", provider, providerLabel: label, model: version.model, version: version.n, which });
  emit({ type: "status", step: "waiting", text: `Sent to ${label} (${version.model}); waiting for the first words…`, at: now() - started });
  const body = { model: version.model, max_tokens: Math.min(version.maxTokens || 1000, 2000), system: promptForVersion(slug, version, message), messages: [{ role: "user", content: message }], ...(deps.onEvent && provider === "claude" ? { stream: true } : {}) };
  let res: Response;
  try {
    res = await (deps.fetchImpl ?? modelFetch(slug, { budgetMs: 60_000, noTools: true }))(CLAUDE_API_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": agentApiKey(slug), "anthropic-version": "2023-06-01" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e) {
    const timeout = (e as { name?: string } | null)?.name === "TimeoutError";
    const error = timeout ? `${label} did not answer within 60 seconds.` : `Could not reach ${label}. Check the server's internet access and the provider's address.`;
    log(slug, message, "", false, { ...base, error, latencyMs: now() - started });
    return { ok: true, result: { ...base, error, latencyMs: now() - started } };
  }
  const latencyMs = now() - started;
  if (!res.ok) {
    const error = reasonFor(res.status, label, apiMessage(await res.text().catch(() => "")));
    log(slug, message, "", false, { ...base, error, latencyMs });
    return { ok: true, result: { ...base, error, latencyMs } };
  }
  let j: { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
  if ((res.headers.get("content-type") ?? "").includes("text/event-stream")) {
    // The model streams: pass each piece on as it arrives.
    j = await readClaudeStream(res, (d) => { if (!wrote) { wrote = true; emit({ type: "status", step: "writing", text: "Writing the reply…", at: now() - started }); } emit({ type: "text", delta: d }); });
  } else {
    j = (await res.json().catch(() => ({}))) as typeof j;
    // Not streamed (another provider, or the OmniRoute backup answered): the whole reply arrives at once.
    const whole = (j.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    if (whole) { emit({ type: "status", step: "writing", text: "Reply received (this provider answers all at once).", at: now() - started }); emit({ type: "text", delta: whole }); }
  }
  const reply = (j.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("").trim();
  const answeredBy = res.headers.get(ENGINE_HEADER);
  const backup = answeredBy === "omniroute-backup" || answeredBy === PROVIDER_ENGINE;
  const backupModel = backup ? res.headers.get(MODEL_HEADER) ?? "" : "";
  const backupVia = backup ? (answeredBy === PROVIDER_ENGINE ? "provider" : "omniroute") : "";
  const tokensIn = Number(j.usage?.input_tokens) || 0, tokensOut = Number(j.usage?.output_tokens) || 0;
  const cost = costUsd(backupModel || version.model, tokensIn, tokensOut);
  const result: AskResult = { ...base, reply, error: reply ? "" : "The model answered with no text.", mode: reply ? "model" : "none", backupModel, backupVia, tokensIn, tokensOut, costUsd: cost, latencyMs };
  emit({ type: "usage", tokensIn, tokensOut });
  log(slug, message, reply, !!reply, result);
  return { ok: true, result };
}

/** Writes the call to the run log as a test call: visible, and counted toward the cap, but never mixed into the agent's real runs. */
function log(slug: string, input: string, output: string, ok: boolean, r: AskResult): void {
  try {
    recordAgentRun(slug, {
      input: `Ask: ${input}`, output: output || r.error, ok, engine: r.backupModel ? (r.backupVia === "provider" ? PROVIDER_ENGINE : "omniroute-backup") : r.provider === "lmstudio" ? "local" : "claude", model: r.model, ...(r.backupModel ? { backupModel: r.backupModel } : {}),
      tokensIn: r.tokensIn, tokensOut: r.tokensOut, latencyMs: r.latencyMs, costUsd: r.costUsd, outcome: "ask", source: "test",
    });
  } catch { /* logging never blocks the answer */ }
}

/** Reads Claude's event stream (server-sent events): calls onText for every piece of text and returns the message in the shape of a normal reply. */
export async function readClaudeStream(res: Response, onText: (delta: string) => void): Promise<{ content: { type: string; text?: string }[]; usage: { input_tokens: number; output_tokens: number } }> {
  let text = "", tin = 0, tout = 0, buf = "";
  const take = (block: string) => {
    const data = block.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("");
    if (!data || data === "[DONE]") return;
    let e: { type?: string; delta?: { type?: string; text?: string }; message?: { usage?: { input_tokens?: number } }; usage?: { output_tokens?: number; input_tokens?: number }; error?: { message?: string } };
    try { e = JSON.parse(data); } catch { return; }
    if (e.type === "error") throw new Error(e.error?.message ?? "The model stream failed.");
    if (e.type === "message_start") tin = Number(e.message?.usage?.input_tokens) || tin;
    if (e.type === "content_block_delta" && e.delta?.type === "text_delta" && e.delta.text) { text += e.delta.text; onText(e.delta.text); }
    if (e.type === "message_delta") { tout = Number(e.usage?.output_tokens) || tout; if (e.usage?.input_tokens) tin = Number(e.usage.input_tokens); }
  };
  const reader = res.body?.getReader();
  if (!reader) return { content: [], usage: { input_tokens: 0, output_tokens: 0 } };
  const dec = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) { take(buf.slice(0, i)); buf = buf.slice(i + 2); }
  }
  if (buf.trim()) take(buf);
  return { content: text ? [{ type: "text", text }] : [], usage: { input_tokens: tin, output_tokens: tout } };
}
