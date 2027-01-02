// @vitest-environment jsdom
// The Ideal Customer Persona page: the agent asks one question at a time, makes one persona with a thumbnail, keeps the business for the
// next persona, and shows the saved library with filters, search and a full profile.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { IdealPersonaApp } from "../ideal-persona-app";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const persona = {
  name: "Priya, the busy professional", tagline: "I have no time", whoTheyAre: "A marketing manager who wants straighter teeth.",
  demographics: { age: "30-40", role: "Manager", income: "", location: "Pune", household: "" },
  goals: ["A straighter smile"], pains: ["Long treatment"], triggers: [], objections: ["Price"], channels: ["Instagram"],
  messaging: { headline: "Straighter in months", hooks: [], proof: [], avoid: [] }, notAFit: [],
};
const made = { id: "ip_0123456789", createdAt: 1_700_000_000_000, input: { businessName: "Bright Dental", market: "Pune" }, personas: [persona], assumptions: ["You serve adults only"] };
const share = (a: [string, number][]) => a.map(([label, pct]) => ({ label, pct }));
const level = (size: string) => ({ size, note: "note " + size, location: share([["Pune", 60], ["Mumbai", 40]]), gender: share([["Women", 55], ["Men", 45]]), age: share([["25-34", 40], ["35-44", 60]]), profession: share([["Managers", 70], ["Founders", 30]]) });
const analysis = {
  createdAt: 1_700_000_000_000, provider: "test",
  demographics: { ageRange: "30 to 40 years", gender: "60% women", income: "INR 12 lakh", education: "Bachelor's degree", jobTitles: ["Marketing manager", "Product lead"], maritalStatus: "Mostly married", interests: ["Travel", "Running"] },
  psychographics: { goals: ["Look confident"], motivations: ["Career"], aspirations: ["Lead a team"], fears: ["Pain"], frustrations: ["Long waits"], beliefs: ["Looks matter"], values: ["Time"], attitudes: ["Sceptical of ads"], buyingTriggers: ["A wedding"], riskTolerance: "Low risk, wants a guarantee", trustFactors: ["Reviews"], purchaseObjections: ["Cost"], decisionStyle: "Researches, then asks a friend" },
  market: { basis: "Adults in Pune times share who buy", tam: level("INR 900 crore"), sam: level("INR 300 crore"), som: { ...level("INR 12 crore"), location: share([["Koregaon Park", 70], ["Baner", 30]]) }, cagr: { value: "about 8% a year", period: "next 5 years", note: "" } },
  competitors: [{ name: "Smile Studio", kind: "named", target: "Young adults", strength: "Central location", gap: "Long waits", pricing: "Not known" }],
  gtm: { usps: ["Braces in months, not years"], landingPage: { headline: "A straighter smile, sooner", subheadline: "For busy adults", bullets: ["Free first visit"], proof: ["[add a real result from a customer]"], cta: "Book a visit" }, vsl: { title: "Smile again", scenes: [{ label: "Hook", script: "Tired of hiding your smile?" }] } },
};
const summary = (id: string, business: string, name: string) => ({ id, businessName: business, market: "Pune", createdAt: 1_700_000_000_000, personas: [name], cards: [{ name, tagline: "I have no time", role: "Manager", age: "30-40", summary: "A marketing manager.", channels: ["Instagram"] }] });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const mounted: Root[] = [];
let posts: Record<string, unknown>[] = [];
let postReply: { status: number; body: unknown };
let sets: unknown[] = [];
let saved: Record<string, unknown> = made;
let analysisCalls: { url: string; body: Record<string, unknown> }[] = [];
let analysisReply: { status: number; body: unknown };
let deletes: string[] = [];
let deleteReply: { status: number; body: unknown } = { status: 200, body: { ok: true } };

beforeEach(() => {
  posts = []; sets = []; saved = made; analysisCalls = []; deletes = []; deleteReply = { status: 200, body: { ok: true } };
  analysisReply = { status: 200, body: { ok: true, set: { ...made, personas: [{ ...persona, analysis }] } } };
  postReply = { status: 200, body: { ok: true, set: made } };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/api/ideal-persona") && init?.method === "POST") { posts.push(JSON.parse(String(init.body))); if (postReply.status === 200) sets = [summary("ip_0123456789", "Bright Dental", "Priya")]; return json(postReply.body, postReply.status); }
    if (url.endsWith("/analysis")) { analysisCalls.push({ url, body: JSON.parse(String(init?.body)) }); if (analysisReply.status === 200) saved = (analysisReply.body as { set: Record<string, unknown> }).set; return json(analysisReply.body, analysisReply.status); }
    if (url.endsWith("/api/ideal-persona")) return json({ ok: true, sets, price: 2, analysisPrice: 3, balance: 10 });
    if (init?.method === "DELETE") { deletes.push(url); if (deleteReply.status === 200) sets = (sets as { id: string }[]).filter((x) => !url.endsWith(`/${x.id}`)); return json(deleteReply.body, deleteReply.status); }
    if (url.endsWith("/api/ideal-persona/ip_0123456789")) return json({ ok: true, set: saved });
    return json({ ok: false }, 404);
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  while (mounted.length) act(() => mounted.pop()?.unmount());
  document.body.innerHTML = "";
});

