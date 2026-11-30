import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const biz = (over = {}) => ({ placeId: "p1", name: "Sharma Dental", website: "https://sharma.in", phone: "099999 99999", rating: 4.5, reviews: 20, ...over });

async function fresh() {
  vi.resetModules();
  process.env.AI_AUDIT_SAVED_STORE_PATH = join(mkdtempSync(join(tmpdir(), "saved-")), "saved.json");
  return import("../saved");
}

describe("saved leads", () => {
  let m: Awaited<ReturnType<typeof fresh>>;
  beforeEach(async () => { m = await fresh(); });

  it("saves in bulk, ignores the same place twice, and skips rows without an id or name", () => {
    expect(m.saveLeads([biz(), biz({ placeId: "p2", name: "B" }), biz({ placeId: "" }), biz({ placeId: "p3", name: "" })])).toEqual({ added: 2, existing: 0, skipped: 2 });
    expect(m.saveLeads([biz(), biz({ placeId: "p4", name: "C" })])).toEqual({ added: 1, existing: 1, skipped: 0 });
    expect(m.listSaved()).toHaveLength(3);
  });

  it("keeps only http(s) links and clamps junk", () => {
    m.saveLeads([biz({ website: "javascript:alert(1)", mapsUrl: "https://maps.example/x", rating: "5" })]);
    const [l] = m.listSaved();
    expect(l.website).toBe("");
    expect(l.mapsUrl).toBe("https://maps.example/x");
    expect(l.rating).toBeNull();
  });

  it("marks a lead audited and removes leads by id", () => {
    m.saveLeads([biz(), biz({ placeId: "p2", name: "B" })]);
    const [a, b] = m.listSaved();
    m.markAudited(a.id, "audit-1");
    expect(m.getSaved(a.id)?.auditId).toBe("audit-1");
    expect(m.removeSaved([b.id, "nope"])).toBe(1);
    expect(m.listSaved().map((l) => l.id)).toEqual([a.id]);
  });
});
