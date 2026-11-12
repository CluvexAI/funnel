// Delete works from any state (Due / active / paused / archived); the confirm-by-name step is the safeguard.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPortalStandalone } from "@/lib/client-portals/creation";
import { purgeExpiredBin, runLifecycleAction } from "@/lib/client-portals/lifecycle";
import { getPortalsDb, resetPortalsStore } from "@/lib/client-portals/store";

let dir: string;
let previous: string | undefined;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "portals-del-"));
  previous = process.env.PORTALS_STORE_PATH;
  process.env.PORTALS_STORE_PATH = path.join(dir, "store.json");
  resetPortalsStore();
});
afterEach(() => {
  if (previous === undefined) delete process.env.PORTALS_STORE_PATH;
  else process.env.PORTALS_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

describe("delete → Bin → restore / delete forever", () => {
  const make = () => {
    const r = createPortalStandalone({
      snapshotId: "snap_tpl_015", firstName: "A", lastName: "B", email: "a@example.com", businessName: "New Look Beauty Parlor", niche: "Salon & Beauty",
      phone: "", website: "", timezone: "Asia/Kolkata", address: "", city: "Murshidabad", state: "", country: "India", zip: "", includeSampleData: true,
      accountType: "business", idempotencyKey: "del-1", agencyId: "agency_demo", actorId: "u_admin", now: Date.now(),
    });
    if (!r.ok) throw new Error(r.errors.join(" "));
    return r.portal.id;
  };

  it("delete moves a portal (any state) to the Bin, keeping its data", () => {
    const id = make();
    expect(runLifecycleAction("delete", id, "u_admin").ok).toBe(true);
    const db = getPortalsDb();
    expect(db.portals.find((p) => p.id === id)?.status).toBe("deleted");
    expect(db.products.some((p) => p.portalId === id)).toBe(true);
    expect(runLifecycleAction("delete", id, "u_admin").ok).toBe(false); // already in the Bin
  });

  it("restore brings it back as paused", () => {
    const id = make();
    runLifecycleAction("delete", id, "u_admin");
    expect(runLifecycleAction("restore", id, "u_admin").ok).toBe(true);
    const p = getPortalsDb().portals.find((x) => x.id === id)!;
    expect(p.status).toBe("paused");
    expect(p.deletedAt).toBeNull();
  });

  it("delete forever removes the portal and its data — only from the Bin", () => {
    const id = make();
    expect(runLifecycleAction("purge", id, "u_admin").ok).toBe(false); // not in the Bin yet
    runLifecycleAction("delete", id, "u_admin");
    expect(runLifecycleAction("purge", id, "u_admin").ok).toBe(true);
    const db = getPortalsDb();
    expect(db.portals.some((p) => p.id === id)).toBe(false);
    expect(db.products.some((p) => p.portalId === id)).toBe(false);
    expect(db.billing.some((b) => b.portalId === id)).toBe(false);
  });

  it("empties Bin items older than 30 days", () => {
    const id = make();
    runLifecycleAction("delete", id, "u_admin", Date.now() - 31 * 86_400_000);
    expect(purgeExpiredBin()).toBe(1);
    expect(getPortalsDb().portals.some((p) => p.id === id)).toBe(false);
  });
});
