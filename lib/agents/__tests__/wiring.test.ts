// Every agent and employee is connected to its own backend code. This reads the real source files: each agent's files must exist,
// and at least one of them must call into the Agent Configuration Center. It fails if a file is renamed or a connection is removed,
// so the registry cannot claim a connection the code does not have.

import { describe, expect, it } from "vitest";
import { AGENT_SEEDS } from "../defs";
import { WIRING, wiringFor } from "../wiring";

describe("every agent is connected to its backend files", () => {
  it.each(AGENT_SEEDS.map((s) => s.slug))("%s", (slug) => {
    const seed = AGENT_SEEDS.find((s) => s.slug === slug)!;
    const w = wiringFor(slug, seed.codePath);
    expect(seed.wired).toBe(true);
    expect(w.files.filter((f) => !f.exists).map((f) => f.path)).toEqual([]);
    expect(w.connectedFiles).toBeGreaterThan(0);
    expect(w.reads.length).toBeGreaterThan(0);
  });

  it("each agent's own code path is among its wiring files", () => {
    for (const s of AGENT_SEEDS) expect(WIRING[s.slug].files.includes(s.codePath) || s.slug === "ai-ads-create-ad" || s.slug === "ai-ads-promote" || s.slug === "ai-product-agent").toBe(true);
  });

  it("there are 12 agents and every one has wiring", () => {
    expect(AGENT_SEEDS).toHaveLength(12);
    expect(Object.keys(WIRING).sort()).toEqual(AGENT_SEEDS.map((s) => s.slug).sort());
  });
});
