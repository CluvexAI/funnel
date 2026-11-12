// Who an invite link belongs to, for "Personal invite from <reseller name>". Reads the reselling database on the
// server; only the display name (the account holder's name) of the
// reseller whose link it is gets returned, and unknown codes just return null (the form still works, the
// application simply isn't attributed).

import { getAuthDb } from "@/lib/auth/store";
import { readReselling } from "@/lib/reselling/store";

interface Row { id?: string; name?: string; code?: string; status?: string; trialEndsAt?: number | null; expiresAt?: number | null }

export function findInviter(code: string, now = Date.now()): { id: string; name: string } | null {
  const wanted = code.trim().toLowerCase();
  if (!wanted || wanted.length > 60) return null;
  const db = readReselling().doc as { resellers?: Row[] } | null;
  const r = (db?.resellers ?? []).find((x) => typeof x.code === "string" && x.code.toLowerCase() === wanted);
  if (!r || typeof r.id !== "string" || typeof r.name !== "string") return null;
  // Only resellers who may currently recruit: active, in a trial that hasn't ended, or newly created and waiting for
  // approval (their link already works, so it must carry their name). Suspended and lapsed resellers show no name.
  const live = (r.status === "active" && !(r.expiresAt && now >= r.expiresAt)) || (r.status === "trial" && !(r.trialEndsAt && now >= r.trialEndsAt)) || r.status === "pending";
  if (!live) return null;
  // The name shown is the name of the person who signs in to this reseller account (the record's own name is only a
  // fallback: it can differ, e.g. the built-in top-level record). A placeholder like "Main reseller" is not a person.
  let holder = "";
  try { holder = getAuthDb().users.find((u) => u.kind === "reseller" && u.resellerId === r.id && u.status === "active")?.name ?? ""; } catch { /* auth store unavailable: use the record name */ }
  const shown = holder.trim() || r.name;
  if (/^main reseller$/i.test(shown.trim())) return null;
  const full = shown.replace(/\s+/g, " ").trim().slice(0, 40);
  return full ? { id: r.id, name: full } : null;
}
