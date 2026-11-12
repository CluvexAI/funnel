// Twilio actions the owner triggers from AI Voice Agent → Phone & messaging.
// Each action: validate → saved credentials → safety limit → ownership check → Twilio → activity log.
// `f` lets tests inject a fake network; in production it is the real fetch.

import { getStored, recordTest, saveKey } from "../voice-keys/store";
import { checkLimit, recordActivity, type ActivityKind } from "./activity";
import {
  TwilioError, buyNumber, getBalance, listOwned, numberPrice, placeCall, releaseNumber, searchNumbers, sendMessage,
  type AvailableNumber, type Fetch, type OwnedNumber, type TwilioCreds,
} from "./client";
import { buildTwiml, sanitizeBuy, sanitizeCall, sanitizeMessage, sanitizeRelease, sanitizeSearch } from "./validate";

export type Fail = { ok: false; error: string; status: number; code?: string };
export type Ok<T> = { ok: true } & T;
export type Outcome<T> = Ok<T> | Fail;
const fail = (error: string, status = 400, code?: string): Fail => ({ ok: false, error, status, ...(code ? { code } : {}) });

export interface TwilioConfig { phoneNumber: string; messagingServiceSid: string; whatsappSender: string }

/** The saved Twilio credentials, or null when Twilio isn't connected (or its key was rejected). */
export function twilioAccess(): { creds: TwilioCreds; config: TwilioConfig } | null {
  const k = getStored("twilio");
  const v = k?.values;
  if (!v?.accountSid || !v.authToken) return null;
  if (k?.lastTest?.ok === false) return null;
  return { creds: { accountSid: v.accountSid, authToken: v.authToken }, config: { phoneNumber: v.phoneNumber ?? "", messagingServiceSid: v.messagingServiceSid ?? "", whatsappSender: v.whatsappSender ?? "" } };
}

const NOT_CONNECTED = "Connect Twilio first: add your Account SID and Auth token in API Keys.";

/** Twilio's own 4xx messages are the useful part ("number unverified", "not a mobile number"); 5xx / network are ours to apologise for. */
function upstream(e: unknown): Fail {
  if (e instanceof TwilioError) return fail(e.message, e.status === 401 ? 401 : e.status >= 400 && e.status < 500 ? 400 : 502, e.status === 401 ? "rejected" : undefined);
  return fail("Something went wrong talking to Twilio.", 502);
}

function log(kind: ActivityKind, ok: boolean, to: string, from: string, sid: string, detail: string): void {
  try { recordActivity({ kind, ok, to, from, sid, detail }); } catch { /* the log must never break an action */ }
}

// ─── overview ────────────────────────────────────────────────────────────────

export interface Overview { connected: boolean; error?: string; balance: { balance: number; currency: string } | null; numbers: OwnedNumber[]; config: TwilioConfig }

export async function overview(f?: Fetch): Promise<Overview> {
  const a = twilioAccess();
  if (!a) return { connected: false, balance: null, numbers: [], config: { phoneNumber: "", messagingServiceSid: "", whatsappSender: "" } };
  try {
    const [balance, numbers] = await Promise.all([getBalance(a.creds, f), listOwned(a.creds, f)]);
    return { connected: true, balance, numbers, config: a.config };
  } catch (e) {
    return { connected: true, error: e instanceof TwilioError ? e.message : "Couldn't reach Twilio.", balance: null, numbers: [], config: a.config };
  }
}

// ─── numbers ─────────────────────────────────────────────────────────────────

export async function search(input: unknown, f?: Fetch): Promise<Outcome<{ numbers: AvailableNumber[]; price: { monthly: number; unit: string } | null }>> {
  const s = sanitizeSearch(input);
  if (!s.value) return fail(s.error);
  const a = twilioAccess();
  if (!a) return fail(NOT_CONNECTED, 400, "not_connected");
  try {
    const [numbers, price] = await Promise.all([searchNumbers(a.creds, s.value, f), numberPrice(a.creds, s.value.country, s.value.type, f)]);
    return { ok: true, numbers, price };
  } catch (e) { return upstream(e); }
}

export async function buy(input: unknown, f?: Fetch): Promise<Outcome<{ sid: string; phoneNumber: string }>> {
  const b = sanitizeBuy(input);
  if (!b.value) return fail(b.error);
  const a = twilioAccess();
  if (!a) return fail(NOT_CONNECTED, 400, "not_connected");
  const lim = checkLimit("buy");
  if (!lim.ok) return fail(lim.error, 429, "limit");
  try {
    const r = await buyNumber(a.creds, b.value.phoneNumber, f);
    log("buy", true, "", r.phoneNumber, r.sid, "Purchased");
    // First number (or "use as default"): remember it as the caller ID so calls and texts can use it.
    if (b.value.makeDefault || !a.config.phoneNumber) {
      const k = getStored("twilio");
      if (k) { const prior = k.lastTest; saveKey("twilio", { ...k.values, phoneNumber: r.phoneNumber }); if (prior) recordTest("twilio", prior.ok, prior.message, prior.at); }
    }
    return { ok: true, sid: r.sid, phoneNumber: r.phoneNumber };
  } catch (e) {
    log("buy", false, "", b.value.phoneNumber, "", e instanceof Error ? e.message : "failed");
    return upstream(e);
  }
}

