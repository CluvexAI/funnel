// The platform-wide index of Link in Bio custom domains: hostname → where the page lives. The proxy asks "is this host a customer's domain?"
// on every request, so the answer must not mean opening every workspace's pages. The index is one small document kept in step by the store
// whenever a domain, the published flag, the slug or the page itself changes, and rebuilt from the pages when it does not exist yet.
// Only domains whose DNS was proven (verified or lapsed) are in it: a pending claim never appears here, so it can never serve or block anything.

import { docIO } from "@/lib/insforge/doc-store";
import { currentWorkspace } from "@/lib/workspace-context";
import { dnsHolds, domainServes, wantsCertificate, type BioDomain, type BioPage, type DomainSsl, type DomainStatus, wwwPairOf } from "./shared";

export interface HostEntry {
  /** The paired www or bare name of a website domain. */
  alias?: boolean;
  /** Workspace id ("" = the agency). */
  ws: string;
  pageId: string;
  slug: string;
  published: boolean;
  status: DomainStatus;
  ssl?: DomainSsl;
  suspended?: boolean;
  lapsedAt?: number | null;
  /** "site": a Website Builder website (pageId is the site id). Absent: a Link in Bio page. */
  kind?: "site";
  /** Sites: the slugs of the published inner pages, so the proxy can serve /<page> without opening the site. Absent on entries made before pages had their own addresses. */
  pages?: string[];
}
interface Db { version: 1; hosts: Record<string, HostEntry>; caps: Record<string, number>; built: boolean }

const io = docIO("link-in-bio-hosts", "LINK_IN_BIO_HOSTS_PATH", "link-in-bio-hosts.json");
const CACHE_MS = 30_000;
let cache: { at: number; db: Db } | null = null;

function load(fresh = false): Db {
  const now = Date.now();
  if (!fresh && cache && now - cache.at < CACHE_MS) return cache.db;
  const raw = io.read() as Partial<Db> | null;
  const db: Db = {
    version: 1,
    hosts: raw?.hosts && typeof raw.hosts === "object" ? (raw.hosts as Record<string, HostEntry>) : {},
    caps: raw?.caps && typeof raw.caps === "object" ? (raw.caps as Record<string, number>) : {},
    built: raw?.built === true,
  };
  cache = { at: now, db };
  return db;
}
function save(db: Db): void {
  io.write(db);
  cache = { at: Date.now(), db };
}

export const wsKey = (ws: string | null): string => ws ?? "";
export const hostKey = (host: string): string => host.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");

export const entryOf = (ws: string | null, p: BioPage): HostEntry | null =>
  p.domain && p.domain.status !== "pending"
    ? { ws: wsKey(ws), pageId: p.id, slug: p.slug, published: p.published, status: p.domain.status, ssl: p.domain.ssl, suspended: p.domain.suspended, lapsedAt: p.domain.lapsedAt }
    : null;

/** The host names a domain answers to: a name-server domain also answers on www. */
export const hostKeysOf = (d: { hostname: string; method?: string; pairWww?: boolean }): string[] => {
  const h = hostKey(d.hostname);
  const other = d.pairWww ? wwwPairOf(h) : null;
  if (other) return [h, other];
  return d.method === "nameservers" && !h.startsWith("www.") ? [h, `www.${h}`] : [h];
};

/** The index rows for one domain. A paired www or bare name is marked, so a claim made by name always wins over it. */
export function withAliases(entry: HostEntry, domain: { hostname: string; method?: string; pairWww?: boolean }): Record<string, HostEntry> {
  const alias = domain.pairWww ? wwwPairOf(hostKey(domain.hostname)) : null;
  return Object.fromEntries(hostKeysOf(domain).map((k) => [k, k === alias ? { ...entry, alias: true } : entry]));
}

/** Called by the store after every change to a page (or its removal) so the index never drifts. */
export function syncHost(ws: string | null, page: BioPage | { id: string }, removed = false): void {
  const db = load(true);
  const key = wsKey(ws);
  let changed = false;
  // Forget everything this page held, then record what it holds now.
  for (const [h, e] of Object.entries(db.hosts)) if (e.pageId === page.id && e.ws === key) { delete db.hosts[h]; changed = true; }
  const full = "slug" in page ? (page as BioPage) : null;
  const entry = !removed && full ? entryOf(ws, full) : null;
  if (entry && full?.domain) { for (const k of hostKeysOf(full.domain)) db.hosts[k] = entry; changed = true; }
  if (changed) save(db);
}

/** The same bookkeeping for a Website Builder site: forget what this id held, record what it holds now (nothing when `entry` is null). */
export function syncHostFor(ws: string | null, id: string, domain: { hostname: string; method?: string; pairWww?: boolean } | null | undefined, entry: HostEntry | null): void {
  const db = load(true);
  const key = wsKey(ws);
  let changed = false;
  for (const [h, e] of Object.entries(db.hosts)) if (e.pageId === id && e.ws === key) { delete db.hosts[h]; changed = true; }
  if (entry && domain) {
    for (const [k, e] of Object.entries(withAliases(entry, domain))) if (!e.alias || !db.hosts[k]) db.hosts[k] = e;
    changed = true;
  }
  if (changed) save(db);
}

/** Hosts that are the platform itself: never customer domains, so the proxy skips the lookup for them entirely. */
export function isPlatformHost(host: string): boolean {
  const h = hostKey(host);
  if (!h || h === "localhost" || h.endsWith(".localhost") || /^\d+\.\d+\.\d+\.\d+$/.test(h)) return true;
  for (const origin of [process.env.APP_ORIGIN, process.env.NEXT_PUBLIC_APP_ORIGIN]) {
    try { if (origin && new URL(origin).hostname.toLowerCase() === h) return true; } catch { /* ignore */ }
  }
  const base = (process.env.SHOPS_BASE_DOMAIN ?? "").trim().toLowerCase();
  return !!base && (h === base || h.endsWith(`.${base}`));
}

/** Everything the proxy needs, from the index alone. */
export function lookupHost(host: string): HostEntry | null {
  const h = hostKey(host);
  if (!h || isPlatformHost(h)) return null;
  return load().hosts[h] ?? null;
}
/** The domain a website is live on right now, for a site's public name; null when it has none. Answers from the cached index. */
export function liveSiteHost(slug: string): string | null {
  for (const [host, e] of Object.entries(load().hosts)) if (e.kind === "site" && !e.alias && e.slug === slug && servesNow(e)) return host;
  return null;
}
export const servesNow = (e: HostEntry, now = Date.now()): boolean => domainServes(e, e.published, now);
export const mayHaveCertificate = (e: HostEntry, now = Date.now()): boolean => wantsCertificate(e, e.published, now);
export { dnsHolds };

export const indexBuilt = (): boolean => load(true).built;
export function replaceIndex(hosts: Record<string, HostEntry>): void {
  const db = load(true);
  db.hosts = hosts;
  db.built = true;
  save(db);
}
export function allHosts(): Record<string, HostEntry> { return load(true).hosts; }

export const DEFAULT_DOMAIN_CAP = 3;
export const domainCap = (ws: string | null): number => (ws ? load().caps[ws] ?? DEFAULT_DOMAIN_CAP : Number.POSITIVE_INFINITY);
export function setDomainCap(ws: string, cap: number): void {
  const db = load(true);
  db.caps[ws] = Math.max(0, Math.min(100, Math.floor(cap)));
  save(db);
}
export const currentWsKey = (): string => wsKey(currentWorkspace());
export type { BioDomain };
