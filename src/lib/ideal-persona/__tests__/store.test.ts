// Saved persona sets: per workspace, newest first, capped, and unreadable entries are skipped.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "ideal-persona-"));
process.env.IDEAL_PERSONA_STORE_PATH = path.join(dir, "ip.json");
for (const ws of ["RS_A", "RS_B"]) process.env[`IDEAL_PERSONA_STORE_PATH_${ws}`] = path.join(dir, `ip-${ws}.json`);

import { runInWorkspace } from "@/lib/workspace-context";
import { checkPersona, type PersonaInput } from "../persona";
import { addSet, getSet, listSets, MAX_SETS, removeSet, SET_ID } from "../store";

const input = (name: string): PersonaInput => ({ businessName: name, offer: "Whitening and braces", bestCustomers: "", market: "Pune", priceBand: "", goal: "", extra: "" });
const answer = (...names: string[]) => ({ personas: names.map((n) => checkPersona({ name: n, whoTheyAre: "A person.", goals: ["g"], pains: ["p"] })!), assumptions: ["a"] });

describe("saved persona sets", () => {
  it("saves a set with an id, lists it newest first, and reads it back whole", () => {
    const a = addSet(input("One"), answer("Ann"), 1000);
    const b = addSet(input("Two"), answer("Bo", "Cy"), 2000);
    expect(a.id).toMatch(SET_ID);
    expect(listSets().slice(0, 2).map((s) => s.businessName)).toEqual(["Two", "One"]);
    expect(listSets()[0]).toEqual({ id: b.id, businessName: "Two", market: "Pune", createdAt: 2000, personas: ["Bo", "Cy"], cards: [{ name: "Bo", tagline: "", role: "", age: "", summary: "A person.", channels: [] }, { name: "Cy", tagline: "", role: "", age: "", summary: "A person.", channels: [] }] });
    expect(getSet(a.id)).toMatchObject({ id: a.id, input: { businessName: "One" }, assumptions: ["a"] });
    expect(removeSet(a.id)).toBe(true);
    expect(removeSet(a.id)).toBe(false);
    expect(getSet(a.id)).toBeNull();
    removeSet(b.id);
  });

  it("only opens ids of the right shape", () => {
    for (const id of ["../x", "ip_zz", "", "ip_0123456789ab", "p_0123456789"]) expect(getSet(id), id).toBeNull();
  });

  it("keeps the newest sets when there are too many", () => {
    for (let i = 0; i < MAX_SETS + 3; i++) addSet(input(`Biz ${i}`), answer("X"), 10_000 + i);
    const names = listSets().map((s) => s.businessName);
    expect(names).toHaveLength(MAX_SETS);
    expect(names[0]).toBe(`Biz ${MAX_SETS + 2}`);
    expect(names).not.toContain("Biz 0");
    for (const s of listSets()) removeSet(s.id);
  });

  it("keeps each workspace's sets apart", () => {
    runInWorkspace("RS_A", () => { addSet(input("Alpha"), answer("A"), 1); });
    runInWorkspace("RS_B", () => { expect(listSets()).toEqual([]); addSet(input("Beta"), answer("B"), 2); });
    runInWorkspace("RS_A", () => { expect(listSets().map((s) => s.businessName)).toEqual(["Alpha"]); });
    expect(listSets().map((s) => s.businessName)).not.toContain("Alpha");
  });

  it("skips damaged entries instead of failing", () => {
    writeFileSync(process.env.IDEAL_PERSONA_STORE_PATH!, JSON.stringify({ sets: [null, { id: "bad" }, { id: "ip_0123456789", personas: [{ name: "no goals" }] }, { id: "ip_aaaaaaaaaa", createdAt: 5, input: { businessName: 5 }, personas: [{ name: "Ok", whoTheyAre: "x", goals: ["g"], pains: ["p"] }] }] }));
    expect(listSets()).toMatchObject([{ id: "ip_aaaaaaaaaa", businessName: "", market: "", createdAt: 5, personas: ["Ok"], cards: [{ name: "Ok", tagline: "", role: "", age: "" }] }]);
  });
});

describe("keeping the deep analysis with a persona", () => {
  const analysis = {
    demographics: { ageRange: "30-40", gender: "", income: "", education: "", jobTitles: ["Manager"], maritalStatus: "", interests: [] },
    psychographics: { goals: ["g"], motivations: [], aspirations: [], fears: [], frustrations: [], beliefs: [], values: [], attitudes: [], buyingTriggers: [], riskTolerance: "", trustFactors: [], purchaseObjections: [], decisionStyle: "" },
    market: { basis: "", tam: { size: "", note: "", location: [], gender: [], age: [], profession: [] }, sam: { size: "", note: "", location: [], gender: [], age: [], profession: [] }, som: { size: "", note: "", location: [], gender: [], age: [], profession: [] }, cagr: { value: "", period: "", note: "" } },
    competitors: [], createdAt: 7, provider: "claude",
    gtm: { usps: ["Fast"], landingPage: { headline: "H", subheadline: "", bullets: [], proof: [], cta: "" }, vsl: { title: "", scenes: [] } },
  };
  it("saves it on the chosen persona only, and reads it back", async () => {
    const { setAnalysis } = await import("../store");
    const s = addSet(input("Keep"), answer("Ann", "Bo"), 3000);
    expect(setAnalysis(s.id, 1, analysis)!.personas[1].analysis?.gtm.usps).toEqual(["Fast"]);
    expect(getSet(s.id)!.personas[0].analysis).toBeUndefined();
    expect(getSet(s.id)!.personas[1].analysis?.createdAt).toBe(7);
  });
  it("says no when the set or the persona is not there", async () => {
    const { setAnalysis } = await import("../store");
    const s = addSet(input("Keep2"), answer("Ann"), 3100);
    expect(setAnalysis(s.id, 5, analysis)).toBeNull();
    expect(setAnalysis(s.id, -1, analysis)).toBeNull();
    expect(setAnalysis("ip_ffffffffff", 0, analysis)).toBeNull();
  });
});
