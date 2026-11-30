// @vitest-environment jsdom
// The offer editor, driven like a person: edit a line, see "Draft saved", press Update live, see the result; the page link can be copied and edited.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
// The live preview is the offer page itself (tested in components/offers); here it is a stand-in.
vi.mock("../preview", () => ({ OfferPreview: () => <div>preview</div> }));

import { OfferEditor } from "../editor";
import { defaultContent } from "@/lib/offers/content";
import { defaultDesign } from "@/lib/offers/design";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.now();
type Offer = Record<string, unknown> & { version: number; slug: string; content: ReturnType<typeof defaultContent>; draft?: { content: ReturnType<typeof defaultContent>; design: unknown } };

let live: Offer;
let calls: { url: string; method: string; body?: Record<string, unknown> }[];
let root: Root, host: HTMLElement;

const fresh = (): Offer => ({
  id: "offer_1", slug: "batch-nov", name: "Batch offer", version: 1, enabled: true, manuallyPaused: false, startsAt: NOW - 3_600_000, endsAt: NOW + 86_400_000,
  pricing: { basePriceInr: 59000, gstPercent: 18, creditsGrant: 75000, accessDays: 365 }, audience: { type: "all-expired", tags: [], accountIds: [] }, limits: { perAccountLimit: 1 },
  content: defaultContent(), design: defaultDesign(), createdAt: NOW, updatedAt: NOW, computedStatus: "live", seatsTaken: 0, claimCount: 0,
});

