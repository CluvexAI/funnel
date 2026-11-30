// Social Media app: real connections. A popup sign-in leaves the platform's tokens on the server as a short-lived grant; the person picks which Pages, profiles,
// locations or channels to connect, and they are saved here with the tokens ENCRYPTED (the same envelope as the rest of the platform). The browser never receives a token.
// Bluesky has no popup: its handle and App Password are used once to get tokens, and only the tokens are kept.

import { decrypt, encrypt } from "@/lib/client-portals/crypto";
import { dropGrant, getGrant, type GrantCandidate } from "@/lib/content-studio/social-grants";
import { currentWorkspace } from "@/lib/workspace-context";
import { newId } from "@/lib/webinars/shared";
import { createSession, cleanHandle, looksLikeAppPassword, BlueskyError, type BlueskySession } from "./bluesky";
import { smGrantKey, smInviteKey } from "./oauth-guard";
import { markInviteUsed, resolveInvite } from "./store-content";
import { runInWorkspace } from "@/lib/workspace-context";
import { LIMITS, isPlatform, platformInfo, type PlatformKey, type SocialAccount } from "./shared";
import { mutateDb, readDb, type Result } from "./store";

const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const fail = (error: string, status: 400 | 404 | 409 = 400): { ok: false; error: string; status: 400 | 404 | 409 } => ({ ok: false, error, status });

export interface ConnectionInput {
  platform: PlatformKey;
  externalId: string;
  name: string;
  handle?: string;
  accessToken: string;
  refreshToken?: string | null;
  expiresAt: number | null;
  scopes?: string;
  extra?: Record<string, unknown>;
  mode: "oauth" | "app-password";
}

/** Saves (or renews) a real connection of a brand. The same account of the same platform is never saved twice: connecting it again renews its tokens. */
export function saveConnection(brandId: string, input: ConnectionInput, now = Date.now()): Result<SocialAccount> {
  if (!input.accessToken || !input.externalId) return fail("The platform did not give a usable sign-in. Try connecting again.");
  return mutateDb((db) => {
    if (!db.brands.some((b) => b.id === brandId)) return fail("Brand not found.", 404);
    const info = platformInfo(input.platform)!;
    let a = db.accounts.find((x) => x.brandId === brandId && x.platform === input.platform && x.externalId === input.externalId);
    if (!a) {
      if (db.accounts.length >= LIMITS.accounts) return fail(`You can connect up to ${LIMITS.accounts} accounts.`, 409);
      a = { id: newId("sa"), brandId, platform: input.platform, name: input.name, handle: input.handle ?? "", type: info.accountType, status: "connected", mode: input.mode, connectedAt: now, expiresAt: null, syncPosts: false };
      db.accounts.push(a);
    }
    a.name = input.name || a.name;
    a.handle = input.handle ?? a.handle;
    a.mode = input.mode;
    a.externalId = input.externalId;
    a.encryptedToken = encrypt(input.accessToken);
    a.expiresAt = input.expiresAt;
    a.scopes = input.scopes ?? a.scopes ?? "";
    a.status = "connected";
    a.healthReason = "";
    a.extra = { ...(a.extra ?? {}), ...(input.extra ?? {}) };
    if (input.refreshToken) a.extra.refresh = encrypt(input.refreshToken);
    return { ok: true as const, value: copy(a) };
  });
}

/** The access token of an account (server side only), or null. */
export function accountToken(a: Pick<SocialAccount, "encryptedToken">): string | null {
  if (!a.encryptedToken) return null;
  try { return decrypt(a.encryptedToken); } catch { return null; }
}

export function accountRefreshToken(a: Pick<SocialAccount, "extra">): string | null {
  const r = a.extra?.refresh;
  if (typeof r !== "string" || !r) return null;
  try { return decrypt(r); } catch { return null; }
}

/** After a token was renewed. */
export function updateTokens(accountId: string, t: { accessToken: string; refreshToken?: string | null; expiresAt: number | null }): void {
  mutateDb((db) => {
    const a = db.accounts.find((x) => x.id === accountId);
    if (!a) return;
    a.encryptedToken = encrypt(t.accessToken);
    if (t.refreshToken) a.extra = { ...(a.extra ?? {}), refresh: encrypt(t.refreshToken) };
    a.expiresAt = t.expiresAt;
    a.status = "connected";
    a.healthReason = "";
  });
}

/** An account the platform refused (token revoked or expired): it shows as "needs to be reconnected" with the reason. */
export function markUnhealthy(accountId: string, reason: string): void {
  mutateDb((db) => {
    const a = db.accounts.find((x) => x.id === accountId);
    if (a && a.mode !== "sandbox") { a.status = "expired"; a.healthReason = reason.slice(0, 200); }
  });
}

