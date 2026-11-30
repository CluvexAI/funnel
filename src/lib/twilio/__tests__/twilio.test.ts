import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getStored, saveKey } from "../../voice-keys/store";
import { listActivity } from "../activity";
import { buy, call, message, overview, release, search, twilioAccess } from "../actions";
import { buildTwiml, escapeXml, normalizeE164, sanitizeBuy, sanitizeCall, sanitizeMessage, sanitizeRelease, sanitizeSearch } from "../validate";

const SID = "AC" + "a1".repeat(16);
const TOKEN = "0123456789abcdef0123456789abcdef";
const MINE = "+14155550123";
const PN = "PN" + "c3".repeat(16);

type Sent = { method: string; url: string; auth: string; form: Record<string, string> };

/** A pretend Twilio: remembers every request so tests can check exactly what would have been sent. */
function fakeTwilio(over: { owned?: string[]; failCalls?: { status: number; code: number; message: string }; status?: number } = {}) {
  const sent: Sent[] = [];
  const owned = (over.owned ?? [MINE]).map((n, i) => ({ sid: i === 0 ? PN : "PN" + String(i).repeat(32).slice(0, 32), phone_number: n, friendly_name: n, capabilities: { voice: true, sms: true, mms: false }, date_created: "2026-01-01" }));
  const f = (async (url: string, init?: RequestInit) => {
    const u = String(url);
    const method = init?.method ?? "GET";
    const form = Object.fromEntries(new URLSearchParams(String(init?.body ?? "")));
    sent.push({ method, url: u, auth: String((init?.headers as Record<string, string>)?.authorization ?? ""), form });
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (over.status === 401) return json({ code: 20003, message: "Authenticate" }, 401);
    if (u.endsWith("/Balance.json")) return json({ balance: "12.3400", currency: "USD" });
    if (u.includes("/IncomingPhoneNumbers.json") && method === "GET") return json({ incoming_phone_numbers: owned });
    if (u.includes("/IncomingPhoneNumbers.json") && method === "POST") return json({ sid: "PN" + "d4".repeat(16), phone_number: form.PhoneNumber }, 201);
    if (u.includes("/IncomingPhoneNumbers/") && method === "DELETE") return new Response(null, { status: 204 });
    if (u.includes("/AvailablePhoneNumbers/")) return json({ available_phone_numbers: [{ phone_number: "+14155551111", friendly_name: "(415) 555-1111", locality: "San Francisco", region: "CA", capabilities: { voice: true, SMS: true, MMS: true } }] });
    if (u.startsWith("https://pricing.twilio.com/")) return json({ price_unit: "USD", phone_number_prices: [{ number_type: "local", current_price: "1.15" }, { number_type: "toll free", current_price: "2.15" }] });
    if (u.endsWith("/Calls.json")) return over.failCalls ? json(over.failCalls, over.failCalls.status) : json({ sid: "CA" + "e5".repeat(16), status: "queued" }, 201);
    if (u.endsWith("/Messages.json")) return json({ sid: "SM" + "f6".repeat(16), status: "queued" }, 201);
    return json({ message: "not found" }, 404);
  }) as typeof fetch;
  return { f, sent, calls: () => sent.filter((s) => s.method === "POST" && s.url.endsWith("/Calls.json")), messages: () => sent.filter((s) => s.url.endsWith("/Messages.json")) };
}

