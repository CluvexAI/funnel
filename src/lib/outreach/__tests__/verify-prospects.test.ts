// The Verify emails screen's "From my prospects" source: everyone in the Prospects tab who has an email comes in, the people without
// one are counted (not silently dropped), and the verdicts are saved back onto the same people. No network.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-vp-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");

const S = await import("../service");
const { load, mutate } = await import("../store");
type R = { ok: boolean; id?: string; error?: string; status?: number; updated?: number; people?: { id: string; name: string; email: string; status: string }[]; total?: number; noEmail?: number };
const r = (x: unknown) => x as R;

describe("prospects on the Verify emails screen", () => {
  const a = r(S.createList("Pune dentists")).id!;
  const b = r(S.createList("Mumbai gyms")).id!;
  S.importProspects({ listId: a, csv: "email,first name,last name,linkedin\nann@co.test,Ann,Lee,\nbob@co.test,Bob,Ray,\nnoemail,Cy,Doe,https://www.linkedin.com/in/cy-doe\n", basis: "consent" });
  S.importProspects({ listId: b, csv: "email,first name\ndee@gym.test,Dee\n", basis: "consent" });

  it("lists every prospect with an email and counts the ones without", () => {
    const all = r(S.prospectEmails());
    expect(all.people!.map((p) => p.email).sort()).toEqual(["ann@co.test", "bob@co.test", "dee@gym.test"]);
    expect(all.total).toBe(4);
    expect(all.noEmail).toBe(1);
    expect(all.people!.find((p) => p.email === "ann@co.test")!.name).toBe("Ann Lee");
  });

  it("can be limited to one list", () => {
    const one = r(S.prospectEmails(b));
    expect(one.people!.map((p) => p.email)).toEqual(["dee@gym.test"]);
    expect(one.noEmail).toBe(0);
  });

  it("leaves out people in the trash", () => {
    const ann = r(S.prospectEmails()).people!.find((p) => p.email === "ann@co.test")!;
    mutate((db: { prospects: { id: string; trashedAt?: number }[] }) => { db.prospects.find((p) => p.id === ann.id)!.trashedAt = Date.now(); });
    expect(r(S.prospectEmails()).people!.some((p) => p.email === "ann@co.test")).toBe(false);
    mutate((db: { prospects: { id: string; trashedAt?: number }[] }) => { delete db.prospects.find((p) => p.id === ann.id)!.trashedAt; });
    expect(load().prospects.find((p) => p.id === ann.id)!.trashedAt).toBeUndefined();
  });

  it("saves the verdicts back on the people they came from, and only real statuses", () => {
    const people = r(S.prospectEmails()).people!;
    const bob = people.find((p) => p.email === "bob@co.test")!;
    const dee = people.find((p) => p.email === "dee@gym.test")!;
    const saved = r(S.applyProspectVerdicts([
      { id: bob.id, status: "invalid", note: "The mail server refused this mailbox." },
      { id: dee.id, status: "valid", note: "The mail server accepted this mailbox." },
      { id: "nobody", status: "valid" },
      { id: bob.id, status: "definitely-fine" },
    ]));
    expect(saved).toMatchObject({ ok: true, updated: 2 });
    const after = r(S.prospectEmails()).people!;
    expect(after.find((p) => p.id === bob.id)!.status).toBe("invalid");
    expect(after.find((p) => p.id === dee.id)!.status).toBe("valid");
    expect(r(S.applyProspectVerdicts([{ id: bob.id, status: "invalid" }])).updated).toBe(0); // nothing changed
  });

  it("refuses an empty or malformed save", () => {
    expect(r(S.applyProspectVerdicts([])).ok).toBe(false);
    expect(r(S.applyProspectVerdicts("x")).ok).toBe(false);
    expect(r(S.applyProspectVerdicts([{ id: 5, status: "valid" }])).ok).toBe(false);
  });
});

