// Facebook re-auth — token persistence. File-backed today (encrypted at rest), with the
// exact record shape of migrations/001_facebook_auth.sql so it can be swapped for a DB
// repository without touching the routes.

import { docIO } from "@/lib/insforge/doc-store";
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

const io = docIO("facebook", "FB_STORE_PATH", "facebook-store.json");

type StoreShape = Record<string, FacebookTokenRecord>;

function readAll(): StoreShape {
  try {
    const parsed: unknown = io.read();
    return parsed && typeof parsed === "object" ? (parsed as StoreShape) : {};
  } catch {
    return {};
  }
}

function writeAll(store: StoreShape): void {
  io.write(store);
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

/** Hands a connection to another user id (used once, to give the pre-sign-in "u_admin" grant to the primary admin). */
export function moveRecord(from: string, to: string): boolean {
  if (from === to) return false;
  const store = readAll();
  if (!(from in store) || to in store) return false;
  store[to] = { ...store[from], userId: to };
  delete store[from];
  writeAll(store);
  return true;
}

/** For server-side Graph calls only. */
export function revealToken(record: FacebookTokenRecord): string {
  return decrypt(record.encryptedToken);
}
