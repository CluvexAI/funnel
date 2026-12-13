// AI Meeting: signed links for the consent page and the meeting-service webhook. HMAC-SHA256 with the app's session secret.
// A consent link carries only the persona id and an expiry; the page asks the person to agree or decline in their own words.

import { createHmac, timingSafeEqual } from "node:crypto";
import { sessionSecret } from "@/lib/security/secrets";

export const CONSENT_LINK_DAYS = 14;
const secret = (): string => sessionSecret(["AI_MEETING_SECRET", "SESSION_SECRET", "TOKEN_ENC_KEY"]);
const mac = (kind: string, body: string): string => createHmac("sha256", secret()).update(`ai-meeting-${kind}-v1|${body}`).digest("base64url");
const same = (a: string, b: string): boolean => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

/** "<personaId>.<expiry>.<signature>": opaque to the person, checked on the server. */
export function signConsentToken(personaId: string, now = Date.now(), days = CONSENT_LINK_DAYS): string {
  const body = `${personaId}.${now + days * 86_400_000}`;
  return `${body}.${mac("consent", body)}`;
}

export type TokenCheck = { ok: true; personaId: string } | { ok: false; reason: "invalid" | "expired" };
export function verifyConsentToken(token: string, now = Date.now()): TokenCheck {
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "invalid" };
  const [id, exp, sig] = parts;
  if (!id || !/^\d{10,16}$/.test(exp) || !same(sig, mac("consent", `${id}.${exp}`))) return { ok: false, reason: "invalid" };
  if (Number(exp) < now) return { ok: false, reason: "expired" };
  return { ok: true, personaId: id };
}

/** The webhook address segment for one meeting. The meeting service gives no signature we can rely on, so the address itself is the secret. */
export const hookSignature = (meetingId: string): string => mac("hook", meetingId).slice(0, 32);
export const verifyHookSignature = (meetingId: string, sig: string): boolean => same(sig, hookSignature(meetingId));

/** The slide page the bot shows when it shares its screen: "<expiry>.<signature>" for one meeting, so only the bot we sent (given this address) can read it, and only for a few hours. */
export const STAGE_HOURS = 6;
export function signStageToken(meetingId: string, now = Date.now(), hours = STAGE_HOURS): string {
  const exp = now + hours * 3_600_000;
  return `${exp}.${mac("stage", `${meetingId}.${exp}`)}`;
}
/** The invite link of a Cluvex meeting room: "<expiry>.<signature>" for one meeting. Anyone holding the link may join as a guest until it lapses. */
export const ROOM_HOURS = 12;
export function signRoomToken(meetingId: string, now = Date.now(), hours = ROOM_HOURS): string {
  const exp = now + hours * 3_600_000;
  return `${exp}.${mac("room", `${meetingId}.${exp}`)}`;
}
export function verifyRoomToken(meetingId: string, token: string, now = Date.now()): boolean {
  const [exp, sig, extra] = token.split(".");
  if (extra !== undefined || !exp || !sig || !/^\d{10,16}$/.test(exp)) return false;
  return same(sig, mac("room", `${meetingId}.${exp}`)) && Number(exp) >= now;
}
/** The signature alone, ignoring the expiry: people already in a room keep working after the link lapses, only joining needs a fresh one. */
export function roomTokenSigned(meetingId: string, token: string): boolean {
  const [exp, sig, extra] = token.split(".");
  if (extra !== undefined || !exp || !sig || !/^\d{10,16}$/.test(exp)) return false;
  return same(sig, mac("room", `${meetingId}.${exp}`));
}
export function verifyStageToken(meetingId: string, token: string, now = Date.now()): boolean {
  const [exp, sig, extra] = token.split(".");
  if (extra !== undefined || !exp || !sig || !/^\d{10,16}$/.test(exp)) return false;
  return same(sig, mac("stage", `${meetingId}.${exp}`)) && Number(exp) >= now;
}
