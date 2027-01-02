// Google Ads conversions through the Data Manager API (POST v1/events:ingest), signed in as the advertiser's service account.
// Field names follow Google's discovery document for datamanager v1. Only the email hash is sent: Google hashes a phone number with
// its leading "+", and the stored phone hash is made without it.
import { createHash, createSign } from "node:crypto";
import type { Destination, SendResult, TrackedEvent } from "../types";
import type { SendOpts } from "./index";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const INGEST_URL = "https://datamanager.googleapis.com/v1/events:ingest";
const SCOPE = "https://www.googleapis.com/auth/datamanager";

export interface ServiceKey { client_email: string; private_key: string }

const b64 = (v: object | Buffer): string => (Buffer.isBuffer(v) ? v : Buffer.from(JSON.stringify(v))).toString("base64url");

export function assertionOf(key: ServiceKey, nowS: number): string {
  const head = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: key.client_email, scope: SCOPE, aud: TOKEN_URL, iat: nowS, exp: nowS + 3600 })}`;
  return `${head}.${b64(createSign("RSA-SHA256").update(head).sign(key.private_key))}`;
}

/** The request for one lead, or why it can't be sent. */
export function buildIngest(e: TrackedEvent, d: Destination, o: SendOpts = {}): { body: Record<string, unknown> } | { skipped: string } {
  const action = e.name === "won" ? d.extra.wonAction : d.pixelId;
  if (!action) return { skipped: "No conversion action set for this event." };
  const t = e.touch;
  // A test only checks the sign-in, account and action: Google rejects a made-up click id.
  const ids = o.test ? null : t.gclid ? { gclid: t.gclid } : t.gbraid ? { gbraid: t.gbraid } : t.wbraid ? { wbraid: t.wbraid } : null;
  if (!ids && !e.user.emailH) return { skipped: "No Google click id and no email on this lead." };
  const account = (id: string) => ({ accountType: "GOOGLE_ADS", accountId: id });
  return {
    body: {
      destinations: [{ operatingAccount: account(d.extra.customerId), ...(d.extra.loginCustomerId ? { loginAccount: account(d.extra.loginCustomerId) } : {}), productDestinationId: action }],
      encoding: "HEX",
      validateOnly: !!o.test,
      events: [{
        transactionId: e.id, eventTimestamp: new Date(e.at).toISOString(), eventSource: "WEB",
        ...(ids ? { adIdentifiers: ids } : {}),
        ...(e.user.emailH ? { userData: { userIdentifiers: [{ emailAddress: e.user.emailH }] } } : {}),
        ...(e.value ? { conversionValue: e.value, currency: e.currency || "INR" } : {}),
      }],
    },
  };
}

const tokens = new Map<string, { token: string; until: number }>();

async function call(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; text: string }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(12_000) });
  return { ok: res.ok, status: res.status, text: (await res.text()).slice(0, 2000) };
}

async function accessToken(key: ServiceKey): Promise<{ token: string } | { error: string }> {
  const id = createHash("sha256").update(`${key.client_email}|${key.private_key}`).digest("hex");
  const held = tokens.get(id);
  if (held && held.until > Date.now()) return { token: held.token };
  const r = await call(TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: assertionOf(key, Math.floor(Date.now() / 1000)) }).toString() });
  const token = r.ok ? (JSON.parse(r.text) as { access_token?: string }).access_token : undefined;
  if (!token) return { error: `Google sign-in failed (HTTP ${r.status}): ${r.text}`.slice(0, 500) };
  tokens.set(id, { token, until: Date.now() + 50 * 60_000 });
  return { token };
}

export async function sendDataManager(d: Destination, e: TrackedEvent, secret: string, o: SendOpts = {}): Promise<SendResult> {
  const built = buildIngest(e, d, o);
  if ("skipped" in built) return { ok: true, skipped: built.skipped };
  try {
    const auth = await accessToken(JSON.parse(secret) as ServiceKey);
    if ("error" in auth) return { ok: false, error: auth.error };
    const r = await call(INGEST_URL, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${auth.token}` }, body: JSON.stringify(built.body) });
    return r.ok ? { ok: true, response: r.text } : { ok: false, error: `HTTP ${r.status}: ${r.text}`.slice(0, 500), response: r.text };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? (err.name === "TimeoutError" ? "Timed out" : err.message) : "Network error" };
  }
}
