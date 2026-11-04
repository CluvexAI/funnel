// @vitest-environment jsdom
// Instant Ad Builder — campaign launch in 3 steps: Select Niche (type of
// business — dropdown), Create Offer, Publish. Google-only publish here; the
// Meta parameter set is pinned in publish.test.ts.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { InstantAdBuilderContent } from "../instant-ad-builder";
import {
  connectPlatform,
  disconnectConnection,
  getAdsState,
  removePlatformAccounts,
  resetToSeed,
} from "../store";
import type { PlanSeed } from "../niches";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Root[] = [];

function mount(node: ReactNode): HTMLElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  mounted.push(root);
  return container;
}

function setInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function stripMeta() {
  for (const c of getAdsState().connections.filter((c) => c.platform === "meta")) disconnectConnection(c.id);
  removePlatformAccounts("meta");
}

function connectGoogle() {
  connectPlatform({
    platform: "google",
    authType: "user_oauth",
    readOnly: false,
    displayName: "flakstalk@gmail.com",
    selected: [{ externalId: "1234567890", name: "flakstalk@gmail.com", currency: "INR" }],
  });
}

let fetchCalls: { url: string; body: Record<string, unknown> }[] = [];
function stubFetch() {
  fetchCalls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
      const u = String(url);
      const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
      fetchCalls.push({ url: u, body });
      return new Response(JSON.stringify({ ok: true, created: { warnings: [] } }), { status: 200 });
    }),
  );
}

beforeEach(() => {
  resetToSeed();
  stubFetch();
});
afterEach(() => {
  vi.unstubAllGlobals();
  while (mounted.length) {
    const root = mounted.pop();
    act(() => root?.unmount());
  }
  document.body.innerHTML = "";
});

const content = (onEditInWizard: (seed: PlanSeed | null) => void = () => {}) =>
  mount(<InstantAdBuilderContent onEditInWizard={onEditInWizard} />);

