// Custom domains for websites. Same rules and the same machinery as Link in Bio (lib/link-in-bio/domain.ts): the owner connects a MAIN domain
// by changing its name servers, or a subdomain (or a bare domain with an A record) by adding DNS records. Nothing serves until a real DNS
// lookup finds the proof AND HTTPS is active; DNS is re-checked daily and a domain that stops resolving lapses after three misses.

import { randomBytes } from "node:crypto";
import { recordAudit } from "@/lib/admin/audit";
import { userOfReseller } from "@/lib/admin/workspaces";
import { HOSTNAME_RE, isReservedHostname, normalizeHostname } from "@/lib/client-portals/domains";
import { allowDomainCall, checkDomain, domainView, httpsStatus, notifyOwner, provenElsewhere, releaseZone, secureHost, type Deps, type DomainResult } from "@/lib/link-in-bio/domain";
import { domainCap } from "@/lib/link-in-bio/hosts";
import { zoneProviderFromEnv, zoneTarget, type DnsZoneProvider } from "@/lib/link-in-bio/nameservers";
import { provisionerFromEnv, type DomainProvisioner } from "@/lib/link-in-bio/provision";
import { LAPSE_AFTER_MISSES, dnsHolds, domainServes, wwwPairOf, type BioDomain } from "@/lib/link-in-bio/shared";
import { allWorkspaces, currentWorkspace, runInWorkspace } from "@/lib/workspace-context";
import { countSiteDomains, getSite, listSiteRecords, saveSiteDomain, type WebsiteRecord } from "./store";

type Fail = { ok: false; error: string; status: 400 | 404 | 409 | 429 };

const actorId = (): string => currentWorkspace() ?? "agency";
const audit = (action: string, hostname: string, details?: Record<string, unknown>) =>
  recordAudit({ actorId: actorId(), actorEmail: userOfReseller(actorId())?.email ?? "", action: `site-domain.${action}`, targetType: "site-domain", targetId: hostname, reason: action, details });
const tell = (ws: string | null, title: string, body: string, level: "info" | "success" | "warning" = "info") => notifyOwner(ws, title, body, level, "/website-builder");

export const siteDomainView = (s: WebsiteRecord, now = Date.now()) => (s.domain ? domainView(s.domain, !!s.published, now) : null);

function admit(id: string, raw: unknown, now: number): { ok: true; site: WebsiteRecord; hostname: string } | Fail {
  const site = getSite(id);
  if (!site) return { ok: false, error: "Website not found.", status: 404 };
  if (!allowDomainCall(currentWorkspace(), now)) return { ok: false, error: "Too many tries. Wait a minute and try again.", status: 429 };
  const hostname = normalizeHostname(typeof raw === "string" ? raw : "");
  if (!HOSTNAME_RE.test(hostname)) return { ok: false, error: "Enter a valid domain, e.g. www.example.com.", status: 400 };
  if (isReservedHostname(hostname)) return { ok: false, error: "That domain can't be connected.", status: 400 };
  return { ok: true, site, hostname };
}

const overCap = (site: WebsiteRecord): Fail | null => {
  const cap = domainCap(currentWorkspace());
  return !site.domain && countSiteDomains() >= cap ? { ok: false, error: `You can connect up to ${cap} domains. Remove one first or ask your admin to raise the limit.`, status: 400 } : null;
};

/** Every other pending claim of a host goes away once a site has proven it, in any workspace. */
function clearOtherSiteClaims(hostname: string, keepId: string): void {
  for (const ws of allWorkspaces()) {
    runInWorkspace(ws, () => {
      for (const s of listSiteRecords()) if (s.id !== keepId && s.domain?.hostname === hostname && s.domain.status === "pending") { releaseZone(s.domain); saveSiteDomain(s.id, null); }
    });
  }
}

/** Connect with DNS records: a subdomain (CNAME), or a bare domain with an A record at the platform's address. */
export function connectSiteDomain(id: string, raw: unknown, now = Date.now()): DomainResult {
  const a = admit(id, raw, now);
  if (!a.ok) return a;
  const { site, hostname } = a;
  if (site.domain?.hostname === hostname && site.domain.method !== "nameservers") return { ok: true, domain: domainView(site.domain, !!site.published, now), message: "Add the DNS records below, then check them." };
  if (provenElsewhere(hostname, id)) return { ok: false, error: "That domain is already connected to another website, page or store.", status: 409 };
  const capped = overCap(site);
  if (capped) return capped;
  releaseZone(site.domain);
  const domain: BioDomain = { hostname, token: `cluvex-verify=${randomBytes(12).toString("base64url")}`, status: "pending", verifiedAt: null, ssl: "none", method: "records", ...(wwwPairOf(hostname) ? { pairWww: true } : {}) };
  saveSiteDomain(id, domain);
  audit("connect", hostname);
  return { ok: true, domain: domainView(domain, !!site.published, now), message: "Domain saved. Add the DNS records below, then check them." };
}

