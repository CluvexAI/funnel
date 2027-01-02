// @vitest-environment jsdom
// Reactivation screens: from the empty list into the editor, change the goal, save a draft, and see it listed. fetch is a stand-in.
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let items: Record<string, unknown>[] = [];
const sent: { url: string; method: string; body: Record<string, unknown> }[] = [];
const options = { pipelines: [], stages: [], tags: [], calendars: [{ id: "cal1", name: "Demo call" }], smsNumbers: [], emailSenders: [{ id: "m1", name: "hello@example.com" }] };
vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const method = init?.method ?? "GET";
  if (method === "GET") return new Response(JSON.stringify({ ok: true, items, options }));
  const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
  if (url === "/api/reactivation/preview") return new Response(JSON.stringify({ ok: true, preview: { total: 7, sms: 7, email: 4, skipped: { do_not_contact: 2, opted_out: 0, no_address: 0, recently_contacted: 0 }, sample: [{ name: "Asha", channels: ["sms"] }], assumedBoth: false } }));
  sent.push({ url, method, body });
  const item = { ...body, id: "re_1", status: "draft", createdAt: 1, updatedAt: 1 };
  items = [item];
  return new Response(JSON.stringify({ ok: true, item }));
});

const { ReactivationApp } = await import("../reactivation-app");

let root: Root | null = null;
let host: HTMLDivElement;
const settle = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 30)); }); };
const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === name)!;
const click = async (name: string) => { await act(async () => { button(name).click(); }); await settle(); };

afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ""; });

describe("reactivation screens", () => {
  it("creates a draft from the empty list and lists it", async () => {
    host = document.body.appendChild(document.createElement("div"));
    await act(async () => { root = createRoot(host); root.render(<ReactivationApp />); });
    await settle();
    expect(host.textContent).toContain("Bring quiet leads back");

    await click("New reactivation");
    expect(host.textContent).toContain("Who to contact");
    expect(host.querySelectorAll("textarea[aria-label^='Message']")).toHaveLength(3);
    expect(host.textContent).toContain("Demo call");

    await click("See who matches");
    expect(host.textContent).toContain("7 people would be contacted");
    expect(host.textContent).toContain("Left out: 2 marked do not contact");
    await click("+ And");
    expect(host.textContent).not.toContain("would be contacted");

    await click("Find out who is interested");
    expect(host.querySelectorAll("input[aria-label='Outcome']")).toHaveLength(3);

    await click("Save");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ url: "/api/reactivation", method: "POST", body: { goal: { kind: "interest" } } });
    expect((sent[0].body.assistant as { instructions: string }).instructions).toContain("whether they are interested");
    expect(button("Save").disabled).toBe(true);

    await click("Close");
    expect(host.textContent).toContain("3 messages");
  });
});
