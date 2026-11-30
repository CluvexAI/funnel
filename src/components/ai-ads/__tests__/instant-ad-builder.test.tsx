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
  act(() => c.querySelector<HTMLButtonElement>("#ads-instant-niche-select")!.click());
  const option = [...document.body.querySelectorAll<HTMLElement>("[role='option']")].find((o) => o.textContent?.trim() === label);
  if (!option) throw new Error(`niche option not found: ${label}`);
  act(() => option.click());
}

const noEmoji = (t: string) => t.replace(/\p{Extended_Pictographic}️?/gu, "").replace(/✎$/, "").trim();
const next = (c: HTMLElement) => act(() => c.querySelector<HTMLButtonElement>("#ads-instant-next")!.click());
/** Tick Facebook and Google on the Platforms step (what a user does before Publish). */
function pickPlatforms(c: HTMLElement, which: Array<"meta" | "google"> = ["meta", "google"]) {
  for (const id of which) act(() => c.querySelector<HTMLInputElement>(`#ads-platform-${id}`)!.click());
}
/** From step 1 (niche picked) to the Publish step. */
async function createAd(c: HTMLElement) {
  // Create Ad asks the Claude AI Employee (falls back to the built-in writer when the request fails) — async.
  await act(async () => { c.querySelector<HTMLButtonElement>("#ads-instant-create")!.click(); });
}
async function toPublish(c: HTMLElement, which: Array<"meta" | "google"> = ["meta", "google"]) {
  next(c);
  next(c);
  pickPlatforms(c, which);
  next(c);
  await createAd(c); // Bring Your Ad to Life → Create Ad (Generate With AI) → the Ad Studio
}

const back = (c: HTMLElement) => act(() => c.querySelector<HTMLButtonElement>("#ads-instant-back")!.click());