const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function show() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push(root);
  act(() => root.render(<StrictMode><IdealPersonaApp /></StrictMode>)); // as in the dev server: effects run twice on mount
  await tick();
  return host;
}
const btn = (host: HTMLElement, text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text || b.textContent?.includes(text)) as HTMLButtonElement | undefined;
const box = (host: HTMLElement) => host.querySelector("#ip-answer") as HTMLTextAreaElement;
function say(host: HTMLElement, value: string) {
  const el = box(host);
  act(() => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
  act(() => { btn(host, "Answer")!.click(); });
}
const ANSWERS = ["Bright Dental", "Whitening and braces for adults who want a straighter smile.", "Pune", "first-time buyers", "Busy parents who refer friends", "embarrassed to smile in photos", "fear of pain", "$200 to $400 a visit", "higher-value clients", "Smile Studio, City Dental Care", "cosmetic dentistry", "adult braces", "$300 a visit", "Evening appointments"];
const answerAll = (host: HTMLElement) => { for (const a of ANSWERS) say(host, a); };

describe("the agent's questions", () => {
  it("asks one question at a time and the first three cannot be skipped", async () => {
    const host = await show();
    expect(host.textContent).toContain("Question 1 of 14");
    expect(host.textContent).toContain("What is the business called?");
    expect(host.textContent).not.toContain("Question 2 of 14");
    expect(btn(host, "Skip")).toBeUndefined();
    say(host, "");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("I need this one");
    say(host, "Bright Dental");
    expect(host.textContent).toContain("Question 2 of 14");
    say(host, "dentist");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Say a little more");
    expect(host.textContent).not.toContain("Question 3 of 14");
  });

  it("lets the optional questions be skipped, fills a suggested answer into the box, and goes back", async () => {
    const host = await show();
    for (const a of ANSWERS.slice(0, 3)) say(host, a);
    expect(host.textContent).toContain("Question 4 of 14");
    act(() => { btn(host, "First-time buyers")!.click(); });
    expect(box(host).value).toBe("First-time buyers");
    act(() => { btn(host, "Skip")!.click(); });
    expect(host.textContent).toContain("Question 5 of 14");
    expect(host.querySelector('aside[aria-label="Live AI draft"]')!.textContent).not.toContain("First-time buyers"); // a skipped question leaves no answer
    act(() => { btn(host, "Back")!.click(); });
    expect(host.textContent).toContain("Which kind of customer should this persona be about?");
    expect(host.textContent).not.toContain("Question 5 of 14");
  });

  it("shows what it has so far while you answer", async () => {
    const host = await show();
    expect(host.textContent).toContain("Your answers so far");
    say(host, "Bright Dental");
    expect(host.querySelector('aside[aria-label="Live AI draft"]')?.textContent).toContain("Bright Dental");
  });
});

describe("making the persona", () => {
  it("sends the answers only when you choose Create persona, then shows the persona with its thumbnail", async () => {
    const host = await show();
    answerAll(host);
    expect(posts).toEqual([]); // nothing is sent while answering
    expect(host.textContent).toContain("That is everything I need");
    expect(host.textContent).toContain("2 credits");
    act(() => { btn(host, "Create persona")!.click(); });
    await tick();
    expect(posts).toEqual([expect.objectContaining({ businessName: "Bright Dental", market: "Pune", segment: "first-time buyers", problem: "embarrassed to smile in photos", hesitation: "fear of pain", priceBand: "$200 to $400 a visit", goal: "higher-value clients", competitors: "Smile Studio, City Dental Care" })]);
    expect(posts[0]).not.toHaveProperty("count");
    const draft = host.querySelector('aside[aria-label="Live AI draft"]')!;
    expect(draft.textContent).toContain("Latest persona");
    expect(draft.querySelector("svg[data-thumb]")!.textContent).toContain("Priya");
    expect(draft.textContent).toContain("Save thumbnail as picture");
    expect(host.textContent).toContain("is saved in your library");
    expect(host.querySelectorAll("article[aria-label^='Persona ']").length).toBe(1); // it is in the library
  });

  it("says plainly when the persona could not be written, and lets you try again", async () => {
    postReply = { status: 503, body: { ok: false, error: "The persona writer is not set up yet." } };
    const host = await show();
    answerAll(host);
    act(() => { btn(host, "Create persona")!.click(); });
    await tick();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("The persona writer is not set up yet.");
    expect(btn(host, "Create persona")!.disabled).toBe(false);
    expect(host.querySelectorAll("article[aria-label^='Persona ']").length).toBe(0);
  });

  it("starts the next persona with the business kept: the first three questions are not asked again", async () => {
    const host = await show();
    answerAll(host);
    act(() => { btn(host, "Create persona")!.click(); });
    await tick();
    act(() => { btn(host, "Create ICP via AI")!.click(); });
    expect(host.textContent).toContain("Question 4 of 14");
    expect(host.textContent).toContain("Which kind of customer should this persona be about?");
    expect(host.textContent).toContain("Bright Dental"); // kept from before
    expect(host.textContent).not.toContain("Latest persona");
    say(host, "parents booking for a child");
    expect(host.textContent).toContain("Question 5 of 14");
  });
});

describe("the library and the profile", () => {
  it("lists saved personas, filters by business, searches, and opens a full profile", async () => {
    sets = [summary("ip_0123456789", "Bright Dental", "Priya"), summary("ip_aaaaaaaaaa", "Yoga Loft", "Meera")];
    const host = await show();
    expect(host.textContent).toContain("2 personas");
    expect(host.querySelectorAll("article[aria-label^='Persona ']").length).toBe(2);
    act(() => { btn(host, "Yoga Loft")!.click(); });
    expect(host.querySelectorAll("article[aria-label^='Persona ']").length).toBe(1);
    expect(host.textContent).toContain("Meera");
    act(() => { btn(host, "All businesses")!.click(); });
    const search = host.querySelector('input[aria-label="Search personas"]') as HTMLInputElement;
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "priya"); search.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(host.querySelectorAll("article[aria-label^='Persona ']").length).toBe(1);
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "zzz"); search.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(host.textContent).toContain("No persona matches that search.");
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, ""); search.dispatchEvent(new Event("input", { bubbles: true })); });
    act(() => { (host.querySelector('button[aria-label="View profile of Priya"]') as HTMLButtonElement).click(); });
    await tick();
    const profile = host.querySelector('section[aria-label="Profile View"]')!;
    expect(profile).not.toBeNull();
    expect(profile.querySelector('article[aria-label^="Persona 1: Priya"]')).not.toBeNull();
    expect(profile.textContent).toContain("Straighter in months");
    expect(profile.textContent).toContain("You serve adults only");
    expect(profile.querySelector("svg[data-thumb]")).not.toBeNull();
  });

  it("removes a saved persona from the library only after you confirm, and keeps it if you say no or the server refuses", async () => {
    sets = [summary("ip_0123456789", "Bright Dental", "Priya"), summary("ip_aaaaaaaaaa", "Yoga Loft", "Meera")];
    const host = await show();
    const cards = () => host.querySelectorAll("article[aria-label^='Persona ']").length;
    act(() => { (host.querySelector('button[aria-label="Remove Priya from the library"]') as HTMLButtonElement).click(); });
    expect(deletes).toEqual([]); // asking is not removing
    expect(host.textContent).toContain("Remove this persona for good?");
    act(() => { btn(host, "Keep it")!.click(); });
    expect(host.textContent).not.toContain("Remove this persona for good?");
    expect(cards()).toBe(2);

    deleteReply = { status: 500, body: { ok: false, error: "Could not delete it right now." } };
    act(() => { (host.querySelector('button[aria-label="Remove Priya from the library"]') as HTMLButtonElement).click(); });
    act(() => { btn(host, "Yes, remove")!.click(); });
    await tick();
    expect(deletes).toHaveLength(1);
    expect(host.textContent).toContain("Could not delete it right now.");
    expect(cards()).toBe(2); // still there

    deleteReply = { status: 200, body: { ok: true } };
    act(() => { (host.querySelector('button[aria-label="Remove Priya from the library"]') as HTMLButtonElement).click(); });
    act(() => { btn(host, "Yes, remove")!.click(); });
    await tick();
    expect(deletes[1]).toMatch(/\/api\/ideal-persona\/ip_0123456789$/);
    expect(cards()).toBe(1);
    expect(host.textContent).toContain("Meera");
    expect(host.textContent).not.toContain("Priya");
    expect(host.textContent).toContain("Removed from the library.");
  });

  it("says so when there is nothing saved yet, and the Profile View has nothing to show", async () => {
    const host = await show();
    expect(host.textContent).toContain("No personas yet");
    act(() => { btn(host, "Profile View")!.click(); });
    expect(host.textContent).toContain("Open a persona from the ICP Library");
  });

  it("the customer analyst is ready to ask as soon as the page opens: the newest saved persona is already ticked", async () => {
    sets = [summary("ip_0123456789", "Bright Dental", "Priya"), summary("ip_aaaaaaaaaa", "Yoga Loft", "Meera")];
    const host = await show();
    const analyst = host.querySelector('section[aria-label="Customer analyst"]')!;
    const ticked = [...analyst.querySelectorAll('[aria-pressed="true"]')].map((b) => b.textContent);
    expect(ticked).toEqual(["✓ Bright Dental"]);
    expect((analyst.querySelector("form button[type=submit]") as HTMLButtonElement).disabled).toBe(true); // nothing typed yet
    expect((([...analyst.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Which persona should I advertise")) as HTMLButtonElement)).disabled).toBe(false);
  });

  it("shows only the question being asked in the chat, and lists the answers in the panel on the right", async () => {
    const host = await show();
    const chat = () => host.querySelector(".ip-thread")!.textContent ?? "";
    const panel = () => host.querySelector('aside[aria-label="Live AI draft"]')!.textContent ?? "";
    expect(chat()).toContain("Question 1 of 14");
    expect(chat()).not.toContain("Question 2 of 14");
    expect(host.querySelectorAll(".ip-you").length).toBe(0);
    say(host, "Bright Dental");
    expect(chat()).toContain("Question 2 of 14");
    expect(chat()).not.toContain("Question 1 of 14"); // the earlier question is gone from the chat
    expect(chat()).not.toContain("What is the business called?");
    expect(chat()).not.toContain("Bright Dental"); // and so is the answer
    expect(panel()).toContain("Bright Dental"); // it is in the panel
    say(host, "Whitening and braces for adults who want a straighter smile.");
    say(host, "Pune");
    expect(chat()).toContain("Question 4 of 14");
    expect(chat()).not.toContain("Question 3 of 14");
    expect(chat()).not.toContain("Pune");
    expect(panel()).toContain("Bright Dental");
    expect(panel()).toContain("Pune");
    expect(host.querySelectorAll(".ip-you").length).toBe(0);
  });
});

async function openDashboard(host: HTMLElement) {
  act(() => { (host.querySelector('button[aria-label="View profile of Priya"]') as HTMLButtonElement).click(); });
  await tick();
  return host.querySelector('section[aria-label="Profile View"]')!;
}

describe("the dashboard", () => {
  it("shows all 7 demographics and all 13 psychographic dimensions, the market, the competitors and the go-to-market panel", async () => {
    saved = { ...made, personas: [{ ...persona, analysis }] };
    sets = [summary("ip_0123456789", "Bright Dental", "Priya")];
    const host = await show();
    const dash = await openDashboard(host);
    const demo = dash.querySelector('section[aria-label="Demographics analysis"]')!.textContent!;
    for (const t of ["Age range", "Gender", "Income level", "Minimum education level", "Job titles", "Marital status", "Interests & hobbies", "30 to 40 years", "Marketing manager, Product lead"]) expect(demo).toContain(t);
    const psy = dash.querySelector('section[aria-label="Psychographic analysis"]')!.textContent!;
    for (const t of ["Goals", "Motivations", "Aspirations", "Fears", "Frustrations", "Beliefs", "Values", "Attitudes", "Buying triggers", "Risk tolerance", "Trust factors", "Purchase objections", "Decision-making style", "Low risk, wants a guarantee"]) expect(psy).toContain(t);
    const market = dash.querySelector('section[aria-label="Market size and growth"]')!.textContent!;
    for (const t of ["INR 900 crore", "INR 300 crore", "INR 12 crore", "about 8% a year", "Adults in Pune times share who buy"]) expect(market).toContain(t);
    expect(dash.querySelector('[role="note"]')!.textContent).toContain("AI estimate, not researched data");
    const comp = dash.querySelector('section[aria-label="Competitors analysis"]')!.textContent!;
    expect(comp).toContain("Smile Studio"); expect(comp).toContain("Central location");
    const gtm = dash.querySelector('aside[aria-label="Go-to-market panel"]') as HTMLElement;
    expect(gtm.textContent).toContain("Braces in months, not years");
    act(() => { btn(gtm, "Landing Page")!.click(); });
    expect(gtm.textContent).toContain("A straighter smile, sooner"); expect(gtm.textContent).toContain("[add a real result from a customer]");
    act(() => { btn(gtm, "VSL Script")!.click(); });
    expect(gtm.textContent).toContain("Tired of hiding your smile?");
  });

  it("switches the breakdown between TAM, SAM and SOM, and shows a bar per share", async () => {
    saved = { ...made, personas: [{ ...persona, analysis }] };
    sets = [summary("ip_0123456789", "Bright Dental", "Priya")];
    const host = await show();
    const dash = await openDashboard(host);
    const bars = () => dash.querySelector('section[aria-label="TAM SAM SOM breakdown"]') as HTMLElement;
    expect(bars().textContent).toContain("Pune"); expect(bars().querySelectorAll('[role="img"]').length).toBe(8); // 4 breakdowns x 2 shares
    expect(bars().textContent).toContain("TAM · INR 900 crore");
    act(() => { btn(bars(), "SOM")!.click(); });
    expect(bars().textContent).toContain("Koregaon Park"); expect(bars().textContent).toContain("SOM · INR 12 crore");
  });

  it("the section tabs show one section at a time, and Full overview shows them all", async () => {
    saved = { ...made, personas: [{ ...persona, analysis }] };
    sets = [summary("ip_0123456789", "Bright Dental", "Priya")];
    const host = await show();
    const dash = await openDashboard(host);
    const has = (label: string) => dash.querySelector(`section[aria-label="${label}"]`) !== null;
    expect(has("Demographics analysis") && has("Competitors analysis") && has("Psychographic analysis") && has("TAM SAM SOM breakdown")).toBe(true);
    act(() => { btn(dash as HTMLElement, "Competitors")!.click(); });
    expect(has("Competitors analysis")).toBe(true); expect(has("Demographics analysis")).toBe(false);
    act(() => { btn(dash as HTMLElement, "TAM / SAM / SOM / CAGR")!.click(); });
    expect(has("Market size and growth") && has("TAM SAM SOM breakdown")).toBe(true); expect(has("Competitors analysis")).toBe(false);
  });

  it("a persona with no analysis offers to write it, shows the price, and fills the dashboard when it is done", async () => {
    sets = [summary("ip_0123456789", "Bright Dental", "Priya")];
    const host = await show();
    const dash = await openDashboard(host);
    expect(dash.textContent).toContain("The deep analysis is not written yet");
    expect(dash.querySelector('section[aria-label="Demographics analysis"]')).toBeNull(); // nothing made up while it is missing
    act(() => { btn(dash as HTMLElement, "Write the analysis (3 credits)")!.click(); });
    await tick();
    expect(analysisCalls).toEqual([expect.objectContaining({ url: expect.stringContaining("/api/ideal-persona/ip_0123456789/analysis"), body: { index: 0 } })]);
    expect(host.textContent).toContain("INR 900 crore");
    expect(host.textContent).toContain("The analysis is ready.");
  });

  it("starts the analysis by itself after a persona is created", async () => {
    const host = await show();
    answerAll(host);
    act(() => { btn(host, "Create persona")!.click(); });
    await tick(); await tick();
    expect(analysisCalls.length).toBe(1);
    expect(host.textContent).toContain("The market analysis is ready");
  });

  it("when the analysis fails, the persona is kept and the person is told how to try again", async () => {
    analysisReply = { status: 502, body: { ok: false, error: "The writer's answer could not be used. Try again." } };
    const host = await show();
    answerAll(host);
    act(() => { btn(host, "Create persona")!.click(); });
    await tick(); await tick();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("The writer's answer could not be used.");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Your persona is saved");
    expect(host.querySelectorAll("article[aria-label^='Persona ']").length).toBe(1);
  });

  it("lists the personas on the left with the open one marked", async () => {
    sets = [summary("ip_0123456789", "Bright Dental", "Priya"), summary("ip_aaaaaaaaaa", "Yoga Loft", "Meera")];
    const host = await show();
    const dash = await openDashboard(host);
    const nav = dash.querySelector('nav[aria-label="Personas"]')!;
    expect(nav.querySelectorAll("button").length).toBe(2);
    expect(nav.querySelector('[aria-current="true"]')!.textContent).toContain("Priya");
  });
});

describe("the idea evaluation and the customer's own words", () => {
  const ten = (n: string) => Array.from({ length: 10 }, (_, i) => `${n} bullet ${i + 1}`);
  const full = {
    ...analysis,
    evaluation: {
      sections: [{ key: "problem", title: "The problem people face without this solution", bullets: ten("problem") }, { key: "competition", title: "Direct and indirect competition", bullets: ten("rival") }, { key: "usp", title: "How to build a unique selling point", bullets: ten("usp") }, { key: "pricing", title: "What to charge", bullets: ten("price") }],
      projection: { currency: "INR", assumptions: ["10% monthly growth"], years: [1, 2, 3, 4, 5].map((y) => ({ year: y, customers: 100 * y, revenue: 150000 * y, costs: 90000 * y })) },
    },
    voice: { sections: [{ key: "problem", title: "Problem", bullets: ten("mine") }, { key: "fears", title: "Fears", bullets: ten("fear") }, { key: "objections", title: "Objections", bullets: ten("obj") }, { key: "dreamOutcomes", title: "Dream outcomes", bullets: ten("dream") }] },
  };
  it("shows the evaluation sections with their bullets, and a five-year projection whose profit is revenue minus costs", async () => {
    saved = { ...made, personas: [{ ...persona, analysis: full }] };
    sets = [summary("ip_0123456789", "Bright Dental", "Priya")];
    const host = await show();
    const dash = await openDashboard(host);
    act(() => { btn(dash as HTMLElement, "Idea evaluation")!.click(); });
    const ev = dash.querySelector('section[aria-label="Idea evaluation"]')!;
    expect(ev.textContent).toContain("The problem people face without this solution");
    expect(ev.querySelectorAll("li").length).toBeGreaterThanOrEqual(40);
    expect(ev.textContent).toContain("cannot browse the web"); // the limit is stated, not hidden
    const table = ev.querySelector('article[aria-label="Five-year projection"]')!;
    expect(table.querySelectorAll("tbody tr").length).toBe(5);
    expect(table.textContent).toContain("Year 3");
    expect(table.textContent).toContain("450,000"); // year 3 revenue
    expect(table.textContent).toContain("180,000"); // year 3 profit = 450,000 - 270,000
    expect(table.textContent).toContain("An estimate from the AI");
    expect(dash.querySelector('section[aria-label="Demographics analysis"]')).toBeNull(); // only this tab
  });
  it("shows the customer speaking in their own words, labelled as the AI's view and not a quote", async () => {
    saved = { ...made, personas: [{ ...persona, analysis: full }] };
    sets = [summary("ip_0123456789", "Bright Dental", "Priya")];
    const host = await show();
    const dash = await openDashboard(host);
    act(() => { btn(dash as HTMLElement, "In their words")!.click(); });
    const v = dash.querySelector('section[aria-label="In their own words"]')!;
    for (const t of ["Problem", "Fears", "Objections", "Dream outcomes", "fear bullet 10"]) expect(v.textContent).toContain(t);
    expect(v.textContent).toContain("not things real customers said");
  });
  const mdText = (n: string) => "# " + n + "\n\n## 1. The problem\n" + Array.from({ length: 12 }, (_, i) => `${i + 1}. **Problem ${i + 1}**: details`).join("\n") + "\n\n| Segment | Priority |\n|---|---|\n| Aspiring | Highest |\n\nRead [the report](https://example.com/report) and [bad](javascript:alert(1)).\n\n" + "- a point\n".repeat(40);
  const withReports = (searched: boolean) => ({ ...analysis, reports: {
    evaluation: { markdown: mdText("Business evaluation"), sources: searched ? [{ title: "Example report", url: "https://example.com/report" }] : [], searched, provider: "openai", model: "gpt-x", createdAt: 1 },
    voice: { markdown: mdText("Customer voice"), sources: [], searched: false, provider: "openai", model: "gpt-x", createdAt: 1 },
  } });
  it("shows the Markdown report the way ChatGPT does: headings, numbered points, a table, safe links, and the web sources", async () => {
    saved = { ...made, personas: [{ ...persona, analysis: withReports(true) }] };
    sets = [summary("ip_0123456789", "Bright Dental", "Priya")];
    const host = await show();
    const dash = await openDashboard(host);
    act(() => { btn(dash as HTMLElement, "Idea evaluation")!.click(); });
    const ev = dash.querySelector('section[aria-label="Idea evaluation"]')!;
    expect(ev.querySelector("h2")!.textContent).toContain("Business evaluation");
    expect([...ev.querySelectorAll("h3")].some((h) => h.textContent?.includes("The problem"))).toBe(true);
    expect(ev.querySelectorAll(".ip-md ol li").length).toBe(12);
    expect(ev.querySelector("strong")!.textContent).toBe("Problem 1");
    expect(ev.querySelector("table th")!.textContent).toBe("Segment");
    expect(ev.textContent).toContain("Written with web search");
    const links = [...ev.querySelectorAll("a")];
    expect(links.some((a) => a.getAttribute("href") === "https://example.com/report" && a.getAttribute("target") === "_blank" && /noopener/.test(a.getAttribute("rel") ?? ""))).toBe(true);
    expect(links.every((a) => !/^javascript:/i.test(a.getAttribute("href") ?? ""))).toBe(true); // a script link is never made a link
    expect(ev.textContent).toContain("bad"); // its text stays visible
    expect(ev.querySelector(".ip-sources")!.textContent).toContain("Example report");
  });
  it("says plainly when the report was written without web search, and shows no sources", async () => {
    saved = { ...made, personas: [{ ...persona, analysis: withReports(false) }] };
    sets = [summary("ip_0123456789", "Bright Dental", "Priya")];
    const host = await show();
    const dash = await openDashboard(host);
    act(() => { btn(dash as HTMLElement, "Idea evaluation")!.click(); });
    const ev = dash.querySelector('section[aria-label="Idea evaluation"]')!;
    expect(ev.textContent).toContain("Written without web search");
    expect(ev.querySelector(".ip-sources")).toBeNull();
    act(() => { btn(dash as HTMLElement, "In their words")!.click(); });
    expect(dash.querySelector('section[aria-label="In their own words"]')!.textContent).toContain("not things real customers said");
  });
  it("Full overview includes both, and an analysis written before they existed says so instead of leaving a gap", async () => {
    saved = { ...made, personas: [{ ...persona, analysis }] }; // the old fixture has neither
    sets = [summary("ip_0123456789", "Bright Dental", "Priya")];
    const host = await show();
    const dash = await openDashboard(host);
    expect(dash.querySelector('section[aria-label="Idea evaluation"]')!.textContent).toContain("was not part of this analysis");
    expect(dash.querySelector('section[aria-label="In their own words"]')!.textContent).toContain("Write the analysis again");
  });
});

describe("the prompts under Your answers so far", () => {
  const panel = (host: HTMLElement) => host.querySelector('aside[aria-label="Live AI draft"]') as HTMLElement;
  const holes = (host: HTMLElement) => [...panel(host).querySelectorAll("mark.ip-hole")].map((m) => m.textContent);

  it("asks for the product or service, then (later) the problem statement", async () => {
    const host = await show();
    say(host, "Bright Dental");
    expect(host.textContent).toContain("Which product or service do you deal with?");
    for (const a of ["Whitening and braces for adults who want a straighter smile.", "Pune", "first-time buyers", "Busy parents who refer friends"]) say(host, a);
    expect(host.textContent).toContain("What is the problem statement?");
  });
  it("shows both prompts from the start with their placeholders highlighted, and fills them in as you answer", async () => {
    const host = await show();
    const p = panel(host);
    expect(p.textContent).toContain("Your answers so far");
    expect(p.textContent).toContain("Prompt 1 · Idea evaluation");
    expect(p.textContent).toContain("Prompt 2 · Psychographic analysis of customer");
    expect(p.textContent).toContain("You are a seasoned serial entrepreneur");
    expect(p.textContent).toContain("Please give at least 10 bullet points for every point");
    expect(holes(host)).toEqual(["[idea]", "<problem statement>", "<product>", "<problem statement>"]);
    say(host, "Bright Dental");
    say(host, "Whitening and braces for adults who want a straighter smile.");
    expect(holes(host)).toEqual(["<problem statement>", "<problem statement>"]); // the product fills both prompts
    expect(p.textContent).toContain("I am selling Whitening and braces for adults who want a straighter smile.");
    expect(p.textContent).toContain("The idea: Whitening and braces for adults who want a straighter smile.");
    for (const a of ["Pune", "first-time buyers", "Busy parents who refer friends", "embarrassed to smile in photos"]) say(host, a);
    expect(holes(host)).toEqual([]);
    expect(p.textContent).toContain("suffering from the problem of embarrassed to smile in photos");
    expect(p.textContent).toContain("The problem it solves: embarrassed to smile in photos");
  });
  it("does not accept \"don't know\" as the problem statement, and treats it as skipped on an optional question", async () => {
    const host = await show();
    for (const a of ["Bright Dental", "Whitening and braces for adults who want a straighter smile.", "Pune", "first-time buyers"]) say(host, a);
    say(host, "don't know"); // best customers: optional
    expect(host.textContent).toContain("Question 6 of 14");
    expect(panel(host).textContent).not.toContain("don't know");
    say(host, "don't know"); // the problem statement: required
    expect(host.textContent).toContain("Question 6 of 14"); // still asking
    expect(host.textContent).toContain("does not tell me enough");
    expect(holes(host)).toContain("<problem statement>");
  });
});

describe("feedback analysis", () => {
  it("asks the seven questions, sends them for the open persona, and shows the feedback", async () => {
    sets = [summary("ip_0123456789", "Bright Dental", "Priya")];
    saved = { ...made, input: { businessName: "Bright Dental", market: "Pune", offer: "Braces for adults" }, personas: [{ ...persona, analysis }] };
    const sent: Record<string, unknown>[] = [];
    const before = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (!String(url).endsWith("/feedback")) return before(url, init);
      const body = JSON.parse(String(init?.body));
      sent.push(body);
      const report = { markdown: `# Feedback on your business: Bright Dental\n\n## 1. Customer view\n${"- I would ask about the price first.\n".repeat(8)}`, sources: [], searched: false, provider: "openai", model: "m", createdAt: 1 };
      return json({ ok: true, set: { ...saved, personas: [{ ...persona, analysis, feedback: { answers: body.answers, report } }] } });
    }));
    const host = await show();
    await openDashboard(host);
    act(() => { btn(host, "Feedback analysis")!.click(); });
    const form = host.querySelector('form[aria-label="Feedback questions"]') as HTMLFormElement;
    const field = (name: string) => form.querySelector(`[name="${name}"]`) as HTMLInputElement;
    expect(form.querySelectorAll("input, textarea")).toHaveLength(7);
    expect(field("product").value).toBe("Braces for adults");
    expect(field("location").value).toBe("Pune");
    const submit = form.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submit.disabled).toBe(true); // industry, price and USP are still empty
    for (const [name, value] of [["industry", "Dentistry"], ["pricing", "$200"], ["usp", "Evening visits"]]) {
      const el = field(name);
      act(() => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
    }
    act(() => { submit.click(); });
    await tick(); await tick();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ index: 0, answers: { industry: "Dentistry", pricing: "$200", usp: "Evening visits" } });
    expect(host.textContent).toContain("I would ask about the price first.");
  });
});

