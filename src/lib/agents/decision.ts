// The Decision model of an AI agent: what happens when its main model cannot answer (quota used up, a rate limit, a refused key, a
// timeout, a server error). Instead of waiting for someone to switch models by hand, the call moves on to the next model in the agent's
// chain, in order, and the model that failed is left alone for a few minutes (a cooldown) so the next calls go straight to one that works.
// OmniRoute (Admin > OmniRoute) stays the last route after the chain. Nothing here loops: every model in the chain is tried once per call.
//
// The chain is either automatic (every other provider that has a key: Claude and OpenAI) or one an admin wrote on the agent's Decision tab.
// The cooldowns are kept in memory per server process and expire on their own, so a model that recovers is used again without anyone
// doing anything. Server only.

import { DEFAULT_MODELS } from "./defs";
import { agentApiKey, lmSettings, openaiSettings, PROVIDERS, providerApiKey, providerFor, type Provider } from "./keys";
import { getDecision } from "./store";
import type { DecisionStep } from "./types";

export interface ResolvedStep extends DecisionStep { key: string }

/** The default model for a provider when a step leaves the model empty. */
export function defaultModelFor(provider: Provider): string {
  if (provider === "openai") return openaiSettings().model;
  if (provider === "lmstudio") return lmSettings().model;
  return DEFAULT_MODELS[0];
}

// ─── Cooldowns ───────────────────────────────────────────────────────────────────────────────────────

interface Down { until: number; why: string; at: number }
const down = new Map<string, Down>();
const ANY_MODEL = "*";
const k = (provider: string, model: string) => `${provider}:${model}`;

/** How long a failure keeps a model out of use. A refused key lasts longest (it will not fix itself); a hiccup the shortest. 0 = not a model problem. */
export function cooldownMs(reason: string, minutes: number): number {
  const m = Math.max(1, Math.min(240, Math.round(minutes) || 10));
  if (reason === "401" || reason === "403") return Math.max(m, 30) * 60_000;
  if (reason === "429") return m * 60_000;
  if (reason === "timeout" || reason === "network" || reason === "408" || /^5\d\d$/.test(reason)) return Math.min(m, 2) * 60_000;
  return 0;
}

/** A call to this model failed for `reason` (an HTTP status as text, "timeout" or "network"). A refused key rests the whole provider. */
export function noteFailure(provider: string, model: string, reason: string, minutes = 10, now = Date.now()): void {
  const ms = cooldownMs(reason, minutes);
  if (!ms) return;
  const wholeProvider = reason === "401" || reason === "403";
  down.set(k(provider, wholeProvider ? ANY_MODEL : model || ANY_MODEL), { until: now + ms, why: reason, at: now });
}

export function isCoolingDown(provider: string, model: string, now = Date.now()): boolean {
  for (const key of [k(provider, model), k(provider, ANY_MODEL)]) {
    const d = down.get(key);
    if (d && d.until > now) return true;
    if (d) down.delete(key);
  }
  return false;
}

export interface Cooling { provider: string; model: string; why: string; untilMs: number }
export function coolingNow(now = Date.now()): Cooling[] {
  const out: Cooling[] = [];
  for (const [key, d] of down) {
    if (d.until <= now) { down.delete(key); continue; }
    const i = key.indexOf(":");
    out.push({ provider: key.slice(0, i), model: key.slice(i + 1), why: d.why, untilMs: d.until });
  }
  return out;
}

/** Forget every cooldown (an admin has fixed the key or added credit and wants the model back at once). Returns how many were cleared. */
export function clearCooldowns(provider?: string): number {
  let n = 0;
  for (const key of [...down.keys()]) if (!provider || key.startsWith(`${provider}:`)) { down.delete(key); n++; }
  return n;
}

// ─── The chain ─────────────────────────────────────────────────────────────────────────────────────

/** The key a step uses: the agent's own key when the step stays on the agent's provider, else the provider's shared key. Empty means "cannot be used". */
function stepKey(slug: string, provider: Provider): string {
  return provider === providerFor(slug) ? agentApiKey(slug) : providerApiKey(provider);
}

/** The steps to try after the agent's main model, in order, each with a key, none cooling down, none the main model itself. Empty when the Decision model is off. */
export function decisionSteps(slug: string, mainModel = "", now = Date.now()): ResolvedStep[] {
  let d;
  try { d = getDecision(slug); } catch { return []; }
  if (!d.enabled) return [];
  const main = providerFor(slug);
  const raw: DecisionStep[] = d.mode === "custom" ? d.steps : (["claude", "openai"] as Provider[]).filter((p) => p !== main).map((p) => ({ provider: p, model: "" }));
  const seen = new Set<string>();
  const out: ResolvedStep[] = [];
  for (const s of raw) {
    if (!(s.provider in PROVIDERS)) continue;
    const model = s.model.trim() || defaultModelFor(s.provider);
    const id = k(s.provider, model);
    if (seen.has(id) || (s.provider === main && model === mainModel)) continue;
    seen.add(id);
    const key = stepKey(slug, s.provider);
    if (!key || isCoolingDown(s.provider, model, now)) continue;
    out.push({ provider: s.provider, model, key });
  }
  return out;
}

/** What the admin screen shows for one agent: the setting, the chain as it is now, which providers have keys, and what is cooling down. */
export function decisionView(slug: string, now = Date.now()) {
  const d = getDecision(slug);
  const main = providerFor(slug);
  const ready = Object.fromEntries((Object.keys(PROVIDERS) as Provider[]).map((p) => [p, Boolean(stepKey(slug, p))])) as Record<Provider, boolean>;
  return {
    config: d,
    main: { provider: main, label: PROVIDERS[main].label },
    providers: (Object.keys(PROVIDERS) as Provider[]).map((p) => ({ id: p, label: PROVIDERS[p].label, ready: ready[p], defaultModel: defaultModelFor(p) })),
    effective: decisionSteps(slug, "", now).map((s) => ({ provider: s.provider, label: PROVIDERS[s.provider].label, model: s.model })),
    cooling: coolingNow(now).map((c) => ({ ...c, label: PROVIDERS[c.provider as Provider]?.label ?? c.provider })),
  };
}
