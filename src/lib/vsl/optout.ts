// People who asked not to get more video sales letters, kept per reseller workspace. Checked before every send, whoever asks for it.

import { ambientDoc } from "@/lib/workspace-context";

interface Db { version: 1; emails: string[]; phones: string[] }
const io = ambientDoc("vsl-optout", "VSL_OPTOUT_STORE_PATH", "vsl-optout-store.json");
const MAX = 20_000;

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, emails: Array.isArray(raw?.emails) ? raw!.emails.filter((x) => typeof x === "string") : [], phones: Array.isArray(raw?.phones) ? raw!.phones.filter((x) => typeof x === "string") : [] };
};

export const normEmail = (v: unknown): string => (typeof v === "string" ? v.trim().toLowerCase().slice(0, 254) : "");
/** Digits only, so "+91 98765-43210" and "919876543210" are the same person. */
export const normPhone = (v: unknown): string => (typeof v === "string" ? v.replace(/\D/g, "").slice(0, 15) : "");

export function isOptedOut(who: { email?: string; phone?: string }): boolean {
  const db = load();
  const e = normEmail(who.email), p = normPhone(who.phone);
  return (!!e && db.emails.includes(e)) || (!!p && db.phones.includes(p));
}

export function optOut(who: { email?: string; phone?: string }): void {
  const db = load();
  const e = normEmail(who.email), p = normPhone(who.phone);
  if (e && !db.emails.includes(e)) db.emails.push(e);
  if (p && !db.phones.includes(p)) db.phones.push(p);
  db.emails = db.emails.slice(-MAX);
  db.phones = db.phones.slice(-MAX);
  io.write(db);
}
