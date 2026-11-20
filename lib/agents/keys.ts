// API keys and the model provider of every agent and AI employee. An admin can connect an agent to its own key (Admin > AI Agents > the
// agent > Connectors), or save one key on a connector in the Shared connector library for every agent that uses it; until then an agent
// uses the key in the server's environment, exactly as before. The provider is per agent: Claude (Anthropic) by default, or LM Studio.
// Keys are encrypted at rest (AES-256-GCM, the same envelope the Client Portals use), never sent back to the browser (only "ends in
// abcd"), never written to the run log, the audit log or a version, and read here, on the server, when the agent is about to call its model.
//
// Resolution order: the agent's own key, then its provider's connector key, then the environment variable.
// Server only. Browser code must not import this file.

import { makeCipher } from "@/lib/security/secrets";
import { runtimeEnabled } from "./runtime";
import { clearKeyRecord, getKeyRecord, getProvider, listConnectors, saveConnector, setKeyRecord, setProvider, type Actor } from "./store";
import type { Connector } from "./types";

const cipher = makeCipher("cluvex-agent-api-keys-v1", ["AGENT_KEYS_ENC_KEY", "PORTAL_ENC_KEY", "TOKEN_ENC_KEY"]);

export type Provider = "claude" | "lmstudio";
export const PROVIDERS: Record<Provider, { label: string; env: string; connector: "anthropic" | "lmstudio" }> = {
  claude: { label: "Anthropic (Claude)", env: "ANTHROPIC_API_KEY", connector: "anthropic" },
  lmstudio: { label: "LM Studio", env: "LMSTUDIO_API_KEY", connector: "lmstudio" },
};
/** LM Studio's server needs no key unless the owner turned one on; this stands in so a keyless server still works. It is never sent as a credential. */
export const LM_NO_KEY = "lm-studio";
export const LM_DEFAULT_URL = "http://localhost:1234/v1";
export const LM_DEFAULT_MODEL = "local-model";

/** Which provider this agent calls. The LM Studio search agent starts on LM Studio, every other agent on Claude. */
export function providerFor(slug: string): Provider {
  if (runtimeEnabled()) {
    try { const p = getProvider(slug); if (p) return p; } catch { /* use the default */ }
  }
  return slug === "outreach-search-lmstudio" ? "lmstudio" : "claude";
}
export const keyKindFor = (slug: string): { provider: string; env: string } => { const p = PROVIDERS[providerFor(slug)]; return { provider: p.label, env: p.env }; };

const connectorOf = (provider: Provider): Connector | null => {
  if (!runtimeEnabled()) return null;
  try { return listConnectors().find((c) => c.type === PROVIDERS[provider].connector) ?? null; } catch { return null; }
};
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

/** A connector's saved key and settings (zone / model, address) for server tools that are not agents (Outreach search). The saved key wins over
 *  the environment variable. Never throws; `key` is empty when nothing is set. */
export function agentKey(type: string, envName: string, env: NodeJS.ProcessEnv = process.env): { key: string; model: string; baseUrl: string } {
  let c: Connector | null = null;
  if (runtimeEnabled()) { try { c = listConnectors().find((x) => x.type === type) ?? null; } catch { c = null; } }
  return { key: open(c?.enc) || (env[envName] ?? "").trim(), model: c?.model?.trim() ?? "", baseUrl: c?.baseUrl?.trim() ?? "" };
}

/** `http://host:1234/v1/` and `http://host:1234` both become `http://host:1234/v1`. */
export function lmBaseUrl(raw: unknown): string {
  const s = String(raw ?? "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s/]+/i.test(s)) return LM_DEFAULT_URL;
  return /\/v\d+$/i.test(s) ? s : `${s}/v1`;
}

/** LM Studio's address and default model: set on its connector in the Shared connector library. */
export function lmSettings(): { baseUrl: string; model: string } {
  const c = connectorOf("lmstudio");
  return { baseUrl: lmBaseUrl(c?.baseUrl), model: c?.model?.trim() || LM_DEFAULT_MODEL };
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
}

export function keyStatus(slug: string): KeyStatus {
  const provider = providerFor(slug);
  const p = PROVIDERS[provider];
  const rec = getKeyRecord(slug);
  const con = connectorOf(provider);
  const env = !!process.env[p.env]?.trim();
  const source = rec ? "agent" : con?.enc ? "connector" : env ? "shared" : "none";
  return { provider, providerLabel: p.label, source, last4: rec?.last4 ?? (source === "connector" ? con?.last4 ?? "" : ""), setBy: rec?.by ?? "", at: rec?.at ?? null, sharedEnv: p.env, keyOptional: provider === "lmstudio" };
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
  if (provider !== "claude" && provider !== "lmstudio") return { ok: false as const, error: "Choose Claude or LM Studio.", status: 400 };
  return setProvider(slug, provider, actor);
}

/** A connector saved from the library form: the key (if one was typed) is encrypted here, then the connector is stored. */
export function saveConnectorWithKey(input: { id?: unknown; type: unknown; name: unknown; secretRef: unknown; notes?: unknown; baseUrl?: unknown; model?: unknown; apiKey?: unknown; clearKey?: unknown }, actor: Actor) {
  const key = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
  let keyEnc: string | undefined;
  if (key) {
    if (badKey(key)) return { ok: false as const, error: NOT_A_KEY, status: 400 };
    try { keyEnc = cipher.encrypt(key); } catch { return { ok: false as const, error: NO_ENC, status: 503 }; }
  }
  return saveConnector({ ...input, keyEnc, keyLast4: key.slice(-4), clearKey: input.clearKey === true }, actor);
}
