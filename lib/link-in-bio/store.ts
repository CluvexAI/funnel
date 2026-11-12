// Link in Bio: one shareable page (/bio/<slug>) listing links, with view and click counts.
// Stored server-side (InsForge `app_documents`, key "link-in-bio"). The public page and the click redirect
// never trust stored data blindly: URLs are re-validated on save AND before redirecting.

import { randomBytes } from "node:crypto";
import { ambientDoc, collectElsewhere } from "@/lib/workspace-context";
import { safeAvatarUrl, safeLinkUrl, slugify, THEMES, type BioLink, type BioPage, type ThemeKey } from "./shared";

export { safeAvatarUrl, safeLinkUrl, slugify, THEMES };
export type { BioLink, BioPage, ThemeKey };

const RESERVED = new Set(["api", "admin", "login", "new", "edit", "index"]);
const MAX_PAGES = 50;
const MAX_LINKS = 40;

interface Db { version: 1; pages: BioPage[] }
const io = ambientDoc("link-in-bio", "LINK_IN_BIO_STORE_PATH", "link-in-bio-store.json");

function load(): Db {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, pages: Array.isArray(raw?.pages) ? raw!.pages : [] };
}

const id = (p: string) => `${p}_${randomBytes(6).toString("base64url")}`;
const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

export const listPages = (): BioPage[] => load().pages.slice().sort((a, b) => b.createdAt - a.createdAt);
export const getPageBySlug = (slug: string): BioPage | undefined => load().pages.find((p) => p.slug === slug);
export const getPageById = (pid: string): BioPage | undefined => load().pages.find((p) => p.id === pid);

export interface PageInput { name?: unknown; slug?: unknown; bio?: unknown; avatarUrl?: unknown; theme?: unknown; published?: unknown; links?: unknown }

function applyInput(db: Db, page: BioPage, input: PageInput): { ok: true } | { ok: false; error: string } {
  if (input.name !== undefined) {
    const name = str(input.name, 80);
    if (!name) return { ok: false, error: "Give the page a name." };
    page.name = name;
  }
  if (input.slug !== undefined) {
    const slug = slugify(str(input.slug, 60));
    if (slug.length < 3) return { ok: false, error: "The web address needs at least 3 letters or numbers." };
    if (RESERVED.has(slug)) return { ok: false, error: "That address is reserved. Pick another." };
    if (db.pages.some((p) => p.slug === slug && p.id !== page.id) || collectElsewhere(() => load().pages.map((p) => p.slug)).includes(slug)) return { ok: false, error: "That address is already taken." };
    page.slug = slug;
  }
  if (input.bio !== undefined) page.bio = str(input.bio, 280);
  if (input.avatarUrl !== undefined) page.avatarUrl = safeAvatarUrl(str(input.avatarUrl, 500));
  if (input.theme !== undefined && typeof input.theme === "string" && input.theme in THEMES) page.theme = input.theme as ThemeKey;
  if (input.published !== undefined) page.published = input.published === true;
  if (input.links !== undefined) {
    if (!Array.isArray(input.links)) return { ok: false, error: "Links must be a list." };
    if (input.links.length > MAX_LINKS) return { ok: false, error: `Up to ${MAX_LINKS} links per page.` };
    const existing = new Map(page.links.map((l) => [l.id, l]));
    const next: BioLink[] = [];
    for (const raw of input.links as Record<string, unknown>[]) {
      const title = str(raw?.title, 80);
      const url = safeLinkUrl(str(raw?.url, 2000));
      if (!title) return { ok: false, error: "Every link needs a title." };
      if (!url) return { ok: false, error: `"${title}" doesn't have a valid link. Use a web address, mailto: or tel:.` };
      const prev = typeof raw?.id === "string" ? existing.get(raw.id) : undefined;
      // Counts belong to the server: an edit can never set or reset them.
      next.push({ id: prev?.id ?? id("lnk"), title, url, enabled: raw?.enabled !== false, clicks: prev?.clicks ?? 0 });
    }
    page.links = next;
  }
  page.updatedAt = Date.now();
  return { ok: true };
}

export function createPage(input: PageInput, now = Date.now()): { ok: true; page: BioPage } | { ok: false; error: string } {
  const db = load();
  if (db.pages.length >= MAX_PAGES) return { ok: false, error: `You can have up to ${MAX_PAGES} pages.` };
  const name = str(input.name, 80);
  const page: BioPage = {
    id: id("bio"), slug: "", name, bio: "", avatarUrl: "", theme: "midnight", published: false, links: [], views: 0, createdAt: now, updatedAt: now,
  };
  const withSlug: PageInput = { ...input, slug: input.slug ?? name };
  const r = applyInput(db, page, withSlug);
  if (!r.ok) return r;
  db.pages.push(page);
  io.write(db);
  return { ok: true, page };
}

export function updatePage(pid: string, input: PageInput): { ok: true; page: BioPage } | { ok: false; error: string; status: 404 | 400 } {
  const db = load();
  const page = db.pages.find((p) => p.id === pid);
  if (!page) return { ok: false, error: "Page not found.", status: 404 };
  const r = applyInput(db, page, input);
  if (!r.ok) return { ...r, status: 400 };
  io.write(db);
  return { ok: true, page };
}

export function deletePage(pid: string): boolean {
  const db = load();
  const n = db.pages.length;
  db.pages = db.pages.filter((p) => p.id !== pid);
  if (db.pages.length === n) return false;
  io.write(db);
  return true;
}

/** Count a page view (public, best effort). */
export function recordView(slug: string): void {
  const db = load();
  const page = db.pages.find((p) => p.slug === slug && p.published);
  if (!page) return;
  page.views += 1;
  io.write(db);
}

/** Count a click and return where to send the visitor, or null when the link isn't available. */
export function recordClick(slug: string, linkId: string): string | null {
  const db = load();
  const page = db.pages.find((p) => p.slug === slug && p.published);
  const link = page?.links.find((l) => l.id === linkId && l.enabled);
  if (!page || !link) return null;
  const target = safeLinkUrl(link.url); // re-validate: never redirect on trust
  if (!target) return null;
  link.clicks += 1;
  io.write(db);
  return target;
}