export async function release(input: unknown, f?: Fetch): Promise<Outcome<{ phoneNumber: string }>> {
  const r = sanitizeRelease(input);
  if (!r.value) return fail(r.error);
  const a = twilioAccess();
  if (!a) return fail(NOT_CONNECTED, 400, "not_connected");
  const lim = checkLimit("release");
  if (!lim.ok) return fail(lim.error, 429, "limit");
  try {
    const mine = (await listOwned(a.creds, f)).find((n) => n.sid === r.value.sid);
    if (!mine) return fail("That number isn't in your Twilio account.", 404);
    await releaseNumber(a.creds, mine.sid, f);
    log("release", true, "", mine.phoneNumber, mine.sid, "Released");
    if (a.config.phoneNumber === mine.phoneNumber) {
      const k = getStored("twilio");
      if (k) { const { phoneNumber: _drop, ...rest } = k.values; void _drop; const prior = k.lastTest; saveKey("twilio", rest); if (prior) recordTest("twilio", prior.ok, prior.message, prior.at); }
    }
    return { ok: true, phoneNumber: mine.phoneNumber };
  } catch (e) {
    log("release", false, "", "", r.value.sid, e instanceof Error ? e.message : "failed");
    return upstream(e);
  }
}

// ─── calls ───────────────────────────────────────────────────────────────────

export async function call(input: unknown, f?: Fetch): Promise<Outcome<{ sid: string; status: string }>> {
  const c = sanitizeCall(input);
  if (!c.value) return fail(c.error);
  const a = twilioAccess();
  if (!a) return fail(NOT_CONNECTED, 400, "not_connected");
  const lim = checkLimit("call");
  if (!lim.ok) return fail(lim.error, 429, "limit");
  try {
    // Only ever call FROM a number that belongs to this Twilio account.
    if (!(await listOwned(a.creds, f)).some((n) => n.phoneNumber === c.value.from)) return fail("That number isn't one of your Twilio numbers. Buy one first, or pick another.", 400);
    const r = await placeCall(a.creds, { to: c.value.to, from: c.value.from, twiml: buildTwiml(c.value.message, c.value.language) }, f);
    log("call", true, c.value.to, c.value.from, r.sid, r.status);
    return { ok: true, sid: r.sid, status: r.status };
  } catch (e) {
    log("call", false, c.value.to, c.value.from, "", e instanceof Error ? e.message : "failed");
    return upstream(e);
  }
}

// ─── SMS / WhatsApp ──────────────────────────────────────────────────────────

export async function message(input: unknown, f?: Fetch): Promise<Outcome<{ sid: string; status: string; channel: "sms" | "whatsapp" }>> {
  const m = sanitizeMessage(input);
  if (!m.value) return fail(m.error);
  const a = twilioAccess();
  if (!a) return fail(NOT_CONNECTED, 400, "not_connected");
  const kind: ActivityKind = m.value.channel;
  const lim = checkLimit(kind);
  if (!lim.ok) return fail(lim.error, 429, "limit");

  let to = m.value.to, from: string | undefined, messagingServiceSid: string | undefined;
  if (m.value.channel === "whatsapp") {
    if (!/^whatsapp:\+[1-9]\d{6,14}$/.test(a.config.whatsappSender)) return fail("Add your WhatsApp sender in API Keys → Twilio first (it looks like whatsapp:+14155238886).", 400, "no_sender");
    to = `whatsapp:${m.value.to}`;
    from = a.config.whatsappSender;
  } else if (m.value.from) {
    from = m.value.from;
  } else if (a.config.messagingServiceSid) {
    messagingServiceSid = a.config.messagingServiceSid;
  } else if (a.config.phoneNumber) {
    from = a.config.phoneNumber;
  } else {
    return fail("Choose a sending number, or buy one first.", 400, "no_sender");
  }
  try {
    if (m.value.channel === "sms" && from && !(await listOwned(a.creds, f)).some((n) => n.phoneNumber === from)) return fail("That number isn't one of your Twilio numbers.", 400);
    const r = await sendMessage(a.creds, { to, from, messagingServiceSid, body: m.value.body }, f);
    log(kind, true, m.value.to, from ?? "Messaging Service", r.sid, r.status);
    return { ok: true, sid: r.sid, status: r.status, channel: m.value.channel };
  } catch (e) {
    log(kind, false, m.value.to, from ?? "Messaging Service", "", e instanceof Error ? e.message : "failed");
    return upstream(e);
  }
}
