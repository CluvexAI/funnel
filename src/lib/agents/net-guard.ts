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
  /** Turns memory text into numbers for the meaning search. Tests give a fake; the real one calls OmniRoute. */
  embed?: import("./embeddings").EmbedFn;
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

/** The platform's own addresses (the app, its public tunnel, its backend). An agent's web tools may never call them: that would be a way into the backend. */
export function ownHosts(env: NodeJS.ProcessEnv = process.env): string[] {
  const out = new Set<string>();
  for (const k of ["APP_BASE_URL", "NEXT_PUBLIC_APP_URL", "MEETING_WEBHOOK_BASE_URL", "NEXT_PUBLIC_INSFORGE_URL", "INSFORGE_URL", "INSFORGE_BASE_URL"]) {
    try { const v = env[k]; if (v) out.add(new URL(v).hostname.toLowerCase()); } catch { /* not an address */ }
  }
  return [...out];
}

/** Throws a plain sentence when the address is not an ordinary public http(s) address. */
export async function assertPublicUrl(raw: string, deps: Pick<ToolDeps, "lookup"> = {}): Promise<URL> {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error("That is not a valid address."); }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Only http and https addresses are allowed.");
  if (u.username || u.password) throw new Error("Addresses with a sign-in inside are not allowed; use the API key box.");
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (ownHosts().some((h) => host === h || host.endsWith(`.${h}`))) throw new Error("An agent cannot call the platform's own addresses.");
  if (process.env.AGENT_TOOLS_ALLOW_PRIVATE === "1") return u;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) throw new Error("Addresses on a private network are not allowed.");
  const addrs = isIP(host) ? [host] : await (deps.lookup ?? (async (h: string) => (await dnsLookup(h, { all: true })).map((a) => a.address)))(host).catch(() => { throw new Error("That address could not be found."); });
  if (!addrs.length || addrs.some(isPrivateAddress)) throw new Error("Addresses on a private network are not allowed.");
  return u;
}
