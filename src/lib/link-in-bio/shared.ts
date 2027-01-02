// Pure Link-in-Bio definitions shared by the server store, the renderer and the editor page (no Node imports here).

import { LEGACY_THEME_TEMPLATE } from "./templates";

export { LOGO_DEFAULT, LOGO_MAX, LOGO_MIN, clampLogoSize, safeAccent } from "./templates";

/** The four themes pages had before the redesign. Still readable for old data; new pages use `template`. */
export type ThemeKey = "midnight" | "light" | "ocean" | "sunset";
export { LEGACY_THEME_TEMPLATE };

export interface LinkBlock { type: "link"; id: string; title: string; url: string; enabled: boolean; clicks: number }
export interface BannerBlock { type: "banner"; id: string; imageUrl: string; alt: string; url: string; enabled: boolean; clicks: number }
export interface VideoBlock { type: "video"; id: string; provider: "youtube" | "vimeo"; videoId: string; title: string; enabled: boolean }
/** A video the owner uploaded (stored by us under /api/uploads), played with the browser's own player. */
export interface VideoFileBlock { type: "video_file"; id: string; videoUrl: string; posterUrl: string; title: string; enabled: boolean }
export interface HeadingBlock { type: "heading"; id: string; text: string; enabled: boolean }
export interface TextBlock { type: "text"; id: string; text: string; enabled: boolean }
/** The blocks that hold content. Only these can sit in a row's column. */
export type LeafBlock = LinkBlock | BannerBlock | VideoBlock | VideoFileBlock | HeadingBlock | TextBlock;
/** A row: 1 to 6 columns side by side, each holding content blocks. `cells` always has exactly `columns` lists. */
export interface RowBlock { type: "row"; id: string; columns: number; cells: LeafBlock[][]; enabled: boolean }
/**
 * How wide a section is: "column" (the page's own narrow column, the default), "full" (edge to edge, up to 1920 px) or a width in pixels
 * (centred, and never wider than the screen). Wide sections give rows with many columns room to breathe.
 */
export type SectionWidth = "column" | "full" | number;
export const SECTION_WIDTH_PRESETS = [850, 1000, 1200] as const;
export const COLUMN_WIDTH = 480;
export const MIN_SECTION_WIDTH = 320;
/** Full width is 1920 px (a full-HD screen); a custom width can go up to it. */
export const FULL_WIDTH = 1920;
export const MAX_SECTION_WIDTH = FULL_WIDTH;
/** Anything that is not "full" or a believable pixel width is the default column. A pixel width is clamped to 320 to 1920. */
export function cleanSectionWidth(v: unknown): SectionWidth {
  if (v === "full") return "full";
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{3,4}$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(MAX_SECTION_WIDTH, Math.max(MIN_SECTION_WIDTH, Math.round(n))) : "column";
}
/** The width a section is drawn at, for deciding how roomy its rows are ("full" is 1920 px). */
export const nominalWidth = (w: SectionWidth | undefined): number => (w === undefined || w === "column" ? COLUMN_WIDTH : w === "full" ? FULL_WIDTH : w);

/** A boxed section: a card (with an optional title) that groups content blocks and rows, at a chosen width. */
export interface SectionBlock { type: "section"; id: string; title: string; width: SectionWidth; children: (LeafBlock | RowBlock)[]; enabled: boolean }
export type BioBlock = LeafBlock | RowBlock | SectionBlock;
export type BlockType = BioBlock["type"];
export type LeafType = LeafBlock["type"];
export const LEAF_TYPES: LeafType[] = ["link", "video", "video_file", "banner", "heading", "text"];
export const BLOCK_TYPES: BlockType[] = [...LEAF_TYPES, "row", "section"];
export const MAX_COLUMNS = 6;
export const clampColumns = (n: unknown): number => Math.min(MAX_COLUMNS, Math.max(1, Math.floor(Number(n)) || 1));

