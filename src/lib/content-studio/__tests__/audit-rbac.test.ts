// Content Studio — audit hash chain + RBAC + tenant isolation (plan §12, §16).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { chainEntry, entryHash, portalChain, pushAudit, verifyChain, GENESIS_HASH } from "@/lib/content-studio/audit";
import { mutateCsDb, getCsDb, defaultSettings, listIdeas, listItems, listJobs, listVariants, findVariant, findIdea, uid } from "@/lib/content-studio/store";
import { MATRIX, currentRole, deniedReason, requireRole, roleHas } from "@/lib/content-studio/rbac";
import { checkHealth } from "@/lib/content-studio/connections";
import { encrypt } from "@/lib/client-portals/crypto";
import type { ContentIdea, CsAuditEntry, SocialConnection } from "@/lib/content-studio/types";

let dir: string;
let previous: string | undefined;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "cs-audit-"));
  previous = process.env.CONTENT_STUDIO_STORE_PATH;
  process.env.CONTENT_STUDIO_STORE_PATH = path.join(dir, "store.json");
});

afterEach(() => {
  if (previous === undefined) delete process.env.CONTENT_STUDIO_STORE_PATH;
  else process.env.CONTENT_STUDIO_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

describe("audit hash chain", () => {
  it("chains entries per portal and verifies", () => {
    mutateCsDb((db) => {
      pushAudit(db, { portalId: "p1", actor: "owner", actorType: "user", action: "item.created", entity: "cal_1", now: 1 });
      pushAudit(db, { portalId: "p1", actor: "owner", actorType: "user", action: "variant.approved", entity: "pv_1", now: 2 });
      pushAudit(db, { portalId: "p2", actor: "owner", actorType: "user", action: "item.created", entity: "cal_2", now: 3 });
    });
    const db = getCsDb();
    const chain1 = portalChain(db, "p1");
    expect(chain1).toHaveLength(2);
    expect(chain1[0].prevHash).toBe(GENESIS_HASH);
    expect(chain1[1].prevHash).toBe(chain1[0].hash);
    expect(verifyChain(chain1).ok).toBe(true);
    // p2's chain is independent (starts at genesis).
    expect(portalChain(db, "p2")[0].prevHash).toBe(GENESIS_HASH);
    expect(verifyChain(portalChain(db, "p2")).ok).toBe(true);
  });

  it("detects tampering with stored before/after payloads", () => {
    const entry = chainEntry(null, {
      id: "aud_1",
      portalId: "p1",
      actor: "owner",
      actorType: "user",
      action: "variant.approved",
      entity: "pv_1",
      before: { status: "drafted" },
      after: { status: "approved" },
      createdAt: 1,
    });
    const tampered: CsAuditEntry = { ...entry, after: { status: "published" } };
    const verdict = verifyChain([tampered]);
    expect(verdict.ok).toBe(false);
    expect(verdict.brokenAt).toBe("aud_1");
  });

  it("detects a broken prev-hash link", () => {
    const a = chainEntry(null, {
      id: "aud_1",
      portalId: "p1",
      actor: "owner",
      actorType: "user",
      action: "item.created",
      entity: "x",
      before: null,
      after: null,
      createdAt: 1,
    });
    const b = chainEntry(a, {
      id: "aud_2",
      portalId: "p1",
      actor: "owner",
      actorType: "user",
      action: "item.deleted",
      entity: "x",
      before: null,
      after: null,
      createdAt: 2,
    });
    const verdict = verifyChain([a, { ...b, prevHash: "f".repeat(64) }]);
    expect(verdict.ok).toBe(false);
  });

  it("entryHash is stable for the same content", () => {
    const base = {
      id: "aud_x",
      portalId: "p1",
      actor: "a",
      actorType: "user" as const,
      action: "item.created",
      entity: "e",
      before: null,
      after: null,
      createdAt: 5,
    };
    expect(entryHash("abc", base)).toBe(entryHash("abc", { ...base }));
    expect(entryHash("abc", base)).not.toBe(entryHash("abd", base));
  });
});

describe("RBAC (server-side)", () => {
  it("owner has every permission; manager and viewer do not", () => {
    expect(roleHas("owner", "kill_switch")).toBe(true);
    expect(roleHas("manager", "kill_switch")).toBe(false);
    expect(roleHas("viewer", "ideas.draft")).toBe(false);
    expect(roleHas("viewer", "studio.view")).toBe(true);
    expect(MATRIX.owner.length).toBeGreaterThan(MATRIX.manager.length);
  });

  it("requireRole blocks viewer from mutating endpoints", () => {
    const req = new NextRequest("http://localhost/api/content-studio/p1/kill-switch", { headers: { "x-cs-role": "viewer" } });
    const guard = requireRole(req, "kill_switch");
    expect(guard.ok).toBe(false);
    if (!guard.ok) expect(guard.response.status).toBe(403);

    const ownerReq = new NextRequest("http://localhost/api/content-studio/p1/kill-switch");
    expect(requireRole(ownerReq, "kill_switch").ok).toBe(true);
  });

  it("currentRole sanitises unknown values to owner", () => {
    const req = new NextRequest("http://localhost/", { headers: { "x-cs-role": "superadmin" } });
    expect(currentRole(req)).toBe("owner");
    const managerReq = new NextRequest("http://localhost/", { headers: { "x-cs-role": "manager" } });
    expect(currentRole(managerReq)).toBe("manager");
  });

  it("deniedReason explains the denial", () => {
    expect(deniedReason("viewer", "variants.edit")).toContain("viewer");
    expect(deniedReason("owner", "variants.edit")).toBeNull();
  });
});

describe("tenant isolation", () => {
  it("accessors and lookups never cross portal boundaries", () => {
    mutateCsDb((db) => {
      const idea: ContentIdea = {
        id: uid("idea"),
        researchRunId: null,
        portalId: "portal_a",
        lens: "audience_questions",
        topic: "A's secret idea",
        audienceQuestion: "",
        whyNow: "",
        angle: "",
        sourceUrls: [],
        bestPlatforms: ["facebook"],
        formatSuggestion: "image",
        score: 50,
        status: "new",
        createdAt: 1,
      };
      db.ideas.push(idea);
      db.settings.push(defaultSettings("portal_a"));
      db.settings.push(defaultSettings("portal_b"));
    });

    expect(listIdeas(getCsDb(), "portal_a")).toHaveLength(1);
    expect(listIdeas(getCsDb(), "portal_b")).toHaveLength(0);
    const stolen = findIdea(getCsDb(), getCsDb().ideas[0].id, "portal_b");
    expect(stolen).toBeNull();
    expect(listItems(getCsDb(), "portal_b")).toHaveLength(0);
    expect(listVariants(getCsDb(), "portal_b")).toHaveLength(0);
    expect(listJobs(getCsDb(), "portal_b")).toHaveLength(0);
    expect(findVariant(getCsDb(), "pv_does_not_exist", "portal_b")).toBeNull();
  });
});

describe("token health (plan §5.1 / §16)", () => {
  function conn(overrides: Partial<SocialConnection>): SocialConnection {
    return {
      id: "c1",
      portalId: "p1",
      platform: "facebook",
      externalId: "page_1",
      name: "Page",
      encryptedToken: encrypt("secret-token"),
      scopes: "pages_manage_posts",
      status: "connected",
      expiresAt: null,
      connectedAt: 1,
      lastHealthAt: null,
      healthReason: "",
      extra: {},
      ...overrides,
    };
  }

  it("flags expired tokens as reconnect-needed", () => {
    const expired = checkHealth(conn({ expiresAt: 1000 }), 2000);
    expect(expired.ok).toBe(false);
    expect(expired.reason).toContain("expired");
  });

  it("flags revoked and disconnected connections", () => {
    expect(checkHealth(conn({ status: "revoked" })).ok).toBe(false);
    expect(checkHealth(conn({ status: "disconnected" })).ok).toBe(false);
    expect(checkHealth(conn({ status: "reconnect_needed", healthReason: "scopes removed" })).reason).toContain("scopes");
  });

  it("accepts a healthy connection with a readable token", () => {
    expect(checkHealth(conn({})).ok).toBe(true);
  });

  it("flags an unreadable token blob", () => {
    expect(checkHealth(conn({ encryptedToken: "not-a-valid-envelope" })).ok).toBe(false);
  });
});
