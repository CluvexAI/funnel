// Client Portals — owner sessions & the code gate (CP-5, CP-6).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hashCode } from "@/lib/client-portals/codes";
import { changeCode } from "@/lib/client-portals/lifecycle";
import {
  attemptOwnerLogin,
  captchaFor,
  hashDevice,
  parseOwnerSession,
  revokePortalSessions,
  serializeOwnerSession,
  verifyOwnerSession,
  type OwnerSessionPayload,
} from "@/lib/client-portals/sessions";
import { getPortalsDb, mutatePortalsDb, resetPortalsStore } from "@/lib/client-portals/store";
import type { ClientPortal } from "@/lib/client-portals/types";
import type { NextLikeRequest } from "./helpers";

// Wall-clock anchored: verifyOwnerSession checks expiry against the real clock,
// so a hardcoded date eventually expires and breaks the suite.
const NOW = Date.now();

let dir: string;
let previous: string | undefined;

function seedPortal(code = "482913"): ClientPortal {
  const portal: ClientPortal = {
    id: "cp_gate",
    agencyId: "agency_demo",
    snapshotId: "snap_blank",
    snapshotVersion: 1,
    firstName: "Asha",
    lastName: "Rao",
    email: "asha@example.com",
    businessName: "Asha's Kitchen",
    niche: "",
    phone: "+91 98765 43210",
    website: "",
    timezone: "Asia/Kolkata",
    address: "",
    city: "",
    state: "",
    country: "",
    zip: "",
    lat: null,
    lng: null,
    googlePlaceId: null,
    includeSampleData: false,
    accountType: "business",
    slug: "ashas-kitchen",
    previousSlugs: [],
    status: "active",
    accessCodeHash: hashCode(code),
    accessCodeEnc: "i:t:c",
    codeDigits: code.length,
    codeChangedAt: NOW,
    codeFailedAttempts: 0,
    codeLockedUntil: null,
    ownerFirstLoginAt: null,
    agencyCanReveal: true,
    clientId: null,
    createdBy: "u_admin",
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
  };
  mutatePortalsDb((db) => {
    db.portals.push(portal);
  });
  return portal;
}

function fakeRequest(cookieValue?: string): NextLikeRequest {
  return {
    cookies: { get: (name: string) => (name === "cluvex_portal_session" && cookieValue ? { name, value: cookieValue } : undefined) },
    headers: { get: () => "vitest-agent" },
  } as unknown as NextLikeRequest;
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "portals-sessions-"));
  previous = process.env.PORTALS_STORE_PATH;
  process.env.PORTALS_STORE_PATH = path.join(dir, "store.json");
  resetPortalsStore();
});

