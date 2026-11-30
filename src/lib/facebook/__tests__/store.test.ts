// Facebook re-auth — token store tests: tokens are encrypted at rest (never plaintext on
// disk), deletable, and the expired-token path clears cleanly.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deleteToken, getRecord, revealToken, saveToken, toPublic } from "../store";

let dir: string;
let previous: string | undefined;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "fb-store-"));
  previous = process.env.FB_STORE_PATH;
  process.env.FB_STORE_PATH = path.join(dir, "store.json");
});

afterEach(() => {
  if (previous === undefined) delete process.env.FB_STORE_PATH;
  else process.env.FB_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

describe("token store", () => {
  it("stores the token encrypted — never plaintext on disk", () => {
    saveToken({
      userId: "u1",
      fbUserId: "fb-1",
      accessToken: "EAAB0zzSECRETtoken",
      expiresAt: Date.now() + 86_400_000,
      scopes: ["ads_management"],
      adAccountIds: ["act_9"],
    });
    const raw = readFileSync(process.env.FB_STORE_PATH as string, "utf8");
    expect(raw).not.toContain("EAAB0zzSECRETtoken");
    const record = getRecord("u1");
    expect(record).not.toBeNull();
    expect(revealToken(record!)).toBe("EAAB0zzSECRETtoken");
  });

  it("never exposes the token through the public projection", () => {
    saveToken({
      userId: "u1",
      fbUserId: "fb-1",
      accessToken: "secret",
      expiresAt: 1,
      scopes: [],
      adAccountIds: [],
    });
    const pub = toPublic(getRecord("u1")!);
    expect(Object.keys(pub)).not.toContain("encryptedToken");
    expect(JSON.stringify(pub)).not.toContain("secret");
  });

  it("deletes the token (expired-token cleanup path)", () => {
    saveToken({
      userId: "u1",
      fbUserId: "fb-1",
      accessToken: "secret",
      expiresAt: Date.now() - 1, // already expired
      scopes: [],
      adAccountIds: [],
    });
    expect(deleteToken("u1")).toBe(true);
    expect(getRecord("u1")).toBeNull();
    expect(deleteToken("u1")).toBe(false);
  });

  it("overwrites on re-authentication and keeps created_at", () => {
    const first = saveToken({
      userId: "u1",
      fbUserId: "fb-1",
      accessToken: "t1",
      expiresAt: Date.now() + 1000,
      scopes: [],
      adAccountIds: [],
    });
    const second = saveToken({
      userId: "u1",
      fbUserId: "fb-1",
      accessToken: "t2",
      expiresAt: Date.now() + 2000,
      scopes: ["ads_read"],
      adAccountIds: ["act_1"],
    });
    expect(second.createdAt).toBe(first.createdAt);
    expect(second.reauthenticatedAt).toBeGreaterThanOrEqual(first.reauthenticatedAt);
    expect(revealToken(getRecord("u1")!)).toBe("t2");
  });
});
