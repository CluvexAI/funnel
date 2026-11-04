// Facebook re-auth — token persistence. File-backed today (encrypted at rest), with the
// exact record shape of migrations/001_facebook_auth.sql so it can be swapped for a DB
// repository without touching the routes.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { decrypt, encrypt } from "./crypto";

export interface FacebookTokenRecord {
  userId: string;
  fbUserId: string;
  /** AES-256-GCM payload — decrypted only inside graph.ts calls. */
  encryptedToken: string;
  expiresAt: number;
  reauthenticatedAt: number;
  adAccountIds: string[];
  scopes: string[];
  createdAt: number;
}

/** What routes may see — the token itself is never exposed. */
export interface PublicTokenRecord {
  userId: string;
  fbUserId: string;
  expiresAt: number;
  reauthenticatedAt: number;
  adAccountIds: string[];
  scopes: string[];
}

function storePath(): string {
  return process.env.FB_STORE_PATH || path.join(process.cwd(), ".data", "facebook-store.json");
}

type StoreShape = Record<string, FacebookTokenRecord>;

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

export function toPublic(record: FacebookTokenRecord): PublicTokenRecord {
  return {
    userId: record.userId,
    fbUserId: record.fbUserId,
    expiresAt: record.expiresAt,
    reauthenticatedAt: record.reauthenticatedAt,
    adAccountIds: record.adAccountIds,
    scopes: record.scopes,
  };
}

export function getRecord(userId: string): FacebookTokenRecord | null {
  return readAll()[userId] ?? null;
}

export function saveToken(input: {
  userId: string;
  fbUserId: string;
  accessToken: string;
  expiresAt: number;
  scopes: string[];
  adAccountIds: string[];
}): FacebookTokenRecord {
  const store = readAll();
  const now = Date.now();
  const existing = store[input.userId];
  const record: FacebookTokenRecord = {
    userId: input.userId,
    fbUserId: input.fbUserId,
    encryptedToken: encrypt(input.accessToken),
    expiresAt: input.expiresAt,
    reauthenticatedAt: now,
    adAccountIds: input.adAccountIds,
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

/** For server-side Graph calls only. */
export function revealToken(record: FacebookTokenRecord): string {
  return decrypt(record.encryptedToken);
}
