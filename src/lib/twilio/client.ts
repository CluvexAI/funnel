// Twilio REST client — search / buy / release numbers, place calls, send SMS and WhatsApp. Server-only.
// Credentials come from AI Voice Agent → API Keys → Twilio. They are used for the Authorization header and nowhere else:
// they never appear in a returned value, an error message or the activity log.

export interface TwilioCreds { accountSid: string; authToken: string }
export type Fetch = typeof fetch;

export class TwilioError extends Error {
  constructor(message: string, readonly status: number, readonly code: number | null = null) { super(message); this.name = "TwilioError"; }
}

const API = "https://api.twilio.com/2010-04-01";
const SID = /^AC[0-9a-fA-F]{32}$/;

async function request(creds: TwilioCreds, method: "GET" | "POST" | "DELETE", url: string, form?: Record<string, string>, f: Fetch = fetch): Promise<Record<string, any>> { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!SID.test(creds.accountSid)) throw new TwilioError("The saved Twilio Account SID isn't valid. Re-enter it in API Keys.", 400);
  const body = form ? new URLSearchParams(form) : undefined;
  let res: Response;
  try {
    res = await f(url, {
      method,
      headers: { authorization: `Basic ${Buffer.from(`${creds.accountSid}:${creds.authToken}`).toString("base64")}`, ...(body ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
      body,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    const timeout = e instanceof Error && /timeout|abort/i.test(e.name + e.message);
    throw new TwilioError(timeout ? "Twilio didn't answer in time. Try again." : "Couldn't reach Twilio. Check your internet connection.", 0);
  }
  const text = await res.text();
  let j: Record<string, any> = {}; // eslint-disable-line @typescript-eslint/no-explicit-any
  try { j = text ? JSON.parse(text) : {}; } catch { /* non-JSON error page */ }
  if (res.ok) return j;
  if (res.status === 401) throw new TwilioError("Twilio rejected the saved credentials. Check the Account SID and Auth token in API Keys.", 401, j.code ?? 20003);
  // Twilio's own message is written for humans ("The number +91… is unverified. Trial accounts…") and holds no secrets.
  throw new TwilioError(typeof j.message === "string" && j.message ? j.message : `Twilio returned an error (${res.status}).`, res.status, typeof j.code === "number" ? j.code : null);
}

const acct = (c: TwilioCreds) => `${API}/Accounts/${c.accountSid}`;

export interface Capabilities { voice: boolean; sms: boolean; mms: boolean }
const caps = (c: Record<string, unknown> | undefined): Capabilities => ({ voice: c?.voice === true, sms: c?.sms === true || c?.SMS === true, mms: c?.mms === true || c?.MMS === true });

export async function getBalance(c: TwilioCreds, f?: Fetch): Promise<{ balance: number; currency: string } | null> {
  try {
    const j = await request(c, "GET", `${acct(c)}/Balance.json`, undefined, f);
    const n = Number(j.balance);
    return Number.isFinite(n) ? { balance: n, currency: String(j.currency ?? "USD") } : null;
  } catch (e) { if (e instanceof TwilioError && e.status === 401) throw e; return null; } // some account types have no balance endpoint
}

export interface OwnedNumber { sid: string; phoneNumber: string; friendlyName: string; capabilities: Capabilities; createdAt: string }
export async function listOwned(c: TwilioCreds, f?: Fetch): Promise<OwnedNumber[]> {
  const j = await request(c, "GET", `${acct(c)}/IncomingPhoneNumbers.json?PageSize=100`, undefined, f);
  return (Array.isArray(j.incoming_phone_numbers) ? j.incoming_phone_numbers : []).map((n: Record<string, any>) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
    sid: String(n.sid), phoneNumber: String(n.phone_number), friendlyName: String(n.friendly_name ?? n.phone_number), capabilities: caps(n.capabilities), createdAt: String(n.date_created ?? ""),
  }));
}

export interface AvailableNumber { phoneNumber: string; friendlyName: string; locality: string; region: string; capabilities: Capabilities }
export async function searchNumbers(c: TwilioCreds, s: { country: string; type: string; areaCode?: string; contains?: string }, f?: Fetch): Promise<AvailableNumber[]> {
  const q = new URLSearchParams({ PageSize: "20", VoiceEnabled: "true" });
  if (s.areaCode) q.set("AreaCode", s.areaCode);
  if (s.contains) q.set("Contains", s.contains);
  const j = await request(c, "GET", `${acct(c)}/AvailablePhoneNumbers/${encodeURIComponent(s.country)}/${encodeURIComponent(s.type)}.json?${q}`, undefined, f);
  return (Array.isArray(j.available_phone_numbers) ? j.available_phone_numbers : []).map((n: Record<string, any>) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
    phoneNumber: String(n.phone_number), friendlyName: String(n.friendly_name ?? n.phone_number), locality: String(n.locality ?? ""), region: String(n.region ?? ""), capabilities: caps(n.capabilities),
  }));
}