afterEach(() => {
  if (previous === undefined) delete process.env.PORTALS_STORE_PATH;
  else process.env.PORTALS_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

describe("signed session cookie", () => {
  const payload: OwnerSessionPayload = { portalId: "cp_gate", sid: "ses_1", exp: NOW + 3600_000, issuedAt: NOW };

  it("round-trips and rejects tampering", () => {
    const raw = serializeOwnerSession(payload);
    expect(parseOwnerSession(raw)).toMatchObject(payload);
    expect(parseOwnerSession(raw.slice(0, -2) + "xx")).toBeNull();
    expect(parseOwnerSession("garbage")).toBeNull();
    expect(parseOwnerSession(undefined)).toBeNull();
  });

  it("rejects expired sessions", () => {
    const expired = serializeOwnerSession({ ...payload, exp: Date.now() - 60_000 });
    expect(parseOwnerSession(expired)).toBeNull();
  });
});

describe("owner login (CP-5, CP-6)", () => {
  it("opens a session on the right code", () => {
    seedPortal("482913");
    mutatePortalsDb((db) => {
      const result = attemptOwnerLogin(db, "ashas-kitchen", {
        code: "482913",
        remember: false,
        ip: "1.2.3.4",
        userAgent: "vitest",
        now: NOW,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.firstLogin).toBe(true); // prompts the code change (§4.3)
      expect(result.session.expiresAt).toBe(NOW + 12 * 3600_000); // default 12h
    });
  });

  it("extends the session with remember-this-device (30 days)", () => {
    seedPortal();
    mutatePortalsDb((db) => {
      const result = attemptOwnerLogin(db, "ashas-kitchen", {
        code: "482913",
        remember: true,
        ip: "1.2.3.4",
        userAgent: "vitest",
        now: NOW,
      });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.session.expiresAt).toBe(NOW + 30 * 24 * 3600_000);
    });
  });

  it("rejects the wrong code and counts failures", () => {
    seedPortal("482913");
    mutatePortalsDb((db) => {
      const result = attemptOwnerLogin(db, "ashas-kitchen", {
        code: "000000",
        remember: false,
        ip: "1.2.3.4",
        userAgent: "vitest",
        now: NOW,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe("bad_code");
    });
    expect(getPortalsDb().portals[0].codeFailedAttempts).toBe(1);
  });

  it("locks the gate after 5 failures (15 minutes)", () => {
    seedPortal("482913");
    for (let i = 0; i < 5; i++) {
      mutatePortalsDb((db) => {
        attemptOwnerLogin(db, "ashas-kitchen", { code: "000000", remember: false, ip: "1.2.3.4", userAgent: "vitest", now: NOW });
      });
    }
    const db = getPortalsDb();
    expect(db.portals[0].codeLockedUntil).toBe(NOW + 15 * 60_000);
    mutatePortalsDb((fresh) => {
      const result = attemptOwnerLogin(fresh, "ashas-kitchen", {
        code: "482913", // even the right code is refused while locked
        remember: false,
        ip: "1.2.3.4",
        userAgent: "vitest",
        now: NOW + 60_000,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe("locked");
    });
  });

  it("demands a CAPTCHA before a successful login after 3 failures", () => {
    seedPortal("482913");
    for (let i = 0; i < 3; i++) {
      mutatePortalsDb((db) => {
        attemptOwnerLogin(db, "ashas-kitchen", { code: "000000", remember: false, ip: "1.2.3.4", userAgent: "vitest", now: NOW });
      });
    }
    mutatePortalsDb((db) => {
      // Right code is not enough anymore — the CAPTCHA gate opens first.
      const first = attemptOwnerLogin(db, "ashas-kitchen", { code: "482913", remember: false, ip: "1.2.3.4", userAgent: "vitest", now: NOW });
      expect(first.ok).toBe(false);
      if (first.ok || first.code !== "captcha_required" || !first.captcha) throw new Error("expected captcha_required");
      expect(first.captcha).toEqual(captchaFor("cp_gate", 3));

      // A wrong CAPTCHA answer counts as a failure (and changes the challenge).
      const wrong = attemptOwnerLogin(db, "ashas-kitchen", {
        code: "482913",
        captchaAnswer: first.captcha.answer + 1,
        remember: false,
        ip: "1.2.3.4",
        userAgent: "vitest",
        now: NOW,
      });
      expect(wrong.ok).toBe(false);
      if (!wrong.ok) expect(wrong.code).toBe("captcha_wrong");

      // Solve the (re-rolled) challenge to finish the login.
      const solved = attemptOwnerLogin(db, "ashas-kitchen", {
        code: "482913",
        captchaAnswer: captchaFor("cp_gate", 4).answer,
        remember: false,
        ip: "1.2.3.4",
        userAgent: "vitest",
        now: NOW,
      });
      expect(solved.ok).toBe(true);
    });
  });

  it("blocks frozen portals from owner access (§8)", () => {
    seedPortal();
    mutatePortalsDb((db) => {
      db.billing.push({
        portalId: "cp_gate",
        creditsAmount: 1500,
        state: "frozen",
        termStart: NOW,
        termEnd: NOW,
        graceEndsAt: NOW,
        autoRenew: false,
        lastLedgerId: null,
        lastReminderAt: null,
        remindersSent: [],
      });
      const result = attemptOwnerLogin(db, "ashas-kitchen", { code: "482913", remember: false, ip: "", userAgent: "", now: NOW });
      expect(result.ok).toBe(false);
    });
  });
});

describe("session verification & revocation", () => {
  it("verifies against the session record and revokes on code change (CP-5)", () => {
    seedPortal("482913");
    let raw = "";
    mutatePortalsDb((db) => {
      const result = attemptOwnerLogin(db, "ashas-kitchen", { code: "482913", remember: false, ip: "", userAgent: "vitest", now: NOW });
      if (!result.ok) throw new Error("login failed");
      raw = serializeOwnerSession(result.cookie);
    });

    const request = fakeRequest(raw);
    const before = verifyOwnerSession(getPortalsDb(), request, getPortalsDb().portals[0]);
    expect(before.ok).toBe(true);

    mutatePortalsDb((db) => {
      changeCode(db, { portalId: "cp_gate", actorType: "owner", actorId: "owner", now: NOW + 1000 });
    });

    const after = verifyOwnerSession(getPortalsDb(), request, getPortalsDb().portals[0]);
    expect(after.ok).toBe(false); // revoked by the code change
  });

  it("revokes every session for a portal", () => {
    seedPortal();
    mutatePortalsDb((db) => {
      attemptOwnerLogin(db, "ashas-kitchen", { code: "482913", remember: false, ip: "", userAgent: "v", now: NOW });
      attemptOwnerLogin(db, "ashas-kitchen", { code: "482913", remember: true, ip: "", userAgent: "v", now: NOW });
    });
    mutatePortalsDb((db) => {
      expect(revokePortalSessions(db, "cp_gate", NOW + 1)).toBe(2);
    });
    expect(getPortalsDb().sessions.every((s) => s.revokedAt != null)).toBe(true);
  });

  it("hashes devices stably", () => {
    expect(hashDevice("ua", "ip")).toBe(hashDevice("ua", "ip"));
    expect(hashDevice("ua", "ip")).not.toBe(hashDevice("ua", "other"));
  });
});
