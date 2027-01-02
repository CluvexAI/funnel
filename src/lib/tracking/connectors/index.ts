// One connector per ad platform. Each builds its request in a pure `build*` function (unit-tested against the vendor's
// documented shape) and `send` posts it. Every platform call gets the SAME event_id the browser pixel used, so it dedupes.
import { secret2Of, secretOf } from "../store";
import { sendDataManager } from "./google-dm";
import type { Destination, Platform, SendResult, TrackedEvent } from "../types";

export interface Built { url: string; headers: Record<string, string>; body: unknown }
export interface SendOpts { test?: boolean; won?: boolean }

/** Google Ads API version. `uploadClickConversions` is allowlisted per developer token since June 2026 (Google points to the Data Manager API). */
export const GOOGLE_ADS_API_VERSION = "v26";
const sec = (ms: number) => Math.floor(ms / 1000);
const compact = <T extends Record<string, unknown>>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0))) as T;
// The same names the browser's pixel uses, so Meta counts each once.
const ACTIVITY = { demo50: "DemoWatched50", demo90: "DemoWatched90", offer: "OfferClick" } as const;
const eventNameOf = (d: Destination, e: TrackedEvent) => (e.name === "won" ? d.wonEventName : e.name === "lead" ? d.eventName : ACTIVITY[e.name]);

/** `fb.1.<creation ms>.<fbclid>` when the cookie is missing but the ad click id is in the URL. */
export const fbcOf = (e: TrackedEvent): string | undefined => e.touch.fbc || (e.touch.fbclid ? `fb.1.${e.touch.at ?? e.at}.${e.touch.fbclid}` : undefined);

export function buildMeta(e: TrackedEvent, d: Destination, token: string, o: SendOpts = {}): Built {
  const u = e.user;
  const data = {
    event_name: eventNameOf(d, e), event_time: sec(e.at), event_id: e.id, action_source: "website", event_source_url: e.url || undefined,
    user_data: compact({ em: u.emailH ? [u.emailH] : undefined, ph: u.phoneH ? [u.phoneH] : undefined, fn: u.fnH ? [u.fnH] : undefined, ln: u.lnH ? [u.lnH] : undefined, client_ip_address: u.ip, client_user_agent: u.ua, fbp: e.touch.fbp, fbc: fbcOf(e) }),
    custom_data: e.value ? { value: e.value, currency: e.currency || "INR" } : undefined,
  };
  const body = compact({ data: [compact(data)], test_event_code: o.test ? d.testCode || undefined : undefined });
  return { url: `https://graph.facebook.com/v21.0/${encodeURIComponent(d.pixelId)}/events?access_token=${encodeURIComponent(token)}`, headers: { "content-type": "application/json" }, body };
}

export function buildTikTok(e: TrackedEvent, d: Destination, token: string, o: SendOpts = {}): Built {
  const u = e.user;
  const row = {
    event: eventNameOf(d, e), event_time: sec(e.at), event_id: e.id,
    user: compact({ email: u.emailH, phone: u.phoneH, ttclid: e.touch.ttclid, ttp: e.touch.ttp, ip: u.ip, user_agent: u.ua }),
    page: compact({ url: e.url || undefined, referrer: e.touch.referrer }),
    properties: e.value ? { value: e.value, currency: e.currency || "INR" } : undefined,
  };
  return { url: "https://business-api.tiktok.com/open_api/v1.3/event/track/", headers: { "content-type": "application/json", "Access-Token": token }, body: compact({ event_source: "web", event_source_id: d.pixelId, data: [compact(row)], test_event_code: o.test ? d.testCode || undefined : undefined }) };
}

export function buildPinterest(e: TrackedEvent, d: Destination, token: string, o: SendOpts = {}): Built {
  const u = e.user;
  const row = {
    event_name: eventNameOf(d, e), action_source: "web", event_time: sec(e.at), event_id: e.id, event_source_url: e.url || undefined,
    user_data: compact({ em: u.emailH ? [u.emailH] : undefined, ph: u.phoneH ? [u.phoneH] : undefined, click_id: e.touch.epik, client_ip_address: u.ip, client_user_agent: u.ua }),
    custom_data: e.value ? { value: String(e.value), currency: e.currency || "INR" } : undefined,
  };
  return { url: `https://api.pinterest.com/v5/ad_accounts/${encodeURIComponent(d.pixelId)}/events${o.test ? "?test=true" : ""}`, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: { data: [compact(row)] } };
}

