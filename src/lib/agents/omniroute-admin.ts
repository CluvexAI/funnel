// Admin > OmniRoute: what the page shows and the two calls that reach the OmniRoute server (test the connection, fetch its model list).
// Server only. The API key never leaves the server: the page gets "set or not" and the last four characters.
// The admin chooses the address, so a local one (http://localhost:20128/v1) is allowed; every call has a time limit and a size limit.

import { backupWhyNot, backupModelFor, omniBaseUrl, omniSettings, saveConnectorWithKey, OMNI_ENV } from "./keys";
import { backupAnswer } from "./provider";
import { backupStats } from "./stats";
import { allRuns, cleanModelId, getBackup, getOmniRoute, listAgents, listBackups, listConnectors, MAX_OMNI_MODELS, saveOmniModels, setOmniRoute, type Actor } from "./store";
import { backupTier } from "./defs";
import { OMNI_TIERS } from "./types";

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 2_000_000;

/** Read a response body up to MAX_BYTES; a bigger one is refused rather than held in memory. */
async function boundedText(res: Response): Promise<string | null> {
  const reader = res.body?.getReader();
  if (!reader) return (await res.text()).slice(0, MAX_BYTES);
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel().catch(() => undefined); return null; }
    parts.push(value);
  }
  return Buffer.concat(parts).toString("utf8");
}

/** Model entries from whatever shape the server answers with: { data: [...] }, { models: [...] } or a bare array. Ids that are not clean are dropped. */
export function parseModelList(json: unknown): { id: string; label: string }[] {
  const o = json as { data?: unknown; models?: unknown } | null;
  const list = Array.isArray(json) ? json : Array.isArray(o?.data) ? o!.data : Array.isArray(o?.models) ? o!.models : [];
  const seen = new Set<string>();
  const out: { id: string; label: string }[] = [];
  for (const m of list as unknown[]) {
    const raw = typeof m === "string" ? { id: m } : (m as { id?: unknown; name?: unknown; label?: unknown } | null) ?? {};
    const id = cleanModelId(raw.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label = typeof (raw as { name?: unknown }).name === "string" ? String((raw as { name?: string }).name) : typeof (raw as { label?: unknown }).label === "string" ? String((raw as { label?: string }).label) : id;
    out.push({ id, label: label.slice(0, 120) });
    if (out.length >= MAX_OMNI_MODELS) break;
  }
  return out;
}

export type Fetched = { ok: true; models: { id: string; label: string }[]; latencyMs: number } | { ok: false; error: string; status: number; latencyMs: number };

/** GET {base}/models with the saved key. Never throws; the error text never contains the key. */
export async function fetchOmniModels(env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch): Promise<Fetched> {
  const s = omniSettings(env);
  if (!s.baseUrl) return { ok: false, error: "Save OmniRoute's server address first.", status: 400, latencyMs: 0 };
  if (!s.key) return { ok: false, error: "Save OmniRoute's API key first.", status: 400, latencyMs: 0 };
  const started = Date.now();
  try {
    const res = await fetchImpl(`${s.baseUrl}/models`, { headers: { authorization: `Bearer ${s.key}`, accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: "error" });
    const latencyMs = Date.now() - started;
    if (res.status === 401 || res.status === 403) return { ok: false, error: "OmniRoute refused the API key.", status: 502, latencyMs };
    if (!res.ok) return { ok: false, error: `OmniRoute answered ${res.status}.`, status: 502, latencyMs };
    const text = await boundedText(res);
    if (text === null) return { ok: false, error: "OmniRoute's model list is too large.", status: 502, latencyMs };
    let json: unknown;
    try { json = JSON.parse(text); } catch { return { ok: false, error: "OmniRoute did not answer with a model list. Check the server address (it usually ends in /v1).", status: 502, latencyMs }; }
    const models = parseModelList(json);
    if (!models.length) return { ok: false, error: "OmniRoute's list has no usable models.", status: 502, latencyMs };
    return { ok: true, models, latencyMs };
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    return { ok: false, error: name === "TimeoutError" ? "OmniRoute did not answer in 10 seconds." : "OmniRoute could not be reached. Is it running and is the address right?", status: 502, latencyMs: Date.now() - started };
  }
}

/** Test the connection and remember the result; with `refresh`, replace the model list too (new models start unticked). */
export async function testConnection(actor: Actor, refresh: boolean, env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch) {
  const out = await fetchOmniModels(env, fetchImpl);
  setOmniRoute({ lastTest: { ok: out.ok, at: Date.now(), latencyMs: out.latencyMs, ...(out.ok ? {} : { error: out.error }) } }, actor);
  if (!out.ok) return out;
  if (refresh) saveOmniModels(out.models, actor);
  return out;
}

/** One real call through an agent's backup route, to prove it works. Uses the agent's own settings, so a switched-off agent says why. */
export async function testAgentBackup(slug: string): Promise<{ ok: boolean; model: string; latencyMs: number; error?: string }> {
  const why = backupWhyNot(slug);
  const model = backupModelFor(slug);
  if (why) return { ok: false, model, latencyMs: 0, error: why };
  const started = Date.now();
  const r = await backupAnswer(slug, { system: "Reply with the single word: ok", user: "ok?", maxTokens: 8, temperature: 0 }, "test", 15_000);
  return r ? { ok: true, model: r.model, latencyMs: Date.now() - started } : { ok: false, model, latencyMs: Date.now() - started, error: "OmniRoute did not answer with that model." };
}

/** Save the address and key on the "omniroute" connector. The key is encrypted; an empty key keeps the saved one. */
export function saveConnection(input: { baseUrl: unknown; apiKey?: unknown; clearKey?: boolean }, actor: Actor) {
  const base = omniBaseUrl(input.baseUrl);
  if (!base) return { ok: false as const, error: "The server address must start with http:// or https:// and have no sign-in details or query, for example http://localhost:20128/v1.", status: 400 };
  const c = listConnectors().find((x) => x.type === "omniroute");
  return saveConnectorWithKey({ id: c?.id, type: "omniroute", name: c?.name || "OmniRoute (backup model router)", secretRef: c?.secretRef || OMNI_ENV.key, notes: c?.notes, baseUrl: base, model: c?.model, apiKey: input.apiKey, clearKey: input.clearKey === true }, actor);
}

/** Everything the page shows. No key, only whether one is set. */
export function omniView(now = Date.now()) {
  const o = getOmniRoute();
  const s = omniSettings();
  const runs = allRuns();
  const backups = listBackups();
  return {
    enabled: o.enabled,
    connection: { baseUrl: s.baseUrl, hasKey: !!s.key, keySource: s.source, last4: s.last4, lastTest: o.lastTest ?? null },
    models: o.models, modelsAt: o.modelsAt, defaultModel: o.defaultModel, tierDefaults: o.tierDefaults, tiers: [...OMNI_TIERS],
    agents: listAgents().map((a) => {
      const b = backups[a.slug] ?? getBackup(a.slug);
      return { slug: a.slug, name: a.name, tier: backupTier(a.slug), enabled: b.enabled, model: b.model, onMissingKey: b.onMissingKey, effectiveModel: backupModelFor(a.slug), ready: !backupWhyNot(a.slug), reason: backupWhyNot(a.slug), stats: backupStats(runs.filter((r) => r.agent === a.slug && now - r.at < 30 * 86_400_000)) };
    }),
    totals: backupStats(runs.filter((r) => now - r.at < 30 * 86_400_000)),
  };
}
