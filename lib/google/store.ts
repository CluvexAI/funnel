// Google sign-in — token persistence. File-backed today (encrypted at rest), with the
// exact record shape of migrations/002_google_auth.sql so it can be swapped for a DB
// repository without touching the routes.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { decrypt, encrypt } from "./crypto";

export interface GoogleTokenRecord {
  userId: string;
  /** OIDC `sub` of the connected Google account. */
  googleUserId: string;
  /** The connected Gmail address. */
  email: string;
  name: string;
  /** AES-256-GCM payloads — decrypted only inside oauth.ts calls. */
  encryptedAccessToken: string;
  encryptedRefreshToken: string;
  /** Access-token expiry, epoch ms. */
  expiresAt: number;
  reauthenticatedAt: number;
  /** Google Ads customer ids discovered via ListAccessibleCustomers. */
  customerIds: string[];
  scopes: string[];
  createdAt: number;
}

/** What routes may see — the tokens themselves are never exposed. */
export interface PublicTokenRecord {
  userId: string;
  googleUserId: string;
  email: string;
  name: string;
  hasRefreshToken: boolean;
  expiresAt: number;
  reauthenticatedAt: number;
  customerIds: string[];
  scopes: string[];
}

function storePath(): string {
  return process.env.GOOGLE_STORE_PATH || path.join(process.cwd(), ".data", "google-store.json");
}

type StoreShape = Record<string, GoogleTokenRecord>;

function readAll(): StoreShape {
  try {
    const raw = readFileSync(storePath(), "utf8");
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as StoreShape) : {};
  } catch {
    return {};
  }
}

function writeAll(store: StoreShape): void {
  const file = storePath();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(store, null, 2), "utf8");
}

export function toPublic(record: GoogleTokenRecord): PublicTokenRecord {
  return {
    userId: record.userId,
    googleUserId: record.googleUserId,
    email: record.email,
    name: record.name,
    hasRefreshToken: !!record.encryptedRefreshToken,
    expiresAt: record.expiresAt,
    reauthenticatedAt: record.reauthenticatedAt,
    customerIds: record.customerIds,
    scopes: record.scopes,
  };
}

export function getRecord(userId: string): GoogleTokenRecord | null {
  return readAll()[userId] ?? null;
}

export function saveToken(input: {
  userId: string;
  googleUserId: string;
  email: string;
  name: string;
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
  scopes: string[];
  customerIds: string[];
}): GoogleTokenRecord {
  const store = readAll();
  const now = Date.now();
  const existing = store[input.userId];
  const record: GoogleTokenRecord = {
    userId: input.userId,
    googleUserId: input.googleUserId,
    email: input.email,
    name: input.name,
    encryptedAccessToken: encrypt(input.accessToken),
    encryptedRefreshToken: input.refreshToken ? encrypt(input.refreshToken) : "",
    expiresAt: input.expiresAt,
    reauthenticatedAt: now,
    customerIds: input.customerIds,
    scopes: input.scopes,
    createdAt: existing?.createdAt ?? now,
  };
  store[input.userId] = record;
  writeAll(store);
  return record;
}

export function deleteToken(userId: string): boolean {
  const store = readAll();
  if (!(userId in store)) return false;
  delete store[userId];
  writeAll(store);
  return true;
}

/** For server-side Google API calls only. */
export function revealAccessToken(record: GoogleTokenRecord): string {
  return decrypt(record.encryptedAccessToken);
}

/** For server-side refresh/revocation only. */
export function revealRefreshToken(record: GoogleTokenRecord): string {
  return decrypt(record.encryptedRefreshToken);
}