export function buildSnapchat(e: TrackedEvent, d: Destination, token: string, o: SendOpts = {}): Built {
  const u = e.user;
  const row = {
    event_name: eventNameOf(d, e), action_source: "WEB", event_time: sec(e.at), event_source_url: e.url || undefined,
    user_data: compact({ em: u.emailH ? [u.emailH] : undefined, ph: u.phoneH ? [u.phoneH] : undefined, click_id: e.touch.ScCid, client_ip_address: u.ip, client_user_agent: u.ua }),
    custom_data: compact({ event_id: e.id, value: e.value, currency: e.value ? e.currency || "INR" : undefined }),
  };
  return { url: `https://tr.snapchat.com/v3/${encodeURIComponent(d.pixelId)}/events${o.test ? "/validate" : ""}?access_token=${encodeURIComponent(token)}`, headers: { "content-type": "application/json" }, body: { data: [compact(row)] } };
}

const gTime = (ms: number) => new Date(ms).toISOString().replace("T", " ").replace(/\.\d+Z$/, "+00:00");
/** Google needs a click id; a lead without gclid / gbraid / wbraid cannot be uploaded (returns null). */
export function buildGoogle(e: TrackedEvent, d: Destination, token: string, devToken: string, o: SendOpts = {}): Built | null {
  const t = e.touch;
  if (!t.gclid && !t.gbraid && !t.wbraid) return null;
  const cid = (d.extra.customerId ?? "").replace(/-/g, "");
  const conv = compact({
    conversionAction: d.pixelId, conversionDateTime: gTime(e.at), orderId: e.id, gclid: t.gclid, gbraid: t.gbraid, wbraid: t.wbraid,
    conversionValue: e.value || undefined, currencyCode: e.value ? e.currency || "INR" : undefined,
    userIdentifiers: [e.user.emailH ? { hashedEmail: e.user.emailH } : null, e.user.phoneH ? { hashedPhoneNumber: e.user.phoneH } : null].filter(Boolean),
  });
  const headers: Record<string, string> = { "content-type": "application/json", authorization: `Bearer ${token}`, "developer-token": devToken };
  if (d.extra.loginCustomerId) headers["login-customer-id"] = d.extra.loginCustomerId;
  return { url: `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${cid}:uploadClickConversions`, headers, body: { conversions: [conv], partialFailure: true, validateOnly: !!o.test } };
}

async function post(b: Built): Promise<SendResult> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12_000);
  try {
    const res = await fetch(b.url, { method: "POST", headers: b.headers, body: JSON.stringify(b.body), signal: ctl.signal });
    const text = (await res.text()).slice(0, 600);
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}: ${text}`.slice(0, 500), response: text };
    // Google answers 200 with partialFailureError when a row was rejected.
    if (/partialFailureError/.test(text) && /"code"/.test(text)) return { ok: false, error: text.slice(0, 500), response: text };
    return { ok: true, response: text };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? (err.name === "AbortError" ? "Timed out" : err.message) : "Network error" };
  } finally { clearTimeout(timer); }
}

export async function sendTo(d: Destination, e: TrackedEvent, o: SendOpts = {}): Promise<SendResult> {
  const token = secretOf(d);
  if (!token) return { ok: false, error: "No access token saved." };
  // A funnel's Google destination holds a service account key and goes through the Data Manager API.
  if (d.platform === "google" && d.funnelId) return sendDataManager(d, e, token, o);
  let built: Built | null;
  switch (d.platform as Platform) {
    case "meta": built = buildMeta(e, d, token, o); break;
    case "tiktok": built = buildTikTok(e, d, token, o); break;
    case "pinterest": built = buildPinterest(e, d, token, o); break;
    case "snapchat": built = buildSnapchat(e, d, token, o); break;
    case "google": {
      const dev = secret2Of(d);
      if (!dev) return { ok: false, error: "No developer token saved." };
      if (!d.extra.customerId) return { ok: false, error: "No customer ID saved." };
      built = buildGoogle(e, d, token, dev, o);
      if (!built) return { ok: true, skipped: "No Google click id (gclid / gbraid / wbraid) on this lead." };
      break;
    }
    default: return { ok: false, error: "Unknown platform." };
  }
  return post(built);
}