export const getAccount = (accountId: string): SocialAccount | null => copy(readDb().accounts.find((a) => a.id === accountId) ?? null);

/** What the sign-in popup found, for the person to pick from. Candidates' tokens stay in the grant. */
export function confirmGrant(brandId: string, grantId: string, picks: { kind?: unknown; id?: unknown }[], now = Date.now(), keys?: string[]): Result<{ accounts: SocialAccount[] }> {
  const ws = currentWorkspace();
  // A YouTube sign-in was started with the product in its key; the others without.
  const tryKeys = keys ?? [smGrantKey(ws, brandId), smGrantKey(ws, brandId, "youtube")];
  let grant = null as ReturnType<typeof getGrant>;
  for (const k of tryKeys) { grant = getGrant(grantId, k); if (grant) break; }
  if (!grant) return fail("This sign-in expired. Press Connect again.", 404);
  if (!picks.length) return fail("Pick at least one account to connect.");
  const saved: SocialAccount[] = [];
  for (const pick of picks.slice(0, 50)) {
    const c: GrantCandidate | undefined = grant.candidates.find((x) => x.kind === pick.kind && x.id === pick.id);
    if (!c || !isPlatform(c.kind)) continue;
    const r = saveConnection(brandId, {
      platform: c.kind, externalId: c.id, name: c.label, handle: c.sub?.includes("@") ? c.label : c.label, accessToken: c.token, refreshToken: c.refreshToken ?? null,
      expiresAt: c.expiresAt, extra: c.extra, mode: "oauth",
    }, now);
    if (!r.ok) return r;
    saved.push(r.value);
  }
  if (!saved.length) return fail("None of the selected accounts could be connected. Press Connect and try again.");
  dropGrant(grantId); // used: the tokens leave memory
  return { ok: true, value: { accounts: saved } };
}

/** Connects a Bluesky account with its handle and an App Password. `session` is only replaced in tests. */
export async function connectBluesky(brandId: string, handleInput: unknown, appPassword: unknown, now = Date.now(), open: (h: string, p: string) => Promise<BlueskySession> = createSession): Promise<Result<SocialAccount>> {
  const handle = cleanHandle(typeof handleInput === "string" ? handleInput : "");
  if (!handle) return fail("Enter your Bluesky username, like yourname.bsky.social.");
  const pw = typeof appPassword === "string" ? appPassword : "";
  if (!looksLikeAppPassword(pw)) return fail("Use an App Password (xxxx-xxxx-xxxx-xxxx), not your main Bluesky password. Create one in Bluesky under Settings > App Passwords.");
  try {
    const s = await open(handle, pw);
    return saveConnection(brandId, {
      platform: "bluesky", externalId: s.did, name: s.handle, handle: `@${s.handle}`, accessToken: s.accessJwt, refreshToken: s.refreshJwt,
      expiresAt: null, extra: { did: s.did, handle: s.handle }, mode: "app-password",
    }, now);
  } catch (e) {
    return fail(e instanceof BlueskyError ? e.message : "Could not connect to Bluesky. Try again.");
  }
}

// ─── A client connecting through an invite link (no Cluvex login) ───────────

/** The client finished a platform sign-in: connect what they picked to the invite's brand, and use the link up. The secret link is the permission. */
export function confirmInviteGrant(token: string, grantId: string, picks: { kind?: unknown; id?: unknown }[], now = Date.now()): Result<{ connected: string[] }> {
  const inv = resolveInvite(token, now);
  if (!inv.ok) return fail(inv.error, 404);
  return runInWorkspace(inv.ws, () => {
    const r = confirmGrant(inv.brandId, grantId, picks, now, [smInviteKey(inv.inviteId), smInviteKey(inv.inviteId, "youtube")]);
    if (!r.ok) return r;
    markInviteUsed(inv.inviteId, now);
    return { ok: true as const, value: { connected: r.value.accounts.map((a) => a.name) } };
  });
}

/** The client connected Bluesky through the link. */
export async function connectInviteBluesky(token: string, handle: unknown, appPassword: unknown, now = Date.now(), open?: (h: string, p: string) => Promise<BlueskySession>): Promise<Result<{ connected: string[] }>> {
  const inv = resolveInvite(token, now);
  if (!inv.ok) return fail(inv.error, 404);
  const r = await runInWorkspace(inv.ws, () => connectBluesky(inv.brandId, handle, appPassword, now, open));
  if (!r.ok) return r;
  runInWorkspace(inv.ws, () => markInviteUsed(inv.inviteId, now));
  return { ok: true, value: { connected: [r.value.name] } };
}
