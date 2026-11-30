// Social Media app: only the signed-in owner of a brand may start a platform sign-in for it (the key in the popup address is never trusted on its own).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const dir = mkdtempSync(path.join(tmpdir(), "sm5-"));
process.env.SOCIAL_MEDIA_STORE_PATH = path.join(dir, "agency.json");
process.env.SOCIAL_MEDIA_STORE_PATH_RS_9 = path.join(dir, "rs9.json");
process.env.SOCIAL_MEDIA_STORE_PATH_RS_10 = path.join(dir, "rs10.json");

let who: { ok: true; user: { kind: string; resellerId: string | null } } | { ok: false } = { ok: false };
vi.mock("@/lib/auth/session", () => ({ guard: () => who }));

const { allowSmStart, smGrantKey } = await import("../oauth-guard");
const store = await import("../store");
const { runInWorkspace } = await import("@/lib/workspace-context");

const req = {} as NextRequest;
const brandOf = (ws: string | null) => runInWorkspace(ws, () => store.listBrands()[0].id);

describe("starting a platform sign-in", () => {
  it("is allowed for the owner of the brand, in their own workspace", () => {
    const b = brandOf("rs-9");
    who = { ok: true, user: { kind: "reseller", resellerId: "rs-9" } };
    expect(allowSmStart(req, smGrantKey("rs-9", b))).toBe(true);
    expect(allowSmStart(req, smGrantKey("rs-9", b, "youtube"))).toBe(true);
    const a = brandOf(null);
    who = { ok: true, user: { kind: "admin", resellerId: null } };
    expect(allowSmStart(req, smGrantKey(null, a))).toBe(true);
  });
  it("is refused when nobody is signed in", () => {
    const b = brandOf("rs-9");
    who = { ok: false };
    expect(allowSmStart(req, smGrantKey("rs-9", b))).toBe(false);
  });
  it("is refused for another reseller's brand, even with the right brand id in the key", () => {
    const b = brandOf("rs-9");
    brandOf("rs-10");
    who = { ok: true, user: { kind: "reseller", resellerId: "rs-10" } };
    expect(allowSmStart(req, smGrantKey("rs-9", b))).toBe(false); // someone else's workspace
    expect(allowSmStart(req, smGrantKey("rs-10", b))).toBe(false); // their workspace, but not their brand
  });
  it("is refused for a brand that does not exist, and for a key that is not ours", () => {
    who = { ok: true, user: { kind: "reseller", resellerId: "rs-9" } };
    expect(allowSmStart(req, smGrantKey("rs-9", "br_missing"))).toBe(false);
    expect(allowSmStart(req, "portal_123")).toBe(false);
    expect(allowSmStart(req, "")).toBe(false);
  });
  it("is refused for an admin using a reseller's key (the key names the workspace)", () => {
    const b = brandOf("rs-9");
    who = { ok: true, user: { kind: "admin", resellerId: null } };
    expect(allowSmStart(req, smGrantKey("rs-9", b))).toBe(false);
  });
});
