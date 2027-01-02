// Global registry of public names (funnel, builder page, course, webinar, bio page, booking page, store, portal) and the
// workspace that owns each. Public pages look the owner up here; duplicates and reserved words are refused. The agency's
// existing pages need no entry: they are found by the old lookup and always win a clash.

import { docIO } from "@/lib/insforge/doc-store";

interface Db { version: 1; names: Record<string, string> } // "kind:slug" -> workspace id
const io = docIO("slug-registry", "SLUG_REGISTRY_PATH", "slug-registry-store.json");

/** Words a public name can never be: they are routes of this app. */
export const RESERVED_SLUGS = new Set([
  "api", "audit", "admin", "login", "logout", "signin", "signup", "reseller", "resellers", "account", "settings", "shop", "pay", "book", "bio", "s", "app",
  "c", "f", "go", "w", "p", "site", "sites", "website-builder", "websites", "tool-library", "dashboard", "reselling", "client-portals", "lead-magnets", "pipeline", "inbox", "coming-soon", "forgot-password",
  "reset-password", "join", "thank-you", "www", "static", "assets", "favicon.ico", "manifest.webmanifest",
]);

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, names: raw?.names && typeof raw.names === "object" ? (raw.names as Record<string, string>) : {} };
};
const keyOf = (kind: string, slug: string) => `${kind}:${slug.trim().toLowerCase()}`;

/** Owner workspace of a registered name, or undefined when nobody registered it. */
export function ownerOf(kind: string, slug: string): string | undefined {
  const names = load().names;
  const k = keyOf(kind, slug);
  return Object.prototype.hasOwnProperty.call(names, k) ? names[k] : undefined;
}

export type ClaimResult = { ok: true } | { ok: false; reason: "reserved" | "taken" | "invalid" };

export function claimSlug(kind: string, slug: string, ws: string): ClaimResult {
  const s = slug.trim().toLowerCase();
  if (!s || s.length > 120) return { ok: false, reason: "invalid" };
  if (RESERVED_SLUGS.has(s)) return { ok: false, reason: "reserved" };
  const db = load();
  const k = keyOf(kind, s);
  if (Object.prototype.hasOwnProperty.call(db.names, k) && db.names[k] !== ws) return { ok: false, reason: "taken" };
  if (db.names[k] !== ws) { db.names[k] = ws; io.write(db); }
  return { ok: true };
}

/** Frees a name, but only for the workspace that owns it. */
export function releaseSlug(kind: string, slug: string, ws: string): void {
  const db = load();
  const k = keyOf(kind, slug);
  if (db.names[k] === ws) { delete db.names[k]; io.write(db); }
}