beforeEach(() => {
  live = fresh(); calls = [];
  vi.stubGlobal("confirm", () => true);
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    calls.push({ url, method, body });
    const ok = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
    if (url.endsWith("/action") && body?.action === "publish-draft") {
      if (!live.draft) return new Response(JSON.stringify({ ok: false, error: "There are no draft changes to publish." }), { status: 409 });
      live = { ...live, content: live.draft.content, design: live.draft.design as never, draft: undefined, version: live.version + 1 };
      return ok({ ok: true, offer: live });
    }
    if (method === "PATCH" && body?.draft) { live = { ...live, draft: body.draft as Offer["draft"] }; return ok({ ok: true, offer: live }); }
    if (method === "PATCH" && body?.audience) { live = { ...live, audience: { ...(live.audience as object), ...(body.audience as object) } as never }; return ok({ ok: true, offer: live }); }
    if (method === "PATCH" && typeof body?.slug === "string") {
      if (body.slug === "taken") return new Response(JSON.stringify({ ok: false, error: "The address /offer/taken is already used by \"Other\"." }), { status: 409 });
      live = { ...live, slug: body.slug }; return ok({ ok: true, offer: live });
    }
    return ok({ ok: true, offer: live });
  }));
  vi.useFakeTimers();
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}
async function open() {
  await act(async () => { root.render(<OfferEditor id="offer_1" />); });
  await flush(10);
}
async function editFooter(text: string) {
  const acc = [...host.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Footer")) as HTMLButtonElement;
  await act(async () => { acc.click(); });
  const input = [...host.querySelectorAll("input")].find((i) => i.value.startsWith("©")) as HTMLInputElement;
  expect(input).toBeTruthy();
  await act(async () => { type(input, text); });
}

describe("Update live", () => {
  it("saves the edit as a draft after a moment, then copies it to the live page and says so", async () => {
    await open();
    await editFooter("© Our own footer");
    expect(host.textContent).toContain("Unsaved changes");
    await flush(1000); // the autosave
    expect(calls.some((c) => c.method === "PATCH" && c.body?.draft)).toBe(true);
    expect(host.textContent).toContain("Draft saved, not live yet");
    expect(live.content.footer.text).not.toBe("© Our own footer"); // the live page has not changed yet

    await act(async () => { button("Update live")!.click(); });
    await flush(50);
    expect(calls.some((c) => c.url.endsWith("/action") && c.body?.action === "publish-draft")).toBe(true);
    expect(live.content.footer.text).toBe("© Our own footer");
    expect(live.version).toBe(2);
    expect(host.textContent).toContain("The live page is updated (version 2)");
    expect(host.textContent).toContain("View the live page");
    expect(host.textContent).toContain("Live and draft are the same");
  });

  it("pressing it right after typing (before the autosave) still publishes the edit", async () => {
    await open();
    await editFooter("© Quick edit");
    await act(async () => { button("Update live")!.click(); });
    await flush(50);
    expect(live.content.footer.text).toBe("© Quick edit");
    expect(host.textContent).toContain("The live page is updated");
  });

  it("is never silent: with nothing changed it says there is nothing to update", async () => {
    await open();
    await act(async () => { button("Update live")!.click(); });
    await flush(10);
    expect(host.textContent).toContain("Nothing to update");
    expect(calls.some((c) => c.body?.action === "publish-draft")).toBe(false);
  });

  it("shows the server's reason when the update is refused", async () => {
    await open();
    await editFooter("© Refused");
    await flush(1000);
    live = { ...live, draft: undefined }; // the server lost the draft
    await act(async () => { button("Update live")!.click(); });
    await flush(50);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("no draft changes");
  });
});

describe("the page link", () => {
  it("is shown with Copy, Open page and Edit link, and the address can be changed", async () => {
    await open();
    expect(host.textContent).toContain("/offer/batch-nov");
    expect(button("Copy")).toBeTruthy();
    expect([...host.querySelectorAll("a")].some((a) => a.textContent?.includes("Open page") && a.getAttribute("href") === "/offer/batch-nov")).toBe(true);
    await act(async () => { button("Edit link")!.click(); });
    const input = host.querySelector('input[aria-label="Page address"]') as HTMLInputElement;
    await act(async () => { type(input, "New Name!"); });
    await act(async () => { button("Save link")!.click(); });
    await flush(10);
    expect(calls.some((c) => c.method === "PATCH" && c.body?.slug === "new-name")).toBe(true);
    expect(host.textContent).toContain("/offer/new-name");
    expect(host.textContent).toContain("The page address is now /offer/new-name");
  });

  it("shows why when the address is already used", async () => {
    await open();
    await act(async () => { button("Edit link")!.click(); });
    await act(async () => { type(host.querySelector('input[aria-label="Page address"]') as HTMLInputElement, "taken"); });
    await act(async () => { button("Save link")!.click(); });
    await flush(10);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("already used");
    expect(live.slug).toBe("batch-nov"); // unchanged
  });
});

describe("the offer dates", () => {
  const settingsTab = async () => { await act(async () => { ([...host.querySelectorAll('[role="tab"]')].find((t) => t.textContent === "settings") as HTMLElement).click(); }); };

  it("generates the valid-from and end dates from a number of days, shows what the page will say, and saves them", async () => {
    await open();
    await settingsTab();
    expect(host.textContent).toContain("OFFER VALID FROM");
    expect(host.textContent).toContain("END DATE");
    expect(host.textContent).toContain("The page will say:");
    await act(async () => { button("4 days")!.click(); });
    expect(host.textContent).toMatch(/Valid .* \(4 days,/);
    expect(host.textContent).toContain("Offer closes");
    await act(async () => { button("Save settings")!.click(); });
    await flush(10);
    const save = calls.filter((c) => c.method === "PATCH" && c.body && "startsAt" in c.body).at(-1)!;
    const IST = 5.5 * 3_600_000, DAY = 86_400_000;
    const start = save.body!.startsAt as number, end = save.body!.endsAt as number;
    expect(end - start).toBe(4 * DAY);
    expect((start + IST) % DAY).toBe(0); // from 00:00 Indian time
  });

  const cell = (iso: string) => host.querySelector(`[data-day="${iso}"]`) as HTMLButtonElement;
  const monthOf = () => host.querySelector('[role="grid"]')!.getAttribute("aria-label")!;

  it("is a calendar: click the valid-from day, then the end day; the days between are shown and the labels follow", async () => {
    await open();
    await settingsTab();
    expect(host.querySelector('input[type="datetime-local"]')).toBeNull();
    const startIso = (host.querySelector('[data-testid="start-label"]') as HTMLElement).textContent!;
    expect(startIso).toMatch(/\d{4}/);
    // pick two days of the month on show: the 10th and the 14th
    const label = monthOf();
    const [monthName, year] = label.split(" ");
    const mm = String(["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].indexOf(monthName) + 1).padStart(2, "0");
    await act(async () => { cell(`${year}-${mm}-10`).click(); });
    expect((host.querySelector('[data-testid="start-label"]') as HTMLElement).textContent).toContain(`10 ${monthName.slice(0, 3)} ${year}`);
    expect(host.textContent).toContain("Now click the end date.");
    await act(async () => { cell(`${year}-${mm}-14`).click(); });
    expect((host.querySelector('[data-testid="end-label"]') as HTMLElement).textContent).toContain(`14 ${monthName.slice(0, 3)} ${year}`);
    expect(host.textContent).toContain("5 days selected.");
    expect(host.textContent).toMatch(/\(5 days,/); // what the page will say follows
    expect(cell(`${year}-${mm}-12`).getAttribute("aria-pressed")).toBe("false"); // inside the range, not an end
    // an end day before the start starts a new range from that day
    await act(async () => { cell(`${year}-${mm}-20`).click(); });
    await act(async () => { cell(`${year}-${mm}-18`).click(); });
    expect((host.querySelector('[data-testid="start-label"]') as HTMLElement).textContent).toContain(`18 ${monthName.slice(0, 3)}`);
    // the opening time can be changed
    const time = host.querySelector('input[aria-label="Start time"]') as HTMLInputElement;
    await act(async () => { type(time, "09:30"); });
    await act(async () => { button("Save settings")!.click(); });
    await flush(10);
    const save = calls.filter((c) => c.method === "PATCH" && c.body && "startsAt" in c.body).at(-1)!;
    const IST = 5.5 * 3_600_000, DAY = 86_400_000;
    expect(((save.body!.startsAt as number) + IST) % DAY).toBe(9.5 * 3_600_000); // 09:30 Indian time
    expect(((save.body!.endsAt as number) + IST) % DAY).toBe(0); // midnight at the end of the end day
  });

  it("moves between months", async () => {
    await open();
    await settingsTab();
    const before = monthOf();
    await act(async () => { (host.querySelector('[aria-label="Next month"]') as HTMLButtonElement).click(); });
    expect(monthOf()).not.toBe(before);
    await act(async () => { (host.querySelector('[aria-label="Previous month"]') as HTMLButtonElement).click(); });
    expect(monthOf()).toBe(before);
  });
});

describe("who can pay", () => {
  it("says who can pay and what others see, with a one-click way to open the offer to all resellers", async () => {
    await open();
    expect(host.textContent).toContain("Who can pay:");
    expect(host.textContent).toContain("only resellers whose access has ended");
    expect(host.textContent).toContain("This offer is for accounts whose access has ended.");
    await act(async () => { button("Open to all resellers")!.click(); });
    await flush(10);
    const sent = calls.filter((c) => c.method === "PATCH" && c.body && "audience" in c.body).at(-1);
    expect(sent?.body).toEqual({ audience: { type: "all" } });
    expect(host.textContent).toContain("Every reseller can now pay for this offer.");
    expect(host.textContent).not.toContain("Who can pay:"); // the warning is gone
    expect(button("Open to all resellers")).toBeUndefined();
  });
});

describe("the funnel pages", () => {
  it("shows the three pages of the funnel with their addresses, each with Edit and Open", async () => {
    await open();
    const bar = host.querySelector('[aria-label="Funnel pages"]')!;
    for (const t of ["Landing page", "Screenshot page", "Thank-you page", "/offer/batch-nov", "/offer/batch-nov/pay", "/offer/batch-nov/thank-you"]) expect(bar.textContent).toContain(t);
    expect([...bar.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/offer/batch-nov", "/offer/batch-nov/pay", "/offer/batch-nov/thank-you"]);
    expect(bar.querySelectorAll("button")).toHaveLength(3);
  });

  const cards = () => [...host.querySelectorAll('[aria-label="Funnel pages"] > div')] as HTMLElement[];
  const panelTitles = () => [...host.querySelectorAll("section > button")].map((b) => (b.textContent ?? "").replace(/[⌃⌄].*$/, "").trim());
  const editing = () => (host.querySelector('[data-testid="editing-page"]') as HTMLElement | null)?.textContent;

  it("choosing a page opens THAT page's edit panels on the left, and only those", async () => {
    await open();
    expect(editing()).toBe("Landing page");
    expect(panelTitles()).toContain("Footer");
    expect(panelTitles()).not.toContain("Thank-you page (page 3)");

    await act(async () => { cards()[2].click(); }); // the thank-you page
    expect(editing()).toBe("Thank-you page");
    expect(panelTitles()).toEqual(["Thank-you page (page 3)"]);
    expect([...host.querySelectorAll("input")].some((i) => i.value.startsWith("You are in"))).toBe(true); // its first panel is open

    await act(async () => { cards()[1].click(); }); // the screenshot page
    expect(editing()).toBe("Screenshot page");
    expect(panelTitles()).toEqual(["Screenshot page (page 2)"]);
    expect([...host.querySelectorAll("input")].some((i) => i.value === "Upload your payment screenshot")).toBe(true);

    await act(async () => { cards()[0].click(); }); // back to the landing page
    expect(editing()).toBe("Landing page");
    expect(panelTitles()).toContain("Price card");
    expect(panelTitles()).not.toContain("Screenshot page (page 2)");
  });

  it("choosing a page from any tab (Settings or Design) goes to its Content panels", async () => {
    await open();
    await act(async () => { ([...host.querySelectorAll('[role="tab"]')].find((t) => t.textContent === "settings") as HTMLElement).click(); });
    expect(editing()).toBeUndefined(); // Settings has no page
    await act(async () => { (cards()[2].querySelector("button") as HTMLButtonElement).click(); }); // its Edit button
    expect([...host.querySelectorAll('[role="tab"]')].find((t) => t.textContent === "content")?.getAttribute("aria-selected")).toBe("true");
    expect(editing()).toBe("Thank-you page");
    expect(cards()[2].getAttribute("aria-current")).toBe("page");
    expect(cards()[2].querySelector("button")?.textContent).toBe("Editing");
  });

  it("editing the thank-you page's heading is saved as part of the draft", async () => {
    await open();
    await act(async () => { ([...host.querySelectorAll('[aria-label="Funnel pages"] > div')][2] as HTMLElement).click(); }); // choose the thank-you page
    const input = [...host.querySelectorAll("input")].find((i) => i.value.startsWith("You are in")) as HTMLInputElement;
    expect(input).toBeTruthy();
    await act(async () => { type(input, "Welcome aboard, {buyerName}"); });
    await flush(1000);
    const draft = calls.filter((c) => c.method === "PATCH" && c.body?.draft).at(-1)!.body!.draft as { content: { thanks: { heading: string } } };
    expect(draft.content.thanks.heading).toBe("Welcome aboard, {buyerName}");
  });
});
