// Is this server ready for custom domains? The records an owner is told to add only work when the platform's target name exists in DNS,
// so the Domain tab asks before showing them. Admins are told what is missing.

import { promises as dns } from "node:dns";
import { cnameTarget } from "@/lib/client-portals/domains";
import { requestedProvisioner } from "@/lib/link-in-bio/provision";

export interface DomainSetup {
  targetResolves: boolean;
  platformIp: boolean;
  provisioner: string;
  nameservers: boolean;
  /** What is missing, in words. Only sent to admins. */
  problems: string[];
}

export interface SetupResolver { resolve4(name: string): Promise<string[]> }

const CACHE_MS = 5 * 60_000;
let cache: { target: string; at: number; ok: boolean } | null = null;
export const resetDomainSetupForTests = (): void => { cache = null; };

async function targetExists(target: string, resolver: SetupResolver, now: number): Promise<boolean> {
  if (cache && cache.target === target && now - cache.at < CACHE_MS) return cache.ok;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // resolve4 follows CNAMEs, so a target that is itself an alias counts.
  const ok = await Promise.race([
    resolver.resolve4(target).then((ips) => ips.length > 0, () => false),
    new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), 3000); }),
  ]);
  clearTimeout(timer);
  cache = { target, at: now, ok };
  return ok;
}

export async function domainSetup(opts: { admin: boolean; nameservers: boolean; resolver?: SetupResolver; now?: number }): Promise<DomainSetup> {
  const target = cnameTarget();
  const targetResolves = await targetExists(target, opts.resolver ?? dns, opts.now ?? Date.now());
  const platformIp = !!(process.env.BIO_PLATFORM_IPV4 ?? "").trim();
  const provisioner = requestedProvisioner();
  const problems: string[] = [];
  if (opts.admin) {
    if (!targetResolves) problems.push(`${target} doesn't exist in DNS, so domains can't point here. Create it for this server, or set SHOPS_CNAME_TARGET.`);
    if (!platformIp) problems.push("BIO_PLATFORM_IPV4 isn't set, so a main domain is given a CNAME that many registrars refuse.");
    if (provisioner !== "caddy") problems.push("HTTPS is manual: after DNS is verified, bind the domain on your host (with and without www), then press Mark HTTPS active in Control → Domains.");
    if (!opts.nameservers) problems.push("Name servers are off. Add the Cloudflare token in Control → Domains to turn them on.");
  }
  return { targetResolves, platformIp, provisioner, nameservers: opts.nameservers, problems };
}
