// @vitest-environment jsdom
// The pipeline board: dragging a lead card from one stage to another (New > Contacted > Qualified > Not Interested) moves it, and a lead that came through a public page lands in the first stage.
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("next/navigation", () => ({ usePathname: () => "/pipeline", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: () => undefined, replace: () => undefined }) }));
vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ok: true, forms: [] }), { status: 200 }));

const store = await import("../store");
const { PipelineBoard } = await import("../board");

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const settle = async (ms = 50) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };

/** A DragEvent as the browser sends it: with a DataTransfer (jsdom has none). */
function fire(el: Element, type: "dragstart" | "dragover" | "drop" | "dragend", clientY = 0) {
  const e = new Event(type, { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown; clientY: number };
  const data: Record<string, string> = {};
  Object.defineProperty(e, "dataTransfer", { value: { effectAllowed: "", dropEffect: "", setData: (k: string, v: string) => { data[k] = v; }, getData: (k: string) => data[k] ?? "", types: ["text/plain"] } });
  Object.defineProperty(e, "clientY", { value: clientY });
  return act(async () => { el.dispatchEvent(e); });
}

afterEach(async () => { await act(async () => root?.unmount()); host?.remove(); root = null; host = null; });
beforeAll(() => { window.localStorage.clear(); });

describe("the board", () => {
  it("moves a card when it is dragged to another stage, one stage after the other", async () => {
    const p = store.createPipeline("Lead Magnet Leads", "standard");
    store.captureLead({ pipelineId: p.id, name: "Pinki", email: "pinki@example.com", phone: "" });
    const db = store.getCrm();
    const lead = db.leads.find((l) => l.pipelineId === p.id)!;
    const lanes = db.lanes.filter((l) => l.pipelineId === p.id).sort((a, b) => a.sortOrder - b.sortOrder);
    expect(lead.laneId).toBe(lanes[0].id); // a captured lead lands in the first stage

    host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
    await act(async () => { root!.render(<PipelineBoard pipeline={p} />); });
    await settle();

    const laneOf = () => store.getCrm().leads.find((l) => l.id === lead.id)!.laneId;
    for (const target of lanes.slice(1, 3)) {
      const card = document.getElementById(`lead-card-${lead.id}`)!;
      const column = document.getElementById(`lane-${target.id}`)!;
      expect(card.getAttribute("draggable")).toBe("true");
      await fire(card, "dragstart");
      await fire(column, "dragover");
      await fire(column, "drop");
      await fire(card, "dragend");
      await settle();
      expect(laneOf(), `after dragging to ${target.name}`).toBe(target.id);
    }
  });

  it("files a Lead Magnet submission from the server inbox in the first stage, once, and not a second time when it is delivered again", () => {
    const p = store.createPipeline("From Lead Magnet", "standard");
    const first = store.getCrm().lanes.filter((l) => l.pipelineId === p.id).sort((a, b) => a.sortOrder - b.sortOrder)[0];
    const item = { id: "cap_lm_1", input: { pipelineId: p.id, name: "Pinki", email: "flakstalk@gmail.com", phone: "", formSnapshot: [], sourcePageId: "my-lead-magnet", sourceMeta: { pageTitle: "Free guide", url: "https://example.com/f/my-lead-magnet" } } };
    store.drainInbox([item]);
    store.drainInbox([item]); // the same inbox item is delivered again by the next pull
    const leads = store.getCrm().leads.filter((l) => l.pipelineId === p.id);
    expect(leads).toHaveLength(1);
    expect(leads[0]).toMatchObject({ name: "Pinki", laneId: first.id, sourcePageId: "my-lead-magnet" });
  });
});