/** Every block on the page, containers and what is inside them, in page order. */
export function flattenBlocks(blocks: BioBlock[]): BioBlock[] {
  const out: BioBlock[] = [];
  const walk = (b: BioBlock) => {
    out.push(b);
    if (b.type === "section") b.children.forEach(walk);
    else if (b.type === "row") b.cells.forEach((c) => c.forEach(walk));
  };
  blocks.forEach(walk);
  return out;
}
/** The blocks a visitor can actually see: a block inside a switched-off row or section is not visible even if it is switched on itself. */
export function visibleBlocks(blocks: BioBlock[]): BioBlock[] {
  const out: BioBlock[] = [];
  const walk = (b: BioBlock) => {
    if (!b.enabled) return;
    out.push(b);
    if (b.type === "section") b.children.forEach(walk);
    else if (b.type === "row") b.cells.forEach((c) => c.forEach(walk));
  };
  blocks.forEach(walk);
  return out;
}
/** What counts toward the page limit: every block, including rows and sections. */
export const countBlocks = (blocks: BioBlock[]): number => flattenBlocks(blocks).length;

/** The old shape: links only. Kept so pages saved before blocks existed can still be read. */
export interface BioLink { id: string; title: string; url: string; enabled: boolean; clicks: number }

export type DomainSsl = "none" | "issuing" | "active" | "failed";
export type DomainStatus = "pending" | "verified" | "lapsed";

/**
 * A custom domain for one page. Pending until the owner's DNS records are proven by a real lookup. A verified domain whose DNS later stops
 * resolving becomes `lapsed` (still served for a grace period, then not). A page is served on it only when DNS is proven, HTTPS is active,
 * the page is published and an admin has not suspended it. Records saved before HTTPS tracking existed have no `ssl` and count as active.
 */
export interface BioDomain {
  hostname: string;
  /** The value of the _cluvex-verify TXT record that proves the owner controls the domain. */
  token: string;
  status: DomainStatus;
  verifiedAt: number | null;
  ssl?: DomainSsl;
  lastCheckedAt?: number;
  /** Daily DNS re-checks that found the records missing, in a row. */
  failedChecks?: number;
  lapsedAt?: number | null;
  /** An admin switch: a suspended domain is never served. */
  suspended?: boolean;
  sslTries?: number;
  sslNextAt?: number;
  /** "records": the owner adds DNS records at their registrar (any host). "nameservers": the owner points a main domain's name servers at the platform's DNS provider. */
  method?: "records" | "nameservers";
  /** Websites, records method: the bare domain and its www name answer as one. */
  pairWww?: boolean;
  /** Name-server method: the provider's zone for this domain and the name servers it assigned. */
  zoneId?: string;
  nameServers?: string[];
}

export const LAPSE_AFTER_MISSES = 3;
export const LAPSE_GRACE_MS = 7 * 86_400_000;
export const sslOf = (d: { ssl?: DomainSsl }): DomainSsl => d.ssl ?? "active";

type DomainShape = Pick<BioDomain, "status" | "ssl" | "suspended" | "lapsedAt">;
/** DNS is still good enough to hold the domain: verified, or lapsed but inside the grace period. */
export const dnsHolds = (d: DomainShape, now: number): boolean => d.status === "verified" || (d.status === "lapsed" && now < (d.lapsedAt ?? 0) + LAPSE_GRACE_MS);
/** May a certificate be issued for this host (the Caddy "ask" question)? */
export const wantsCertificate = (d: DomainShape, published: boolean, now: number): boolean => published && !d.suspended && dnsHolds(d, now);
/** Is the page served on this domain right now? */
export const domainServes = (d: DomainShape | null | undefined, published: boolean, now: number): boolean => !!d && wantsCertificate(d, published, now) && sslOf(d) === "active";
/** The domain visitors can use today, or "". */
export const liveHostOf = (p: { domain?: (BioDomain) | null; published: boolean }, now = Date.now()): string => (p.domain && domainServes(p.domain, p.published, now) ? p.domain.hostname : "");

const TWO_PART_ENDINGS = /\.(co|net|org|gen|firm|ind|ac|edu)\.in$|\.(co|org)\.uk$|\.(com|net|org)\.au$|\.(co\.nz|co\.za|com\.sg|com\.br)$/;
/** "brand.com" or "brand.co.in": a domain itself, not a name under one. */
export const isBareDomain = (host: string): boolean => host.split(".").length === (TWO_PART_ENDINGS.test(host) ? 3 : 2);
/** The www name of a bare domain and the other way round; null for any other subdomain. */
export const wwwPairOf = (host: string): string | null => (isBareDomain(host) ? `www.${host}` : host.startsWith("www.") && isBareDomain(host.slice(4)) ? host.slice(4) : null);

