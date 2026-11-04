// Automation — recipes (plan §10 / AC3): every recipe builds cleanly, wires all
// §7 scenarios for the channels it uses and scores 100 % against the coverage
// checker. Simulations of every shipped scenario pack must terminate.

import { describe, expect, it } from "vitest";
import { WF_RECIPES, buildRecipeGraph, recipeByKey, recipePreview } from "../recipes";
import { WF_SCENARIO_PACKS, simulateWalk, validateGraph, coverageReport, nodeMap, outgoing } from "../graph";

const resolve = (name: string) => `lane_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;

describe("recipes (§10)", () => {
  it("ships the four nurturing recipes with resolvable stages", () => {
    expect(WF_RECIPES.map((r) => r.key)).toEqual(["speed_to_lead", "no_answer_ladder", "callback_handler", "cold_nurture_14d"]);
    for (const recipe of WF_RECIPES) {
      const graph = buildRecipeGraph(recipe.key, resolve)!;
      expect(graph).toBeTruthy();
      const nodes = nodeMap(graph);
      for (const node of graph.nodes) {
        if (node.kind !== "crm_move_stage") continue;
        // stage references must resolve to the target pipeline's lanes (§5.1)
        expect(String(node.config.laneId)).toMatch(/^lane_/);
      }
      expect(nodes.size).toBeGreaterThan(5);
    }
    expect(recipeByKey("nope")).toBeNull();
    expect(recipePreview(buildRecipeGraph("speed_to_lead", resolve)!).costPerLead).toBeGreaterThan(0);
  });

  for (const recipe of WF_RECIPES) {
    it(`“${recipe.name}” validates with zero errors and 100 % coverage`, () => {
      const graph = buildRecipeGraph(recipe.key, resolve)!;
      const errors = validateGraph(graph).filter((i) => i.severity === "error");
      expect(errors.map((e) => `${e.nodeKey ?? "-"}: ${e.message}`)).toEqual([]);

      const report = coverageReport(graph);
      expect(report.gaps.map((g) => g.scenario)).toEqual([]);
      expect(report.coveragePct).toBe(100);
      expect(report.deadEnds).toEqual([]);
    });
  }

  for (const recipe of WF_RECIPES) {
    it(`“${recipe.name}” terminates on every scenario pack`, () => {
      const graph = buildRecipeGraph(recipe.key, resolve)!;
      for (const pack of WF_SCENARIO_PACKS) {
        const sim = simulateWalk(graph, pack);
        expect(sim.steps.length, `${recipe.key} / ${pack.id}`).toBeGreaterThan(1);
        const visits = new Map<string, number>();
        for (const s of sim.steps) visits.set(s.nodeKey, (visits.get(s.nodeKey) ?? 0) + 1);
        expect(Math.max(...visits.values()), `${recipe.key} / ${pack.id} looped`).toBeLessThan(8);
      }
    });
  }

  it("handles the key §7 scenarios on the speed-to-lead call node", () => {
    const graph = buildRecipeGraph("speed_to_lead", resolve)!;
    const call = graph.nodes.find((n) => n.kind === "channel_call_ai")!;
    for (const port of [
      "no_answer",
      "busy",
      "unreachable",
      "voicemail",
      "hung_up_early",
      "wrong_number",
      "invalid_number",
      "connected_interested",
      "connected_not_interested",
      "call_later",
      "send_info",
      "needs_human",
      "do_not_contact",
      "blocked",
    ]) {
      expect(outgoing(graph, call.key, port).length, `port ${port} unconnected`).toBeGreaterThan(0);
    }
  });

  it("never routes an opt-out to another message", () => {
    // §7.2/§7.3 — do_not_contact outcomes must end in suppression or a stop.
    for (const recipe of WF_RECIPES) {
      const graph = buildRecipeGraph(recipe.key, resolve)!;
      const nodes = nodeMap(graph);
      for (const node of graph.nodes) {
        for (const edge of outgoing(graph, node.key, "do_not_contact").concat(outgoing(graph, node.key, "stop"))) {
          const target = nodes.get(edge.to)!;
          const chain: string[] = [target.kind];
          for (const next of outgoing(graph, target.key)) chain.push(nodes.get(next.to)?.kind ?? "?");
          expect(chain.some((k) => k === "crm_set_dnc" || k === "stop" || k === "crm_add_tag" || k === "crm_move_stage")).toBe(true);
        }
      }
    }
  });
});
