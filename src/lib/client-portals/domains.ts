// Custom-domain connection (Store Studio → Domain). The owner points their
// domain at the platform with DNS records, then we verify those records with a
// real DNS lookup before the domain is marked verified. TLS issuance and the
// hosting-side binding of the hostname are the platform admin's final step
// (sslStatus stays "issuing" until then).

import { promises as dns } from "node:dns";
import { isBareDomain } from "@/lib/link-in-bio/shared";
import { shopsBaseDomain } from "./storefront";

export const HOSTNAME_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Normalise user input ("https://WWW.Example.com/") to a bare lowercase hostname. */
export function normalizeHostname(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.$/, "");
}

export function cnameTarget(): string {
  return (process.env.SHOPS_CNAME_TARGET ?? "").trim().toLowerCase() || shopsBaseDomain() || "shops.cluvex.in";
}

/** The platform's own domains, refused even where APP_ORIGIN is a local address (local dev shares the production data). */
const PLATFORM_DOMAINS = ["cluvex.in"];

/** Hosts that can never be connected (the platform's own and obvious non-starters). */
export function isReservedHostname(host: string): boolean {
  const base = shopsBaseDomain();
  const target = cnameTarget();
  // The app's own address (APP_ORIGIN) and everything under it can never be a customer's domain.
  for (const origin of [process.env.APP_ORIGIN, process.env.NEXT_PUBLIC_APP_ORIGIN]) {
    try {
      const app = origin ? new URL(origin).hostname.toLowerCase() : "";
      if (app && (host === app || host.endsWith(`.${app}`))) return true;
    } catch { /* an unparsable origin reserves nothing */ }
  }
  if (PLATFORM_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) return true;
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === target ||
    host.endsWith(`.${target}`) ||
    (base !== "" && (host === base || host.endsWith(`.${base}`)))
  );
}

/** Apex ("example.com") can't carry a CNAME at most DNS providers. */
export function isApexHostname(host: string): boolean {
  return isBareDomain(host);
}

export interface DnsRecord {
  type: "CNAME" | "TXT";
  /** Host/name field as most DNS panels expect it (relative to the domain). */
  name: string;
  value: string;
  purpose: string;
}

export function dnsRecordsFor(hostname: string, verificationToken: string): DnsRecord[] {
  const apex = isApexHostname(hostname);
  return [
    {
      type: "CNAME",
      name: apex ? "@ (or ALIAS / ANAME)" : hostname.split(".")[0],
      value: cnameTarget(),
      purpose: apex
        ? "Points your domain at the store. If your provider blocks a CNAME on the root domain, use an ALIAS/ANAME record, or connect www.yourdomain instead."
        : "Points your domain at the store.",
    },
    {
      type: "TXT",
      name: apex ? "_cluvex-verify" : `_cluvex-verify.${hostname.split(".")[0]}`,
      value: verificationToken,
      purpose: "Proves you own the domain.",
    },
  ];
}

export interface DnsResolver {
  resolveTxt(name: string): Promise<string[][]>;
  resolveCname(name: string): Promise<string[]>;
  resolve4(name: string): Promise<string[]>;
}

export interface DnsCheck {
  ok: boolean;
  txtOk: boolean;
  routeOk: boolean;
  problems: string[];
}

const safe = async <T>(p: Promise<T>, fallback: T): Promise<T> => {
  try {
    return await p;
  } catch {
    return fallback;
  }
};

/**
 * Real DNS check: the TXT proof must exist, and the hostname must route to the
 * platform — via CNAME to the target, or (for apex/ALIAS setups) A records that
 * match the target's.
 */
export async function checkDns(
  hostname: string,
  verificationToken: string,
  resolver: DnsResolver = dns,
): Promise<DnsCheck> {
  const txt = await safe(resolver.resolveTxt(`_cluvex-verify.${hostname}`), [] as string[][]);
  const txtFlat = txt.map((parts) => parts.join(""));
  const txtOk = txtFlat.includes(verificationToken);

  const target = cnameTarget();
  const cnames = (await safe(resolver.resolveCname(hostname), [] as string[])).map((c) => c.toLowerCase().replace(/\.$/, ""));
  let routeOk = cnames.includes(target);
  if (!routeOk) {
    const mine = await safe(resolver.resolve4(hostname), [] as string[]);
    const theirs = await safe(resolver.resolve4(target), [] as string[]);
    routeOk = mine.length > 0 && mine.some((ip) => theirs.includes(ip));
  }

  const problems: string[] = [];
  if (!txtOk) problems.push(`TXT record _cluvex-verify.${hostname} with the verification value was not found yet.`);
  if (!routeOk) problems.push(`${hostname} doesn't point to ${target} yet (CNAME / ALIAS record missing).`);
  return { ok: txtOk && routeOk, txtOk, routeOk, problems };
}
