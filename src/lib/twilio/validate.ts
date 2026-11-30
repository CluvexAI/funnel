// Twilio actions (buy numbers, place calls, send SMS / WhatsApp) — input validation. Client-safe.
// Every action that spends money or contacts a real person goes through these checks first.

export const E164 = /^\+[1-9]\d{6,14}$/;

export const COUNTRIES: { code: string; name: string }[] = [
  { code: "US", name: "United States" }, { code: "CA", name: "Canada" }, { code: "GB", name: "United Kingdom" }, { code: "IN", name: "India" },
  { code: "AU", name: "Australia" }, { code: "SG", name: "Singapore" }, { code: "AE", name: "United Arab Emirates" }, { code: "DE", name: "Germany" },
  { code: "FR", name: "France" }, { code: "IE", name: "Ireland" }, { code: "NZ", name: "New Zealand" }, { code: "ZA", name: "South Africa" },
  { code: "BR", name: "Brazil" }, { code: "MX", name: "Mexico" }, { code: "ES", name: "Spain" }, { code: "IT", name: "Italy" },
  { code: "NL", name: "Netherlands" }, { code: "SE", name: "Sweden" }, { code: "HK", name: "Hong Kong" }, { code: "PH", name: "Philippines" },
];

export type NumberType = "Local" | "Mobile" | "TollFree";
export const NUMBER_TYPES: { id: NumberType; label: string }[] = [
  { id: "Local", label: "Local" }, { id: "Mobile", label: "Mobile" }, { id: "TollFree", label: "Toll-free" },
];

export const CALL_LANGUAGES: { code: string; label: string }[] = [
  { code: "en-US", label: "English (US)" }, { code: "en-GB", label: "English (UK)" }, { code: "en-IN", label: "English (India)" },
  { code: "hi-IN", label: "Hindi" }, { code: "es-ES", label: "Spanish" }, { code: "fr-FR", label: "French" }, { code: "de-DE", label: "German" },
];

export const MAX_CALL_MESSAGE = 500;
export const MAX_SMS_BODY = 1600;

export type Channel = "sms" | "whatsapp";

/** What each kind of action may do per window — a guard against runaway loops and mistakes, not a billing control. */
export const LIMITS: Record<"call" | "sms" | "whatsapp" | "buy" | "release", { max: number; windowMs: number; label: string }> = {
  call: { max: 5, windowMs: 3_600_000, label: "calls per hour" },
  sms: { max: 20, windowMs: 3_600_000, label: "SMS per hour" },
  whatsapp: { max: 20, windowMs: 3_600_000, label: "WhatsApp messages per hour" },
  buy: { max: 3, windowMs: 86_400_000, label: "number purchases per day" },
  release: { max: 5, windowMs: 86_400_000, label: "number releases per day" },
};

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
type Result<T> = { value: T; error?: undefined } | { value?: undefined; error: string };
const fail = <T,>(error: string): Result<T> => ({ error });

/** "+91 98765-43210" → "+919876543210" (a leading + is required so the country is never guessed). */
export function normalizeE164(raw: unknown): string | null {
  const t = str(raw);
  if (!/^\+[\d\s\-().]+$/.test(t)) return null;
  const n = "+" + t.replace(/\D/g, "");
  return E164.test(n) ? n : null;
}

export interface NumberSearch { country: string; type: NumberType; areaCode: string; contains: string }
export function sanitizeSearch(input: unknown): Result<NumberSearch> {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const country = str(o.country).toUpperCase();
  if (!COUNTRIES.some((c) => c.code === country)) return fail("Pick a country.");
  const type = str(o.type) as NumberType;
  if (!NUMBER_TYPES.some((t) => t.id === type)) return fail("Pick a number type (Local, Mobile or Toll-free).");
  const areaCode = str(o.areaCode);
  if (areaCode && !/^\d{1,6}$/.test(areaCode)) return fail("The area code can only contain digits (up to 6).");
  const contains = str(o.contains);
  if (contains && !/^[0-9*]{1,10}$/.test(contains)) return fail("“Contains” can only have digits and * (up to 10).");
  return { value: { country, type, areaCode, contains } };
}

export function sanitizeBuy(input: unknown): Result<{ phoneNumber: string; makeDefault: boolean }> {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const phoneNumber = normalizeE164(o.phoneNumber);
  if (!phoneNumber) return fail("Choose a number to buy.");
  if (o.confirm !== true) return fail("Confirm the purchase first — it adds a monthly charge to your Twilio account.");
  return { value: { phoneNumber, makeDefault: o.makeDefault === true } };
}

export function sanitizeRelease(input: unknown): Result<{ sid: string }> {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const sid = str(o.sid);
  if (!/^PN[0-9a-fA-F]{32}$/.test(sid)) return fail("That isn't a Twilio phone-number id.");
  if (o.confirm !== true) return fail("Confirm releasing the number first — you can't get it back.");
  return { value: { sid } };
}

export interface CallRequest { to: string; from: string; message: string; language: string }
export function sanitizeCall(input: unknown): Result<CallRequest> {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const to = normalizeE164(o.to), from = normalizeE164(o.from);
  if (!to) return fail("Enter the number to call in international format, e.g. +919876543210.");
  if (!from) return fail("Choose which of your numbers to call from.");
  if (to === from) return fail("You can't call a number from itself.");
  const message = str(o.message);
  if (!message) return fail("Write what the call should say.");
  if (message.length > MAX_CALL_MESSAGE) return fail(`Keep the call message under ${MAX_CALL_MESSAGE} characters.`);
  const language = str(o.language) || "en-US";
  if (!CALL_LANGUAGES.some((l) => l.code === language)) return fail("Choose one of the listed languages.");
  if (o.consent !== true) return fail("Tick the box to confirm the person has agreed to be called.");
  return { value: { to, from, message, language } };
}

export interface MessageRequest { channel: Channel; to: string; from: string; body: string }
export function sanitizeMessage(input: unknown): Result<MessageRequest> {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const channel = str(o.channel);
  if (channel !== "sms" && channel !== "whatsapp") return fail("Choose SMS or WhatsApp.");
  const to = normalizeE164(o.to);
  if (!to) return fail("Enter the recipient's number in international format, e.g. +919876543210.");
  const rawFrom = str(o.from);
  const from = rawFrom ? normalizeE164(rawFrom) : "";
  if (rawFrom && !from) return fail("The sending number isn't valid.");
  const body = str(o.body);
  if (!body) return fail("Write the message.");
  if (body.length > MAX_SMS_BODY) return fail(`Keep the message under ${MAX_SMS_BODY} characters.`);
  if (o.consent !== true) return fail("Tick the box to confirm the person has agreed to receive messages.");
  return { value: { channel, to, from: from ?? "", body } };
}

export const escapeXml = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c] as string));

/** The call: read the message aloud, then hang up. Everything the caller typed is XML-escaped. */
export function buildTwiml(message: string, language: string): string {
  return `<Response><Say language="${escapeXml(language)}">${escapeXml(message)}</Say></Response>`;
}