describe("the feedback that follows a new persona", () => {
  const create = async (answers: string[]) => {
    const sent: Record<string, unknown>[] = [];
    const before = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).endsWith("/feedback")) { sent.push(JSON.parse(String(init?.body))); return json({ ok: true, set: made }); }
      return before(url, init);
    }));
    postReply = { status: 200, body: { ok: true, set: { ...made, input: { businessName: "Bright Dental", offer: answers[1], market: answers[2], industry: answers[10], priceBand: answers[7], usp: answers[13] ?? "" } } } };
    const host = await show();
    for (const a of answers) if (a) say(host, a); else act(() => { btn(host, "Skip")!.click(); });
    act(() => { btn(host, "Create persona")!.click(); });
    await tick(); await tick(); await tick(); await tick();
    return { host, sent };
  };
  it("shows Prompt 4 while the questions are asked", async () => {
    const host = await show();
    const prompt = host.querySelector('[aria-label="Feedback prompt"]')!.textContent!;
    expect(prompt).toContain("Prompt 4");
    expect(prompt).toContain("as a fellow serial entrepreneur");
    expect(prompt).toContain("<USP>");
  });
  it("is asked for when everything it needs was answered", async () => {
    const { sent } = await create(ANSWERS);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ index: 0, answers: { usp: "Evening appointments", pricing: "$200 to $400 a visit" } });
  });
  it("waits for the person when the USP was skipped", async () => {
    const { sent } = await create([...ANSWERS.slice(0, 13), ""]);
    expect(analysisCalls).toHaveLength(1);
    expect(sent).toHaveLength(0);
  });
});

