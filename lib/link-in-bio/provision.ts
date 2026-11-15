// HTTPS for a verified custom domain. The app does not issue certificates itself: a provisioner does, behind this small interface, chosen
// with DOMAIN_PROVISIONER. "manual" (the default) leaves the hostname for an admin to bind and mark active in Control → Domains. "caddy"
// relies on Caddy's on-demand TLS (it asks /api/internal/tls-allow before issuing) and confirms with a real HTTPS handshake. Cloudflare for
// SaaS and hosting-platform domain APIs plug in here once the host is chosen; asking for one before it exists falls back to manual and says so.

import tls from "node:tls";
import type { DomainSsl } from "./shared";

export interface DomainProvisioner {
  readonly name: string;
  /** Start securing the host. Returns the state it is now in. */
  register(host: string): Promise<DomainSsl>;
  /** Ask where the host is: "issuing" until the certificate is usable, then "active"; "failed" when it cannot be issued. */
  status(host: string): Promise<DomainSsl>;
  remove(host: string): Promise<void>;
}

export const manualProvisioner: DomainProvisioner = {
  name: "manual",
  register: async () => "issuing",
  // An admin marks it active; nothing to ask.
  status: async () => "issuing",
  remove: async () => undefined,
};

/** Does the host already answer HTTPS with a valid certificate for its own name? (Caddy issues on the first handshake.) */
export function probeTls(host: string, timeoutMs = 10_000): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => { if (!done) { done = true; socket.destroy(); resolve(ok); } };
    const socket = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: true, timeout: timeoutMs }, () => finish(socket.authorized));
    socket.on("error", () => finish(false));
    socket.on("timeout", () => finish(false));
  });
}

export const caddyProvisioner = (probe: (host: string) => Promise<boolean> = probeTls): DomainProvisioner => ({
  name: "caddy",
  register: async () => "issuing",
  status: async (host) => ((await probe(host)) ? "active" : "issuing"),
  remove: async () => undefined,
});

export function provisionerFromEnv(env: NodeJS.ProcessEnv = process.env): DomainProvisioner {
  const want = (env.DOMAIN_PROVISIONER ?? "manual").trim().toLowerCase();
  if (want === "caddy") return caddyProvisioner();
  return manualProvisioner; // "manual", and any provider not built yet
}
export const requestedProvisioner = (env: NodeJS.ProcessEnv = process.env): string => (env.DOMAIN_PROVISIONER ?? "manual").trim().toLowerCase();
