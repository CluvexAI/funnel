// Link in Bio: one shareable page (/bio/<slug>) made of blocks (links, videos, banners, headings, text) in one of 150 templates, with view and
// click counts. Stored server-side (InsForge `app_documents`, key "link-in-bio"). The public page and the click redirect never trust stored
// data blindly: URLs are re-validated on save AND before redirecting, and nothing a user types ever reaches CSS.

import { randomBytes } from "node:crypto";
import { ambientDoc, collectElsewhere, currentWorkspace } from "@/lib/workspace-context";
import { checkTotalCount, quotaMessage, totalLimit } from "@/lib/workspace-quota";
import { syncHost } from "./hosts";
import {
  BLOCK_TYPES, LEGACY_THEME_TEMPLATE, LEAF_TYPES, cleanSectionWidth, clampColumns, flattenBlocks, visibleBlocks, LOGO_DEFAULT, MAX_BIO, MAX_BLOCKS, MAX_TEXT, clampLogoSize, linksToBlocks, parseVideoUrl, safeAccent, safeAvatarUrl, safeImageUrl, safeLinkUrl, safeVideoFileUrl, slugify,
  type BioBlock, type BioDomain, type BioLink, type BioPage, type LeafBlock, type LeafType, type RowBlock,
} from "./shared";
import { DEFAULT_TEMPLATE, hasTemplate } from "./templates";

export { safeAvatarUrl, safeImageUrl, safeLinkUrl, slugify };
export type { BioBlock, BioLink, BioPage };

const RESERVED = new Set(["api", "admin", "login", "new", "edit", "index"]);
const MAX_PAGES = 50; // a safety cap; the real limit is the admin's Link in Bio quota (Trial preset: 3, Active: none)

interface Db { version: 1; pages: BioPage[] }
const io = ambientDoc("link-in-bio", "LINK_IN_BIO_STORE_PATH", "link-in-bio-store.json");

/**
 * A page saved before the redesign has `links` and a `theme` and none of the new fields: give it blocks (the same ids), the closest template,
 * and the defaults. This happens on read; the upgraded copy is written the next time the page is saved.
 */
function upgrade(p: BioPage): BioPage {
  const next: BioPage = { ...p };
  if (!Array.isArray(next.blocks)) next.blocks = linksToBlocks(Array.isArray(p.links) ? p.links : []);
  if (!hasTemplate(next.template)) next.template = (p.theme && LEGACY_THEME_TEMPLATE[p.theme]) || DEFAULT_TEMPLATE;
  next.accent = safeAccent(next.accent);
  next.logoSize = clampLogoSize(next.logoSize);
  next.showLogo = next.showLogo !== false;
  next.showName = next.showName !== false;
  delete next.links;
  return next;
}

function load(): Db {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, pages: Array.isArray(raw?.pages) ? raw!.pages.map(upgrade) : [] };
}

const id = (p: string) => `${p}_${randomBytes(6).toString("base64url")}`;
const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

export const listPages = (): BioPage[] => load().pages.slice().sort((a, b) => b.createdAt - a.createdAt);
export const getPageBySlug = (slug: string): BioPage | undefined => load().pages.find((p) => p.slug === slug);
export const getPageById = (pid: string): BioPage | undefined => load().pages.find((p) => p.id === pid);

// ─── Blocks ──────────────────────────────────────────────────────────────────

export type BlocksResult = { ok: true; blocks: BioBlock[] } | { ok: false; error: string };

/** Where a block is being placed: the page, inside a section, or inside a row's column. Rows only hold content; sections hold content and rows. */
type Place = "top" | "section" | "cell";
interface Ctx { prev: Map<string, BioBlock>; seen: Set<string>; count: number }
type Cleaned<T> = { ok: true; block: T } | { ok: false; error: string };

