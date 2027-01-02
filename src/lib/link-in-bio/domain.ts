// Link in Bio custom domains. The owner points a domain (links.example.com) at the platform with DNS records; the page is served on it only
// after a real DNS lookup finds the proof (TXT) and the route (CNAME or matching address) AND HTTPS is active. Rules:
//  - A pending claim blocks nobody: each claim has its own TXT proof, so only the real DNS owner can ever verify. The first page to PROVE a
//    host owns it; every other pending claim of it is cleared.
//  - A domain can't be a platform host, the app's own address, or a host a store already verified.
//  - DNS is re-checked daily; three misses in a row mark it lapsed (served for a 7-day grace period, then not). Coming back restores it.
//  - HTTPS is started by the chosen provisioner (lib/link-in-bio/provision.ts) and polled by the cron step until active.

import { randomBytes } from "node:crypto";
import { recordAudit } from "@/lib/admin/audit";
import { userOfReseller } from "@/lib/admin/workspaces";
import { getPortalsDb } from "@/lib/client-portals/store";
import { HOSTNAME_RE, checkDns, cnameTarget, dnsRecordsFor, isApexHostname, isReservedHostname, normalizeHostname, type DnsCheck, type DnsResolver } from "@/lib/client-portals/domains";
import { emailConfigured, sendEmail } from "@/lib/mail/send";
import { sendNotification } from "@/lib/notifications/store";
import { allWorkspaces, currentWorkspace, runInWorkspace } from "@/lib/workspace-context";
import { allHosts, domainCap, entryOf, hostKey, hostKeysOf, indexBuilt, replaceIndex, setDomainCap, wsKey, type HostEntry } from "./hosts";
import { nameserversAvailable, zoneProviderFromEnv, zoneTarget, checkDelegation, type DnsZoneProvider, type NsResolver } from "./nameservers";
import { probeTls, provisionerFromEnv, requestedProvisioner, type DomainProvisioner } from "./provision";
import { LAPSE_AFTER_MISSES, LAPSE_GRACE_MS, dnsHolds, domainServes, sslOf, wwwPairOf, type BioDomain, type BioPage } from "./shared";
import { getPageById, listPages, saveDomain } from "./store";
import { siteHostEntries } from "@/lib/websites/store";

export interface BioRecord { type: "CNAME" | "A" | "TXT"; name: string; value: string; purpose: string }
export type DomainState = "waiting" | "verified" | "securing" | "live" | "attention";

export interface DomainView extends BioDomain {
  state: DomainState;
  /** A plain sentence about what to do next. */
  next: string;
  live: boolean;
  records: BioRecord[];
  cnameTarget: string;
  isApex: boolean;
  /** For a bare domain with no platform address configured: suggest a subdomain instead. */
  recommendSubdomain: boolean;
  provisioner: string;
  method: "records" | "nameservers";
  nameServers: string[];
}

/** A resolver for tests: any lookup it doesn't define comes back empty. */
type AnyResolver = Partial<DnsResolver> & Partial<NsResolver>;
export interface Deps { resolver?: AnyResolver; zones?: DnsZoneProvider; probe?: (host: string) => Promise<boolean> }

const platformIpv4 = (): string => (process.env.BIO_PLATFORM_IPV4 ?? "").trim();

const RESERVED_NOTE = "This is the platform's own address, so it can't be used. Remove it and connect your own domain.";

export function domainState(d: BioDomain, now = Date.now()): DomainState {
  if (d.suspended) return "attention";
  if (d.status === "pending") return "waiting";
  if (!dnsHolds(d, now)) return "attention";
  const ssl = sslOf(d);
  if (ssl === "failed") return "attention";
  if (ssl === "active") return d.status === "lapsed" ? "attention" : "live";
  return ssl === "issuing" ? "securing" : "verified";
}

