// Connecting a MAIN domain (brand.com) with name servers. Instead of adding records at their registrar, the owner points the domain's name
// servers at the two that the platform's DNS provider assigns. The platform then runs that domain's DNS: it creates a zone, adds the records
// that send visitors here, and the provider issues HTTPS. Changing the name servers at the registrar can only be done by the domain's real
// owner, so seeing the assigned name servers on the domain IS the proof of ownership (no TXT record needed).
//
// The provider sits behind DnsZoneProvider. Cloudflare is built (CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID); without them the option is
// simply not offered. API calls follow developers.cloudflare.com/api (zones, dns records, zone settings) read at build time.

import { promises as dns } from "node:dns";
import { cnameTarget } from "@/lib/client-portals/domains";
import { withStoredCredentials } from "./dns-settings";

export interface ZoneInfo { zoneId: string; name: string; status: string; nameServers: string[] }

export interface DnsZoneProvider {
  readonly name: string;
  configured(): boolean;
  createZone(hostname: string): Promise<ZoneInfo>;
  /** null when the zone no longer exists. */
  getZone(zoneId: string): Promise<ZoneInfo | null>;
  /** Point the bare domain and www at the platform. */
  setRecords(zoneId: string, hostname: string, target: string): Promise<void>;
  /** Best effort: HTTPS settings for the zone. Never throws. */
  prepare(zoneId: string): Promise<void>;
  deleteZone(zoneId: string): Promise<void>;
}

const API = "https://api.cloudflare.com/client/v4";

interface CfEnvelope<T> { success: boolean; errors?: { code?: number; message?: string }[]; result: T }
interface CfZone { id: string; name: string; status: string; name_servers?: string[] }

export function cloudflareProvider(env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch): DnsZoneProvider {
  const token = (env.CLOUDFLARE_API_TOKEN ?? "").trim();
  const account = (env.CLOUDFLARE_ACCOUNT_ID ?? "").trim();

  async function call<T>(method: string, path: string, body?: object): Promise<T> {
    const res = await fetchImpl(`${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => null)) as CfEnvelope<T> | null;
    if (!res.ok || !json?.success) {
      const msg = json?.errors?.map((e) => e.message).filter(Boolean).join("; ") || `Cloudflare answered ${res.status}.`;
      throw Object.assign(new Error(msg), { status: res.status });
    }
    return json.result;
  }
  const info = (z: CfZone): ZoneInfo => ({ zoneId: z.id, name: z.name.toLowerCase(), status: z.status, nameServers: (z.name_servers ?? []).map((n) => n.toLowerCase()) });

  return {
    name: "cloudflare",
    configured: () => !!token && !!account,
    createZone: async (hostname) => info(await call<CfZone>("POST", "/zones", { name: hostname, account: { id: account }, type: "full" })),
    getZone: async (zoneId) => {
      try { return info(await call<CfZone>("GET", `/zones/${encodeURIComponent(zoneId)}`)); }
      catch (e) { if ((e as { status?: number }).status === 404) return null; throw e; }
    },
    setRecords: async (zoneId, hostname, target) => {
      // Proxied records are flattened by Cloudflare, so a bare domain can point at a hostname, and HTTPS is Cloudflare's.
      for (const name of [hostname, `www.${hostname}`]) {
        await call("POST", `/zones/${encodeURIComponent(zoneId)}/dns_records`, { type: "CNAME", name, content: target, proxied: true, ttl: 1 });
      }
    },
    prepare: async (zoneId) => {
      for (const [id, value] of [["ssl", "full"], ["always_use_https", "on"]] as const) {
        try { await call("PATCH", `/zones/${encodeURIComponent(zoneId)}/settings/${id}`, { value }); } catch { /* a setting that can't be changed must not stop the connection */ }
      }
    },
    deleteZone: async (zoneId) => { try { await call("DELETE", `/zones/${encodeURIComponent(zoneId)}`); } catch (e) { if ((e as { status?: number }).status !== 404) throw e; } },
  };
}

// Credentials from the server settings, or the ones an admin saved in Control Center → Domains.
export const zoneProviderFromEnv = (env: NodeJS.ProcessEnv = process.env): DnsZoneProvider => cloudflareProvider(withStoredCredentials(env));
/** Is the Name Server option available at all? */
export const nameserversAvailable = (provider: DnsZoneProvider = zoneProviderFromEnv()): boolean => provider.configured();
export const zoneTarget = (): string => (process.env.BIO_NS_TARGET ?? "").trim().toLowerCase() || cnameTarget();

export interface NsResolver { resolveNs(name: string): Promise<string[]> }

export interface DelegationCheck { ok: boolean; found: string[]; problems: string[] }

/** The domain is delegated when the name servers published for it are exactly the ones assigned (nothing foreign, at least one). */
export async function checkDelegation(hostname: string, assigned: string[], resolver: NsResolver = dns): Promise<DelegationCheck> {
  const found = (await resolver.resolveNs(hostname).catch(() => [] as string[])).map((n) => n.toLowerCase().replace(/\.$/, ""));
  const want = new Set(assigned.map((n) => n.toLowerCase().replace(/\.$/, "")));
  const foreign = found.filter((n) => !want.has(n));
  if (found.length === 0) return { ok: false, found, problems: [`No name servers were found for ${hostname} yet. Set them at your registrar, then check again.`] };
  if (foreign.length) return { ok: false, found, problems: [`${hostname} still uses ${foreign.join(", ")}. Replace ALL its name servers with: ${assigned.join(", ")}.`] };
  return { ok: true, found, problems: [] };
}
