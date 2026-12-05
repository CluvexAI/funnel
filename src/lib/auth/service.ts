// Identity service: bootstrap, sign-in (password -> optional TOTP), TOTP enrolment, password changes, user
// management. Lockout reuses lib/client-portals/codes.ts (5 failures -> 15 min lock), per account.

import { ADMIN_CODE_MINUTES, adminEmailCodeOn, maskEmail, sendAdminCode } from "./admin-otp";
import { timingSafeEqual } from "node:crypto";
import { isLocked, recordFailure, recordSuccess } from "@/lib/client-portals/codes";
import { makeCipher } from "@/lib/security/secrets";
import { adminTwoStepRequired, needsEmailVerification, needsTwoStepSetup } from "./policy";
import { burnPasswordCheck, checkPassword, generatePassword, hashPassword, needsRehash, verifyPassword } from "./password";
import { MFA_TOKEN_MINUTES, SESSION_HOURS, SESSION_REMEMBER_DAYS, parseToken, serializeToken } from "./session";
import {
  EMAIL_RE, findUserByEmail, getAuthDb, mutateAuthDb, newId, normalizeEmail,
  type AccountState, type AuthSession, type AuthUser, type UserKind,
} from "./store";
import { generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, matchRecoveryCode, otpauthUri, verifyTotp } from "./totp";

const cipher = makeCipher("cluvex-auth-totp-v1", ["AUTH_ENC_KEY", "TOKEN_ENC_KEY"]);

export interface PublicUser {
  id: string; kind: UserKind; email: string; name: string; status: "active" | "disabled";
  resellerId: string | null; portalId: string | null; totpEnabled: boolean; mustChangePassword: boolean;
  /** Admin who hasn't turned two-step on yet: limited to the Account page until they do. */
  mustSetUpTwoStep: boolean;
  /** Two-step can't be turned off for this account (admins). */
  twoStepRequired: boolean;
  /** Reseller/client who hasn't confirmed their email yet: limited to the Account page until they do. */
  mustVerifyEmail: boolean;
  emailVerified: boolean;
  accountState: AccountState | null; trialEndsAt: number | null; paidUntil: number | null; inProgram: boolean;
  /** White-label client account: the reseller workspace that sold it, else null. */
  clientOf: string | null;
  /** No password on this account: it signs in with an emailed code. */
  passwordless: boolean;
  createdAt: number; lastLoginAt: number | null;
}

export const toPublic = (u: AuthUser): PublicUser => ({
  id: u.id, kind: u.kind, email: u.email, name: u.name, status: u.status, resellerId: u.resellerId, portalId: u.portalId,
  totpEnabled: !!u.totp?.enabled, mustChangePassword: u.mustChangePassword,
  mustSetUpTwoStep: needsTwoStepSetup(u), twoStepRequired: u.kind === "admin" && adminTwoStepRequired(),
  mustVerifyEmail: needsEmailVerification(u), emailVerified: u.emailVerifiedAt !== null,
  accountState: u.accountState ?? null, trialEndsAt: u.trialEndsAt ?? null, paidUntil: u.paidUntil ?? null, inProgram: !!u.inProgram, clientOf: u.clientOf ?? null, passwordless: u.passwordHash === "", createdAt: u.createdAt, lastLoginAt: u.lastLoginAt,
});

type Fail = { ok: false; error: string; code: string; status: number; retryInMs?: number };
const fail = (status: number, code: string, error: string, extra: Partial<Fail> = {}): Fail => ({ ok: false, status, code, error, ...extra });

// ─── Per-address throttle (in memory; slows guessing across many accounts) ─────────────────────────────

const ipHits = new Map<string, number[]>();
const IP_MAX = 30, IP_WINDOW = 15 * 60_000;
function ipWait(ip: string, now: number): number {
  const list = (ipHits.get(ip) ?? []).filter((t) => now - t < IP_WINDOW);
  ipHits.set(ip, list);
  return list.length >= IP_MAX ? Math.ceil((list[0] + IP_WINDOW - now) / 1000) : 0;
}
export { ipWait };
export const ipHit = (ip: string, now: number) => { ipHits.set(ip, [...(ipHits.get(ip) ?? []), now]); };

// ─── Sessions ───────────────────────────────────────────────────────────────

export function openSession(db: ReturnType<typeof getAuthDb>, user: AuthUser, o: { ip: string; userAgent: string; now: number; remember: boolean }): AuthSession {
  const ms = o.remember ? SESSION_REMEMBER_DAYS * 24 * 3600_000 : SESSION_HOURS * 3600_000;
  const session: AuthSession = { id: newId("ses"), userId: user.id, ip: o.ip, userAgent: o.userAgent.slice(0, 200), createdAt: o.now, expiresAt: o.now + ms, revokedAt: null };
  db.sessions.push(session);
  user.lastLoginAt = o.now;
  return session;
}