describe("content calendar", () => {
  it("sends the framework and company details for the open persona, and shows the table", async () => {
    sets = [summary("ip_0123456789", "Bright Dental", "Priya")];
    saved = { ...made, input: { businessName: "Bright Dental", market: "Pune", offer: "Braces for adults", industry: "Dentistry" }, personas: [{ ...persona, analysis }] };
    const sent: Record<string, unknown>[] = [];
    const before = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (!String(url).endsWith("/calendar")) return before(url, init);
      const body = JSON.parse(String(init?.body));
      sent.push(body);
      const report = { markdown: `# Social media content calendar: Bright Dental\n\n## Days 1 to 10\n\n| Day | Topic | Instagram | Twitter | LinkedIn |\n| --- | --- | --- | --- | --- |\n${"| 1 | Smile stories | A caption about confidence | A short tweet | A post for professionals |\n".repeat(4)}`, sources: [], searched: false, provider: "openai", model: "m", createdAt: 1 };
      return json({ ok: true, set: { ...saved, personas: [{ ...persona, analysis, calendar: { answers: body.answers, report } }] } });
    }));
    const host = await show();
    await openDashboard(host);
    act(() => { btn(host, "Content calendar")!.click(); });
    const form = host.querySelector('form[aria-label="Content calendar questions"]') as HTMLFormElement;
    expect(form.textContent).toContain("Here are my ICP psychographics");
    act(() => { (form.querySelector('button[type="submit"]') as HTMLButtonElement).click(); });
    await tick(); await tick();
    expect(sent).toEqual([{ index: 0, answers: { framework: "AIDA", service: "Braces for adults", location: "Pune", industry: "Dentistry" } }]);
    expect(host.querySelector('section[aria-label="Content calendar"] table')!.textContent).toContain("Smile stories");
  });
});
