// "My MCP servers" for the AI Coding Agent: remote MCP servers a reseller adds so the agent can use their tools in that
// workspace's runs. Only public https addresses are accepted; nothing is ever started on our machines (no command, no
// stdio). Each key is kept encrypted, per workspace, and is never sent back to the browser. The runner checks every address
// again (ruflo/src/coding-agent/mcp.js), and checks where each connection really goes (mcp-proxy.js), so this file is the
// first check, not the only one.

import { randomBytes } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { makeCipher } from "@/lib/security/secrets";
import { ambientDoc } from "@/lib/workspace-context";

const cipher = makeCipher("cluvex-ai-coding-mcp-v1", ["AI_CODING_KEY_SECRET", "PORTAL_ENC_KEY", "TOKEN_ENC_KEY"]);
const io = ambientDoc("ai-coding-mcp", "AI_CODING_MCP_STORE_PATH", "ai-coding-mcp.json");

export const MAX_MCP = 5;
export const MCP_ID = /^m_[a-f0-9]{10}$/;
const NAME = /^[a-z][a-z0-9_]{0,31}$/;
const HEADER = /^[A-Za-z][A-Za-z0-9-]{0,39}$/;
const FORBIDDEN_HEADERS = new Set(["host", "content-length", "content-type", "connection", "transfer-encoding", "upgrade", "cookie"]);
const SECRET_MAX = 2000;

export interface McpServer {
  id: string;
  /** The tool prefix the agent sees (mcp__<name>__...): lowercase letters, digits and "_". */
  name: string;
  url: string;
  /** Which header carries the key; "Authorization" sends it as a Bearer token. */
  headerName?: string;
  /** Encrypted. Never leaves the server. */
  secret?: string;
  enabled: boolean;
  createdAt: number;
}
/** What the browser may see: everything but the key itself. */
export interface McpView { id: string; name: string; url: string; headerName?: string; hasKey: boolean; enabled: boolean; createdAt: number }
/** What the runner is sent for one run. */
export interface McpForRun { name: string; url: string; headerName?: string; secret?: string }

/** Is this host somewhere only this machine or a private network can reach? Names are judged by their text, numbers by value. */
export function isInternalHost(hostname: string): boolean {
  const h = String(hostname).toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!h) return true;
  if (h === "localhost" || /\.(localhost|local|internal|lan|home|corp|ts\.net|tailnet)$/.test(h)) return true;
  if (!h.includes(".") && !h.includes(":")) return true;
  // IPv6: only a global-looking address passes (loopback, unspecified, link-local, unique-local and mapped IPv4 are refused)
  if (h.includes(":")) return !/^[23][0-9a-f]{3}:/.test(h) || h.startsWith("2001:db8");
  // A real name never ends in a number, so a host that does is an IP written some way (127.1, 0x7f.1, 2130706433)
  if (/^(0x[0-9a-f]+|[0-9]+)$/i.test(h.split(".").pop() ?? "")) {
    const parts = h.split(".");
    if (parts.length !== 4 || parts.some((p) => !/^(0|[1-9][0-9]{0,2})$/.test(p) || Number(p) > 255)) return true;
    const [a, b] = parts.map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  return false;
}

const blocked = new BlockList();
for (const [ip, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]] as const) {
  blocked.addSubnet(ip, bits, "ipv4");
}
for (const [ip, bits] of [["2001::", 32], ["2001:db8::", 32], ["2002::", 16]] as const) blocked.addSubnet(ip, bits, "ipv6");

const isPublicAddress = (ip: string): boolean => {
  const family = isIP(ip);
  if (family === 4) return !blocked.check(ip, "ipv4");
  return family === 6 && /^[23][0-9a-f]{3}:/i.test(ip) && !blocked.check(ip, "ipv6");
};

type Lookup = (hostname: string) => Promise<{ address: string }[]>;

/**
 * What is wrong with where this host name leads today, or null when every address it has is public. This is so the reseller
 * hears about it when adding; a name can change later, which is why the runner checks again on every connection.
 */
export async function resolvedProblem(hostname: string, lookup: Lookup = (h) => dnsLookup(h, { all: true })): Promise<string | null> {
  const host = hostname.replace(/^\[|\]$/g, "");
  let found: { address: string }[];
  try { found = isIP(host) ? [{ address: host }] : await lookup(host); } catch { found = []; }
  if (!found.length) return "That address could not be found. Check the spelling.";
  return found.every((a) => isPublicAddress(a.address)) ? null : "That name leads inside a network (this computer or a private network). Only public addresses can be used.";
}