export function revokeUserSessions(userId: string, now: number, exceptSessionId?: string): number {
  return mutateAuthDb((db) => {
    let n = 0;
    for (const s of db.sessions) if (s.userId === userId && s.revokedAt == null && s.id !== exceptSessionId) { s.revokedAt = now; n++; }
    return n;
  });
}

export function logout(sessionId: string, now = Date.now()): void {
  mutateAuthDb((db) => { const s = db.sessions.find((x) => x.id === sessionId); if (s && s.revokedAt == null) s.revokedAt = now; });
}

// ─── Bootstrap (first admin) ────────────────────────────────────────────────

export function bootstrapTokenOk(supplied: string | undefined): boolean {
  const want = process.env.ADMIN_BOOTSTRAP_TOKEN?.trim();
  if (!want) return process.env.NODE_ENV !== "production"; // production must set a token; dev may skip it
  const a = Buffer.from(supplied ?? ""), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function bootstrapAdmin(input: { email: string; name: string; password: string; token?: string }): Promise<{ ok: true; user: PublicUser } | Fail> {
  if (getAuthDb().users.some((u) => u.kind === "admin")) return fail(409, "exists", "An admin already exists.");
  if (!bootstrapTokenOk(input.token)) return fail(403, "bad_token", "Setup token is missing or wrong.");
  const email = normalizeEmail(input.email);
  if (!EMAIL_RE.test(email)) return fail(400, "email", "Enter a valid email address.");
  const weak = checkPassword(input.password, [email.split("@")[0], input.name]);
  if (weak) return fail(400, "weak_password", weak);
  const passwordHash = await hashPassword(input.password);
  return mutateAuthDb((db) => {
    if (db.users.some((u) => u.kind === "admin")) return fail(409, "exists", "An admin already exists.");
    const user = blankUser("admin", email, input.name.trim() || "Admin", passwordHash, false, Date.now());
    db.users.push(user);
    return { ok: true as const, user: toPublic(user) };
  });
}

function blankUser(kind: UserKind, email: string, name: string, passwordHash: string, mustChange: boolean, now: number): AuthUser {
  return {
    id: newId("u"), kind, email, name, passwordHash, mustChangePassword: mustChange, status: "active", resellerId: null, portalId: null,
    totp: null, recoveryHashes: [], codeFailedAttempts: 0, codeLockedUntil: null, createdAt: now, lastLoginAt: null,
    emailVerifiedAt: kind === "admin" ? now : null, // admins are set up by someone with server access; others must prove their mailbox
  };
}

// ─── Sign in ────────────────────────────────────────────────────────────────

export interface LoginCtx { ip: string; userAgent: string; now: number; remember?: boolean }
export type LoginOutcome =
  | { ok: true; step: "done"; session: AuthSession; user: PublicUser }
  | { ok: true; step: "mfa"; mfaToken: string }
  /** Admin password accepted; a 6-digit code was emailed to `sentTo` (masked). */
  | { ok: true; step: "email-code"; mfaToken: string; sentTo: string }
  | Fail;

const LOCKED = (until: number | null, now: number) =>
  fail(429, "locked", "Too many attempts. This account is locked for 15 minutes.", { retryInMs: Math.max(0, (until ?? now) - now) });

export async function loginWithPassword(input: { email: string; password: string }, ctx: LoginCtx): Promise<LoginOutcome> {
  const wait = ipWait(ctx.ip, ctx.now);
  if (wait) return fail(429, "throttled", `Too many attempts from this address. Try again in ${wait}s.`, { retryInMs: wait * 1000 });
  ipHit(ctx.ip, ctx.now);

  const user = findUserByEmail(getAuthDb(), String(input.email ?? ""));
  const password = String(input.password ?? "");
  // Accounts with no password (they sign in with an emailed code) can never match here.
  if (!user || user.status !== "active" || user.passwordHash === "") {
    await burnPasswordCheck(password);
    return fail(401, "bad_credentials", "Email or password is wrong.");
  }
  if (isLocked(user, ctx.now)) return LOCKED(user.codeLockedUntil, ctx.now);

  const good = await verifyPassword(password, user.passwordHash);
  if (!good) {
    const locked = mutateAuthDb((db) => {
      const u = db.users.find((x) => x.id === user.id)!;
      const next = recordFailure(u, ctx.now);
      u.codeFailedAttempts = next.codeFailedAttempts;
      u.codeLockedUntil = next.codeLockedUntil;
      return next.codeLockedUntil;
    });
    return locked != null ? LOCKED(locked, ctx.now) : fail(401, "bad_credentials", "Email or password is wrong.");
  }

  // Upgrade old hashes to the current cost while we hold the plaintext.
  const rehash = needsRehash(user.passwordHash) ? await hashPassword(password) : null;

  if (user.totp?.enabled) {
    // Password accepted but the failure counter is NOT cleared yet: only the second factor does that.
    if (rehash) mutateAuthDb((db) => { const u = db.users.find((x) => x.id === user.id)!; u.passwordHash = rehash; });
    return { ok: true, step: "mfa", mfaToken: serializeToken({ p: "mfa", uid: user.id, exp: ctx.now + MFA_TOKEN_MINUTES * 60_000 }) };
  }
  if (user.kind === "admin" && adminEmailCodeOn()) {
    // Admins without an authenticator prove their mailbox too: a code is emailed and the session opens only after it is entered.
    // As with the authenticator, the failure counter is cleared only by the second step.
    if (rehash) mutateAuthDb((db) => { const u = db.users.find((x) => x.id === user.id)!; u.passwordHash = rehash; });
    const sent = await sendAdminCode(user, ctx.now);
    if (!sent.ok) return sent;
    return { ok: true, step: "email-code", mfaToken: serializeToken({ p: "email-mfa", uid: user.id, exp: ctx.now + ADMIN_CODE_MINUTES * 60_000 }), sentTo: maskEmail(user.email) };
  }
  return mutateAuthDb((db) => {
    const u = db.users.find((x) => x.id === user.id)!;
    if (rehash) u.passwordHash = rehash;
    Object.assign(u, recordSuccess());
    const session = openSession(db, u, { ...ctx, remember: !!ctx.remember });
    return { ok: true as const, step: "done" as const, session, user: toPublic(u) };
  });
}

/** Second step: a TOTP code or a single-use recovery code. */
export function loginWithMfa(input: { mfaToken: string; code: string }, ctx: LoginCtx): LoginOutcome {
  const wait = ipWait(ctx.ip, ctx.now);
  if (wait) return fail(429, "throttled", `Too many attempts from this address. Try again in ${wait}s.`, { retryInMs: wait * 1000 });
  ipHit(ctx.ip, ctx.now);

  const token = parseToken(input.mfaToken, "mfa", ctx.now);
  if (!token) return fail(401, "mfa_expired", "That sign-in expired. Start again.");
  return mutateAuthDb((db) => {
    const u = db.users.find((x) => x.id === token.uid);
    if (!u || u.status !== "active" || !u.totp?.enabled) return fail(401, "mfa_expired", "That sign-in expired. Start again.");
    if (isLocked(u, ctx.now)) return LOCKED(u.codeLockedUntil, ctx.now);

    const code = String(input.code ?? "").trim();
    let accepted = false;
    const step = verifyTotp(cipher.decrypt(u.totp.secretEnc), code, ctx.now, u.totp.lastStep);
    if (step !== null) { u.totp.lastStep = step; accepted = true; }
    else {
      const i = matchRecoveryCode(u.recoveryHashes, code);
      if (i >= 0) { u.recoveryHashes.splice(i, 1); accepted = true; }
    }
    if (!accepted) {
      const next = recordFailure(u, ctx.now);
      u.codeFailedAttempts = next.codeFailedAttempts;
      u.codeLockedUntil = next.codeLockedUntil;
      return next.codeLockedUntil != null ? LOCKED(next.codeLockedUntil, ctx.now) : fail(401, "bad_code", "That code isn't right.");
    }
    Object.assign(u, recordSuccess());
    const session = openSession(db, u, { ...ctx, remember: !!ctx.remember });
    return { ok: true as const, step: "done" as const, session, user: toPublic(u) };
  });
}

// ─── Password change ────────────────────────────────────────────────────────

export async function changePassword(userId: string, input: { current: string; next: string }, keepSessionId: string | undefined, now = Date.now()): Promise<{ ok: true } | Fail> {
  const user = getAuthDb().users.find((u) => u.id === userId);
  if (!user) return fail(404, "missing", "Account not found.");
  if (!(await verifyPassword(String(input.current ?? ""), user.passwordHash))) return fail(401, "bad_credentials", "Your current password is wrong.");
  const weak = checkPassword(input.next, [user.email.split("@")[0], user.name]);
  if (weak) return fail(400, "weak_password", weak);
  if (await verifyPassword(input.next, user.passwordHash)) return fail(400, "same_password", "Choose a different password.");
  const passwordHash = await hashPassword(input.next);
  mutateAuthDb((db) => {
    const u = db.users.find((x) => x.id === userId)!;
    u.passwordHash = passwordHash;
    u.mustChangePassword = false;
    for (const s of db.sessions) if (s.userId === userId && s.revokedAt == null && s.id !== keepSessionId) s.revokedAt = now;
  });
  return { ok: true };
}

// ─── TOTP enrolment ─────────────────────────────────────────────────────────

/** Start (or restart) enrolment: stores a pending secret and returns it for the authenticator app. */
export function beginTotp(userId: string): { ok: true; secret: string; uri: string } | Fail {
  const user = getAuthDb().users.find((u) => u.id === userId);
  if (!user) return fail(404, "missing", "Account not found.");
  if (user.totp?.enabled) return fail(409, "already_enabled", "Two-step sign-in is already on. Turn it off first to re-enrol.");
  const secret = generateTotpSecret();
  mutateAuthDb((db) => { db.users.find((u) => u.id === userId)!.totp = { secretEnc: cipher.encrypt(secret), enabled: false, lastStep: -1 }; });
  return { ok: true, secret, uri: otpauthUri(secret, user.email) };
}

/** Confirm the first code from the app, switch TOTP on, and return the recovery codes (shown once). */
export function confirmTotp(userId: string, code: string, now = Date.now()): { ok: true; recoveryCodes: string[] } | Fail {
  return mutateAuthDb((db) => {
    const u = db.users.find((x) => x.id === userId);
    if (!u?.totp || u.totp.enabled) return fail(409, "not_pending", "Start two-step setup first.");
    const step = verifyTotp(cipher.decrypt(u.totp.secretEnc), code, now);
    if (step === null) return fail(401, "bad_code", "That code isn't right. Check the app and try again.");
    const codes = generateRecoveryCodes();
    u.totp = { ...u.totp, enabled: true, lastStep: step };
    u.recoveryHashes = codes.map(hashRecoveryCode);
    return { ok: true as const, recoveryCodes: codes };
  });
}

/** Turning TOTP off needs the password AND a current code (or recovery code), then ends other sessions. */
export async function disableTotp(userId: string, input: { password: string; code: string }, keepSessionId: string | undefined, now = Date.now()): Promise<{ ok: true } | Fail> {
  const user = getAuthDb().users.find((u) => u.id === userId);
  if (!user?.totp?.enabled) return fail(409, "not_enabled", "Two-step sign-in isn't on.");
  if (user.kind === "admin" && adminTwoStepRequired()) {
    return fail(403, "required", "Admins must keep two-step sign-in on. If you lost your device, use a recovery code to sign in or ask another admin to reset it.");
  }
  if (!(await verifyPassword(String(input.password ?? ""), user.passwordHash))) return fail(401, "bad_credentials", "Your password is wrong.");
  return mutateAuthDb((db) => {
    const u = db.users.find((x) => x.id === userId)!;
    const step = verifyTotp(cipher.decrypt(u.totp!.secretEnc), input.code, now, u.totp!.lastStep);
    const rec = step === null ? matchRecoveryCode(u.recoveryHashes, input.code) : -1;
    if (step === null && rec < 0) return fail(401, "bad_code", "That code isn't right.");
    u.totp = null;
    u.recoveryHashes = [];
    for (const s of db.sessions) if (s.userId === userId && s.revokedAt == null && s.id !== keepSessionId) s.revokedAt = now;
    return { ok: true as const };
  });
}

// ─── User management (admin) ────────────────────────────────────────────────

export interface CreateUserInput { kind: Exclude<UserKind, "admin"> | "admin"; email: string; name: string; resellerId?: string | null; portalId?: string | null;
  /** No password at all: the person signs in with an emailed code (reseller accounts). */
  passwordless?: boolean;
  accountState?: AccountState; trialEndsAt?: number | null; paidUntil?: number | null; inProgram?: boolean; sponsorId?: string | null }

/** Creates an account with a one-time temporary password the admin hands over (shown once). */
export async function createUser(input: CreateUserInput): Promise<{ ok: true; user: PublicUser; temporaryPassword: string } | Fail> {
  const email = normalizeEmail(input.email);
  if (!EMAIL_RE.test(email)) return fail(400, "email", "Enter a valid email address.");
  if (!["admin", "reseller", "client"].includes(input.kind)) return fail(400, "kind", "Pick admin, reseller or client.");
  if (input.kind === "reseller" && !input.resellerId) return fail(400, "reseller", "Pick which reseller this account belongs to.");
  if (input.kind === "client" && !input.portalId) return fail(400, "portal", "Pick which client portal this account belongs to.");
  if (input.passwordless && input.kind !== "reseller") return fail(400, "kind", "Only reseller accounts can be passwordless.");
  const temporaryPassword = input.passwordless ? "" : generatePassword();
  const passwordHash = input.passwordless ? "" : await hashPassword(temporaryPassword);
  return mutateAuthDb((db) => {
    if (findUserByEmail(db, email)) return fail(409, "exists", "An account with that email already exists.");
    const u = blankUser(input.kind, email, input.name.trim() || email, passwordHash, !input.passwordless, Date.now());
    if (input.kind === "reseller") {
      u.accountState = input.accountState ?? "trial";
      u.trialEndsAt = input.trialEndsAt ?? null; u.paidUntil = input.paidUntil ?? null;
      u.inProgram = input.inProgram ?? true; u.sponsorId = input.sponsorId ?? null;
    }
    u.resellerId = input.kind === "reseller" ? input.resellerId ?? null : null;
    u.portalId = input.kind === "client" ? input.portalId ?? null : null;
    db.users.push(u);
    return { ok: true as const, user: toPublic(u), temporaryPassword };
  });
}

/** Admin reset: new temporary password, forced change, unlock, all sessions ended. TOTP is kept. */
export async function resetPassword(userId: string, now = Date.now()): Promise<{ ok: true; temporaryPassword: string } | Fail> {
  const temporaryPassword = generatePassword();
  const passwordHash = await hashPassword(temporaryPassword);
  return mutateAuthDb((db) => {
    const u = db.users.find((x) => x.id === userId);
    if (!u) return fail(404, "missing", "Account not found.");
    u.passwordHash = passwordHash; u.mustChangePassword = true; u.codeFailedAttempts = 0; u.codeLockedUntil = null;
    for (const s of db.sessions) if (s.userId === userId && s.revokedAt == null) s.revokedAt = now;
    return { ok: true as const, temporaryPassword };
  });
}

/** Admin: lost authenticator. Clears TOTP and ends sessions; the person re-enrols after signing in. */
export function resetTotp(userId: string, now = Date.now()): { ok: true } | Fail {
  return mutateAuthDb((db) => {
    const u = db.users.find((x) => x.id === userId);
    if (!u) return fail(404, "missing", "Account not found.");
    u.totp = null; u.recoveryHashes = [];
    for (const s of db.sessions) if (s.userId === userId && s.revokedAt == null) s.revokedAt = now;
    return { ok: true as const };
  });
}

/** Disable/enable. The last active admin can't be disabled (would lock everyone out). */
export function setUserStatus(userId: string, status: "active" | "disabled", actingUserId: string, now = Date.now()): { ok: true } | Fail {
  return mutateAuthDb((db) => {
    const u = db.users.find((x) => x.id === userId);
    if (!u) return fail(404, "missing", "Account not found.");
    if (status === "disabled") {
      if (u.id === actingUserId) return fail(400, "self", "You can't disable your own account.");
      if (u.kind === "admin" && db.users.filter((x) => x.kind === "admin" && x.status === "active" && x.id !== u.id).length === 0) {
        return fail(400, "last_admin", "That's the last active admin.");
      }
      for (const s of db.sessions) if (s.userId === userId && s.revokedAt == null) s.revokedAt = now;
    }
    u.status = status;
    return { ok: true as const };
  });
}

export const listUsers = (): PublicUser[] => getAuthDb().users.map(toPublic);

// ─── Accounts created on first sign-in ──────────────────────────────────────

/** Passwordless reseller account for an approved reseller record (no-op if the email already has an account). */
export function provisionResellerAccount(input: {
  email: string; name: string; resellerId: string; accountState: AccountState;
  trialEndsAt?: number | null; paidUntil?: number | null; sponsorId?: string | null;
}, now = Date.now()): AuthUser | null {
  const email = normalizeEmail(input.email);
  if (!EMAIL_RE.test(email)) return null;
  return mutateAuthDb((db) => {
    if (findUserByEmail(db, email)) return null;
    const u = blankUser("reseller", email, input.name.trim() || email, "", false, now);
    u.resellerId = input.resellerId;
    u.accountState = input.accountState;
    u.trialEndsAt = input.trialEndsAt ?? null;
    u.paidUntil = input.paidUntil ?? null;
    u.inProgram = true;
    u.sponsorId = input.sponsorId ?? null;
    db.users.push(u);
    return u;
  });
}