describe("validation", () => {
  it("normalises numbers and requires the international + form", () => {
    expect(normalizeE164("+91 98765-43210")).toBe("+919876543210");
    expect(normalizeE164("+1 (415) 555-0123")).toBe("+14155550123");
    for (const bad of ["9876543210", "0091 98765 43210", "+0123456789", "+12", "call me", "", undefined, "+91abc"]) expect(normalizeE164(bad), String(bad)).toBeNull();
  });
  it("number search: known country and type, digits-only filters", () => {
    expect(sanitizeSearch({ country: "in", type: "Mobile", areaCode: "22" }).value).toEqual({ country: "IN", type: "Mobile", areaCode: "22", contains: "" });
    expect(sanitizeSearch({ country: "XX", type: "Local" }).error).toMatch(/country/);
    expect(sanitizeSearch({ country: "US", type: "Premium" }).error).toMatch(/type/);
    expect(sanitizeSearch({ country: "US", type: "Local", areaCode: "41a" }).error).toMatch(/digits/);
    expect(sanitizeSearch({ country: "US", type: "Local", contains: "../x" }).error).toMatch(/digits and \*/);
  });
  it("buying and releasing need an explicit confirmation", () => {
    expect(sanitizeBuy({ phoneNumber: "+14155551111" }).error).toMatch(/Confirm the purchase/);
    expect(sanitizeBuy({ phoneNumber: "+14155551111", confirm: true }).value).toEqual({ phoneNumber: "+14155551111", makeDefault: false });
    expect(sanitizeBuy({ phoneNumber: "nope", confirm: true }).error).toMatch(/Choose a number/);
    expect(sanitizeRelease({ sid: PN }).error).toMatch(/Confirm releasing/);
    expect(sanitizeRelease({ sid: "../etc", confirm: true }).error).toMatch(/phone-number id/);
    expect(sanitizeRelease({ sid: PN, confirm: true }).value).toEqual({ sid: PN });
  });
  it("calls and messages need consent, valid numbers and sane length", () => {
    const call = { to: "+919876543210", from: MINE, message: "Hello", consent: true };
    expect(sanitizeCall(call).value).toMatchObject({ to: "+919876543210", from: MINE, language: "en-US" });
    expect(sanitizeCall({ ...call, consent: false }).error).toMatch(/agreed to be called/);
    expect(sanitizeCall({ ...call, to: MINE }).error).toMatch(/from itself/);
    expect(sanitizeCall({ ...call, message: "x".repeat(501) }).error).toMatch(/under 500/);
    expect(sanitizeCall({ ...call, message: "  " }).error).toMatch(/what the call should say/);
    expect(sanitizeCall({ ...call, language: "klingon" }).error).toMatch(/languages/);
    const msg = { channel: "sms", to: "+919876543210", body: "Hi", consent: true };
    expect(sanitizeMessage(msg).value).toMatchObject({ channel: "sms", to: "+919876543210", body: "Hi" });
    expect(sanitizeMessage({ ...msg, consent: false }).error).toMatch(/agreed to receive/);
    expect(sanitizeMessage({ ...msg, channel: "fax" }).error).toMatch(/SMS or WhatsApp/);
    expect(sanitizeMessage({ ...msg, body: "x".repeat(1601) }).error).toMatch(/under 1600/);
    expect(sanitizeMessage({ ...msg, from: "12345" }).error).toMatch(/sending number/);
  });
  it("whatever is typed into a call is escaped before it goes into the TwiML", () => {
    expect(escapeXml(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&apos;");
    const twiml = buildTwiml(`Hi </Say><Dial>+1900</Dial><Say>`, "en-IN");
    expect(twiml).toBe(`<Response><Say language="en-IN">Hi &lt;/Say&gt;&lt;Dial&gt;+1900&lt;/Dial&gt;&lt;Say&gt;</Say></Response>`);
    expect(twiml).not.toContain("<Dial>");
  });
});

describe("Twilio actions", () => {
  let prevKeys: string | undefined, prevAct: string | undefined;
  beforeEach(() => {
    const dir = mkdtempSync(path.join(tmpdir(), "twilio-"));
    prevKeys = process.env.VOICE_KEYS_STORE_PATH; prevAct = process.env.TWILIO_ACTIVITY_PATH;
    process.env.VOICE_KEYS_STORE_PATH = path.join(dir, "keys.json");
    process.env.TWILIO_ACTIVITY_PATH = path.join(dir, "activity.json");
  });
  afterEach(() => {
    if (prevKeys === undefined) delete process.env.VOICE_KEYS_STORE_PATH; else process.env.VOICE_KEYS_STORE_PATH = prevKeys;
    if (prevAct === undefined) delete process.env.TWILIO_ACTIVITY_PATH; else process.env.TWILIO_ACTIVITY_PATH = prevAct;
  });
  const connect = (extra: Record<string, string> = {}) => saveKey("twilio", { accountSid: SID, authToken: TOKEN, ...extra });
  const callInput = { to: "+919876543210", from: MINE, message: "Your appointment is at 5pm.", consent: true };

  it("does nothing until Twilio is connected, and never uses a key Twilio rejected", async () => {
    const t = fakeTwilio();
    expect(twilioAccess()).toBeNull();
    expect(await call(callInput, t.f)).toMatchObject({ ok: false, code: "not_connected" });
    expect(await buy({ phoneNumber: "+14155551111", confirm: true }, t.f)).toMatchObject({ ok: false, code: "not_connected" });
    expect((await overview(t.f)).connected).toBe(false);
    expect(t.sent).toHaveLength(0); // no request left the machine
    connect();
    const { recordTest } = await import("../../voice-keys/store");
    recordTest("twilio", false, "rejected");
    expect(twilioAccess()).toBeNull();
  });

  it("overview shows balance and the numbers you own", async () => {
    connect({ phoneNumber: MINE });
    const o = await overview(fakeTwilio().f);
    expect(o).toMatchObject({ connected: true, balance: { balance: 12.34, currency: "USD" } });
    expect(o.numbers.map((n) => n.phoneNumber)).toEqual([MINE]);
    expect(o.config.phoneNumber).toBe(MINE);
  });

  it("search returns numbers with the monthly price", async () => {
    connect();
    const t = fakeTwilio();
    const r = await search({ country: "US", type: "Local", areaCode: "415" }, t.f);
    expect(r).toMatchObject({ ok: true, price: { monthly: 1.15, unit: "USD" } });
    expect(r.ok && r.numbers[0]).toMatchObject({ phoneNumber: "+14155551111", locality: "San Francisco", capabilities: { voice: true, sms: true, mms: true } });
    expect(t.sent[0].url).toContain("/AvailablePhoneNumbers/US/Local.json?");
    expect(t.sent[0].url).toContain("AreaCode=415");
    expect(t.sent[0].auth).toBe(`Basic ${Buffer.from(`${SID}:${TOKEN}`).toString("base64")}`);
  });

  it("buying: needs confirmation, becomes the default caller ID, and is logged", async () => {
    connect();
    const t = fakeTwilio();
    expect(await buy({ phoneNumber: "+14155551111" }, t.f)).toMatchObject({ ok: false });
    expect(t.sent).toHaveLength(0);
    const r = await buy({ phoneNumber: "+14155551111", confirm: true }, t.f);
    expect(r).toMatchObject({ ok: true, phoneNumber: "+14155551111" });
    expect(t.sent.at(-1)).toMatchObject({ method: "POST", form: { PhoneNumber: "+14155551111" } });
    expect(getStored("twilio")?.values.phoneNumber).toBe("+14155551111"); // first number → default
    expect(getStored("twilio")?.values.authToken).toBe(TOKEN); // credentials survived the update
    expect(listActivity()[0]).toMatchObject({ kind: "buy", ok: true, from: "+14155551111" });
  });

  it("releasing: only numbers in your account; clears the default caller ID", async () => {
    connect({ phoneNumber: MINE });
    const t = fakeTwilio();
    expect(await release({ sid: "PN" + "9".repeat(32), confirm: true }, t.f)).toMatchObject({ ok: false, status: 404 });
    expect(t.sent.some((s) => s.method === "DELETE")).toBe(false);
    expect(await release({ sid: PN, confirm: true }, t.f)).toMatchObject({ ok: true, phoneNumber: MINE });
    expect(t.sent.at(-1)).toMatchObject({ method: "DELETE" });
    expect(getStored("twilio")?.values.phoneNumber).toBeUndefined();
  });

  it("places a call that reads the message, from one of YOUR numbers only", async () => {
    connect();
    const t = fakeTwilio();
    const r = await call(callInput, t.f);
    expect(r).toMatchObject({ ok: true, status: "queued" });
    expect(t.calls()).toHaveLength(1);
    expect(t.calls()[0].form).toEqual({ To: "+919876543210", From: MINE, Twiml: `<Response><Say language="en-US">Your appointment is at 5pm.</Say></Response>` });
    expect(listActivity()[0]).toMatchObject({ kind: "call", ok: true, to: "+919876543210", from: MINE });

    const stranger = await call({ ...callInput, from: "+12025550199" }, t.f);
    expect(stranger).toMatchObject({ ok: false, status: 400 });
    expect(t.calls()).toHaveLength(1); // the second call never reached Twilio
    expect(await call({ ...callInput, consent: false }, t.f)).toMatchObject({ ok: false });
    expect(t.calls()).toHaveLength(1);
  });

  it("surfaces Twilio's own explanation (e.g. trial accounts) and logs the failure", async () => {
    connect();
    const t = fakeTwilio({ failCalls: { status: 400, code: 21219, message: "The number +919876543210 is unverified. Trial accounts may only make calls to verified numbers." } });
    const r = await call(callInput, t.f);
    expect(r).toMatchObject({ ok: false, status: 400 });
    expect(r.ok === false && r.error).toMatch(/unverified/);
    expect(listActivity()[0]).toMatchObject({ kind: "call", ok: false });
  });

  it("a 401 from Twilio is reported as rejected credentials", async () => {
    connect();
    const r = await call(callInput, fakeTwilio({ status: 401 }).f);
    expect(r).toMatchObject({ ok: false, status: 401, code: "rejected" });
  });

  it("enforces the hourly call limit", async () => {
    connect();
    const t = fakeTwilio();
    for (let i = 0; i < 5; i++) expect((await call(callInput, t.f)).ok).toBe(true);
    const sixth = await call(callInput, t.f);
    expect(sixth).toMatchObject({ ok: false, status: 429, code: "limit" });
    expect(sixth.ok === false && sixth.error).toMatch(/5 calls per hour/);
    expect(t.calls()).toHaveLength(5);
  });

  it("SMS: uses the number you pick, else the Messaging Service, else the saved caller ID", async () => {
    const sms = { channel: "sms", to: "+919876543210", body: "Hi there", consent: true };
    connect({ messagingServiceSid: "MG" + "b2".repeat(16), phoneNumber: MINE });
    let t = fakeTwilio();
    await message(sms, t.f);
    expect(t.messages()[0].form).toEqual({ To: "+919876543210", Body: "Hi there", MessagingServiceSid: "MG" + "b2".repeat(16) });
    t = fakeTwilio();
    await message({ ...sms, from: MINE }, t.f);
    expect(t.messages()[0].form).toEqual({ To: "+919876543210", Body: "Hi there", From: MINE });
    expect(await message({ ...sms, from: "+12025550199" }, fakeTwilio().f)).toMatchObject({ ok: false });
    saveKey("twilio", { accountSid: SID, authToken: TOKEN, phoneNumber: MINE });
    t = fakeTwilio();
    await message(sms, t.f);
    expect(t.messages()[0].form.From).toBe(MINE);
    saveKey("twilio", { accountSid: SID, authToken: TOKEN });
    expect(await message(sms, fakeTwilio().f)).toMatchObject({ ok: false, code: "no_sender" });
  });

  it("WhatsApp: needs the saved sender, and prefixes both numbers", async () => {
    const wa = { channel: "whatsapp", to: "+919876543210", body: "Hello on WhatsApp", consent: true };
    connect();
    expect(await message(wa, fakeTwilio().f)).toMatchObject({ ok: false, code: "no_sender" });
    connect({ whatsappSender: "whatsapp:+14155238886" });
    const t = fakeTwilio();
    expect(await message(wa, t.f)).toMatchObject({ ok: true, channel: "whatsapp" });
    expect(t.messages()[0].form).toEqual({ To: "whatsapp:+919876543210", Body: "Hello on WhatsApp", From: "whatsapp:+14155238886" });
    expect(listActivity()[0]).toMatchObject({ kind: "whatsapp", ok: true, to: "+919876543210" });
  });

  it("SMS and WhatsApp have their own hourly limits", async () => {
    connect({ phoneNumber: MINE, whatsappSender: "whatsapp:+14155238886" });
    const t = fakeTwilio();
    for (let i = 0; i < 20; i++) expect((await message({ channel: "sms", to: "+919876543210", body: "x", consent: true }, t.f)).ok).toBe(true);
    expect(await message({ channel: "sms", to: "+919876543210", body: "x", consent: true }, t.f)).toMatchObject({ ok: false, code: "limit" });
    expect((await message({ channel: "whatsapp", to: "+919876543210", body: "x", consent: true }, t.f)).ok).toBe(true); // a different bucket
  });

  it("never writes the credentials into the activity log or returns them", async () => {
    connect({ phoneNumber: MINE, whatsappSender: "whatsapp:+14155238886" });
    const t = fakeTwilio();
    const outs = [await call(callInput, t.f), await message({ channel: "sms", to: "+919876543210", body: "x", consent: true }, t.f), await overview(t.f), await search({ country: "US", type: "Local" }, t.f)];
    expect(JSON.stringify(outs)).not.toContain(TOKEN);
    expect(readFileSync(process.env.TWILIO_ACTIVITY_PATH!, "utf8")).not.toContain(TOKEN);
    expect(JSON.stringify(listActivity())).not.toContain(TOKEN);
  });
});