/** Monthly price of a number type in a country (best effort — null when Twilio doesn't say). */
export async function numberPrice(c: TwilioCreds, country: string, type: string, f?: Fetch): Promise<{ monthly: number; unit: string } | null> {
  try {
    const j = await request(c, "GET", `https://pricing.twilio.com/v1/PhoneNumbers/Countries/${encodeURIComponent(country)}.json`, undefined, f);
    const want = type === "TollFree" ? "toll free" : type.toLowerCase();
    const row = (Array.isArray(j.phone_number_prices) ? j.phone_number_prices : []).find((p: Record<string, any>) => String(p.number_type).toLowerCase() === want); // eslint-disable-line @typescript-eslint/no-explicit-any
    const n = Number(row?.current_price ?? row?.base_price);
    return Number.isFinite(n) ? { monthly: n, unit: String(j.price_unit ?? "USD") } : null;
  } catch { return null; }
}

export async function buyNumber(c: TwilioCreds, phoneNumber: string, f?: Fetch): Promise<{ sid: string; phoneNumber: string }> {
  const j = await request(c, "POST", `${acct(c)}/IncomingPhoneNumbers.json`, { PhoneNumber: phoneNumber }, f);
  return { sid: String(j.sid), phoneNumber: String(j.phone_number ?? phoneNumber) };
}

export async function releaseNumber(c: TwilioCreds, sid: string, f?: Fetch): Promise<void> {
  await request(c, "DELETE", `${acct(c)}/IncomingPhoneNumbers/${sid}.json`, undefined, f);
}

export async function placeCall(c: TwilioCreds, a: { to: string; from: string; twiml: string }, f?: Fetch): Promise<{ sid: string; status: string }> {
  const j = await request(c, "POST", `${acct(c)}/Calls.json`, { To: a.to, From: a.from, Twiml: a.twiml }, f);
  return { sid: String(j.sid), status: String(j.status ?? "queued") };
}

/** Points a number's incoming texts at `url`. Replaces whatever address the number had. */
export async function setSmsWebhook(c: TwilioCreds, sid: string, url: string, f?: Fetch): Promise<void> {
  await request(c, "POST", `${acct(c)}/IncomingPhoneNumbers/${sid}.json`, { SmsUrl: url, SmsMethod: "POST" }, f);
}

export async function sendMessage(c: TwilioCreds, a: { to: string; from?: string; messagingServiceSid?: string; body: string }, f?: Fetch): Promise<{ sid: string; status: string }> {
  const form: Record<string, string> = { To: a.to, Body: a.body };
  if (a.from) form.From = a.from; else if (a.messagingServiceSid) form.MessagingServiceSid = a.messagingServiceSid;
  const j = await request(c, "POST", `${acct(c)}/Messages.json`, form, f);
  return { sid: String(j.sid), status: String(j.status ?? "queued") };
}
