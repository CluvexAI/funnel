// @vitest-environment jsdom
// The Funnel & Website CRM board: watching moves cards forward, the header counts them, and a card shows the lead's details. fetch is a stand-in.
import { createRoot } from "react-dom/client";
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { countsOf, sourceOf, whatsAppLink } from "../funnel-crm";
import { FunnelBoard } from "../funnel-board";
import { applyFunnelWatching, drainInbox, getCrm, moveLead } from "../store";
import { FUNNEL_PIPELINE_ID, type CrmLead } from "../types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

const signUp = (id: string, name: string) => drainInbox([{ id, input: { pipelineId: FUNNEL_PIPELINE_ID, name, phone: "9000000000", email: "", sourceMeta: { eventId: id } } }]);
const leadNamed = (name: string) => getCrm().leads.find((l) => l.name === name)!;
const stageOf = (name: string) => getCrm().lanes.find((l) => l.id === leadNamed(name).laneId)!.name;
const laneId = (name: string) => getCrm().lanes.find((l) => l.pipelineId === FUNNEL_PIPELINE_ID && l.name === name)!.id;

beforeEach(() => window.localStorage.clear());

describe("stages that follow watching", () => {
  it("moves forward at 50% and 90%, and never pulls a card back", () => {
    signUp("evt-a", "Asha");
    expect(applyFunnelWatching({ "evt-a": 40 })).toBe(0);
    applyFunnelWatching({ "evt-a": 60 });
    expect(stageOf("Asha")).toBe("Watched 50%");
    moveLead({ leadId: leadNamed("Asha").id, toLaneId: laneId("Joined demo") });
    applyFunnelWatching({ "evt-a": 70 });
    expect(stageOf("Asha")).toBe("Joined demo"); // moved back by hand: stays
    applyFunnelWatching({ "evt-a": 95 });
    expect(stageOf("Asha")).toBe("Watched full demo");
  });

  it("leaves a card that is already further along", () => {
    signUp("evt-b", "Bala");
    moveLead({ leadId: leadNamed("Bala").id, toLaneId: laneId("Trial requested") });
    expect(applyFunnelWatching({ "evt-b": 100 })).toBe(0);
    expect(stageOf("Bala")).toBe("Trial requested");
  });
});

describe("board rules", () => {
  const from = (touch: Record<string, string>) => sourceOf({ sourceMeta: { attribution: { lastTouch: touch } } } as unknown as CrmLead);

  it("calls a visit an ad only when the link says it was paid", () => {
    expect(from({ fbclid: "x", utm_medium: "paid" })).toBe("Facebook Ads");
    expect(from({ fbclid: "x" })).toBe("Facebook");
    expect(from({ gclid: "x" })).toBe("Google Ads");
    expect(from({})).toBe("Direct");
  });

  it("adds India's code to a local number and refuses a short one", () => {
    expect(whatsAppLink("90000 00000", "hi")).toBe("https://wa.me/919000000000?text=hi");
    expect(whatsAppLink("+1 415 555 0100", "hi")).toContain("wa.me/14155550100");
    expect(whatsAppLink("12345", "hi")).toBe("");
  });

  it("counts joined, half and full", () => {
    const percents = [0, 10, 50, 90];
    expect(countsOf(percents.map((p) => ({ id: String(p) }) as CrmLead), (l) => Number(l.id))).toEqual({ signups: 4, joined: 3, half: 2, full: 1, clicks: 0 });
  });
});

describe("the board", () => {
  it("shows what each lead watched and opens their details", async () => {
    signUp("evt-c", "Chitra");
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ok: true, funnels: [{ id: "f", name: "Launch", tracking: true }], watchError: "", leads: { "evt-c": { percent: 69, videos: [{ label: "Launch: Demo", percent: 69, parts: "1".repeat(69) + "0".repeat(31) }] } } })));
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    await act(async () => { root.render(<FunnelBoard pipeline={getCrm().pipelines.find((p) => p.id === FUNNEL_PIPELINE_ID)!} />); await new Promise((r) => setTimeout(r, 50)); });

    expect(host.querySelector('[aria-label="Watched 50% stage"]')!.textContent).toContain("Chitra");
    expect(host.textContent).toContain("Left the demo69%");
    expect(host.querySelector('a[href^="https://wa.me/919000000000"]')).not.toBeNull();

    await act(async () => { [...host.querySelectorAll("button")].find((b) => b.textContent === "Chitra")!.click(); });
    expect(document.body.textContent).toContain("Launch: Demo: 69% watched");
    act(() => root.unmount());
  });
});
