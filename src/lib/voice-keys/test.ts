// AI Voice Agent → API Keys: "does this key actually work?" — one cheap, read-only, authenticated call per provider.
// Providers without a safe test endpoint are saved but reported as "not verified" (ok: null).
// Server-only. Every request goes to a fixed provider host, except the owner-supplied URLs (Langfuse, custom endpoints),
// which are re-checked against the public-https rule right here.

import { isPublicHttpsUrl, providerById } from "./catalog";

export interface TestResult { ok: boolean | null; message: string }

type Req = { url: string; method?: "GET" | "POST"; headers?: Record<string, string>; body?: string };

const b64 = (s: string) => Buffer.from(s).toString("base64");

/** Builds the request for a provider, or null when it has no safe test call. */
export function buildTestRequest(id: string, v: Record<string, string>): Req | null {
  const bearer = (key: string): Record<string, string> => ({ authorization: `Bearer ${key}` });
  switch (id) {
    case "openai": return { url: "https://api.openai.com/v1/models", headers: bearer(v.apiKey) };
    case "anthropic": return { url: "https://api.anthropic.com/v1/models", headers: { "x-api-key": v.apiKey, "anthropic-version": "2023-06-01" } };
    case "google": return { url: `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(v.apiKey)}` };
    case "mistral": return { url: "https://api.mistral.ai/v1/models", headers: bearer(v.apiKey) };
    case "xai": return { url: "https://api.x.ai/v1/models", headers: bearer(v.apiKey) };
    case "together": return { url: "https://api.together.xyz/v1/models", headers: bearer(v.apiKey) };
    case "cerebras": return { url: "https://api.cerebras.ai/v1/models", headers: bearer(v.apiKey) };
    case "groq": return { url: "https://api.groq.com/openai/v1/models", headers: bearer(v.apiKey) };
    case "openrouter": return { url: "https://openrouter.ai/api/v1/auth/key", headers: bearer(v.apiKey) };
    case "deepinfra": return { url: "https://api.deepinfra.com/v1/openai/models", headers: bearer(v.apiKey) };
    case "elevenlabs": return { url: "https://api.elevenlabs.io/v1/user", headers: { "xi-api-key": v.apiKey } };
    case "deepgram": return { url: "https://api.deepgram.com/v1/projects", headers: { authorization: `Token ${v.apiKey}` } };
    case "assemblyai": return { url: "https://api.assemblyai.com/v2/transcript?limit=1", headers: { authorization: v.apiKey } };
    case "cartesia": return { url: "https://api.cartesia.ai/voices?limit=1", headers: { "x-api-key": v.apiKey, "cartesia-version": "2024-06-10" } };
    case "hume": return { url: "https://api.hume.ai/v0/evi/configs?page_size=1", headers: { "x-hume-api-key": v.apiKey } };
    case "lmnt": return { url: "https://api.lmnt.com/v1/ai/voice/list", headers: { "x-api-key": v.apiKey } };
    case "gladia": return { url: "https://api.gladia.io/v2/pre-recorded?limit=1", headers: { "x-gladia-key": v.apiKey } };
    case "speechmatics": return { url: "https://asr.api.speechmatics.com/v2/jobs?limit=1", headers: bearer(v.apiKey) };
    // The Account resource: 200 for a valid SID + token pair, 401 otherwise. The SID is format-checked before it reaches a URL.
    case "twilio": return /^AC[0-9a-fA-F]{32}$/.test(v.accountSid) ? { url: `https://api.twilio.com/2010-04-01/Accounts/${v.accountSid}.json`, headers: { authorization: `Basic ${b64(`${v.accountSid}:${v.authToken}`)}` } } : null;
    case "telnyx": return { url: "https://api.telnyx.com/v2/balance", headers: bearer(v.apiKey) };
    case "vonage": return { url: `https://rest.nexmo.com/account/get-balance?api_key=${encodeURIComponent(v.apiKeyPublic)}&api_secret=${encodeURIComponent(v.apiSecret)}` };
    case "slack": return { url: "https://slack.com/api/auth.test", method: "POST", headers: { ...bearer(v.botToken), "content-type": "application/x-www-form-urlencoded" }, body: "" };
    case "make": return /^[a-z0-9-]{2,20}$/i.test(v.zone || "eu1") ? { url: `https://${v.zone || "eu1"}.make.com/api/v2/users/me`, headers: { authorization: `Token ${v.apiToken}` } } : null;
    case "langfuse": {
      const host = (v.host || "https://cloud.langfuse.com").replace(/\/+$/, "");
      return isPublicHttpsUrl(host) ? { url: `${host}/api/public/projects`, headers: { authorization: `Basic ${b64(`${v.publicKey}:${v.secretKey}`)}` } } : null;
    }
    default: return null;
  }
}

export async function testCredentials(id: string, values: Record<string, string>, fetchImpl: typeof fetch = fetch): Promise<TestResult> {
  const p = providerById(id);
  if (!p) return { ok: false, message: "Unknown provider." };
  const req = buildTestRequest(id, values);
  if (!req) return { ok: null, message: `Saved. ${p.name} has no safe way to check a key automatically, so it hasn't been verified.` };
  try {
    const res = await fetchImpl(req.url, { method: req.method ?? "GET", headers: req.headers, body: req.body, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000) });
    // Slack answers 200 with { ok: false } for a bad token.
    if (id === "slack") {
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      return j.ok ? { ok: true, message: "Connected to Slack." } : { ok: false, message: `Slack rejected this token (${j.error ?? "invalid_auth"}).` };
    }
    // Vonage answers 200 with a status code in the body.
    if (id === "vonage") {
      const j = (await res.json().catch(() => ({}))) as { value?: number; "error-code"?: string; "error-code-label"?: string };
      return j.value !== undefined ? { ok: true, message: "Connected to Vonage." } : { ok: false, message: `Vonage rejected these credentials${j["error-code-label"] ? ` (${j["error-code-label"]})` : ""}.` };
    }
    // A valid Twilio login on a suspended / closed account can't send anything.
    if (id === "twilio" && res.ok) {
      const j = (await res.json().catch(() => ({}))) as { status?: string };
      return !j.status || j.status === "active" ? { ok: true, message: "Connected to Twilio." } : { ok: false, message: `Twilio accepted the login, but the account is “${j.status}”.` };
    }
    if (res.ok) return { ok: true, message: `Connected to ${p.name}.` };
    if (res.status === 401 || res.status === 403) return { ok: false, message: `${p.name} rejected this key. Check it was copied in full and that it's active.` };
    if (res.status === 429) return { ok: true, message: `${p.name} accepted the key (rate-limited right now).` };
    return { ok: false, message: `${p.name} returned an error (${res.status}).` };
  } catch (e) {
    const timeout = e instanceof Error && /timeout|abort/i.test(e.name + e.message);
    return { ok: false, message: timeout ? `${p.name} didn't answer in time. Try again.` : `Couldn't reach ${p.name}. Check your internet connection.` };
  }
}
