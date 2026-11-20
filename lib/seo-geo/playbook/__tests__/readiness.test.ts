// E-E-A-T readiness and the parameter groups: every line says where it came from, unknown stays out of the score, and a credentials-judged topic needs a reviewer.
import { describe, expect, it } from "vitest";
import type { Check } from "../../types";
import { derive } from "../derive";
import { withExtras, type Extras } from "../extras";
import { PARAMETERS, eeat, isYmyl, parameterProgress } from "../readiness";
import { STEPS } from "../steps";

const chk = (id: string, status: Check["status"]): Check => ({ id, label: id, category: "authority", status, detail: `${id} detail`, fix: `fix ${id}`, weight: 1, tags: [], impact: 3, effort: 2 } as unknown as Check);
const empty = (): Extras => withExtras({});
const person = (o: Record<string, unknown> = {}) => ({ id: "pe_aaaaaaaa", name: "Dr Rao", role: "Dentist", bio: "Ten years in practice.", credentials: "BDS", photo: "", sameAs: ["https://linkedin.com/in/rao"], reviewer: false, ...o });

describe("E-E-A-T", () => {
  it("measures nothing and scores nothing from an empty site, instead of guessing", () => {
    const r = eeat([], empty());
    expect(r.dimensions.map((d) => d.id)).toEqual(["experience", "expertise", "authority", "trust"]);
    const scanLines = r.dimensions.flatMap((d) => d.lines).filter((l) => l.from === "scan");
    expect(scanLines.every((l) => l.status === "unknown")).toBe(true);
    expect(r.dimensions.find((d) => d.id === "authority")!.score).toBeNull();
    expect(r.score).toBe(0); // only lines that can be measured count: the entered-data ones are missing, so they score zero
  });
  it("takes scan checks and entered data into the right dimension and score", () => {
    const d = withExtras({ people: [person()], brief: { name: "Smile", category: "clinic", whom: "families", where: "Pune", differentiators: [{ text: "a", proof: "x" }, { text: "b", proof: "y" }, { text: "c", proof: "z" }], short: "s" } });
    const r = eeat([chk("about", "pass"), chk("contact", "pass"), chk("policies", "fail"), chk("https", "pass"), chk("dates", "warn")], d);
    const trust = r.dimensions.find((x) => x.id === "trust")!;
    expect(trust.lines.find((l) => l.id === "policies")).toMatchObject({ status: "fail", from: "scan", step: "trust-pages", fix: "fix policies" });
    expect(trust.lines.find((l) => l.id === "brief")!.status).toBe("pass");
    expect(trust.score).toBe(Math.round(((1 + 1 + 0 + 1 + 0.5 + 1) / 6) * 100));
    expect(r.dimensions.find((x) => x.id === "experience")!.lines.find((l) => l.id === "proof")!.status).toBe("pass");
    expect(r.weakest[0].status).toBe("fail");
    expect(r.weakest.length).toBeLessThanOrEqual(5);
  });
  it("needs a reviewer for health, money, legal and safety topics, and does not for others", () => {
    expect(isYmyl("Smile dental clinic")).toBe(true);
    expect(isYmyl("Pune furniture shop")).toBe(false);
    const dental = withExtras({ brief: { name: "Smile", category: "dental clinic" }, people: [person()] });
    const rev = (r: ReturnType<typeof eeat>) => r.dimensions.find((d) => d.id === "expertise")!.lines.find((l) => l.id === "reviewer")!;
    expect(eeat([], dental).ymyl).toBe(true);
    expect(rev(eeat([], dental)).status).toBe("fail");
    expect(rev(eeat([], withExtras({ brief: { name: "Smile", category: "dental clinic" }, people: [person({ reviewer: true })] }))).status).toBe("pass");
    const shop = withExtras({ brief: { name: "Chairs", category: "furniture shop" } });
    expect(eeat([], shop).ymyl).toBe(false);
    expect(rev(eeat([], shop)).status).toBe("unknown");
  });
  it("counts a person without profile links or credentials as a warning, not a pass", () => {
    const r = eeat([], withExtras({ people: [person({ sameAs: [], credentials: "" })] }));
    const ex = r.dimensions.find((d) => d.id === "expertise")!;
    expect(ex.lines.find((l) => l.id === "person-links")!.status).toBe("warn");
    expect(ex.lines.find((l) => l.id === "credentials")!.status).toBe("warn");
  });
});

describe("parameters", () => {
  it("only name steps that exist, and every step belongs to a parameter or is a plain guide step", () => {
    for (const g of PARAMETERS) for (const id of g.steps) expect(STEPS.some((s) => s.id === id), `${g.id}: ${id}`).toBe(true);
    const used = new Set(PARAMETERS.flatMap((g) => g.steps));
    expect(STEPS.length - used.size).toBeLessThanOrEqual(2);
  });
  it("counts done and open steps per group, leaves skipped ones out, and names the next open step", () => {
    const d = derive([], { market: { status: "done" }, "money-keywords": { status: "skipped", skippedWhy: "x" } });
    const p = parameterProgress(d.steps).find((x) => x.id === "keywords")!;
    expect(p.total).toBe(5);
    expect(p.done).toBe(1);
    expect(p.percent).toBe(20);
    expect(p.next).toBe("map-keywords");
    expect(d.steps.find((s) => s.id === p.next)!.blockedBy).toEqual([]);
  });
});