function nextStep(d: BioDomain, state: DomainState, published: boolean): string {
  if (d.suspended) return "An admin paused this domain. Contact support.";
  if (state === "waiting") return d.method === "nameservers" ? "At your registrar, set your domain's name servers to the ones below, then press Check name servers." : "Add the DNS records below, then press Check DNS.";
  if (d.status === "lapsed") return d.method === "nameservers" ? "Your domain no longer uses our name servers. Set them again to keep the domain live." : "Your DNS records stopped resolving. Put them back to keep the domain live.";
  if (state === "securing") return "DNS is verified. The secure (https) certificate is being set up. This page updates by itself.";
  if (state === "verified") return "DNS is verified. Securing the domain.";
  if (state === "attention") return "The secure (https) setup failed. It is retried automatically. Contact support if it stays like this.";
  return published ? "Your page is live on this domain." : "The domain is ready. Publish the page to put it live.";
}

export function domainView(d: BioDomain, published = true, now = Date.now()): DomainView {
  const reserved = isReservedHostname(d.hostname);
  const state = reserved ? "attention" : domainState(d, now);
  const apex = isApexHostname(d.hostname);
  const ip = platformIpv4();
  const ns = d.method === "nameservers";
  const base = ns ? [] : dnsRecordsFor(d.hostname, d.token);
  // A bare domain can't carry a CNAME at most registrars: with a platform address configured, show an A record instead.
  const own: BioRecord[] = apex && ip ? [{ type: "A", name: "@", value: ip, purpose: "Points your bare domain at the platform." }, base[1]] : base;
  const other = d.pairWww ? wwwPairOf(d.hostname) : null;
  const records: BioRecord[] = ns || reserved ? [] : other ? [...own, pairRecord(other, ip)] : own;
  return { ...d, state, next: reserved ? RESERVED_NOTE : nextStep(d, state, published), live: !reserved && domainServes(d, published, now), records, cnameTarget: cnameTarget(), isApex: apex, recommendSubdomain: apex && !ip && !ns, provisioner: requestedProvisioner(), method: d.method ?? "records", nameServers: d.nameServers ?? [] };
}

/** The second name of a paired domain only has to point here; the first one's TXT record already proves who owns it. */
function pairRecord(host: string, ip: string): BioRecord {
  const purpose = `So ${host} works too.`;
  if (!isApexHostname(host)) return { type: "CNAME", name: "www", value: cnameTarget(), purpose };
  return ip ? { type: "A", name: "@", value: ip, purpose } : { type: "CNAME", name: "@ (or ALIAS / ANAME)", value: cnameTarget(), purpose };
}

// ─── Host index ──────────────────────────────────────────────────────────────

/** Builds the platform-wide host index from every workspace's pages. Safe to run any time (the proxy and cron call it when it is missing). */
export function rebuildHostIndex(): number {
  const hosts: Record<string, HostEntry> = {};
  for (const ws of allWorkspaces()) {
    runInWorkspace(ws, () => {
      for (const p of listPages()) {
        const e = entryOf(ws, p);
        if (e && p.domain) for (const k of hostKeysOf(p.domain)) hosts[k] = e;
      }
    });
  }
  // Websites with a domain too, so a rebuild never drops them.
  // A paired www or bare name never takes a host that someone else connected by name.
  for (const [k, e] of Object.entries(siteHostEntries())) if (!e.alias || !hosts[k]) hosts[k] = e;
  replaceIndex(hosts);
  return Object.keys(hosts).length;
}
let ensured = false;
export function ensureHostIndex(): void {
  if (ensured && indexBuilt()) return;
  if (!indexBuilt()) rebuildHostIndex();
  ensured = true;
}

// ─── Rules ───────────────────────────────────────────────────────────────────

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 10;
const calls = new Map<string, number[]>();
/** DNS lookups cost time: 10 connect/verify calls a minute per workspace. */
export function allowDomainCall(ws: string | null, now = Date.now()): boolean {
  const k = wsKey(ws);
  const recent = (calls.get(k) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) { calls.set(k, recent); return false; }
  recent.push(now);
  calls.set(k, recent);
  return true;
}

/** Has another page (or a store) already PROVEN this host? Pending claims never count. */
export function provenElsewhere(hostname: string, pageId: string): boolean {
  ensureHostIndex();
  const hit = allHosts()[hostKey(hostname)];
  if (hit && !hit.alias && hit.pageId !== pageId) return true;
  return getPortalsDb().domains.some((d) => d.status === "verified" && d.hostname.toLowerCase() === hostname);
}

