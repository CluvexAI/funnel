// The DNS provider's credentials for "change name servers" (main domains). They normally come from the server's environment; an admin can
// also enter them in Control Center → Domains, and they are kept here, encrypted at rest. The environment wins when both exist. The token
// is never returned by any route: only whether it is set and the last four characters of the account id.

import { docIO } from "@/lib/insforge/doc-store";
import { makeCipher } from "@/lib/security/secrets";

interface Db { version: 1; token: string; accountId: string; savedAt: number; savedBy: string }
const io = docIO("dns-provider", "DNS_PROVIDER_STORE_PATH", "dns-provider-store.json");
const cipher = makeCipher("cluvex-dns-provider-v1", ["AUTH_ENC_KEY", "TOKEN_ENC_KEY"]);

function load(): Db | null {
  try {
    const raw = io.read() as Partial<Db> | null;
    return raw && typeof raw.token === "string" && raw.token && typeof raw.accountId === "string" ? (raw as Db) : null;
  } catch { return null; }
}

/** The saved credentials, decrypted, or null (also null when the key changed and they can't be read: the admin just enters them again). */
export function storedCredentials(): { token: string; accountId: string } | null {
  const d = load();
  if (!d) return null;
  try { return { token: cipher.decrypt(d.token), accountId: d.accountId }; } catch { return null; }
}

/** The environment with the saved credentials filled in where the environment has none. */
export function withStoredCredentials(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if ((env.CLOUDFLARE_API_TOKEN ?? "").trim() && (env.CLOUDFLARE_ACCOUNT_ID ?? "").trim()) return env;
  const s = storedCredentials();
  return s ? { ...env, CLOUDFLARE_API_TOKEN: s.token, CLOUDFLARE_ACCOUNT_ID: s.accountId } : env;
}

export interface DnsProviderStatus { configured: boolean; source: "server" | "admin" | "none"; accountLast4: string; savedAt: number | null; savedBy: string }

export function dnsProviderStatus(env: NodeJS.ProcessEnv = process.env): DnsProviderStatus {
  if ((env.CLOUDFLARE_API_TOKEN ?? "").trim() && (env.CLOUDFLARE_ACCOUNT_ID ?? "").trim()) return { configured: true, source: "server", accountLast4: (env.CLOUDFLARE_ACCOUNT_ID ?? "").trim().slice(-4), savedAt: null, savedBy: "" };
  const d = load();
  const s = d ? storedCredentials() : null;
  return s && d ? { configured: true, source: "admin", accountLast4: s.accountId.slice(-4), savedAt: d.savedAt, savedBy: d.savedBy } : { configured: false, source: "none", accountLast4: "", savedAt: null, savedBy: "" };
}

export function saveDnsCredentials(token: string, accountId: string, by: string, now = Date.now()): void {
  io.write({ version: 1, token: cipher.encrypt(token.trim()), accountId: accountId.trim(), savedAt: now, savedBy: by } satisfies Db);
}
export function clearDnsCredentials(): void { io.write({ version: 1, token: "", accountId: "", savedAt: 0, savedBy: "" }); }

/**
 * Asks Cloudflare whether this token can see zones in this account, before anything is saved. Returns a plain sentence on failure.
 * (A token that can read can still lack "edit": connecting a domain later says so if Cloudflare refuses.)
 */
export async function verifyCloudflareCredentials(token: string, accountId: string, fetchImpl: typeof fetch = fetch): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(token.trim())) return { ok: false, error: "That doesn't look like a Cloudflare API token." };
  if (!/^[a-f0-9]{32}$/i.test(accountId.trim())) return { ok: false, error: "The account id is 32 letters and numbers (from the Cloudflare dashboard)." };
  try {
    const res = await fetchImpl(`https://api.cloudflare.com/client/v4/zones?per_page=1&account.id=${encodeURIComponent(accountId.trim())}`, {
      headers: { Authorization: `Bearer ${token.trim()}`, "content-type": "application/json" }, signal: AbortSignal.timeout(15_000),
    });
    const j = (await res.json().catch(() => null)) as { success?: boolean; errors?: { message?: string }[] } | null;
    if (res.ok && j?.success) return { ok: true };
    return { ok: false, error: `Cloudflare refused it: ${j?.errors?.map((e) => e.message).filter(Boolean).join("; ") || `status ${res.status}`}.` };
  } catch { return { ok: false, error: "Could not reach Cloudflare. Try again." }; }
}