/** Connect a MAIN domain with name servers: the provider creates a zone, the owner sets the two name servers it assigns. */
export async function connectSiteNameservers(id: string, raw: unknown, deps: { zones?: DnsZoneProvider; now?: number } = {}): Promise<DomainResult> {
  const now = deps.now ?? Date.now();
  const provider = deps.zones ?? zoneProviderFromEnv();
  if (!provider.configured()) return { ok: false, error: "Connecting with name servers isn't available yet. Ask your admin, or use DNS records.", status: 400 };
  const a = admit(id, raw, now);
  if (!a.ok) return a;
  const { site, hostname } = a;
  if (site.domain?.hostname === hostname && site.domain.method === "nameservers") return { ok: true, domain: domainView(site.domain, !!site.published, now), message: "Set these name servers at your registrar, then check them." };
  if (provenElsewhere(hostname, id)) return { ok: false, error: "That domain is already connected to another website, page or store.", status: 409 };
  const capped = overCap(site);
  if (capped) return capped;
  releaseZone(site.domain, provider);

  let zone;
  try { zone = await provider.createZone(hostname); }
  catch (e) { return { ok: false, error: `Could not set up DNS for that domain: ${e instanceof Error ? e.message : "the DNS provider refused it."} Name servers only work for a main domain like brand.com. For a subdomain, use DNS records.`, status: 400 }; }
  try { await provider.setRecords(zone.zoneId, hostname, zoneTarget()); }
  catch (e) {
    await provider.deleteZone(zone.zoneId).catch(() => undefined);
    return { ok: false, error: `Could not set up the DNS records: ${e instanceof Error ? e.message : "the DNS provider refused them."}`, status: 400 };
  }
  const domain: BioDomain = { hostname, token: "", status: "pending", verifiedAt: null, ssl: "none", method: "nameservers", zoneId: zone.zoneId, nameServers: zone.nameServers };
  saveSiteDomain(id, domain);
  audit("connect", hostname, { method: "nameservers" });
  return { ok: true, domain: domainView(domain, !!site.published, now), message: "Domain saved. Set these name servers at your registrar, then check them." };
}

export async function verifySiteDomain(id: string, deps: Deps & { provisioner?: DomainProvisioner; now?: number } = {}): Promise<DomainResult> {
  const now = deps.now ?? Date.now();
  const site = getSite(id);
  if (!site) return { ok: false, error: "Website not found.", status: 404 };
  const current = site.domain;
  if (!current) return { ok: false, error: "Connect a domain first.", status: 400 };
  if (!allowDomainCall(currentWorkspace(), now)) return { ok: false, error: "Too many checks. Wait a minute and try again.", status: 429 };
  const check = await checkDomain(current, deps);
  if (!check.ok) {
    saveSiteDomain(id, { ...current, lastCheckedAt: now });
    return {
      ok: true, domain: domainView({ ...current, lastCheckedAt: now }, !!site.published, now), problems: check.problems,
      message: current.method === "nameservers" ? "Name servers not changed yet. This can take a few hours. Try again later." : "DNS records not found yet. They can take a few minutes to a few hours. Try again later.",
    };
  }
  if (provenElsewhere(current.hostname, id)) return { ok: false, error: "That domain was verified by another website, page or store first.", status: 409 };

  const wasVerified = current.status !== "pending";
  let next: BioDomain = { ...current, status: "verified", verifiedAt: current.verifiedAt ?? now, lastCheckedAt: now, failedChecks: 0, lapsedAt: null };
  if (!wasVerified) {
    const s = await secureHost(current, deps);
    next = { ...next, ssl: s.ssl, sslTries: s.failed ? 1 : 0, sslNextAt: s.failed ? now + 15 * 60_000 : undefined };
  }
  saveSiteDomain(id, next);
  clearOtherSiteClaims(current.hostname, id);
  if (!wasVerified) audit("verify", current.hostname);
  const live = domainServes(next, !!site.published, now);
  return { ok: true, domain: domainView(next, !!site.published, now), message: live ? "Your website is live on this domain." : "DNS verified. The secure (https) setup is next; this updates by itself." };
}