export type McpInput = { ok: true; name: string; url: string; headerName?: string; secret?: string } | { ok: false; error: string };

/** Check what a reseller typed. Plain sentences, because the reseller reads them. */
export function validateMcp(input: Record<string, unknown>): McpInput {
  const name = typeof input.name === "string" ? input.name.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
  if (!NAME.test(name)) return { ok: false, error: "Name it with lowercase letters, digits and \"_\" (for example docs or crm), starting with a letter." };
  const raw = typeof input.url === "string" ? input.url.trim() : "";
  let u: URL;
  try { u = new URL(raw); } catch { return { ok: false, error: "Enter the server's full address, starting with https://." }; }
  if (u.protocol !== "https:" || raw.length > 500 || u.username || u.password || u.hash) return { ok: false, error: "The address must be a plain https:// address, without a user name, password or #." };
  if (isInternalHost(u.hostname)) return { ok: false, error: "That address is inside a network (this computer, a private network or a Tailscale name). Only public addresses can be used." };
  if (u.port && u.port !== "443") return { ok: false, error: "Use the standard https port (443)." };
  const secret = typeof input.secret === "string" ? input.secret.trim() : "";
  if (secret.length > SECRET_MAX || /[\r\n\u0000]/.test(secret)) return { ok: false, error: "That key is not valid." };
  let headerName: string | undefined;
  if (secret) {
    const hn = typeof input.headerName === "string" && input.headerName.trim() ? input.headerName.trim() : "Authorization";
    if (!HEADER.test(hn) || FORBIDDEN_HEADERS.has(hn.toLowerCase())) return { ok: false, error: "That header name is not allowed." };
    headerName = hn;
  }
  return { ok: true, name, url: u.toString(), ...(headerName ? { headerName } : {}), ...(secret ? { secret } : {}) };
}

const read = (): McpServer[] => {
  const raw = io.read() as { servers?: unknown } | null;
  return Array.isArray(raw?.servers)
    ? (raw!.servers as McpServer[]).filter((s) => s && MCP_ID.test(s.id) && NAME.test(s.name) && typeof s.url === "string")
    : [];
};
const write = (servers: McpServer[]) => io.write({ version: 1, servers });
const view = (s: McpServer): McpView => ({ id: s.id, name: s.name, url: s.url, ...(s.headerName ? { headerName: s.headerName } : {}), hasKey: !!s.secret, enabled: s.enabled, createdAt: s.createdAt });

export const listMcp = (): McpView[] => read().map(view);

export type Added = { ok: true; server: McpView } | { ok: false; error: string; code: "invalid" | "limit" | "duplicate" };

export function addMcp(input: Record<string, unknown>, now = Date.now()): Added {
  const v = validateMcp(input);
  if (!v.ok) return { ok: false, error: v.error, code: "invalid" };
  const all = read();
  if (all.length >= MAX_MCP) return { ok: false, error: `You can add up to ${MAX_MCP} MCP servers. Remove one first.`, code: "limit" };
  if (all.some((s) => s.name === v.name)) return { ok: false, error: "You already have a server with that name.", code: "duplicate" };
  const server: McpServer = {
    id: `m_${randomBytes(5).toString("hex")}`, name: v.name, url: v.url, enabled: true, createdAt: now,
    ...(v.headerName ? { headerName: v.headerName } : {}), ...(v.secret ? { secret: cipher.encrypt(v.secret) } : {}),
  };
  write([...all, server]);
  return { ok: true, server: view(server) };
}

export function setMcpEnabled(id: string, enabled: boolean): McpView | null {
  const all = read();
  const s = all.find((x) => x.id === id);
  if (!s) return null;
  s.enabled = enabled;
  write(all);
  return view(s);
}

export function removeMcp(id: string): boolean {
  const all = read();
  const next = all.filter((s) => s.id !== id);
  if (next.length === all.length) return false;
  write(next);
  return true;
}

/** The switched-on servers for one run, keys decrypted. A key that cannot be read leaves that server out of the run. */
export function mcpForRun(): McpForRun[] {
  const out: McpForRun[] = [];
  for (const s of read()) {
    if (!s.enabled) continue;
    let secret: string | undefined;
    if (s.secret) { try { secret = cipher.decrypt(s.secret); } catch { continue; } }
    out.push({ name: s.name, url: s.url, ...(s.headerName ? { headerName: s.headerName } : {}), ...(secret ? { secret } : {}) });
  }
  return out;
}
