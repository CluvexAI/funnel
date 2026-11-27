// Fetch a URL a USER typed in (AI Audit fetches prospects' websites) without becoming an SSRF hole:
// http(s) only, no credentials in the URL, every hop's host is resolved and refused if it points at a
// private / loopback / link-local / metadata address, redirects are followed manually (max 4) and re-checked,
// with a hard timeout and body-size cap.

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export class UnsafeUrlError extends Error {}

/** True for addresses a public website fetch must never reach. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
      (a === 169 && b === 254) || // link-local incl. cloud metadata 169.254.169.254
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  const v6 = ip.toLowerCase();
  if (v6 === "::" || v6 === "::1") return true;
  if (v6.startsWith("::ffff:")) return isPrivateAddress(v6.slice(7)); // IPv4-mapped
  return /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith("ff"); // ULA, link-local, multicast
}

/** Parse + validate a user-supplied address. Adds https:// when the scheme is missing. */
export function normalizePublicUrl(input: string): URL {
  const raw = input.trim();
  if (!raw || raw.length > 2000) throw new UnsafeUrlError("Enter a website address.");
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new UnsafeUrlError("That doesn't look like a website address.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new UnsafeUrlError("Only http and https addresses can be checked.");
  if (url.username || url.password) throw new UnsafeUrlError("Addresses with a username or password aren't allowed.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".") && !isIP(host)) {
    throw new UnsafeUrlError("That address isn't a public website.");
  }
  if (url.port && !["80", "443"].includes(url.port)) throw new UnsafeUrlError("Only standard web ports can be checked.");
  return url;
}

export async function assertPublicHost(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true }).catch(() => []);
  if (addrs.length === 0) throw new UnsafeUrlError("That website address couldn't be found.");
  if (addrs.some((a) => isPrivateAddress(a.address))) throw new UnsafeUrlError("That address isn't a public website.");
}

export interface SafeFetchResult {
  finalUrl: string;
  status: number;
  contentType: string;
  body: string;
  bytes: number;
  truncated: boolean;
  ms: number;
  redirects: number;
}

export async function safeFetchText(
  input: string,
  opts: { timeoutMs?: number; maxBytes?: number; accept?: string; userAgent?: string } = {},
): Promise<SafeFetchResult> {
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const maxBytes = opts.maxBytes ?? 1_500_000;
  let url = normalizePublicUrl(input);
  const started = Date.now();
  const signal = AbortSignal.timeout(timeoutMs);

  for (let hop = 0; hop <= 4; hop++) {
    await assertPublicHost(url);
    const res = await fetch(url, {
      redirect: "manual",
      signal,
      headers: { "user-agent": opts.userAgent ?? "CluvexAuditBot/1.0 (+https://cluvex.in)", accept: opts.accept ?? "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = normalizePublicUrl(new URL(res.headers.get("location")!, url).toString());
      continue;
    }
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    let truncated = false;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) { truncated = true; await reader.cancel(); break; }
      chunks.push(value);
    }
    return {
      finalUrl: url.toString(),
      status: res.status,
      contentType: res.headers.get("content-type") ?? "",
      body: Buffer.concat(chunks).toString("utf8"),
      bytes: Math.min(bytes, maxBytes),
      truncated,
      ms: Date.now() - started,
      redirects: hop,
    };
  }
  throw new UnsafeUrlError("Too many redirects.");
}