/** Every pending claim of this host on other pages goes away once one page has proven it. */
export function clearOtherClaims(hostname: string, keepPageId: string): void {
  for (const ws of allWorkspaces()) {
    runInWorkspace(ws, () => {
      for (const p of listPages()) if (p.id !== keepPageId && p.domain?.hostname === hostname && p.domain.status === "pending") { releaseZone(p.domain); saveDomain(p.id, null); }
    });
  }
}

/** Give back the provider's zone for a domain that is going away. Best effort and never blocks the change. */
export function releaseZone(d: BioDomain | null | undefined, provider: DnsZoneProvider = zoneProviderFromEnv()): void {
  if (d?.zoneId && provider.configured()) void provider.deleteZone(d.zoneId).catch(() => undefined);
}

const countDomains = (): number => listPages().filter((p) => p.domain).length;

type Fail = { ok: false; error: string; status: 400 | 404 | 409 | 429 };
export type DomainResult<T = DomainView | null> = { ok: true; domain: T; message?: string; problems?: string[] } | Fail;

const actorId = (): string => currentWorkspace() ?? "agency";
const audit = (action: string, hostname: string, details?: Record<string, unknown>) =>
  recordAudit({ actorId: actorId(), actorEmail: userOfReseller(actorId())?.email ?? "", action: `bio-domain.${action}`, targetType: "bio-domain", targetId: hostname, reason: action, details });

/** Tell the reseller in the app, and by email when email is set up. Never throws: a failed notice must not undo the change. */
export async function notifyOwner(ws: string | null, title: string, body: string, level: "info" | "success" | "warning" = "info", link = "/link-in-bio"): Promise<void> {
  if (!ws) return;
  try {
    sendNotification({ title, body, level, audience: [ws], link }, "system");
    const to = userOfReseller(ws)?.email;
    if (to && emailConfigured()) await sendEmail({ to, subject: title, text: `${body}\n\nOpen Link in Bio in your account to see it.` });
  } catch { /* best effort */ }
}

// ─── Reseller actions ────────────────────────────────────────────────────────

/** The checks both ways of connecting share. Returns the cleaned host, or the refusal. */
function admit(pageId: string, raw: unknown, now: number): { ok: true; page: BioPage; hostname: string } | Fail {
  const page = getPageById(pageId);
  if (!page) return { ok: false, error: "Page not found.", status: 404 };
  if (!allowDomainCall(currentWorkspace(), now)) return { ok: false, error: "Too many tries. Wait a minute and try again.", status: 429 };
  const hostname = normalizeHostname(typeof raw === "string" ? raw : "");
  if (!HOSTNAME_RE.test(hostname)) return { ok: false, error: "Enter a valid domain, e.g. links.example.com.", status: 400 };
  if (isReservedHostname(hostname)) return { ok: false, error: "That domain can't be connected.", status: 400 };
  return { ok: true, page, hostname };
}
const overCap = (page: BioPage): Fail | null =>
  !page.domain && countDomains() >= domainCap(currentWorkspace())
    ? { ok: false, error: `You can connect up to ${domainCap(currentWorkspace())} domains. Remove one first or ask your admin to raise the limit.`, status: 400 }
    : null;

/** Connect with DNS records the owner adds at their registrar (works for a subdomain and, with an A record or ALIAS, a bare domain). */
export function connectDomain(pageId: string, raw: unknown, now = Date.now()): DomainResult {
  const a = admit(pageId, raw, now);
  if (!a.ok) return a;
  const { page, hostname } = a;
  if (page.domain?.hostname === hostname && page.domain.method !== "nameservers") return { ok: true, domain: domainView(page.domain, page.published, now), message: "Add the DNS records below, then check them." };
  if (provenElsewhere(hostname, pageId)) return { ok: false, error: "That domain is already connected to another page or store.", status: 409 };
  const capped = overCap(page);
  if (capped) return capped;
  releaseZone(page.domain); // switching from name servers: the provider's zone is no longer needed
  // A new hostname replaces the old one and needs fresh proof.
  const domain: BioDomain = { hostname, token: `cluvex-verify=${randomBytes(12).toString("base64url")}`, status: "pending", verifiedAt: null, ssl: "none", method: "records" };
  saveDomain(pageId, domain);
  audit("connect", hostname);
  return { ok: true, domain: domainView(domain, page.published, now), message: "Domain saved. Add the DNS records below, then check them." };
}

