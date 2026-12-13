// A portal saved twice under the same id must not show twice: the Client Portals list uses the id as its React key.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { emptyPortalsDb, getPortalsDb, resetPortalsStore } from "@/lib/client-portals/store";

let dir: string;
let previous: string | undefined;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "portals-unique-"));
  previous = process.env.PORTALS_STORE_PATH;
  process.env.PORTALS_STORE_PATH = path.join(dir, "store.json");
  resetPortalsStore();
});
afterEach(() => {
  if (previous === undefined) delete process.env.PORTALS_STORE_PATH; else process.env.PORTALS_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

describe("repeated records in the portals file", () => {
  it("keeps the first portal and the first billing record for each id, and leaves different ones alone", () => {
    const base = emptyPortalsDb() as unknown as Record<string, unknown>;
    const portal = (id: string, name: string) => ({ id, businessName: name });
    writeFileSync(process.env.PORTALS_STORE_PATH!, JSON.stringify({
      ...base,
      portals: [portal("cp_test", "First"), portal("cp_test", "Second"), portal("cp_other", "Other"), portal("cp_test", "Third")],
      billing: [{ portalId: "cp_test", state: "due" }, { portalId: "cp_test", state: "frozen" }, { portalId: "cp_other", state: "paid" }],
    }));
    const db = getPortalsDb();
    expect(db.portals.map((p) => `${p.id}:${p.businessName}`)).toEqual(["cp_test:First", "cp_other:Other"]);
    expect(db.billing.map((b) => `${b.portalId}:${b.state}`)).toEqual(["cp_test:due", "cp_other:paid"]);
  });
  it("a clean file is unchanged", () => {
    expect(getPortalsDb().portals).toEqual(emptyPortalsDb().portals);
  });
});