/** One content block, re-validated by type. */
function cleanLeaf(raw: Record<string, unknown>, type: LeafType, bid: string, keep: BioBlock | undefined, enabled: boolean): Cleaned<LeafBlock> {
  const ok = (block: LeafBlock): Cleaned<LeafBlock> => ({ ok: true, block });
  if (type === "link") {
    const title = str(raw.title, 80);
    const url = safeLinkUrl(str(raw.url, 2000));
    if (!title) return { ok: false, error: "Every link needs a title." };
    if (!url) return { ok: false, error: `"${title}" doesn't have a valid link. Use a web address, mailto: or tel:.` };
    return ok({ type, id: bid, title, url, enabled, clicks: keep?.type === "link" ? keep.clicks : 0 });
  }
  if (type === "banner") {
    const imageUrl = safeImageUrl(str(raw.imageUrl, 500));
    if (!imageUrl) return { ok: false, error: "A banner needs an image: upload one, or use an https picture address." };
    const rawUrl = str(raw.url, 2000);
    const url = rawUrl ? safeLinkUrl(rawUrl) : "";
    if (rawUrl && !url) return { ok: false, error: "The banner's link isn't valid. Use a web address, mailto: or tel:." };
    return ok({ type, id: bid, imageUrl, alt: str(raw.alt, 120), url: url ?? "", enabled, clicks: keep?.type === "banner" ? keep.clicks : 0 });
  }
  if (type === "video") {
    // Accept a pasted address, or a provider and id already saved. Either way only YouTube and Vimeo ids survive.
    const ref = typeof raw.url === "string" && raw.url.trim() ? parseVideoUrl(raw.url) : parseVideoUrl(`${raw.provider === "vimeo" ? "https://vimeo.com/" : "https://youtu.be/"}${str(raw.videoId, 40)}`);
    if (!ref) return { ok: false, error: "Paste a YouTube or Vimeo video address." };
    return ok({ type, id: bid, provider: ref.provider, videoId: ref.videoId, title: str(raw.title, 80), enabled });
  }
  if (type === "video_file") {
    const videoUrl = safeVideoFileUrl(str(raw.videoUrl, 500));
    if (!videoUrl) return { ok: false, error: "Upload a video file (MP4, WebM, MOV, M4V or OGV)." };
    return ok({ type, id: bid, videoUrl, posterUrl: safeImageUrl(str(raw.posterUrl, 500)), title: str(raw.title, 80), enabled });
  }
  if (type === "heading") {
    const text = str(raw.text, 80);
    if (!text) return { ok: false, error: "A heading needs some text." };
    return ok({ type, id: bid, text, enabled });
  }
  const text = str(raw.text, MAX_TEXT);
  if (!text) return { ok: false, error: "A text block needs some text." };
  return ok({ type: "text", id: bid, text, enabled });
}

function cleanNode(raw: unknown, place: Place, ctx: Ctx): Cleaned<BioBlock> {
  if (!raw || typeof raw !== "object") return { ok: false, error: "That kind of block isn't supported." };
  const r = raw as Record<string, unknown>;
  const type = r.type;
  if (typeof type !== "string" || !(BLOCK_TYPES as string[]).includes(type)) return { ok: false, error: "That kind of block isn't supported." };
  const isLeaf = (LEAF_TYPES as string[]).includes(type);
  if (place === "cell" && !isLeaf) return { ok: false, error: "A column can only hold content, not another row or section." };
  if (place === "section" && type === "section") return { ok: false, error: "A section can't hold another section." };
  if (++ctx.count > MAX_BLOCKS) return { ok: false, error: `Up to ${MAX_BLOCKS} blocks per page (rows and sections count).` };

  const old = typeof r.id === "string" ? ctx.prev.get(r.id) : undefined;
  // An id is kept only when it belongs to a saved block of the same type and is used once; anything else gets a fresh id.
  const keep = old && old.type === type && !ctx.seen.has(old.id) ? old : undefined;
  const bid = keep?.id ?? id("blk");
  ctx.seen.add(bid);
  const enabled = r.enabled !== false;

  if (isLeaf) return cleanLeaf(r, type as LeafType, bid, keep, enabled);

  if (type === "row") {
    const columns = clampColumns(r.columns);
    const given = Array.isArray(r.cells) ? r.cells : [];
    const cells: LeafBlock[][] = [];
    for (let c = 0; c < columns; c++) {
      const list = Array.isArray(given[c]) ? (given[c] as unknown[]) : [];
      const col: LeafBlock[] = [];
      for (const item of list) {
        const n = cleanNode(item, "cell", ctx);
        if (!n.ok) return n;
        col.push(n.block as LeafBlock);
      }
      cells.push(col);
    }
    return { ok: true, block: { type: "row", id: bid, columns, cells, enabled } };
  }

  const kids = Array.isArray(r.children) ? r.children : [];
  const children: (LeafBlock | RowBlock)[] = [];
  for (const item of kids) {
    const n = cleanNode(item, "section", ctx);
    if (!n.ok) return n;
    children.push(n.block as LeafBlock | RowBlock);
  }
  return { ok: true, block: { type: "section", id: bid, title: str(r.title, 80), width: cleanSectionWidth(r.width), children, enabled } };
}

/**
 * Cleans a list of blocks from the editor. Every field is re-validated by type, rows and sections included (a row's columns, a section's
 * content). Click counts belong to the server: they carry over by id from the saved page, wherever the block now sits, and can never be set
 * or reset by an edit. Rows and sections count toward the page limit.
 */
