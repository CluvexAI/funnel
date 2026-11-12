// Reseller lifecycle (pending / trial / active / trial_expired / expired / suspended) is its own enum,
// separate from the client statuses (lead / trial / active / churned).

import { beforeEach, describe, expect, it } from "vitest";
import {
  addClient,
  addReseller,
  effectiveResellerStatus,
  getReselling,
  grantFreeTrial,
  reactivateReseller,
  recordSale,
  resetResellingStore,
  RESELLER_STATUSES,
  setResellerStatus,
  updateReseller,
  ROOT_RESELLER_ID,
} from "../store";

const DAY = 86_400_000;
const T0 = new Date(2026, 2, 1).getTime();

function make(status: Parameters<typeof addReseller>[0]["status"], statusOptions = {}) {
  const r = addReseller({ name: `R-${status}`, status, statusOptions }, T0);
  if (!r.ok) throw new Error(r.reason);
  return r.reseller;
}

beforeEach(() => resetResellingStore());

describe("reseller status enum", () => {
  it("has exactly the six reseller statuses, none of which is a client status-only value", () => {
    expect([...RESELLER_STATUSES]).toEqual(["pending", "trial", "active", "trial_expired", "expired", "suspended"]);
  });

  it("clients keep their own statuses", () => {
    const c = addClient({ name: "C", status: "churned" }, T0)!;
    expect(c.status).toBe("churned");
    expect(grantFreeTrial({ name: "T" }, T0)).toMatchObject({ ok: true, client: { status: "trial" } });
  });

  it("defaults an admin-created reseller to active and the built-in root is active", () => {
    const r = addReseller({ name: "Plain" }, T0);
    expect(r.ok && r.reseller.status).toBe("active");
    expect(getReselling().resellers.find((x) => x.id === ROOT_RESELLER_ID)?.status).toBe("active");
  });
});

describe("lapse by date", () => {
  it("a trial reads as trial_expired once its end passes, without any write", () => {
    const r = make("trial", { trialDays: 7 });
    expect(r.trialEndsAt).toBe(T0 + 7 * DAY);
    expect(effectiveResellerStatus(r, T0 + 6 * DAY)).toBe("trial");
    expect(effectiveResellerStatus(r, T0 + 7 * DAY)).toBe("trial_expired");
    expect(effectiveResellerStatus(r, null)).toBe("trial"); // no clock: stored value
  });

  it("an active term reads as expired after expiresAt; no end date never expires", () => {
    const dated = make("active", { expiresAt: T0 + 30 * DAY });
    expect(effectiveResellerStatus(dated, T0 + 29 * DAY)).toBe("active");
    expect(effectiveResellerStatus(dated, T0 + 31 * DAY)).toBe("expired");
    const open = addReseller({ name: "Forever" }, T0);
    if (!open.ok) throw new Error("add");
    expect(effectiveResellerStatus(open.reseller, T0 + 5000 * DAY)).toBe("active");
  });
});

describe("what each status may do", () => {
  function sellAs(id: string, at: number) {
    const c = addClient({ name: "Client", resellerId: id }, T0)!;
    return recordSale(c.id, at);
  }

  it("only trial and active resellers can record sales or grant free trials", () => {
    for (const status of ["pending", "trial_expired", "expired", "suspended"] as const) {
      const r = make(status);
      expect(sellAs(r.id, T0), status).toBeNull();
      expect(grantFreeTrial({ name: "X", resellerId: r.id }, T0), status).toEqual({ ok: false, reason: "status" });
    }
    const t = make("trial");
    const a = addReseller({ name: "Act" }, T0);
    if (!a.ok) throw new Error("add");
    expect(sellAs(t.id, T0 + DAY)).not.toBeNull();
    expect(sellAs(a.reseller.id, T0)).not.toBeNull();
    expect(grantFreeTrial({ name: "Y", resellerId: t.id }, T0 + DAY)).toMatchObject({ ok: true });
  });

  it("an expired trial stops selling by date alone, then an upgrade restores it", () => {
    const r = make("trial", { trialDays: 1 });
    expect(sellAs(r.id, T0 + 2 * DAY)).toBeNull();
    setResellerStatus(r.id, "active", { expiresAt: null }, T0 + 2 * DAY);
    expect(sellAs(r.id, T0 + 3 * DAY)).not.toBeNull();
    const after = getReselling().resellers.find((x) => x.id === r.id)!;
    expect(after).toMatchObject({ status: "active", trialEndsAt: null });
  });
});

describe("transitions", () => {
  it("suspend remembers where the reseller was and reactivate restores it", () => {
    const r = make("trial", { trialDays: 14 });
    setResellerStatus(r.id, "suspended", {}, T0 + DAY);
    expect(getReselling().resellers.find((x) => x.id === r.id)).toMatchObject({ status: "suspended", suspendedFrom: "trial" });
    expect(reactivateReseller(r.id)).toEqual({ ok: true });
    expect(getReselling().resellers.find((x) => x.id === r.id)).toMatchObject({ status: "trial", suspendedFrom: null });
    expect(reactivateReseller(r.id)).toEqual({ ok: false, reason: "not_suspended" });
  });

  it("suspending an already-lapsed reseller reactivates to active, not back into the lapse", () => {
    const r = make("trial", { trialDays: 1 });
    setResellerStatus(r.id, "suspended", {}, T0 + 5 * DAY); // trial had already expired by then
    expect(getReselling().resellers.find((x) => x.id === r.id)?.suspendedFrom).toBe("trial_expired");
    reactivateReseller(r.id);
    expect(getReselling().resellers.find((x) => x.id === r.id)?.status).toBe("active");
  });

  it("updateReseller can change status and the root cannot be locked out", () => {
    const r = make("pending");
    expect(updateReseller(r.id, { status: "active" }, T0)).toEqual({ ok: true });
    expect(getReselling().resellers.find((x) => x.id === r.id)?.status).toBe("active");
    expect(setResellerStatus(ROOT_RESELLER_ID, "suspended")).toEqual({ ok: false, reason: "root" });
  });
});