export function removeSiteDomain(id: string, provisioner: DomainProvisioner = provisionerFromEnv(), zones?: DnsZoneProvider): DomainResult {
  const site = getSite(id);
  if (!site) return { ok: false, error: "Website not found.", status: 404 };
  const host = site.domain?.hostname;
  releaseZone(site.domain, zones);
  saveSiteDomain(id, null);
  if (host) { audit("remove", host); void provisioner.remove(host).catch(() => undefined); }
  return { ok: true, domain: null, message: "Domain removed." };
}

// ─── Time-driven upkeep (cron) ──────────────────────────────────────────────

const DNS_EVERY_MS = 86_400_000;
const LAPSED_EVERY_MS = 3_600_000;
const TICK_EVERY_MS = 15 * 60_000;
let lastTick = 0;
export const resetSiteDomainTickForTests = (): void => { lastTick = 0; };

export interface SiteDomainTickReport { checked: number; lapsed: number; recovered: number; live: number; retried: number }

/** Re-check DNS, poll HTTPS, retry failed HTTPS for every website domain. Idempotent; the heavy part runs about every 15 minutes. */
export async function runSiteDomainTick(now = Date.now(), deps: Deps & { provisioner?: DomainProvisioner; force?: boolean } = {}): Promise<SiteDomainTickReport> {
  const report: SiteDomainTickReport = { checked: 0, lapsed: 0, recovered: 0, live: 0, retried: 0 };
  if (!deps.force && now - lastTick < TICK_EVERY_MS) return report;
  lastTick = now;
  for (const ws of allWorkspaces()) {
    const sites = runInWorkspace(ws, () => listSiteRecords().filter((s) => s.domain && s.domain.status !== "pending"));
    for (const s of sites) {
      let d = s.domain!;
      const host = d.hostname;
      let changed = false;
      const notices: [string, string, "info" | "success" | "warning"][] = [];

      const every = d.status === "lapsed" ? LAPSED_EVERY_MS : DNS_EVERY_MS;
      if (now - (d.lastCheckedAt ?? 0) >= every) {
        report.checked += 1;
        const check = await checkDomain(d, deps);
        if (check.ok) {
          if (d.status === "lapsed") { report.recovered += 1; notices.push([`${host} is back`, `${host} is set up correctly again. Your website is live there.`, "success"]); }
          d = { ...d, status: "verified", failedChecks: 0, lapsedAt: null, lastCheckedAt: now };
        } else {
          const misses = (d.failedChecks ?? 0) + 1;
          d = { ...d, failedChecks: misses, lastCheckedAt: now };
          if (d.status === "verified" && misses >= LAPSE_AFTER_MISSES) {
            d = { ...d, status: "lapsed", lapsedAt: now };
            report.lapsed += 1;
            notices.push([`${host} needs attention`, `${host} is no longer set up correctly (${d.method === "nameservers" ? "its name servers changed" : "its DNS records stopped resolving"}). Your website keeps working there for a few days. Fix it to keep the domain live.`, "warning"]);
          }
        }
        changed = true;
      }

      if (dnsHolds(d, now)) {
        if (d.ssl === "issuing") {
          const st = await httpsStatus(d, deps).catch(() => "issuing" as const);
          if (st === "active") { d = { ...d, ssl: "active" }; report.live += 1; changed = true; notices.push([`${host} is live`, `${host} is secured and now shows your website.`, "success"]); }
          else if (st === "failed") { d = { ...d, ssl: "failed", sslTries: (d.sslTries ?? 0) + 1, sslNextAt: now + Math.min(6 * 3_600_000, 15 * 60_000 * 2 ** (d.sslTries ?? 0)) }; changed = true; }
        } else if (d.ssl === "failed" && now >= (d.sslNextAt ?? 0)) {
          report.retried += 1;
          const r = await secureHost(d, deps);
          d = { ...d, ssl: r.ssl, sslTries: (d.sslTries ?? 0) + 1, sslNextAt: r.failed ? now + Math.min(6 * 3_600_000, 15 * 60_000 * 2 ** (d.sslTries ?? 0)) : undefined };
          changed = true;
        }
      }

      if (changed) runInWorkspace(ws, () => saveSiteDomain(s.id, d));
      for (const [t, b, l] of notices) { await tell(ws, t, b, l); runInWorkspace(ws, () => audit(l === "warning" ? "lapse" : "live", host)); }
    }
  }
  return report;
}
