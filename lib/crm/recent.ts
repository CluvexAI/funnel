// "Recent signups" social proof on landing pages. Real submissions only, stored in InsForge (`app_documents`, key
// "recent-signups"), and shown masked: first name plus last initial ("Asha K."). Email-looking names are never shown.

import { docIO } from "@/lib/insforge/doc-store";

export interface RecentSignup { id: string; name: string; at: number }
interface Db { version: 1; pages: Record<string, RecentSignup[]> }

const io = docIO("recent-signups", "RECENT_SIGNUPS_PATH", "recent-signups-store.json");
const PER_PAGE = 20;
const MAX_PAGES = 500;
export const SHOW_FOR_DAYS = 14;

function load(): Db {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, pages: raw?.pages && typeof raw.pages === "object" ? (raw.pages as Record<string, RecentSignup[]>) : {} };
}

/** "Asha Kumar" -> "Asha K."; an email, a number or nothing usable -> "Someone". */
export function maskName(raw: string): string {
  const name = raw.trim();
  if (!name || name.includes("@") || /\d{4,}/.test(name)) return "Someone";
  const parts = name.split(/\s+/).filter(Boolean);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  const first = cap(parts[0]).slice(0, 20);
  const last = parts[1]?.charAt(0);
  return last && /\p{L}/u.test(last) ? `${first} ${last.toUpperCase()}.` : first;
}

/** The page a submission came from: "f/<slug>" or "/f/<slug>" -> slug; otherwise the URL path. */
export function pageKeyFor(sourcePageId: unknown, url: unknown): string {
  const fromPath = (p: string): string => {
    const parts = p.split("/").filter(Boolean);
    return (parts[0] === "f" && parts[1] ? parts[1] : parts.join("/")).slice(0, 120);
  };
  if (typeof sourcePageId === "string" && sourcePageId) return fromPath(sourcePageId);
  if (typeof url === "string" && url) {
    try { return fromPath(new URL(url).pathname); } catch { /* fall through */ }
  }
  return "";
}

export function recordRecent(pageKey: string, name: string, now = Date.now()): void {
  if (!pageKey) return;
  const db = load();
  if (!db.pages[pageKey] && Object.keys(db.pages).length >= MAX_PAGES) return;
  const list = db.pages[pageKey] ?? [];
  list.unshift({ id: `s${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: maskName(name), at: now });
  db.pages[pageKey] = list.slice(0, PER_PAGE);
  io.write(db);
}

export function listRecent(pageKey: string, now = Date.now()): RecentSignup[] {
  const cutoff = now - SHOW_FOR_DAYS * 86_400_000;
  const list = Object.prototype.hasOwnProperty.call(load().pages, pageKey) ? load().pages[pageKey] : [];
  return list.filter((s) => s.at >= cutoff).slice(0, 10);
}