/**
 * Connect a MAIN domain with name servers. The provider creates a zone for it and assigns two name servers; the owner sets those at their
 * registrar. Setting them is the proof of ownership. A pending claim of the same domain by another page is replaced (it was never delegated,
 * so it proves nothing) and its zone is released, so nobody can lock a domain out by claiming it first.
 */
export async function connectNameserverDomain(pageId: string, raw: unknown, deps: { zones?: DnsZoneProvider; now?: number } = {}): Promise<DomainResult> {
  const now = deps.now ?? Date.now();
  const provider = deps.zones ?? zoneProviderFromEnv();
  if (!provider.configured()) return { ok: false, error: "Connecting with name servers isn't available yet. Ask your admin, or use DNS records.", status: 400 };
  const a = admit(pageId, raw, now);
  if (!a.ok) return a;
  const { page, hostname } = a;
  if (page.domain?.hostname === hostname && page.domain.method === "nameservers") return { ok: true, domain: domainView(page.domain, page.published, now), message: "Set these name servers at your registrar, then check them." };
  if (provenElsewhere(hostname, pageId)) return { ok: false, error: "That domain is already connected to another page or store.", status: 409 };
  const capped = overCap(page);
  if (capped) return capped;

  for (const ws of allWorkspaces()) {
    for (const p of runInWorkspace(ws, () => listPages())) {
      if (p.id !== pageId && p.domain?.hostname === hostname && p.domain.status === "pending") { releaseZone(p.domain, provider); runInWorkspace(ws, () => saveDomain(p.id, null)); }
    }
  }
  releaseZone(page.domain, provider);

  let zone;
  try { zone = await provider.createZone(hostname); }
  catch (e) { return { ok: false, error: `Could not set up DNS for that domain: ${e instanceof Error ? e.message : "the DNS provider refused it."} Name servers only work for a main domain like brand.com. For a subdomain, use DNS records.`, status: 400 }; }
  try { await provider.setRecords(zone.zoneId, hostname, zoneTarget()); }
  catch (e) {
    await provider.deleteZone(zone.zoneId).catch(() => undefined);
    return { ok: false, error: `Could not set up the DNS records: ${e instanceof Error ? e.message : "the DNS provider refused them."}`, status: 400 };
  }
  const domain: BioDomain = { hostname, token: "", status: "pending", verifiedAt: null, ssl: "none", method: "nameservers", zoneId: zone.zoneId, nameServers: zone.nameServers };
  saveDomain(pageId, domain);
  audit("connect", hostname, { method: "nameservers" });
  return { ok: true, domain: domainView(domain, page.published, now), message: "Domain saved. Set these name servers at your registrar, then check them." };
}

/** The shared DNS check, plus: a bare domain may also be proven by an A record at the platform's own address (BIO_PLATFORM_IPV4). */
export async function checkBioDns(hostname: string, token: string, resolver?: DnsResolver): Promise<DnsCheck> {
  const base = await checkDns(hostname, token, resolver);
  const ip = platformIpv4();
  if (base.ok || base.routeOk || !ip || !base.txtOk) return base;
  const r = resolver ?? (await import("node:dns")).promises;
  const mine = await r.resolve4(hostname).catch(() => [] as string[]);
  if (!mine.includes(ip)) return base;
  return { ok: true, txtOk: true, routeOk: true, problems: [] };
}

/** One check for either method: records (TXT proof + CNAME/A) or name servers (delegated to the assigned pair and the zone still exists). */
export async function checkDomain(d: BioDomain, deps: Deps): Promise<{ ok: boolean; problems: string[] }> {
  if (isReservedHostname(d.hostname)) return { ok: false, problems: [RESERVED_NOTE] };
  if (d.method === "nameservers") {
    const provider = deps.zones ?? zoneProviderFromEnv();
    let zone;
    try { zone = d.zoneId ? await provider.getZone(d.zoneId) : null; } catch { return { ok: false, problems: ["Could not reach the DNS provider. Try again in a moment."] }; }
    if (!zone) return { ok: false, problems: ["The DNS setup for this domain no longer exists. Remove the domain and connect it again."] };
    const r = await checkDelegation(d.hostname, d.nameServers?.length ? d.nameServers : zone.nameServers, deps.resolver as NsResolver | undefined);
    return { ok: r.ok, problems: r.problems };
  }
  const c = await checkBioDns(d.hostname, d.token, deps.resolver as DnsResolver | undefined);
  return { ok: c.ok, problems: c.problems };
}

