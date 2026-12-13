// Keeps an agent's tool calls on the public internet: no private networks, no sign-in inside an address, no unusual schemes. Server only.

import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

export interface ToolDeps {
  fetchImpl?: typeof fetch;
  lookup?: (host: string) => Promise<string[]>;
  now?: () => number;
  /** How many agents deep this call already is, and which agents are in the chain (so A asking B asking A is refused). */
  depth?: number;
  trail?: string[];
  /** The conversation so far (Anthropic messages), for a tool that passes context on. */
  conversation?: { role: string; content: unknown }[];
}

export function isPrivateAddress(ip: string): boolean {
  const v = ip.toLowerCase().replace(/^\[|\]$/g, "");
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
  if (mapped) return isPrivateAddress(mapped[1]);
  if (isIP(v) === 4) {
    const [a, b] = v.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (isIP(v) === 6) return v === "::1" || v === "::" || /^f[cd]/.test(v) || /^fe[89ab]/.test(v);
  return false;
}

/** Throws a plain sentence when the address is not an ordinary public http(s) address. */
export async function assertPublicUrl(raw: string, deps: Pick<ToolDeps, "lookup"> = {}): Promise<URL> {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error("That is not a valid address."); }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Only http and https addresses are allowed.");
  if (u.username || u.password) throw new Error("Addresses with a sign-in inside are not allowed; use the API key box.");
  if (process.env.AGENT_TOOLS_ALLOW_PRIVATE === "1") return u;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) throw new Error("Addresses on a private network are not allowed.");
  const addrs = isIP(host) ? [host] : await (deps.lookup ?? (async (h: string) => (await dnsLookup(h, { all: true })).map((a) => a.address)))(host).catch(() => { throw new Error("That address could not be found."); });
  if (!addrs.length || addrs.some(isPrivateAddress)) throw new Error("Addresses on a private network are not allowed.");
  return u;
}
