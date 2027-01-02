// API keys and the model provider of every agent and AI employee. An admin can connect an agent to its own key (Admin > AI Agents > the
// agent > Connectors), or save one key on a connector in the Shared connector library for every agent that uses it; until then an agent
// uses the key in the server's environment, exactly as before. The provider is per agent: Claude (Anthropic) by default, or LM Studio.
// Keys are encrypted at rest (AES-256-GCM, the same envelope the Client Portals use), never sent back to the browser (only "ends in
// abcd"), never written to the run log, the audit log or a version, and read here, on the server, when the agent is about to call its model.
//
// Resolution order: the agent's own key, then its provider's connector key, then the environment variable.
// OmniRoute (the backup model route, Admin > OmniRoute) is resolved the same way: the connector wins over OMNIROUTE_BASE_URL / OMNIROUTE_API_KEY.
// Server only. Browser code must not import this file.

import { isIcpSlug } from "@/lib/ideal-persona/slugs";
import { makeCipher } from "@/lib/security/secrets";
import { runtimeEnabled } from "./runtime";
import { backupTier } from "./defs";
import { cleanModelId, clearKeyRecord, getBackup, getKeyRecord, getOmniRoute, getProvider, isOmniModelAllowed, listConnectors, saveConnector, setKeyRecord, setProvider, type Actor } from "./store";
import type { Connector, ConnectorType } from "./types";

const cipher = makeCipher("cluvex-agent-api-keys-v1", ["AGENT_KEYS_ENC_KEY", "PORTAL_ENC_KEY", "TOKEN_ENC_KEY"]);

export type Provider = "claude" | "openai" | "lmstudio";
export const PROVIDERS: Record<Provider, { label: string; env: string; connector: "anthropic" | "openai" | "lmstudio" }> = {
  claude: { label: "Anthropic (Claude)", env: "ANTHROPIC_API_KEY", connector: "anthropic" },
  openai: { label: "OpenAI", env: "OPENAI_API_KEY", connector: "openai" },
  lmstudio: { label: "LM Studio", env: "LMSTUDIO_API_KEY", connector: "lmstudio" },
};
/** LM Studio's server needs no key unless the owner turned one on; this stands in so a keyless server still works. It is never sent as a credential. */
export const LM_NO_KEY = "lm-studio";
export const LM_DEFAULT_URL = "http://localhost:1234/v1";
export const LM_DEFAULT_MODEL = "local-model";

/** Which provider this agent calls. The LM Studio search agent starts on LM Studio, the Ideal Customer Persona agents on OpenAI, every other agent on Claude. */
export function providerFor(slug: string): Provider {
  if (runtimeEnabled()) {
    try { const p = getProvider(slug); if (p) return p; } catch { /* use the default */ }
  }
  if (slug === "outreach-search-lmstudio") return "lmstudio";
  return isIcpSlug(slug) ? "openai" : "claude"; // the Ideal Customer Persona agents run on OpenAI
}
export const keyKindFor = (slug: string): { provider: string; env: string } => { const p = PROVIDERS[providerFor(slug)]; return { provider: p.label, env: p.env }; };

const connectorByType = (type: ConnectorType): Connector | null => {
  if (!runtimeEnabled()) return null;
  try { return listConnectors().find((c) => c.type === type) ?? null; } catch { return null; }
};
const connectorOf = (provider: Provider): Connector | null => connectorByType(PROVIDERS[provider].connector);
const open = (enc: string | undefined): string => { try { return enc ? cipher.decrypt(enc).trim() : ""; } catch { return ""; } };

/** The key this agent should call its model with. Never throws. Empty means "no key": the agent runs its built-in path. */
export function agentApiKey(slug: string): string {
  const provider = providerFor(slug);
  if (runtimeEnabled()) {
    try {
      const own = open(getKeyRecord(slug)?.enc);
      if (own) return own;
      const shared = open(connectorOf(provider)?.enc);
      if (shared) return shared;
    } catch { /* fall back to the environment */ }
  }
  const env = (process.env[PROVIDERS[provider].env] ?? "").trim();
  return env || (provider === "lmstudio" ? LM_NO_KEY : "");
}

/** The shared key of a provider (its connector in the library, else its environment variable), for a model an agent is moved to when its own model cannot answer. Never throws. */
export function providerApiKey(provider: Provider): string {
  if (runtimeEnabled()) {
    try { const shared = open(connectorOf(provider)?.enc); if (shared) return shared; } catch { /* fall back to the environment */ }
  }
  const env = (process.env[PROVIDERS[provider].env] ?? "").trim();
  return env || (provider === "lmstudio" ? LM_NO_KEY : "");
}

/** A connector's saved key and settings (zone / model, address) for server tools that are not agents (Outreach search). The saved key wins over
 *  the environment variable. Never throws; `key` is empty when nothing is set. */
