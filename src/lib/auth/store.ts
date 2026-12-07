// Identity store: users (admin | reseller | client) and revocable sessions, in InsForge `app_documents`
// (key "auth") via the shared doc store. Same read -> mutate -> write gateway as the other stores.

import { randomBytes } from "node:crypto";
import { docIO, refreshDoc } from "@/lib/insforge/doc-store";

export type UserKind = "admin" | "reseller" | "client";

/** Lifecycle of a dashboard member. undefined (older accounts) behaves as "paid". */
export type AccountState = "trial" | "paid" | "expired" | "suspended";

export interface TotpState {
  /** AES-256-GCM envelope of the base32 secret (never stored in clear). */
  secretEnc: string;
  /** false while enrolment is pending (secret shown, first code not yet confirmed). */
  enabled: boolean;
  /** Last accepted time step; a code at or before it is refused (replay protection). */
  lastStep: number;
}

export interface AuthUser {
  id: string;
  kind: UserKind;
  email: string;
  name: string;
  passwordHash: string;
  /** Admin-issued temporary password: the person must choose their own at first sign-in. */
  mustChangePassword: boolean;
  status: "active" | "disabled";
  /** reseller accounts: the Reseller.id in the reselling database whose network they may see. */
  resellerId: string | null;
  /** client accounts: the client portal they belong to. */
  portalId: string | null;
  totp: TotpState | null;
  /** sha256 of unused recovery codes. */
  recoveryHashes: string[];
  // Lockout state: same fields/semantics as the portal gate (lib/client-portals/codes.ts LockState).
  codeFailedAttempts: number;
  codeLockedUntil: number | null;
  createdAt: number;
  lastLoginAt: number | null;
  /**
   * When the person proved they own this email address (by entering a code we mailed). null = not yet.
   * undefined = an account from before verification existed, treated as verified so nobody is locked out.
   */
  emailVerifiedAt?: number | null;
  /** Reseller accounts: trial / paid / expired / suspended. Suspended never receives a sign-in code. */
  accountState?: AccountState;
  /** End of the 15-day trial, and the end of the paid year (epoch ms). */
  trialEndsAt?: number | null;
  paidUntil?: number | null;
  /** Member of the Reselling Program (the reseller record is `resellerId`). */
  inProgram?: boolean;
  /** Who invited them: a reseller id, or null for the Company. */
  sponsorId?: string | null;
  /** White-label client account (Tool Library): the reseller workspace that sold it. Its own `resellerId` is the client's own workspace. */
  clientOf?: string | null;
}

export interface AuthSession {
  id: string;
  userId: string;
  ip: string;
  userAgent: string;
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
}

/** A "forgot password" link: only the sha256 of the token is stored, so a leaked database can't be used to reset anyone. */
export interface PasswordReset { id: string; userId: string; tokenHash: string; createdAt: number; expiresAt: number; usedAt: number | null }

/** A 6-digit email verification code. Only a keyed hash is stored; it expires, allows few attempts and works once. */
export interface EmailCode { id: string; userId: string; email: string; codeHash: string; createdAt: number; expiresAt: number; attempts: number; usedAt: number | null; /** "login" = a sign-in code; "admin-login" = an admin's second step after the password; absent = an email verification code. */ purpose?: "login" | "admin-login" }

export interface AuthDb { version: 1; users: AuthUser[]; sessions: AuthSession[]; resets: PasswordReset[]; emailCodes: EmailCode[] }

const io = docIO("auth", "AUTH_STORE_PATH", "auth-store.json");
const empty = (): AuthDb => ({ version: 1, users: [], sessions: [], resets: [], emailCodes: [] });

/** Pull the latest accounts from InsForge before sign-in or a password reset, so a reset done on another server
 *  instance takes effect here at once and this instance never writes an old password back. */
export const refreshAuthDb = (): Promise<void> => refreshDoc("auth");

export function getAuthDb(): AuthDb {
  try {
    const raw = io.read() as Partial<AuthDb> | null;
    if (!raw) return empty();
    return {
      version: 1,
      users: Array.isArray(raw.users) ? raw.users : [],
      sessions: Array.isArray(raw.sessions) ? raw.sessions : [],
      resets: Array.isArray(raw.resets) ? raw.resets : [],
      emailCodes: Array.isArray(raw.emailCodes) ? raw.emailCodes : [],
    };
  } catch { return empty(); }
}

export function mutateAuthDb<T>(fn: (db: AuthDb) => T): T {
  const db = getAuthDb();
  const result = fn(db);
  // Keep the document small: drop sessions that ended more than a day ago.
  const cutoff = Date.now() - 24 * 3600_000;
  db.sessions = db.sessions.filter((s) => (s.revokedAt ?? s.expiresAt) > cutoff);
  db.resets = db.resets.filter((r) => (r.usedAt ?? r.expiresAt) > cutoff);
  db.emailCodes = db.emailCodes.filter((c) => (c.usedAt ?? c.expiresAt) > cutoff);
  io.write(db);
  return result;
}

export const newId = (prefix: string) => `${prefix}_${randomBytes(9).toString("base64url")}`;

export const normalizeEmail = (e: string) => e.trim().toLowerCase();
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function findUserByEmail(db: AuthDb, email: string): AuthUser | undefined {
  const e = normalizeEmail(email);
  return db.users.find((u) => u.email === e);
}

/** Auth is "active" once an admin exists. Until then the console stays open so the first admin can be created. */
export function authActive(db: AuthDb = getAuthDb()): boolean {
  return db.users.some((u) => u.kind === "admin" && u.status === "active");
}