/** Start HTTPS. Records method: the chosen provisioner. Name servers: the provider's zone issues it; we only prepare the zone. */
export async function secureHost(d: BioDomain, deps: Deps & { provisioner?: DomainProvisioner }): Promise<{ ssl: BioDomain["ssl"]; failed: boolean }> {
  try {
    if (d.method === "nameservers") { await (deps.zones ?? zoneProviderFromEnv()).prepare(d.zoneId ?? ""); return { ssl: "issuing", failed: false }; }
    return { ssl: await (deps.provisioner ?? provisionerFromEnv()).register(d.hostname), failed: false };
  } catch { return { ssl: "failed", failed: true }; }
}

/** Where is HTTPS? Name servers: the zone is active and the host answers HTTPS with a valid certificate. */
export async function httpsStatus(d: BioDomain, deps: Deps & { provisioner?: DomainProvisioner }): Promise<NonNullable<BioDomain["ssl"]>> {
  if (d.method !== "nameservers") return (deps.provisioner ?? provisionerFromEnv()).status(d.hostname);
  const zone = d.zoneId ? await (deps.zones ?? zoneProviderFromEnv()).getZone(d.zoneId) : null;
  if (!zone) return "failed";
  if (zone.status !== "active") return "issuing";
  return (await (deps.probe ?? probeTls)(d.hostname)) ? "active" : "issuing";
}

export async function verifyDomain(pageId: string, deps: Deps & { provisioner?: DomainProvisioner; now?: number } = {}): Promise<DomainResult> {
  const now = deps.now ?? Date.now();
  const page = getPageById(pageId);
  if (!page) return { ok: false, error: "Page not found.", status: 404 };
  const current = page.domain;
  if (!current) return { ok: false, error: "Connect a domain first.", status: 400 };
  if (!allowDomainCall(currentWorkspace(), now)) return { ok: false, error: "Too many checks. Wait a minute and try again.", status: 429 };
  const check = await checkDomain(current, deps);
  if (!check.ok) {
    saveDomain(pageId, { ...current, lastCheckedAt: now });
    return { ok: true, domain: domainView({ ...current, lastCheckedAt: now }, page.published, now), problems: check.problems, message: current.method === "nameservers" ? "Name servers not changed yet. This can take a few minutes to a few hours." : "DNS records not found yet. Changes can take a few minutes to a few hours to spread." };
  }
  if (provenElsewhere(current.hostname, pageId)) return { ok: false, error: "That domain was verified by another page or store first.", status: 409 };

  const wasVerified = current.status !== "pending";
  let next: BioDomain = { ...current, status: "verified", verifiedAt: current.verifiedAt ?? now, lastCheckedAt: now, failedChecks: 0, lapsedAt: null };
  if (!wasVerified) {
    const s = await secureHost(current, deps);
    next = { ...next, ssl: s.ssl, sslTries: s.failed ? 1 : 0, sslNextAt: s.failed ? now + 15 * 60_000 : undefined };
  }
  saveDomain(pageId, next);
  clearOtherClaims(current.hostname, pageId);
  if (!wasVerified) audit("verify", current.hostname);
  const live = domainServes(next, page.published, now);
  return {
    ok: true, domain: domainView(next, page.published, now),
    message: live ? "Your page is live on this domain." : "DNS verified. The secure (https) setup is next; this updates by itself.",
  };
}

export function removeDomain(pageId: string, provisioner: DomainProvisioner = provisionerFromEnv(), zones?: DnsZoneProvider): DomainResult {
  const page = getPageById(pageId);
  if (!page) return { ok: false, error: "Page not found.", status: 404 };
  const host = page.domain?.hostname;
  releaseZone(page.domain, zones);
  saveDomain(pageId, null);
  if (host) { audit("remove", host); void provisioner.remove(host).catch(() => undefined); }
  return { ok: true, domain: null, message: "Domain removed." };
}