export function agentKey(type: string, envName: string, env: NodeJS.ProcessEnv = process.env): { key: string; model: string; videoModel: string; baseUrl: string } {
  let c: Connector | null = null;
  if (runtimeEnabled()) { try { c = listConnectors().find((x) => x.type === type) ?? null; } catch { c = null; } }
  return { key: open(c?.enc) || (env[envName] ?? "").trim(), model: c?.model?.trim() ?? "", videoModel: c?.videoModel?.trim() ?? "", baseUrl: c?.baseUrl?.trim() ?? "" };
}

/** `http://host:1234/v1/` and `http://host:1234` both become `http://host:1234/v1`. */
export function lmBaseUrl(raw: unknown): string {
  const s = String(raw ?? "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s/]+/i.test(s)) return LM_DEFAULT_URL;
  return /\/v\d+$/i.test(s) ? s : `${s}/v1`;
}

export const OPENAI_DEFAULT_URL = "https://api.openai.com/v1";
export const OPENAI_FALLBACK_MODEL = "gpt-4o-mini";

/** OpenAI's address and default model: the Shared connector library entry "OpenAI" (address and model boxes), else OPENAI_BASE_URL / OPENAI_DEFAULT_MODEL, else OpenAI's own address. */
export function openaiSettings(): { baseUrl: string; model: string } {
  const c = connectorOf("openai");
  const raw = (c?.baseUrl || process.env.OPENAI_BASE_URL || "").trim().replace(/\/+$/, "");
  return { baseUrl: /^https?:\/\/[^\s/]+/i.test(raw) ? raw : OPENAI_DEFAULT_URL, model: c?.model?.trim() || process.env.OPENAI_DEFAULT_MODEL?.trim() || OPENAI_FALLBACK_MODEL };
}

/** The model to ask OpenAI for: the one the admin set on the agent, never a Claude model name. */
export function openaiModel(requested: unknown, fallback: string): string {
  const r = typeof requested === "string" ? requested.trim() : "";
  return r && !/^claude/i.test(r) && r !== "—" ? r : fallback;
}

/** LM Studio's address and default model: set on its connector in the Shared connector library. */
export function lmSettings(): { baseUrl: string; model: string } {
  const c = connectorOf("lmstudio");
  return { baseUrl: lmBaseUrl(c?.baseUrl), model: c?.model?.trim() || LM_DEFAULT_MODEL };
}

// ─── OmniRoute: the backup model route ────────────────────────────────────────────────────────────────────────────────

export const OMNI_ENV = { url: "OMNIROUTE_BASE_URL", key: "OMNIROUTE_API_KEY", model: "OMNIROUTE_DEFAULT_MODEL" } as const;

/** `https://host/v1/`, `https://host` and `https://host/v1` all become `https://host/v1`. Empty when it is not an http(s) address without sign-in details, a query or a fragment. */
export function omniBaseUrl(raw: unknown): string {
  const s = String(raw ?? "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s/?#@]+(\/[^\s?#]*)?$/i.test(s)) return "";
  return /\/v\d+$/i.test(s) ? s : `${s}/v1`;
}

export interface OmniSettings { baseUrl: string; key: string; source: "connector" | "env" | "none"; last4: string }

/** Where OmniRoute is and which key to use: the connector (saved on Admin > OmniRoute) wins over the server's environment. Never throws. */
export function omniSettings(env: NodeJS.ProcessEnv = process.env): OmniSettings {
  const c = connectorByType("omniroute");
  const fromConnector = open(c?.enc);
  const key = fromConnector || (env[OMNI_ENV.key] ?? "").trim();
  const baseUrl = omniBaseUrl(c?.baseUrl || env[OMNI_ENV.url]);
  return { baseUrl, key, source: fromConnector ? "connector" : key ? "env" : "none", last4: fromConnector ? c?.last4 ?? "" : "" };
}

/** The model OmniRoute should use for this agent: its own choice, then its tier's preset, then the default, then OMNIROUTE_DEFAULT_MODEL. A choice that is no longer ticked is skipped. */
export function backupModelFor(slug: string, env: NodeJS.ProcessEnv = process.env): string {
  try {
    const own = getBackup(slug).model;
    if (own && isOmniModelAllowed(own)) return own;
    const o = getOmniRoute();
    const tier = o.tierDefaults[backupTier(slug)];
    if (tier && isOmniModelAllowed(tier)) return tier;
    if (o.defaultModel && isOmniModelAllowed(o.defaultModel)) return o.defaultModel;
  } catch { /* fall through to the environment */ }
  return cleanModelId(env[OMNI_ENV.model] ?? "");
}

/** Why backup is not ready for this agent, or "" when it is. */
export function backupWhyNot(slug: string, env: NodeJS.ProcessEnv = process.env): string {
  try {
    if (!getOmniRoute().enabled) return "OmniRoute backup is switched off for all agents.";
    if (!getBackup(slug).enabled) return "Backup is switched off for this agent.";
    const s = omniSettings(env);
    if (!s.baseUrl) return "OmniRoute's server address is not set.";
    if (!s.key) return "OmniRoute's API key is not set.";
    if (!backupModelFor(slug, env)) return "No backup model is chosen.";
    return "";
  } catch { return "OmniRoute settings could not be read."; }
}

/** Everything a failover call needs, or null when backup is off or not set up for this agent. The key stays on the server. */
export function backupFor(slug: string, env: NodeJS.ProcessEnv = process.env): { baseUrl: string; key: string; model: string } | null {
  if (backupWhyNot(slug, env)) return null;
  const s = omniSettings(env);
  return { baseUrl: s.baseUrl, key: s.key, model: backupModelFor(slug, env) };
}

/** True when the agent can reach a model: it has a key, or OmniRoute is ready and allowed to run alone ("use when no key"). Replaces `if (!apiKey) return builtin`. */
export function agentCanCall(slug: string): boolean {
  if (agentApiKey(slug)) return true;
  try { return !!backupFor(slug) && getBackup(slug).onMissingKey; } catch { return false; }
}

export interface KeyStatus {
  provider: Provider;
  providerLabel: string;
  /** "agent": its own key. "connector": the key saved in the library. "shared": the server's environment key. "none": nothing. */
  source: "agent" | "connector" | "shared" | "none";
  last4: string;
  setBy: string;
  at: number | null;
  sharedEnv: string;
  /** LM Studio does not need a key unless its owner turned one on. */
  keyOptional: boolean;
  /** The OmniRoute backup for this agent. The key itself is never returned. */
  backup: { enabled: boolean; ready: boolean; model: string; source: OmniSettings["source"]; last4: string; onMissingKey: boolean; reason: string };
}

export function keyStatus(slug: string): KeyStatus {
  const provider = providerFor(slug);
  const p = PROVIDERS[provider];
  const rec = getKeyRecord(slug);
  const con = connectorOf(provider);
  const env = !!process.env[p.env]?.trim();
  const source = rec ? "agent" : con?.enc ? "connector" : env ? "shared" : "none";
  const omni = omniSettings();
  const reason = backupWhyNot(slug);
  const b = getBackup(slug);
  return {
    provider, providerLabel: p.label, source, last4: rec?.last4 ?? (source === "connector" ? con?.last4 ?? "" : ""), setBy: rec?.by ?? "", at: rec?.at ?? null, sharedEnv: p.env, keyOptional: provider === "lmstudio",
    backup: { enabled: b.enabled && getOmniRoute().enabled, ready: !reason, model: backupModelFor(slug), source: omni.source, last4: omni.last4, onMissingKey: b.onMissingKey, reason },
  };
}

const badKey = (key: string) => key.length < 8 || key.length > 400 || /\s/.test(key);
const NOT_A_KEY = "Paste the API key as one piece, with no spaces (8 to 400 characters).";
const NO_ENC = "The server has no encryption key set, so a key can't be stored safely. Set AGENT_KEYS_ENC_KEY (or PORTAL_ENC_KEY) in the server environment.";

export function saveAgentKey(slug: string, raw: unknown, actor: Actor): { ok: true } | { ok: false; error: string; status: number } {
  const key = typeof raw === "string" ? raw.trim() : "";
  if (badKey(key)) return { ok: false, error: NOT_A_KEY, status: 400 };
  let enc: string;
  try { enc = cipher.encrypt(key); } catch { return { ok: false, error: NO_ENC, status: 503 }; }
  return setKeyRecord(slug, enc, key.slice(-4), actor);
}

export const removeAgentKey = (slug: string, actor: Actor) => clearKeyRecord(slug, actor);

export function setAgentProvider(slug: string, provider: unknown, actor: Actor) {
  if (provider !== "claude" && provider !== "openai" && provider !== "lmstudio") return { ok: false as const, error: "Choose Claude, OpenAI or LM Studio.", status: 400 };
  return setProvider(slug, provider, actor);
}

/** A connector saved from the library form: the key (if one was typed) is encrypted here, then the connector is stored. */
export function saveConnectorWithKey(input: { id?: unknown; type: unknown; name: unknown; secretRef: unknown; notes?: unknown; baseUrl?: unknown; model?: unknown; videoModel?: unknown; target?: unknown; authHeader?: unknown; tools?: unknown; config?: unknown; apiKey?: unknown; clearKey?: unknown }, actor: Actor) {
  const key = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
  let keyEnc: string | undefined;
  if (key) {
    if (badKey(key)) return { ok: false as const, error: NOT_A_KEY, status: 400 };
    try { keyEnc = cipher.encrypt(key); } catch { return { ok: false as const, error: NO_ENC, status: 503 }; }
  }
  return saveConnector({ ...input, keyEnc, keyLast4: key.slice(-4), clearKey: input.clearKey === true }, actor);
}
