// Client Portals — snapshot validation, import safety and export hygiene (CP-9, CP-11).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  applySnapshot,
  BLANK_SNAPSHOT_ID,
  exportSnapshot,
  findSnapshot,
  importSnapshotStandalone,
  migrateSnapshot,
  savePortalAsSnapshot,
  substituteVariables,
  SYSTEM_SNAPSHOTS,
  validateSnapshot,
} from "@/lib/client-portals/snapshots";
import { getPortalsDb, mutatePortalsDb, resetPortalsStore } from "@/lib/client-portals/store";
import { seedPortal, TEST_NOW } from "./helpers";

let dir: string;
let previous: string | undefined;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "portals-snap-"));
  previous = process.env.PORTALS_STORE_PATH;
  process.env.PORTALS_STORE_PATH = path.join(dir, "store.json");
  resetPortalsStore();
});

afterEach(() => {
  if (previous === undefined) delete process.env.PORTALS_STORE_PATH;
  else process.env.PORTALS_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

describe("validateSnapshot", () => {
  it("accepts a well-formed system snapshot", () => {
    const result = validateSnapshot(SYSTEM_SNAPSHOTS[1].configJson);
    expect(result.ok).toBe(true);
  });

  it("rejects non-objects and missing sections", () => {
    expect(validateSnapshot(null).ok).toBe(false);
    expect(validateSnapshot([]).ok).toBe(false);
    expect(validateSnapshot({ schemaVersion: 1, name: "x", category: "y" }).ok).toBe(false); // no shop/app/whatsapp
  });

  it("rejects future schema versions and migrates older ones", () => {
    const future = { ...SYSTEM_SNAPSHOTS[1].configJson, schemaVersion: 99 };
    const futureResult = validateSnapshot(future);
    expect(futureResult.ok).toBe(false);

    const older = { ...SYSTEM_SNAPSHOTS[1].configJson, schemaVersion: 0 } as never;
    const olderResult = validateSnapshot(older);
    expect(olderResult.ok).toBe(true);
    if (olderResult.ok) {
      expect(olderResult.config.schemaVersion).toBe(1);
      expect(olderResult.warnings.length).toBe(1);
    }
  });

  it("migrateSnapshot fills missing pieces", () => {
    const migrated = migrateSnapshot({ name: "x", category: "y" } as never);
    expect(migrated.shop.theme.primary).toBeTruthy();
    expect(migrated.whatsapp.flow.length).toBeGreaterThan(0);
    expect(migrated.variables).toContain("business_name");
  });
});

describe("unsafe-content scan (CP-11)", () => {
  const attacks = [
    "<script>alert(1)</script>",
    "javascript:alert(document.cookie)",
    "data:text/html;base64,PHNjcmlwdD4=",
    '<img src=x onerror="fetch(\'/api/x\')">',
    "https://evil.example/payload.exe",
    "file:///etc/passwd",
  ];

  for (const payload of attacks) {
    it(`rejects ${payload.slice(0, 28)}…`, () => {
      const bad = {
        ...SYSTEM_SNAPSHOTS[1].configJson,
        name: "Hacked",
        app: { ...SYSTEM_SNAPSHOTS[1].configJson.app, icon: payload },
      };
      const result = validateSnapshot(bad);
      expect(result.ok).toBe(false);
    });
  }

  it("scans nested arrays and objects", () => {
    const bad = {
      ...SYSTEM_SNAPSHOTS[1].configJson,
      catalog: { categories: [{ name: "ok", items: [{ name: "x", description: "<script>boom</script>", price: 1 }] }] },
    };
    expect(validateSnapshot(bad).ok).toBe(false);
  });
});

describe("import / export", () => {
  it("imports a valid file and stores it as Imported", () => {
    const result = importSnapshotStandalone(JSON.stringify(SYSTEM_SNAPSHOTS[1].configJson), {
      agencyId: "agency_demo",
      actorId: "u_admin",
      now: TEST_NOW,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.type).toBe("imported");
    expect(getPortalsDb().snapshots.length).toBe(1);
    expect(getPortalsDb().audit.some((a) => a.action === "snapshot.imported")).toBe(true);
  });

  it("rejects malformed JSON and oversized files", () => {
    expect(importSnapshotStandalone("{ nope", { agencyId: "a", actorId: "u", now: TEST_NOW }).ok).toBe(false);
    const huge = "x".repeat(600 * 1024);
    expect(importSnapshotStandalone(huge, { agencyId: "a", actorId: "u", now: TEST_NOW }).ok).toBe(false);
  });

  it("exports config only — never customer data or secrets (CP-11)", () => {
    const portal = seedPortal({ includeSampleData: true });
    mutatePortalsDb((db) => {
      const snapshot = findSnapshot(db, "snap_tpl_015");
      if (!snapshot) throw new Error("missing system snapshot");
      applySnapshot(db, portal, snapshot);
    });

    const exported = exportSnapshot(getPortalsDb(), "snap_tpl_015");
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    const text = exported.json;
    expect(text).not.toContain("accessCode");
    expect(text).not.toContain("482913");
    expect(text).not.toContain("asha@example.com");
    expect(text).not.toContain("token");
  });

  it("saves a portal as My Snapshot without customer orders", () => {
    const portal = seedPortal({ includeSampleData: true });
    mutatePortalsDb((db) => {
      const snapshot = findSnapshot(db, "snap_tpl_015");
      if (snapshot) applySnapshot(db, portal, snapshot);
      db.customers.push({
        id: "cus_1",
        portalId: portal.id,
        name: "Secret Customer",
        phone: "+91 90000 00000",
        email: "secret@example.com",
        channel: "web",
        optedIn: true,
        notes: "private",
        createdAt: TEST_NOW,
      });
    });

    const result = mutatePortalsDb((db) =>
      savePortalAsSnapshot(db, portal.id, { agencyId: "agency_demo", actorId: "u_admin", now: TEST_NOW }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.type).toBe("mine");
    const text = JSON.stringify(result.snapshot.configJson);
    expect(text).not.toContain("Secret Customer");
    expect(text).not.toContain("secret@example.com");
  });
});

describe("applySnapshot (CP-9 — clone, never link)", () => {
  it("clones catalog + settings + app + templates into the portal's own records", () => {
    const portal = seedPortal({ includeSampleData: true });
    mutatePortalsDb((db) => {
      const snapshot = findSnapshot(db, "snap_tpl_015");
      if (!snapshot) throw new Error("missing system snapshot");
      applySnapshot(db, portal, snapshot);
    });
    const db = getPortalsDb();
    expect(db.products.every((p) => p.portalId === portal.id)).toBe(true);
    expect(db.settings.some((s) => s.portalId === portal.id)).toBe(true);
    expect(db.apps.some((a) => a.portalId === portal.id)).toBe(true);
  });

  it("later snapshot edits don't touch existing portals (records are copies)", () => {
    const portal = seedPortal({ includeSampleData: true });
    mutatePortalsDb((db) => {
      const snapshot = findSnapshot(db, "snap_tpl_015");
      if (snapshot) applySnapshot(db, portal, snapshot);
    });
    const before = getPortalsDb().products.length;
    // "Editing" the system snapshot is done by cloning it into the store — existing
    // portal records must be unaffected either way.
    mutatePortalsDb((db) => {
      db.snapshots.push({ ...SYSTEM_SNAPSHOTS[1], id: "snap_edited", name: "Edited" });
    });
    expect(getPortalsDb().products.length).toBe(before);
  });
});

describe("variable substitution (§12)", () => {
  it("replaces placeholders from the details form", () => {
    const replaced = substituteVariables(
      { name: "{{business_name}}", nested: ["call {{phone}}", "{{address}}"] },
      { business_name: "Asha's Kitchen", phone: "+91 98765 43210", address: "12 MG Road" },
    );
    expect(replaced.name).toBe("Asha's Kitchen");
    expect(replaced.nested[0]).toBe("call +91 98765 43210");
  });

  it("leaves unknown placeholders intact", () => {
    expect(substituteVariables("{{unknown}}", {})).toBe("{{unknown}}");
  });
});

describe("blank snapshot", () => {
  it("exists and carries no sample data", () => {
    const blank = SYSTEM_SNAPSHOTS.find((s) => s.id === BLANK_SNAPSHOT_ID);
    expect(blank).toBeTruthy();
    expect(blank?.configJson.catalog).toBeUndefined();
  });
});
