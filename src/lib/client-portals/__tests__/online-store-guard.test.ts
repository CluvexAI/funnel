// Who may open an Online Store's owner APIs without an access code: the account that owns it, and nobody else.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/workspace-guard", () => ({ workspaceGuard: vi.fn() }));

import { workspaceGuard } from "@/lib/workspace-guard";
import { guardOwner } from "@/lib/client-portals/guard";
import { createOnlineStore } from "@/lib/client-portals/online-store";
import { getPortalsDb, mutatePortalsDb, resetPortalsStore } from "@/lib/client-portals/store";

const NOW = new Date(2026, 10, 15, 12, 0, 0).getTime();
const mocked = vi.mocked(workspaceGuard);

let dir: string;
let previous: string | undefined;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "os-guard-"));
  previous = process.env.PORTALS_STORE_PATH;
  process.env.PORTALS_STORE_PATH = path.join(dir, "portals.json");
  resetPortalsStore();
  mocked.mockReset();
});
afterEach(() => {
  if (previous === undefined) delete process.env.PORTALS_STORE_PATH; else process.env.PORTALS_STORE_PATH = previous;
  rmSync(dir, { recursive: true, force: true });
});

const reseller = (id: string) => ({ ok: true as const, ws: id, user: { kind: "reseller", resellerId: id } as never });
const request = () => new NextRequest("http://localhost/api/p/sharma-sweets/workspace");
const makeStore = () => {
  const r = mutatePortalsDb((db) => createOnlineStore(db, {
    snapshotId: "snap_blank", storeName: "Sharma Sweets", sells: "", city: "Pune", whatsapp: "+919876543210", ownerName: "Asha", email: "a@example.com",
    idempotencyKey: "k1", agencyId: "rs_1", actorId: "u_1", now: NOW,
  }));
  if (!r.ok) throw new Error(r.errors.join(" "));
  return r.portal;
};

describe("opening an Online Store without an access code", () => {
  it("lets the reseller who owns it in", () => {
    makeStore();
    mocked.mockReturnValue(reseller("rs_1"));
    const g = guardOwner(request(), "sharma-sweets");
    expect(g.ok).toBe(true);
    if (g.ok) expect(g.portal.storeOnly).toBe(true);
  });

  it("refuses another reseller, and anyone not signed in", async () => {
    makeStore();
    mocked.mockReturnValue(reseller("rs_2"));
    const other = guardOwner(request(), "sharma-sweets");
    expect(other.ok).toBe(false);
    if (!other.ok) expect(other.response.status).toBe(401);
    mocked.mockReturnValue({ ok: false, response: new Response("no", { status: 401 }) });
    expect(guardOwner(request(), "sharma-sweets").ok).toBe(false);
  });

  it("leaves an ordinary Client Portal behind its code gate, even for its own agency", () => {
    const store = makeStore();
    mutatePortalsDb((db) => { db.portals.find((p) => p.id === store.id)!.storeOnly = false; });
    mocked.mockReturnValue(reseller("rs_1"));
    expect(guardOwner(request(), "sharma-sweets").ok).toBe(false);
    expect(getPortalsDb().portals[0].storeOnly).toBe(false);
  });
});
