// AI Voice Agent → API Keys → SIP Trunk: bring your own SIP trunk / carrier for phone connectivity.
// A trunk has a name, one or more gateways (where the carrier accepts / sends calls), optional authentication,
// and a few advanced options. Client-safe: types + validation only.

export type SipProtocol = "UDP" | "TCP" | "TLS";
export const SIP_PROTOCOLS: SipProtocol[] = ["UDP", "TCP", "TLS"];

export interface SipGateway {
  /** IPv4 address or domain name of the carrier's SIP endpoint. */
  host: string;
  port: number;
  /** CIDR prefix length used to match inbound traffic from this gateway (32 = exactly this address). */
  netmask: number;
  /** Protocol used for outbound calls through this gateway. */
  protocol: SipProtocol;
  allowInbound: boolean;
  allowOutbound: boolean;
  /** Send SIP OPTIONS pings to check the gateway is alive. */
  optionsPing: boolean;
}

export interface SipTrunk {
  id: string;
  name: string;
  gateways: SipGateway[];
  username: string;
  /** Write-only: stored on the server, never sent back to the browser (only `hasPassword` + a hint). */
  password: string;
  /** Register this trunk with the carrier (needs a username and password). */
  useRegistration: boolean;
  /** Send outbound numbers with a leading "+". */
  leadingPlus: boolean;
  /** Treat the gateways as a cluster (one logical SIP endpoint). */
  clusterSip: boolean;
  techPrefix: string;
  diversionHeader: string;
  createdAt: number;
  updatedAt: number;
}

export type SipTrunkInput = Omit<SipTrunk, "id" | "createdAt" | "updatedAt">;
/** What the browser gets: no password. */
export type SipTrunkView = Omit<SipTrunk, "password"> & { hasPassword: boolean; passwordHint: string };

export const defaultGateway = (): SipGateway => ({ host: "", port: 5060, netmask: 32, protocol: "UDP", allowInbound: true, allowOutbound: true, optionsPing: false });
export const blankTrunk = (): SipTrunkInput => ({ name: "", gateways: [defaultGateway()], username: "", password: "", useRegistration: false, leadingPlus: false, clusterSip: false, techPrefix: "", diversionHeader: "" });

export const MAX_GATEWAYS = 10;

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const DOMAIN = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

/** An IPv4 address or a fully-qualified domain name (e.g. sip.example.com). */
export function isValidSipHost(raw: string): boolean {
  const h = raw.trim();
  const m = IPV4.exec(h);
  if (m) return [m[1], m[2], m[3], m[4]].every((o) => Number(o) <= 255 && String(Number(o)) === o);
  return DOMAIN.test(h);
}

const isInt = (n: unknown, min: number, max: number): n is number => typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;
const oneLine = (s: string) => !/[\r\n]/.test(s);

/**
 * Validates a trunk the owner submitted. When editing, `existing` supplies the saved password: a blank password keeps it.
 */
export function sanitizeTrunk(input: unknown, existing?: Pick<SipTrunk, "password">): { value?: SipTrunkInput; error?: string } {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

  const name = str(o.name);
  if (!name) return { error: "Give the SIP trunk a name." };
  if (name.length > 80 || !oneLine(name)) return { error: "The name must be one line, up to 80 characters." };

  const rawGateways = Array.isArray(o.gateways) ? o.gateways : [];
  if (rawGateways.length === 0) return { error: "Add at least one gateway." };
  if (rawGateways.length > MAX_GATEWAYS) return { error: `A trunk can have up to ${MAX_GATEWAYS} gateways.` };
  const gateways: SipGateway[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < rawGateways.length; i++) {
    const g = (rawGateways[i] && typeof rawGateways[i] === "object" ? rawGateways[i] : {}) as Record<string, unknown>;
    const n = i + 1;
    const host = str(g.host).toLowerCase();
    if (!host) return { error: `Gateway #${n}: enter an IP address or domain.` };
    if (!isValidSipHost(host)) return { error: `Gateway #${n}: “${str(g.host).slice(0, 60)}” isn't a valid IPv4 address or domain (e.g. 203.0.113.10 or sip.example.com).` };
    const port = typeof g.port === "string" && g.port.trim() !== "" ? Number(g.port) : g.port;
    if (!isInt(port, 1, 65535)) return { error: `Gateway #${n}: the port must be a number from 1 to 65535.` };
    const isIp = IPV4.test(host);
    const netmask = g.netmask === undefined || g.netmask === "" ? 32 : typeof g.netmask === "string" ? Number(g.netmask) : g.netmask;
    if (!isInt(netmask, 0, 32)) return { error: `Gateway #${n}: the netmask must be a number from 0 to 32.` };
    if (!SIP_PROTOCOLS.includes(g.protocol as SipProtocol)) return { error: `Gateway #${n}: choose UDP, TCP or TLS.` };
    const allowInbound = g.allowInbound === true, allowOutbound = g.allowOutbound === true;
    if (!allowInbound && !allowOutbound) return { error: `Gateway #${n}: allow inbound calls, outbound calls, or both.` };
    const key = `${host}:${port}`;
    if (seen.has(key)) return { error: `Gateway #${n}: ${key} is already in this trunk.` };
    seen.add(key);
    // A netmask only means something for an IP address; a domain is always matched as a single host.
    gateways.push({ host, port, netmask: isIp ? netmask : 32, protocol: g.protocol as SipProtocol, allowInbound, allowOutbound, optionsPing: g.optionsPing === true });
  }

  const username = str(o.username);
  if (username.length > 100 || !oneLine(username)) return { error: "The username must be one line, up to 100 characters." };
  const typedPassword = typeof o.password === "string" ? o.password : "";
  const password = typedPassword.trim() ? typedPassword : existing?.password ?? "";
  if (password.length > 200 || !oneLine(password)) return { error: "The password must be one line, up to 200 characters." };
  const useRegistration = o.useRegistration === true;
  if (useRegistration && (!username || !password)) return { error: "SIP registration needs both a username and a password." };
  if (password && !username) return { error: "Add the username that goes with this password." };

  const techPrefix = str(o.techPrefix);
  if (!/^[0-9*#+]{0,20}$/.test(techPrefix)) return { error: "The tech prefix can only contain digits and + * # (up to 20)." };
  const diversionHeader = str(o.diversionHeader);
  if (diversionHeader.length > 200 || !oneLine(diversionHeader)) return { error: "The SIP diversion header must be one line, up to 200 characters." };

  return { value: { name, gateways, username, password, useRegistration, leadingPlus: o.leadingPlus === true, clusterSip: o.clusterSip === true, techPrefix, diversionHeader } };
}

/** "203.0.113.10:5060 (UDP)" */
export const gatewayLabel = (g: SipGateway) => `${g.host}:${g.port} (${g.protocol})`;