/** The published page that owns a host that is served right now, in whichever workspace it lives. */
export function findBioPageByHost(host: string, now = Date.now()): BioPage | null {
  ensureHostIndex();
  const e = allHosts()[hostKey(host)];
  if (!e || !domainServes(e, e.published, now)) return null;
  const ws = e.ws === "" ? null : e.ws;
  return runInWorkspace(ws, () => getPageById(e.pageId)) ?? null;
}

// ─── Time-driven upkeep (cron) ───────────────────────────────────────────────

const DNS_EVERY_MS = 86_400_000;
const LAPSED_EVERY_MS = 3_600_000;
const TICK_EVERY_MS = 15 * 60_000;
let lastTick = 0;

export interface DomainTickReport { checked: number; lapsed: number; recovered: number; live: number; retried: number }

/** Re-check DNS, poll HTTPS, retry failed HTTPS. Idempotent; the heavy part runs about every 15 minutes however often it is called. */
export async function runBioDomainTick(now = Date.now(), deps: Deps & { provisioner?: DomainProvisioner; force?: boolean } = {}): Promise<DomainTickReport> {
  const report: DomainTickReport = { checked: 0, lapsed: 0, recovered: 0, live: 0, retried: 0 };
  if (!deps.force && now - lastTick < TICK_EVERY_MS) return report;
  lastTick = now;
  ensureHostIndex();
  for (const ws of allWorkspaces()) {
    const pages = runInWorkspace(ws, () => listPages().filter((p) => p.domain && p.domain.status !== "pending"));
    for (const p of pages) {
      let d = p.domain!;
      const host = d.hostname;
      let changed = false;
      const notices: [string, string, "info" | "success" | "warning"][] = [];

      const every = d.status === "lapsed" ? LAPSED_EVERY_MS : DNS_EVERY_MS;
      if (now - (d.lastCheckedAt ?? 0) >= every) {
        report.checked += 1;
        const check = await checkDomain(d, deps);
        if (check.ok) {
          if (d.status === "lapsed") { report.recovered += 1; notices.push([`${host} is back`, `${host} is set up correctly again. Your page is live there.`, "success"]); }
          d = { ...d, status: "verified", failedChecks: 0, lapsedAt: null, lastCheckedAt: now };
        } else {
          const misses = (d.failedChecks ?? 0) + 1;
          d = { ...d, failedChecks: misses, lastCheckedAt: now };
          if (d.status === "verified" && misses >= LAPSE_AFTER_MISSES) {
            d = { ...d, status: "lapsed", lapsedAt: now };
            report.lapsed += 1;
            notices.push([`${host} needs attention`, `${host} is no longer set up correctly (${d.method === "nameservers" ? "its name servers changed" : "its DNS records stopped resolving"}). Your page keeps working there for 7 days. Fix it to keep the domain.`, "warning"]);
          }
        }
        changed = true;
      }

      if (dnsHolds(d, now)) {
        if (d.ssl === "issuing") {
          const s = await httpsStatus(d, deps).catch(() => "issuing" as const);
          if (s === "active") { d = { ...d, ssl: "active" }; report.live += 1; changed = true; notices.push([`${host} is live`, `${host} is secured and now shows your page.`, "success"]); }
          else if (s === "failed") { d = { ...d, ssl: "failed", sslTries: (d.sslTries ?? 0) + 1, sslNextAt: now + Math.min(6 * 3_600_000, 15 * 60_000 * 2 ** (d.sslTries ?? 0)) }; changed = true; }
        } else if (d.ssl === "failed" && now >= (d.sslNextAt ?? 0)) {
          report.retried += 1;
          const s = await secureHost(d, deps);
          d = { ...d, ssl: s.ssl, sslTries: (d.sslTries ?? 0) + 1, sslNextAt: s.failed ? now + Math.min(6 * 3_600_000, 15 * 60_000 * 2 ** (d.sslTries ?? 0)) : undefined };
          changed = true;
        }
      }

      if (changed) runInWorkspace(ws, () => saveDomain(p.id, d));
      for (const [t, b, l] of notices) { await notifyOwner(ws, t, b, l); runInWorkspace(ws, () => audit(l === "warning" ? "lapse" : "live", host)); }
    }
  }
  return report;
}
export const resetBioDomainTickForTests = (): void => { lastTick = 0; ensured = false; calls.clear(); };