export function sanitizeBlocks(input: unknown, existing: BioBlock[] = []): BlocksResult {
  if (!Array.isArray(input)) return { ok: false, error: "Blocks must be a list." };
  if (input.length > MAX_BLOCKS) return { ok: false, error: `Up to ${MAX_BLOCKS} blocks per page.` };
  const ctx: Ctx = { prev: new Map(flattenBlocks(existing).map((b) => [b.id, b])), seen: new Set(), count: 0 };
  const out: BioBlock[] = [];
  for (const raw of input) {
    const n = cleanNode(raw, "top", ctx);
    if (!n.ok) return n;
    out.push(n.block);
  }
  return { ok: true, blocks: out };
}

// ─── Pages ───────────────────────────────────────────────────────────────────

export interface PageInput {
  name?: unknown; slug?: unknown; bio?: unknown; avatarUrl?: unknown; published?: unknown;
  template?: unknown; accent?: unknown; logoSize?: unknown; showLogo?: unknown; showName?: unknown; blocks?: unknown;
  /** The old shape, still accepted from older clients: becomes link blocks. */
  links?: unknown; theme?: unknown;
}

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
  if (input.bio !== undefined) page.bio = str(input.bio, MAX_BIO);
  if (input.avatarUrl !== undefined) page.avatarUrl = safeAvatarUrl(str(input.avatarUrl, 500));
  if (input.template !== undefined) {
    if (!hasTemplate(input.template)) return { ok: false, error: "That template doesn't exist." };
    page.template = input.template;
  } else if (input.theme !== undefined && typeof input.theme === "string" && input.theme in LEGACY_THEME_TEMPLATE) {
    page.template = LEGACY_THEME_TEMPLATE[input.theme]; // an older client picking a theme
  }
  // An invalid accent is not an error: it is simply not an accent. Only #rrggbb is ever kept.
  if (input.accent !== undefined) page.accent = safeAccent(input.accent);
  if (input.logoSize !== undefined) page.logoSize = clampLogoSize(input.logoSize);
  if (input.showLogo !== undefined) page.showLogo = input.showLogo === true;
  if (input.showName !== undefined) page.showName = input.showName === true;
  if (input.published !== undefined) page.published = input.published === true;
  const rawBlocks = input.blocks !== undefined ? input.blocks : input.links !== undefined && Array.isArray(input.links)
    ? (input.links as Record<string, unknown>[]).map((l) => ({ ...l, type: "link" })) : undefined;
  if (rawBlocks !== undefined) {
    const r = sanitizeBlocks(rawBlocks, page.blocks);
    if (!r.ok) return r;
    page.blocks = r.blocks;
  }
  page.updatedAt = Date.now();
  return { ok: true };
}

/** How many pages this workspace may have (null = unlimited). Set by the admin per Trial / Active preset or per reseller. */
export const pageLimit = (): number | null => totalLimit(currentWorkspace(), "link-in-bio");

export function createPage(input: PageInput, now = Date.now()): { ok: true; page: BioPage } | { ok: false; error: string; code?: "quota" } {
  const db = load();
  const q = checkTotalCount(currentWorkspace(), "link-in-bio", db.pages.length);
  if (!q.ok) return { ok: false, error: quotaMessage(q), code: "quota" };
  if (db.pages.length >= MAX_PAGES) return { ok: false, error: `You can have up to ${MAX_PAGES} pages.` };
  const name = str(input.name, 80);
  const page: BioPage = {
    id: id("bio"), slug: "", name, bio: "", avatarUrl: "", template: DEFAULT_TEMPLATE, accent: "", logoSize: LOGO_DEFAULT, showLogo: true, showName: true,
    blocks: [], published: false, views: 0, createdAt: now, updatedAt: now,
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
  syncHost(currentWorkspace(), page);
  return { ok: true, page };
}

/** Sets or clears the page's custom domain. Only lib/link-in-bio/domain.ts calls this, after validating the host and checking it is free. */
export function saveDomain(pid: string, domain: BioDomain | null): boolean {
  const db = load();
  const page = db.pages.find((p) => p.id === pid);
  if (!page) return false;
  page.domain = domain;
  page.updatedAt = Date.now();
  io.write(db);
  syncHost(currentWorkspace(), page);
  return true;
}

export function deletePage(pid: string): boolean {
  const db = load();
  const n = db.pages.length;
  db.pages = db.pages.filter((p) => p.id !== pid);
  if (db.pages.length === n) return false;
  io.write(db);
  syncHost(currentWorkspace(), { id: pid }, true);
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

/** Count a click on a link or banner block and return where to send the visitor, or null when it isn't available. */
export function recordClick(slug: string, blockId: string): string | null {
  const db = load();
  const page = db.pages.find((p) => p.slug === slug && p.published);
  const block = page ? visibleBlocks(page.blocks).find((b) => b.id === blockId) : undefined;
  if (!page || !block || (block.type !== "link" && block.type !== "banner") || !block.url) return null;
  const target = safeLinkUrl(block.url); // re-validate: never redirect on trust
  if (!target) return null;
  block.clicks += 1;
  io.write(db);
  return target;
}
