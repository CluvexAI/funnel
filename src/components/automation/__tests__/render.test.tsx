// Automation — builder canvas markup (vertical flow: Triggers row + action chain).
// The editor is rendered to static HTML and the output is asserted directly:
// step cards, the Triggers row with "+ Add New Trigger", branch pills, a "+" on
// every connector gap / unattached handle, and every string as an SVG path.

import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Editor } from "../workflow-editor";
import { defaultGuards } from "../graph";
import { makeNode, GROUP_CONNECTED, GROUP_NOT_CONNECTED, OTHERWISE_PORT } from "../catalog";
import type { WfEdge, Workflow, WorkflowGraph } from "../types";

function testWorkflow(): { wf: Workflow; triggerKey: string; callKey: string; edgeId: string } {
  const trigger = makeNode("trigger_lead_created", 80, 80, "Lead created");
  const call = makeNode("channel_call_ai", 380, 80, "AI call");
  const edge: WfEdge = { id: "e_start", from: trigger.key, port: "start", to: call.key, kind: "primary", polarity: "neutral", label: "Start" };
  const graph: WorkflowGraph = {
    schemaVersion: 2,
    nodes: [trigger, call],
    edges: [edge],
    guards: defaultGuards(),
    viewport: { x: 0, y: 0, zoom: 1 },
  };
  const wf: Workflow = {
    id: "wf_render_test",
    pipelineId: "p_render",
    name: "Render test",
    description: "",
    category: "custom",
    status: "draft",
    version: 0,
    graph,
    publishedGraph: null,
    entry: { requireConsent: true, cooldownDays: 30, audienceTags: [] },
    settings: { dailyMessageCap: 1, weeklyMessageCap: 4, priority: 5 },
    createdAt: 0,
    updatedAt: 0,
    publishedAt: null,
  };
  return { wf, triggerKey: trigger.key, callKey: call.key, edgeId: edge.id };
}

describe("builder canvas markup (vertical flow)", () => {
  const { wf, triggerKey, callKey, edgeId } = testWorkflow();
  const html = renderToStaticMarkup(<Editor wf={wf} onBack={() => {}} />);

  it("renders every step as a card", () => {
    expect(html).toContain(`data-wf-node="${triggerKey}"`);
    expect(html).toContain(`data-wf-node="${callKey}"`);
    expect(html).toContain("Lead created");
    expect(html).toContain("AI call");
  });

  it("renders the Triggers row with an Add New Trigger card", () => {
    expect(html).toContain("wf-trigger-row");
    expect(html).toContain("wf-add-trigger");
    expect(html).toContain("Add New Trigger");
    expect(html).toContain("TRIGGERS");
  });

  it("renders a branch pill for every branching handle", () => {
    expect(html).toContain(`data-wf-port="${GROUP_CONNECTED}"`);
    expect(html).toContain(`data-wf-port="${GROUP_NOT_CONNECTED}"`);
    expect(html).toContain(`data-wf-port="${OTHERWISE_PORT}"`);
  });

  it("renders a visible “+” wherever a string can be attached or inserted (never blank)", () => {
    const marks = html.match(/<(?:button|g)[^>]*data-wf-plus="1"[\s\S]*?<\/(?:button|g)>/g) ?? [];
    expect(marks.length).toBeGreaterThan(0);
    for (const m of marks) {
      const text = m.replace(/<[^>]*>/g, "").trim();
      expect(text, `plus rendered without a glyph: ${m.slice(0, 140)}`).toMatch(/[+＋]/);
    }
  });

  it("puts a “+” on every connector gap and on every unattached handle", () => {
    // one gap "+" for the Start string + one attach "+" per unattached call handle
    // (✓ Connected / ✗ Not connected / Otherwise).
    const plusCount = (html.match(/data-wf-plus="1"/g) ?? []).length;
    expect(plusCount).toBe(4);
  });

  it("renders every string as an SVG path with its id", () => {
    expect(html).toContain(`id="wf-edge-${edgeId}"`);
    expect(html).toContain(`data-wf-edge="${edgeId}"`);
  });

  it("hints how to attach strings when nodes exist but nothing is connected", () => {
    const trigger = makeNode("trigger_lead_created", 80, 80, "Lead created");
    const call = makeNode("channel_call_ai", 380, 80, "AI call");
    const graph: WorkflowGraph = {
      schemaVersion: 2,
      nodes: [trigger, call],
      edges: [],
      guards: defaultGuards(),
      viewport: { x: 0, y: 0, zoom: 1 },
    };
    const wf2: Workflow = { ...wf, id: "wf_render_test_2", graph, publishedGraph: null };
    const html2 = renderToStaticMarkup(<Editor wf={wf2} onBack={() => {}} />);
    expect(html2).toContain("wf-no-strings-hint");
    expect(html2).toContain("No strings yet");
    // and the connected case must NOT show the hint
    expect(html).not.toContain("wf-no-strings-hint");
  });
});
