// @vitest-environment jsdom
// Pipelines > Publish in a browser-like page: the dialog that publishes a pipeline, and the public sign-up page a visitor fills in. fetch is a stand-in.
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PublicPipelineForm } from "../public-form";
import { PublishDialog } from "../publish-dialog";
import type { PipelineForm } from "@/lib/pipeline-forms/shared";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const calls: { url: string; method: string; body: Record<string, unknown> }[] = [];
let saved: PipelineForm | null = null;

const settle = async (ms = 60) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const mount = async (el: React.ReactElement) => { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); await act(async () => { root!.render(el); }); await settle(); };
const button = (name: string | RegExp) => [...document.body.querySelectorAll("button")].find((b) => (typeof name === "string" ? b.textContent === name : name.test(b.textContent ?? ""))) as HTMLButtonElement;
const click = async (el: Element | undefined | null) => { if (!el) throw new Error("not found"); await act(async () => { (el as HTMLElement).click(); }); await settle(); };
const typeInto = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
};

vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const method = (init?.method ?? "GET").toUpperCase();
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
  calls.push({ url, method, body });
  const ok = (o: object) => new Response(JSON.stringify({ ok: true, ...o }));
  if (url.startsWith("/api/crm/forms/")) {
    if (method === "PUT") {
      const f = body.fields as PipelineForm["fields"];
      saved = { pipelineId: "pl_1", pipelineName: "Sales", slug: String(body.slug), title: String(body.title), intro: String(body.intro), buttonLabel: String(body.buttonLabel), successMessage: String(body.successMessage), fields: f, consentText: String(body.consentText), published: body.published !== false, publishedAt: 1, submissions: 3, updatedAt: 1 };
      return ok({ form: saved });
    }
    if (method === "DELETE") { saved = null; return ok({}); }
    return ok({ form: saved, suggestedSlug: "sales" });
  }
  if (url.startsWith("/api/pf/")) {
    if (!String(body.name ?? "").trim()) return new Response(JSON.stringify({ ok: false, error: "Please enter your name." }), { status: 400 });
    return ok({ message: "Thanks, see you soon!" });
  }
  return new Response("{}", { status: 404 });
});

afterEach(async () => { await act(async () => root?.unmount()); host?.remove(); root = null; host = null; calls.length = 0; saved = null; });

describe("the Publish dialog", () => {
  it("suggests an address, publishes, shows the live link, then unpublishes and deletes", async () => {
    await mount(<PublishDialog pipelineId="pl_1" pipelineName="Sales" firstStage="New" onClose={() => undefined} />);
    expect((document.getElementById("pf-slug") as HTMLInputElement).value).toBe("sales");
    expect(document.body.textContent).toContain("first stage");
    await typeInto(document.getElementById("pf-title") as HTMLInputElement, "Talk to us");
    await click(button("Publish"));
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.body).toMatchObject({ title: "Talk to us", slug: "sales", published: true, fields: { email: "required", phone: "optional", message: "off" } });
    expect(document.body.textContent).toContain("Live");
    expect((document.querySelector('input[aria-label="Page link"]') as HTMLInputElement).value).toMatch(/\/join\/sales$/);
    expect(document.body.textContent).toContain("3 leads so far");
    await click(button("Unpublish"));
    expect(calls.filter((c) => c.method === "PUT").at(-1)!.body.published).toBe(false);
    expect(document.body.textContent).toContain("Offline");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await click(button("Delete page"));
    expect(calls.some((c) => c.method === "DELETE")).toBe(true);
    expect(document.querySelector('[data-testid="publish-status"]')).toBeNull();
  });
});

describe("the public sign-up page", () => {
  const form = { slug: "sales", title: "Talk to us", intro: "Leave your details.", buttonLabel: "Send", successMessage: "Thanks!", fields: { email: "required", phone: "off", message: "optional" }, consentText: "I agree to be contacted." } as const;

  it("asks only for what the page is set up to ask, sends the answers and shows the thank-you message", async () => {
    await mount(<PublicPipelineForm form={form} />);
    expect(document.getElementById("pf-email")).not.toBeNull();
    expect(document.getElementById("pf-phone")).toBeNull();
    expect(document.getElementById("pf-msg")).not.toBeNull();
    expect(button("Send").disabled).toBe(true); // no name yet
    await typeInto(document.getElementById("pf-name") as HTMLInputElement, "Asha");
    await typeInto(document.getElementById("pf-email") as HTMLInputElement, "asha@example.com");
    await click(document.querySelector('input[type="checkbox"]'));
    await click(button("Send"));
    const sent = calls.find((c) => c.url === "/api/pf/sales/submit")!;
    expect(sent.body).toMatchObject({ name: "Asha", email: "asha@example.com", consent: true, website: "" });
    expect(document.body.textContent).toContain("Thanks, see you soon!");
    expect(document.querySelector("form")).toBeNull();
  });
});