// ─── Admin actions (Control → Domains) ───────────────────────────────────────

export interface DomainRow {
  ws: string; pageId: string; page: string; slug: string; hostname: string; published: boolean;
  method: "records" | "nameservers"; status: BioDomain["status"]; ssl: NonNullable<BioDomain["ssl"]>; state: DomainState; suspended: boolean; lastCheckedAt: number | null; failedChecks: number; verifiedAt: number | null; cap: number;
}

export function listAllDomains(): DomainRow[] {
  const rows: DomainRow[] = [];
  for (const ws of allWorkspaces()) {
    for (const p of runInWorkspace(ws, () => listPages())) {
      const d = p.domain;
      if (!d) continue;
      rows.push({
        ws: wsKey(ws), pageId: p.id, page: p.name, slug: p.slug, hostname: d.hostname, published: p.published, method: d.method ?? "records", status: d.status, ssl: d.ssl ?? (d.status === "pending" ? "none" : "active"),
        state: domainState(d), suspended: !!d.suspended, lastCheckedAt: d.lastCheckedAt ?? null, failedChecks: d.failedChecks ?? 0, verifiedAt: d.verifiedAt, cap: Number.isFinite(domainCap(ws)) ? domainCap(ws) : 0,
      });
    }
  }
  return rows;
}

export type AdminAction = "suspend" | "resume" | "remove" | "recheck" | "ssl-active";

export async function adminDomainAction(ws: string, pageId: string, action: AdminAction, actor: { id: string; email: string }, reason: string, deps: Deps & { now?: number } = {}): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const w = ws === "" ? null : ws;
  const now = deps.now ?? Date.now();
  return runInWorkspace(w, async () => {
    const page = getPageById(pageId);
    const d = page?.domain;
    if (!page || !d) return { ok: false as const, error: "Domain not found.", status: 404 };
    const log = (a: string) => recordAudit({ actorId: actor.id, actorEmail: actor.email, action: `bio-domain.${a}`, targetType: "bio-domain", targetId: d.hostname, reason: reason || a, details: { ws, pageId } });
    if (action === "suspend" || action === "resume") {
      saveDomain(pageId, { ...d, suspended: action === "suspend" });
      log(action);
      await notifyOwner(w, action === "suspend" ? `${d.hostname} was paused` : `${d.hostname} was resumed`, action === "suspend" ? `An admin paused your domain ${d.hostname}. ${reason || ""}`.trim() : `Your domain ${d.hostname} is back on.`, action === "suspend" ? "warning" : "success");
    } else if (action === "remove") {
      releaseZone(d);
      saveDomain(pageId, null);
      log("remove");
      await notifyOwner(w, `${d.hostname} was removed`, `An admin removed your domain ${d.hostname}. ${reason || ""}`.trim(), "warning");
    } else if (action === "ssl-active") {
      if (d.status === "pending") return { ok: false as const, error: "DNS isn't verified yet.", status: 409 };
      saveDomain(pageId, { ...d, ssl: "active", sslTries: 0, sslNextAt: undefined });
      log("ssl-active");
      await notifyOwner(w, `${d.hostname} is live`, `${d.hostname} is secured and now shows your page.`, "success");
    } else {
      const check = await checkDomain(d, deps);
      const next: BioDomain = check.ok
        ? { ...d, status: d.status === "pending" ? "pending" : "verified", failedChecks: 0, lapsedAt: null, lastCheckedAt: now }
        : { ...d, lastCheckedAt: now };
      saveDomain(pageId, next);
      log("recheck");
    }
    return { ok: true as const };
  });
}

export function setCap(ws: string, cap: number, actor: { id: string; email: string }): void {
  setDomainCap(ws, cap);
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "bio-domain.cap", targetType: "workspace", targetId: ws, reason: `cap ${cap}` });
}

export { LAPSE_GRACE_MS };
