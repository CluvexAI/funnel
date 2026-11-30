import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/client-portals/user", () => ({ currentAgencyId: async () => "agency_demo", currentUserId: async () => "u_admin", canRevealCode: async () => true }));
vi.mock("next/server", async (o) => ({ ...(await o<typeof import("next/server")>()), connection: async () => {} }));
import { createPortalStandalone } from "@/lib/client-portals/creation";
import { getPortalsDb, resetPortalsStore } from "@/lib/client-portals/store";
import { POST } from "@/app/api/client-portals/[id]/lifecycle/route";

beforeEach(() => { process.env.PORTALS_STORE_PATH = path.join(mkdtempSync(path.join(tmpdir(), "zz-")), "s.json"); resetPortalsStore(); });

it("route deletes", async () => {
  const name = "new look beauty parlor, hariharpara, murshidabad";
  const r = createPortalStandalone({ snapshotId: "snap_tpl_015", firstName: "A", lastName: "B", email: "a@example.com", businessName: name, niche: "Salon & Beauty", phone: "", website: "", timezone: "Asia/Kolkata", address: "", city: "x", state: "", country: "India", zip: "", includeSampleData: true, accountType: "business", idempotencyKey: "k1", agencyId: "agency_demo", actorId: "u_admin", now: Date.now() });
  if (!r.ok) throw new Error(r.errors.join(" "));
  const t = Date.now();
  const res = await POST(new NextRequest("http://x/api/client-portals/" + r.portal.id + "/lifecycle", { method: "POST", body: JSON.stringify({ action: "delete", confirmName: name }), headers: { "content-type": "application/json" } }), { params: Promise.resolve({ id: r.portal.id }) });
  expect(res.status).toBe(200);
  expect(Date.now() - t).toBeLessThan(1000);
  expect(getPortalsDb().portals[0].status).toBe("deleted"); // in the Bin
});