export interface BioPage {
  id: string;
  slug: string;
  /** The brand name shown on the page. */
  name: string;
  bio: string;
  avatarUrl: string;
  /** A template key (see templates.ts). */
  template: string;
  /** "" = the template's own accent, otherwise #rrggbb. */
  accent: string;
  /** Logo size in pixels, 64 to 160. */
  logoSize: number;
  showLogo: boolean;
  showName: boolean;
  blocks: BioBlock[];
  /** The page's own domain (www.example.com), when the owner connected one. */
  domain?: BioDomain | null;
  published: boolean;
  views: number;
  createdAt: number;
  updatedAt: number;
  /** Legacy (before the redesign): read for migration, no longer written. */
  theme?: ThemeKey;
  links?: BioLink[];
}

/** The brand shown in the "Made with …" pill at the bottom of every page. */
export const BIO_BRAND = "Cluvex";

export const MAX_BLOCKS = 40;
export const MAX_TEXT = 600;
export const MAX_BIO = 280;

/** Only links a visitor can safely follow: web, mail, phone, WhatsApp. Never javascript:, data:, file:… */
export function safeLinkUrl(raw: string): string | null {
  const v = raw.trim();
  if (!v || v.length > 2000) return null;
  if (/^(mailto:[^\s@]+@[^\s@]+|tel:\+?[\d\s()-]{5,20})$/i.test(v)) return v;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`);
    if ((u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".") && !u.username && !u.password) return u.toString();
  } catch { /* invalid */ }
  return null;
}

/** Avatars and banners: an https image URL or one of our own uploads. */
export function safeAvatarUrl(raw: string): string {
  const v = raw.trim();
  if (/^\/api\/uploads\/[\w.-]+$/.test(v)) return v;
  try { const u = new URL(v); return u.protocol === "https:" && !u.username && !u.password ? u.toString() : ""; } catch { return ""; }
}
/**
 * A self-hosted video: only one of OUR uploads, with a video extension. An outside address is never accepted here (use a YouTube or Vimeo
 * block for those), so a page can never be made to load a video from somewhere we don't control.
 */
export function safeVideoFileUrl(raw: string): string {
  const v = raw.trim();
  return /^\/api\/uploads\/[A-Za-z0-9][\w.-]*\.(mp4|webm|mov|m4v|ogv)$/i.test(v) && !v.includes("..") ? v : "";
}
/** Same rule for a banner image. */
export const safeImageUrl = safeAvatarUrl;

export type VideoRef = { provider: "youtube" | "vimeo"; videoId: string };
const YT_ID = /^[\w-]{11}$/;
const VIMEO_ID = /^\d{6,12}$/;

/**
 * Turns a YouTube or Vimeo address into a provider and an id, or null. The id is checked by a strict pattern and the embed address is
 * built from it by us (never from what was typed), so a video block can only ever point at YouTube or Vimeo.
 */
export function parseVideoUrl(raw: string): VideoRef | null {
  const v = raw.trim();
  if (!v || v.length > 300) return null;
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`); } catch { return null; }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password) return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "youtu.be") { const id = u.pathname.slice(1).split("/")[0]; return YT_ID.test(id) ? { provider: "youtube", videoId: id } : null; }
  if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname === "/watch") { const id = u.searchParams.get("v") ?? ""; return YT_ID.test(id) ? { provider: "youtube", videoId: id } : null; }
    const m = /^\/(?:shorts|embed|live)\/([\w-]{11})\/?$/.exec(u.pathname);
    return m ? { provider: "youtube", videoId: m[1] } : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const m = /^\/(?:video\/)?(\d{6,12})\/?$/.exec(u.pathname);
    return m && VIMEO_ID.test(m[1]) ? { provider: "vimeo", videoId: m[1] } : null;
  }
  return null;
}

/** The embed address for a stored video, built by us from the validated id. "" when the id is not valid. */
export function videoEmbedUrl(provider: string, videoId: string): string {
  if (provider === "youtube" && YT_ID.test(videoId)) return `https://www.youtube-nocookie.com/embed/${videoId}`;
  if (provider === "vimeo" && VIMEO_ID.test(videoId)) return `https://player.vimeo.com/video/${videoId}`;
  return "";
}

export function slugify(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

/** Old links → link blocks (same ids, so existing /go/<id> addresses and click counts keep working). */
export const linksToBlocks = (links: BioLink[]): BioBlock[] => links.map((l) => ({ type: "link" as const, id: l.id, title: l.title, url: l.url, enabled: l.enabled !== false, clicks: l.clicks ?? 0 }));
