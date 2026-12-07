// PII for ad platforms: lowercase + trim, then SHA-256. Raw values are never sent.
import { createHash } from "node:crypto";

export const sha256 = (v: string): string => createHash("sha256").update(v).digest("hex");
export const hashEmail = (v: string): string | undefined => { const s = v.trim().toLowerCase(); return s.includes("@") ? sha256(s) : undefined; };
/** Digits only, with the country code (E.164 without "+"). A 10-digit number is assumed Indian (+91). */
export function normalizePhone(v: string): string | undefined {
  let d = v.replace(/\D/g, "");
  if (d.length === 10) d = `91${d}`;
  return d.length >= 8 && d.length <= 15 ? d : undefined;
}
export const hashPhone = (v: string): string | undefined => { const p = normalizePhone(v); return p ? sha256(p) : undefined; };
export const hashName = (v: string): string | undefined => { const s = v.trim().toLowerCase(); return s ? sha256(s) : undefined; };