function pickNiche(c: HTMLElement, label: string) {
  const select = c.querySelector<HTMLSelectElement>("#ads-instant-niche-select")!;
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set;
    setter?.call(select, label);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

const next = (c: HTMLElement) => act(() => c.querySelector<HTMLButtonElement>("#ads-instant-next")!.click());
const back = (c: HTMLElement) => act(() => c.querySelector<HTMLButtonElement>("#ads-instant-back")!.click());

describe("Instant Ad Builder — 3 clicks: Select Niche, Create Offer, Publish", () => {
  it("step 1 is a type-of-business dropdown grouped by category", () => {
    const c = content();
    expect(c.textContent).toContain("Instant Ad Builder");
    expect(c.textContent).toContain("Create a great ad campaign in minutes!");
    const select = c.querySelector<HTMLSelectElement>("#ads-instant-niche-select")!;
    expect(select).toBeTruthy();
    expect(select.querySelectorAll("optgroup").length).toBeGreaterThanOrEqual(6);
    expect([...select.options].some((o) => o.value === "Tanning")).toBe(true);
    expect(c.querySelector<HTMLButtonElement>("#ads-instant-next")!.disabled).toBe(true);
    pickNiche(c, "Tanning");
    expect(c.querySelector<HTMLButtonElement>("#ads-instant-next")!.disabled).toBe(false);
  });

  it("step 2 is Create Offer — AI-drafted per niche and editable", () => {
    const c = content();
    pickNiche(c, "Tanning");
    next(c);
    expect(c.textContent).toContain("Create Offer");
    const title = c.querySelector<HTMLInputElement>("#ads-offer-title")!;
    expect(title.value).toContain("Tanning"); // AI agent's offer
    setInput(title, "Half Price This Week");
    next(c);
    expect(c.textContent).toContain("Publish Your Ad");
    expect(c.textContent).toContain("Half Price This Week"); // the edit carried through
  });

  it("step 3 Publish launches Google with Google parameters and reports the result", async () => {
    stripMeta();
    connectGoogle();
    const c = content();
    pickNiche(c, "Tanning");
    next(c);
    next(c);
    expect(c.textContent).toContain("Publish to");
    expect(c.textContent).toContain("flakstalk@gmail.com");
    await act(async () => {
      c.querySelector<HTMLButtonElement>("#ads-instant-publish")!.click();
    });
    const launch = fetchCalls.find((f) => f.url.includes("/api/google/launch"));
    expect(launch).toBeTruthy();
    expect(launch!.body.customerId).toBe("1234567890");
    expect(launch!.body.launchMode).toBe("paused"); // safe by default
    expect(Array.isArray(launch!.body.keywords)).toBe(true);
    expect(launch!.body).not.toHaveProperty("primaryText"); // no Meta parameters
    expect(c.querySelector("#ads-instant-results")!.textContent).toContain("Google Ads");
    expect(c.querySelector("#ads-instant-results")!.textContent).toContain("✓");
  });

  it("publishes only to the chosen accounts — one by default, not all at once", async () => {
    stripMeta();
    connectPlatform({
      platform: "google",
      authType: "user_oauth",
      readOnly: false,
      displayName: "flakstalk@gmail.com",
      selected: [
        { externalId: "1234567890", name: "flakstalk@gmail.com", currency: "INR" },
        { externalId: "0987654321", name: "flakstalk@gmail.com", currency: "INR" },
      ],
    });
    const c = content();
    pickNiche(c, "Tanning");
    next(c);
    next(c);

    const boxes = [...c.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    expect(boxes).toHaveLength(2);
    expect(boxes[0].checked).toBe(true); // default target: one account only
    expect(boxes[1].checked).toBe(false);
    await act(async () => {
      c.querySelector<HTMLButtonElement>("#ads-instant-publish")!.click();
    });
    const launches = fetchCalls.filter((f) => f.url.includes("/api/google/launch"));
    expect(launches).toHaveLength(1);
    expect(launches[0].body.customerId).toBe("1234567890");
  });

  it("publishes to every account when more are selected", async () => {
    stripMeta();
    connectPlatform({
      platform: "google",
      authType: "user_oauth",
      readOnly: false,
      displayName: "flakstalk@gmail.com",
      selected: [
        { externalId: "1234567890", name: "flakstalk@gmail.com", currency: "INR" },
        { externalId: "0987654321", name: "flakstalk@gmail.com", currency: "INR" },
      ],
    });
    const c = content();
    pickNiche(c, "Tanning");
    next(c);
    next(c);

    act(() => c.querySelector<HTMLButtonElement>("#ads-instant-targets-all")!.click());
    await act(async () => {
      c.querySelector<HTMLButtonElement>("#ads-instant-publish")!.click();
    });
    const launches = fetchCalls.filter((f) => f.url.includes("/api/google/launch"));
    expect(launches).toHaveLength(2);
    expect(launches.map((l) => l.body.customerId).sort()).toEqual(["0987654321", "1234567890"]);
  });

  it("None deselects everything and disables Publish", () => {
    stripMeta();
    connectGoogle();
    const c = content();
    pickNiche(c, "Tanning");
    next(c);
    next(c);
    act(() => c.querySelector<HTMLButtonElement>("#ads-instant-targets-none")!.click());
    expect(c.querySelector<HTMLButtonElement>("#ads-instant-publish")!.disabled).toBe(true);
    expect(c.textContent).toContain("Select at least one ad account");
    act(() => c.querySelector<HTMLButtonElement>("#ads-instant-targets-all")!.click());
    expect(c.querySelector<HTMLButtonElement>("#ads-instant-publish")!.disabled).toBe(false);
  });

  it("Edit in wizard hands the AI draft over as a plan seed (advanced path only)", () => {
    const onEditInWizard = vi.fn();
    const c = content(onEditInWizard);
    pickNiche(c, "Tanning");
    next(c);
    next(c);
    act(() => c.querySelector<HTMLButtonElement>("#ads-instant-wizard")!.click());
    expect(onEditInWizard).toHaveBeenCalledTimes(1);
    const seed = onEditInWizard.mock.calls[0][0] as PlanSeed;
    expect(seed.targeting?.keywords).toHaveLength(3);
    expect(seed.creative?.headlines).toHaveLength(3);
  });

  it("Back walks between all three steps", () => {
    const c = content();
    pickNiche(c, "Tanning");
    next(c);
    expect(c.textContent).toContain("Create Offer");
    next(c);
    expect(c.textContent).toContain("Publish Your Ad");
    back(c);
    expect(c.textContent).toContain("Create Offer");
    back(c);
    expect(c.querySelector("#ads-instant-niche-select")).toBeTruthy();
  });
});