describe("Instant Ad Builder — Select Niche, Create Offer, Preview Ad, Publish", () => {
  it("step 1 is Select Your Target Niche — a searchable industry list plus an optional discount", () => {
    const c = content();
    expect(c.textContent).toContain("Instant Ad Builder");
    expect(c.textContent).toContain("Create a great ad campaign in minutes!");
    expect(c.textContent).toContain("Select Your Target Niche");
    expect(c.textContent).toContain("Include a discount offer?");
    expect(c.querySelector<HTMLButtonElement>("#ads-instant-next")!.disabled).toBe(true);
    act(() => c.querySelector<HTMLButtonElement>("#ads-instant-niche-select")!.click());
    expect([...document.body.querySelectorAll("input")].some((i) => i.getAttribute("placeholder") === "Search Categories & Niches")).toBe(true);
    expect(document.body.querySelectorAll("[role='option']").length).toBeGreaterThan(100); // wide range of niches
    act(() => c.querySelector<HTMLButtonElement>("#ads-instant-niche-select")!.click()); // close it again
    pickNiche(c, "Tanning");
    expect(c.querySelector<HTMLButtonElement>("#ads-instant-next")!.disabled).toBe(false);
    act(() => c.querySelector<HTMLButtonElement>("button[aria-label='Clear Select Category Niche']")!.click());
    expect(c.querySelector<HTMLButtonElement>("#ads-instant-next")!.disabled).toBe(true);
  });

  it("the discount dropdown has a No option, and choosing it leaves the offer without a discount", () => {
    const c = content();
    pickNiche(c, "Tanning");
    const select = c.querySelector<HTMLSelectElement>("#ads-instant-discount")!;
    expect([...select.options].map((o) => o.textContent)).toContain("No");
    act(() => {
      Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set?.call(select, "none");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    next(c);
    expect(c.querySelector("#ads-suggestion-0")!.parentElement!.textContent).toContain("20% Off Your First Tanning Visit"); // the plain AI offer, no discount prefix
  });

  it("a discount choice flows into the drafted offer", () => {
    const c = content();
    pickNiche(c, "Tanning");
    const select = c.querySelector<HTMLSelectElement>("#ads-instant-discount")!;
    act(() => {
      Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set?.call(select, "30% off");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    next(c);
    expect(c.querySelector("#ads-suggestion-0")!.parentElement!.textContent).toMatch(/^30% off/);
  });

  it("step 2 is What Will This Ad Promote? — AI Suggestion (5 editable, selectable ideas + prompt + Generate) or Write Your Own", async () => {
    const c = content();
    pickNiche(c, "Tanning");
    next(c);
    expect(c.textContent).toContain("What Will This Ad Promote?");
    expect(c.textContent).toContain("AI Suggestion");
    expect(c.textContent).toContain("Write Your Own");
    expect(c.textContent).toContain("Select from AI suggestions based on top performing ads:");
    const radios = () => [...c.querySelectorAll<HTMLButtonElement>("[id^='ads-suggestion-']")];
    expect(radios()).toHaveLength(5);
    const first = c.querySelector("#ads-suggestion-1")!.parentElement!.textContent;
    act(() => c.querySelector<HTMLButtonElement>("#ads-suggestion-1")!.click());
    expect(c.querySelector("#ads-offer-title")).toBeNull(); // no separate Create Offer form any more: the picked idea is the offer
    expect(c.querySelector("#ads-offer-includes")).toBeNull();
    next(c);
    pickPlatforms(c, ["google"]);
    next(c);
    await createAd(c);
    expect(c.textContent).toContain(noEmoji(first!)); // the pick flows into the ad screen (the image carries the emoji)
    back(c);
    back(c);
    back(c);
    // the prompt box names the chosen niche inside {{ }}
    const prompt = c.querySelector<HTMLTextAreaElement>("#ads-promote-prompt")!;
    expect(prompt.value).toContain("{{Tanning}}");
    // Write Your Own hides the suggestions
    act(() => c.querySelector<HTMLButtonElement>("#ads-promote-mode-own")!.click());
    expect(radios()).toHaveLength(0);
  });

  it("Generate asks the Claude AI Employee and shows its five offers (built-in ideas if it is unavailable)", async () => {
    const c = content();
    pickNiche(c, "Tanning");
    next(c);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, engine: "claude", suggestions: ["One 🚀", "Two 📞", "Three 🎁", "Four ✅", "Five ⏰"] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => { c.querySelector<HTMLButtonElement>("#ads-promote-generate")!.click(); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sent = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as { action: string; niche: string; prompt: string };
    expect(sent).toMatchObject({ action: "suggest", niche: "Tanning" });
    expect(sent.prompt).toContain("Tanning"); // the {{ }} topic is filled in
    expect(c.querySelector<HTMLTextAreaElement>("#ads-promote-prompt")!.value).toContain("{{Tanning}}");
    expect(c.querySelector("#ads-suggestion-0")!.parentElement!.textContent).toContain("One 🚀");
    expect(c.textContent).toContain("Written by your Claude AI Employee");
    // unavailable → built-in ideas, with a note
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    await act(async () => { c.querySelector<HTMLButtonElement>("#ads-promote-generate")!.click(); });
    expect(c.querySelector("#ads-suggestion-0")!.parentElement!.textContent).toContain("Tanning");
    expect(c.textContent).toContain("showing built-in ideas");
    vi.unstubAllGlobals();
  });

  it("Generate writes ideas for the topic typed inside {{ }} (e.g. Car Wash) and the box keeps showing it", async () => {
    const c = content();
    pickNiche(c, "Tanning");
    next(c);
    const box = c.querySelector<HTMLTextAreaElement>("#ads-promote-prompt")!;
    act(() => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set?.call(box, "Top 5 offers for the {{Car Wash}} business niche.");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, engine: "claude", suggestions: ["Wash A 🚿", "Wash B 🚗", "Wash C ✨", "Wash D ⭐", "Wash E ⏰"] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => { c.querySelector<HTMLButtonElement>("#ads-promote-generate")!.click(); });
    const sent = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as { niche: string; prompt: string };
    expect(sent.niche).toBe("Car Wash"); // the topic, not the picked niche
    expect(sent.prompt).toContain("Car Wash");
    expect(c.querySelector("#ads-suggestion-0")!.parentElement!.textContent).toContain("Wash A");
    expect(c.textContent).toContain("for Car Wash");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    await act(async () => { c.querySelector<HTMLButtonElement>("#ads-promote-generate")!.click(); });
    expect(c.querySelector("#ads-suggestion-0")!.parentElement!.textContent).toContain("Car Wash"); // built-in ideas follow the topic too
    vi.unstubAllGlobals();
  });

  it("Write Your Own shows the tips and an Ad Offer box that becomes the offer, and Claude can improve it", async () => {
    const c = content();
    pickNiche(c, "Tanning");
    next(c);
    act(() => c.querySelector<HTMLButtonElement>("#ads-promote-mode-own")!.click());
    expect(c.textContent).toContain("Tips for High-Converting Offers:");
    expect(c.textContent).toContain("Add urgency (limited time, Today only)");
    const box = c.querySelector<HTMLTextAreaElement>("#ads-own-offer")!;
    expect(box.placeholder).toBe("Write your ad offer here");
    act(() => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set?.call(box, "Half price spray tans this week");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true, engine: "claude", offer: "50% Off Spray Tans — This Week Only ☀️" }), { status: 200 })));
    await act(async () => { c.querySelector<HTMLButtonElement>("#ads-own-improve")!.click(); });
    expect(c.querySelector<HTMLTextAreaElement>("#ads-own-offer")!.value).toBe("50% Off Spray Tans — This Week Only ☀️");
    expect(c.textContent).toContain("Sharpened by your Claude AI Employee");
    next(c);
    pickPlatforms(c, ["google"]);
    next(c);
    await createAd(c);
    expect(c.textContent).toContain("50% Off Spray Tans — This Week Only"); // flows into the ad screen
    vi.unstubAllGlobals();
  });

  it("an AI suggestion can be edited with its pencil, and the edit carries through to the preview", async () => {
    const c = content();
    pickNiche(c, "Tanning");
    next(c);
    act(() => c.querySelector<HTMLButtonElement>("#ads-suggestion-0")!.click());
    act(() => c.querySelectorAll<HTMLButtonElement>("button[aria-label='Edit suggestion']")[0].click());
    setInput(c.querySelector<HTMLInputElement>("input[aria-label='Edit suggestion']")!, "Half Price This Week");
    next(c);
    pickPlatforms(c, ["google"]);
    next(c);
    await createAd(c);
    expect(c.textContent).toContain("Ad Editor");
    expect(c.textContent).toContain("Half Price This Week"); // the edit carried through
  });

  it("step 3 Publish launches Google with Google parameters and reports the result", async () => {
    stripMeta();
    connectGoogle();
    const c = content();
    pickNiche(c, "Tanning");
    await toPublish(c);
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
    await toPublish(c);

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
    await toPublish(c);

    act(() => c.querySelector<HTMLButtonElement>("#ads-instant-targets-all")!.click());
    await act(async () => {
      c.querySelector<HTMLButtonElement>("#ads-instant-publish")!.click();
    });
    const launches = fetchCalls.filter((f) => f.url.includes("/api/google/launch"));
    expect(launches).toHaveLength(2);
    expect(launches.map((l) => l.body.customerId).sort()).toEqual(["0987654321", "1234567890"]);
  });

  it("None deselects everything and disables Publish", async () => {
    stripMeta();
    connectGoogle();
    const c = content();
    pickNiche(c, "Tanning");
    await toPublish(c);
    act(() => c.querySelector<HTMLButtonElement>("#ads-instant-targets-none")!.click());
    expect(c.querySelector<HTMLButtonElement>("#ads-instant-publish")!.disabled).toBe(true);
    expect(c.textContent).toContain("Select at least one ad account");
    act(() => c.querySelector<HTMLButtonElement>("#ads-instant-targets-all")!.click());
    expect(c.querySelector<HTMLButtonElement>("#ads-instant-publish")!.disabled).toBe(false);
  });

  it("Edit in wizard hands the AI draft over as a plan seed (advanced path only)", async () => {
    const onEditInWizard = vi.fn();
    const c = content(onEditInWizard);
    pickNiche(c, "Tanning");
    await toPublish(c);
    act(() => c.querySelector<HTMLButtonElement>("#ads-instant-wizard")!.click());
    expect(onEditInWizard).toHaveBeenCalledTimes(1);
    const seed = onEditInWizard.mock.calls[0][0] as PlanSeed;
    expect(seed.targeting?.keywords).toHaveLength(3);
    expect(seed.creative?.headlines).toHaveLength(3);
  });

  it("Back walks between all the steps", async () => {
    const c = content();
    pickNiche(c, "Tanning");
    next(c);
    expect(c.textContent).toContain("What Will This Ad Promote?");
    next(c);
    expect(c.textContent).toContain("Confirm Your Target Ad Platform(s)");
    pickPlatforms(c, ["google"]);
    next(c);
    expect(c.textContent).toContain("Bring Your Ad to Life");
    await createAd(c);
    expect(c.textContent).toContain("Ad Editor");
    expect(c.textContent).toContain("Ad Settings");
    back(c);
    expect(c.textContent).toContain("Bring Your Ad to Life");
    back(c);
    expect(c.textContent).toContain("Confirm Your Target Ad Platform(s)");
    back(c);
    expect(c.textContent).toContain("What Will This Ad Promote?");
    back(c);
    expect(c.querySelector("#ads-instant-niche-select")).toBeTruthy();
  });

  it("step 4 is Bring Your Ad to Life: Generate With AI (default) or Start With Blank, then Create Ad", async () => {
    stripMeta();
    connectGoogle();
    const c = content();
    pickNiche(c, "Tanning");
    await toPublish(c, ["google"]);
    back(c);
    expect(c.textContent).toContain("Let our AI work its magic or take creative control—your ad, your choice!");
    expect(c.querySelector("#ads-creative-ai")!.getAttribute("aria-checked")).toBe("true");
    expect(c.querySelector("#ads-creative-blank")!.getAttribute("aria-checked")).toBe("false");
    // Generate With AI → the ad is pre-written and publishable
    await createAd(c);
    expect(c.querySelector<HTMLInputElement>("#ads-creative-headline-0")!.value.length).toBeGreaterThan(3);
    expect(c.querySelector<HTMLButtonElement>("#ads-instant-publish")!.disabled).toBe(false);
    // Start With Blank → empty ad that must be written before it can be published
    back(c);
    act(() => c.querySelector<HTMLButtonElement>("#ads-creative-blank")!.click());
    await createAd(c);
    expect(c.querySelector<HTMLInputElement>("#ads-creative-headline-0")!.value).toBe("");
    expect(c.querySelector<HTMLButtonElement>("#ads-instant-publish")!.disabled).toBe(true);
    setInput(c.querySelector<HTMLInputElement>("#ads-creative-headline-0")!, "Glow Tans From ₹499");
    act(() => {
      const t = c.querySelector<HTMLTextAreaElement>("#ads-creative-text")!;
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set?.call(t, "Book a spray tan this week.");
      t.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(c.querySelector<HTMLButtonElement>("#ads-instant-publish")!.disabled).toBe(false);
  });

  it("step 3 is Confirm Your Target Ad Platform(s): Facebook and Google checkboxes, none ticked, Next needs one", async () => {
    stripMeta();
    connectGoogle();
    const c = content();
    pickNiche(c, "Tanning");
    next(c);
    next(c);
    expect(c.textContent).toContain("Confirm Your Target Ad Platform(s)");
    expect(c.textContent).toContain("Select platforms to attract different audiences.");
    expect(c.querySelector<HTMLInputElement>("#ads-platform-meta")!.checked).toBe(false);
    expect(c.querySelector<HTMLInputElement>("#ads-platform-google")!.checked).toBe(false);
    expect(c.querySelector<HTMLButtonElement>("#ads-instant-next")!.disabled).toBe(true);
    pickPlatforms(c, ["google"]);
    expect(c.querySelector<HTMLButtonElement>("#ads-instant-next")!.disabled).toBe(false);
    next(c);
    await createAd(c);
    // only the chosen platform's accounts are offered for publishing
    expect(c.textContent).toContain("flakstalk@gmail.com"); // the connected Google account
    expect(c.querySelector("[id^='ads-instant-target-']")).toBeTruthy();
  });
});
