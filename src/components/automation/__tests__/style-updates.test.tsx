// @vitest-environment jsdom
// Automation — canvas rerender regression (React style warnings).
// The editor is mounted in a real DOM and pushed through the updates that
// change style shapes (selection, outcome mode, system ports). React must never
// warn about shorthand/longhand conflicts ("border" vs "borderStyle" class).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Editor } from "../workflow-editor";
import { defaultGuards } from "../graph";
import { makeNode } from "../catalog";
import type { WfEdge, Workflow, WorkflowGraph } from "../types";

function testWorkflow(): Workflow {
  const trigger = makeNode("trigger_lead_created", 0, 0, "Lead created");
  const sms = makeNode("channel_sms", 0, 0, "Confirmation SMS");
  sms.config = { ...sms.config, template: "Hi {{lead.first_name}}." };
  const edges: WfEdge[] = [{ id: "e1", from: trigger.key, port: "start", to: sms.key, kind: "primary", polarity: "neutral" }];
  const graph: WorkflowGraph = {
    schemaVersion: 2,
    nodes: [trigger, sms],
    edges,
    guards: defaultGuards(),
    viewport: { x: 0, y: 0, zoom: 1 },
  };
  return {
    id: "wf_style_test",
    pipelineId: "p_style",
    name: "Style test",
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
}

describe("canvas rerenders (no style shorthand/longhand warnings)", () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;
  let errors: string[] = [];
  let spy: ReturnType<typeof vi.spyOn> | null = null;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    errors = [];
    spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
    });
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (root) act(() => root?.unmount());
    root = null;
    container?.remove();
    spy?.mockRestore();
  });

  it("mounts and rerenders through selection, mode and port toggles cleanly", () => {
    const wf = testWorkflow();
    root = createRoot(container!);
    act(() => {
      root?.render(<Editor wf={wf} onBack={() => {}} />);
    });

    // plain rerender with a changed prop
    act(() => {
      root?.render(<Editor wf={{ ...wf, name: "Renamed" }} onBack={() => {}} />);
    });

    // select a node — its card border width changes 1 → 2 on rerender
    const card = container!.querySelector("[data-wf-node]") as HTMLElement;
    act(() => {
      card.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    // expand detailed outcomes — the branch pill set changes
    const expand = container!.querySelector('[id^="wf-expand-"]') as HTMLElement | null;
    if (expand) {
      act(() => {
        expand.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
    }

    // toggle system ports — the branch pill set changes again
    const sys = container!.querySelector("#wf-toggle-system-ports") as HTMLElement | null;
    if (sys) {
      act(() => {
        sys.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
    }

    // open a "+" quick-add (adds the menu layer) and close it
    const plus = container!.querySelector("[data-wf-plus]") as HTMLElement | null;
    if (plus) {
      act(() => {
        plus.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
      });
    }

    const styleWarnings = errors.filter((e) => e.includes("style property"));
    expect(styleWarnings, `React style warnings:\n${styleWarnings.join("\n")}`).toEqual([]);
  });
});
