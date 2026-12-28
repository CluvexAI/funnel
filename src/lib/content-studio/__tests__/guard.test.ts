// Content Studio access: nobody gets in without signing in, and only to their own client.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE, serializeToken } from "@/lib/auth/session";
import { mutateAuthDb, type AuthUser } from "@/lib/auth/store";
import { OWNER_SESSION_COOKIE, serializeOwnerSession } from "@/lib/client-portals/sessions";
import { mutatePortalsDb } from "@/lib/client-portals/store";
import type { ClientPortal, PortalSession } from "@/lib/client-portals/types";
import { guardCs } from "@/lib/content-studio/guard";

const dir = mkdtempSync(path.join(tmpdir(), "cs-guard-"));
const exp = Date.now() + 3_600_000;

const user = (id: string, kind: AuthUser["kind"], resellerId: string | null) =>
  ({ id, kind, email: `${id}@example.test`, name: id, passwordHash: "", mustChangePassword: false, status: "active", resellerId, portalId: null, totp: null, recoveryHashes: [], codeFailedAttempts: 0, codeLockedUntil: null, createdAt: 1, lastLoginAt: null, emailVerifiedAt: 1 }) as AuthUser;

const signedIn = (id: string) => `${SESSION_COOKIE}=${serializeToken({ p: "session", uid: id, sid: `ses_${id}`, exp })}`;
const portalOwner = (portalId: string) => `${OWNER_SESSION_COOKIE}=${serializeOwnerSession({ portalId, sid: `own_${portalId}`, exp, issuedAt: 1 })}`;

/** 200 when let in, otherwise the refusal's status. */
function ask(portalId: string, cookie = "", headers: Record<string, string> = {}): number {
  const request = new NextRequest(`http://localhost/api/content-studio/${portalId}/kill-switch`, { headers: { ...headers, cookie } });
  const g = guardCs(request, portalId, "kill_switch");
  return g.ok ? 200 : g.response.status;
}

beforeAll(() => {
  vi.stubEnv("AUTH_STORE_PATH", path.join(dir, "auth.json"));
  vi.stubEnv("PORTALS_STORE_PATH", path.join(dir, "portals.json"));
  mutateAuthDb((db) => {
    db.users.push(user("boss", "admin", null), user("alice", "reseller", "rs_a"), user("bob", "reseller", "rs_b"));
    for (const u of db.users) db.sessions.push({ id: `ses_${u.id}`, userId: u.id, ip: "", userAgent: "", createdAt: 1, expiresAt: exp, revokedAt: null });
  });
  mutatePortalsDb((db) => {
    for (const [id, agencyId] of [["pa", "rs_a"], ["pb", "rs_b"]]) {
      db.portals.push({ id, agencyId, slug: id, status: "active", previousSlugs: [] } as unknown as ClientPortal);
      db.sessions.push({ id: `own_${id}`, portalId: id, expiresAt: exp, revokedAt: null } as PortalSession);
    }
  });
});

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("guardCs", () => {
  it("refuses an anonymous caller, also one claiming a role", () => {
    expect(ask("pa")).toBe(401);
    expect(ask("pa", "", { "x-cs-role": "owner" })).toBe(401);
    expect(ask("nope")).toBe(401);
  });

  it("lets an admin and the owning reseller in, and nobody else's reseller", () => {
    expect(ask("pa", signedIn("boss"))).toBe(200);
    expect(ask("pa", signedIn("alice"))).toBe(200);
    expect(ask("pa", signedIn("bob"))).toBe(403);
    expect(ask("nope", signedIn("boss"))).toBe(403);
  });

  it("lets a portal owner into their own studio only", () => {
    expect(ask("pa", portalOwner("pa"))).toBe(200);
    expect(ask("pb", portalOwner("pa"))).toBe(401);
  });
});
