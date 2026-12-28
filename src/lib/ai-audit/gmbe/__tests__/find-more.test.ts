// GMB Everywhere's "Find more": opening its Category Finder for a business's categories, reading what it shows, and saying so when it is not signed in.

import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ agentOpenProfile: vi.fn(), liveState: vi.fn(), liveStep: vi.fn(), liveText: vi.fn(), liveWithAppSession: vi.fn(async (fn: () => Promise<unknown>) => fn()) }));
vi.mock("../live-browser", () => h);

import { captureFindMore, categoryFinderUrl, findMoreForAudit, isFinderPage, isLoginWall, parseFindMore, type Deps } from "../find-more";

const LOGIN = "Welcome to GMB Everywhere\nSign up\nLogin\nName\nEmail Address\nPassword\nSign up\nNeed some help? Contact us";
const FINDER = "https://app.gmbeverywhere.com/release7/category-tool/category-finder.html";
const LOGIN_URL = "https://app.gmbeverywhere.com/release7/admin-pages/signup-login.html?v=2";

function rig(pages: { url: string; text: string }[], o: { gotoFails?: boolean; readFails?: boolean } = {}) {
  let t = 0, i = 0;
  const log = { gotos: [] as string[] };
  const deps: Deps = {
    goto: async (u) => { log.gotos.push(u); return o.gotoFails ? { ok: false, error: "no" } : { ok: true }; },
    text: async () => (o.readFails ? { ok: false as const, error: "gone" } : { ok: true as const, ...pages[Math.min(i++, pages.length - 1)] }),
    sleep: async (ms) => { t += ms; },
    now: () => t,
  };
  return { deps, log };
}

describe("the address Find more opens", () => {
  it("carries the categories the way the extension does, as a JSON list", () => {
    const u = new URL(categoryFinderUrl(["Mughlai restaurant", "Kebab shop"]));
    expect(`${u.origin}${u.pathname}`).toBe(FINDER);
    expect(JSON.parse(u.searchParams.get("cat")!)).toEqual(["Mughlai restaurant", "Kebab shop"]);
    expect(JSON.parse(new URL(categoryFinderUrl(Array.from({ length: 30 }, (_, n) => `c${n}`))).searchParams.get("cat")!)).toHaveLength(10);
  });
});

describe("reading what a page says", () => {
  it("knows the sign-up / login page, by its address or its words, and not a page with real content", () => {
    expect(isLoginWall(LOGIN_URL, "")).toBe(true);
    expect(isLoginWall(`${FINDER}?cat=x`, LOGIN)).toBe(true);
    expect(isLoginWall(`${FINDER}?cat=x`, "Related categories\nDental clinic\n".repeat(60))).toBe(false);
  });
  it("keeps the lines that say something: no menus, buttons, repeats, one-letter or very long lines", () => {
    const lines = parseFindMore(["Login", "  Related   categories  ", "Dental clinic", "dental clinic", "OK", "x".repeat(300), "Need some help? Contact us", "Dentist", "©2025 GMB"].join("\n"));
    expect(lines).toEqual(["Related categories", "Dental clinic", "Dentist"]);
    expect(parseFindMore("")).toEqual([]);
  });
});

describe("captureFindMore", () => {
  const cats = ["Mughlai restaurant", "Kebab shop"];
  it("says the browser is not signed in when GMB Everywhere shows its login page, after it settles there", async () => {
    const r = rig([{ url: `${FINDER}?cat=x`, text: "Loading" }, { url: LOGIN_URL, text: LOGIN }, { url: LOGIN_URL, text: LOGIN }]);
    const out = await captureFindMore(cats, r.deps);
    expect(out).toMatchObject({ status: "login", lines: [], categories: cats });
    expect(r.log.gotos).toEqual([categoryFinderUrl(cats)]);
  });
  it("waits for the page to fill in and stop changing, then returns its lines", async () => {
    const body = ["Related categories", "Biryani restaurant", "Indian restaurant", "Services", "Takeout", "Delivery"].join("\n").padEnd(260, " ");
    const r = rig([{ url: `${FINDER}?cat=x`, text: "Loading..." }, { url: `${FINDER}?cat=x`, text: "Related categories\nBiryani restaurant" }, { url: `${FINDER}?cat=x`, text: body }, { url: `${FINDER}?cat=x`, text: body }, { url: `${FINDER}?cat=x`, text: body }]);
    const out = await captureFindMore(cats, r.deps);
    expect(out.status).toBe("ok");
    expect(out.lines).toEqual(["Related categories", "Biryani restaurant", "Indian restaurant", "Services", "Takeout", "Delivery"]);
  });
  it("tries a read again when the browser is busy, and only gives up when it never answered", async () => {
    const body = ["Related categories", "Biryani restaurant", "Indian restaurant"].join("\n").padEnd(260, " ");
    let n = 0;
    const r = rig([{ url: `${FINDER}?cat=x`, text: body }]);
    const realText = r.deps.text;
    r.deps.text = async () => (++n <= 2 ? { ok: false as const, error: "did not answer" } : realText());
    expect((await captureFindMore(cats, r.deps)).status).toBe("ok");
    expect((await captureFindMore(cats, rig([{ url: FINDER, text: "x" }], { readFails: true }).deps, 10_000)).status).toBe("unavailable");
  });
  it("never takes the words of another page for findings, and waits for the address and the words to stop changing", async () => {
    expect(isFinderPage(`${FINDER}?cat=x`)).toBe(true);
    expect(isFinderPage("https://www.google.com/maps/place/x")).toBe(false);
    const maps = "Nizam's Restaurant\n3.9 stars\nMughlai restaurant\nAddress\nPhone".padEnd(300, " ");
    const onMaps = await captureFindMore(cats, rig([{ url: "https://www.google.com/maps/place/x", text: maps }]).deps);
    expect(onMaps).toMatchObject({ status: "empty", lines: [] });
    const body = ["Related categories", "Biryani restaurant"].join("\n").padEnd(260, " ");
    // the address changes between reads (a redirect): not settled until it stops
    const moving = await captureFindMore(cats, rig([{ url: `${FINDER}?cat=x`, text: body }, { url: LOGIN_URL, text: LOGIN }, { url: LOGIN_URL, text: LOGIN }]).deps);
    expect(moving.status).toBe("login");
  });
  it("says so when the page shows nothing to read, and when the browser can not be driven", async () => {
    const quiet = rig([{ url: FINDER, text: "Menu\nLogin\n".repeat(60) }]);
    expect((await captureFindMore(cats, quiet.deps)).status).toBe("empty");
    expect((await captureFindMore(cats, rig([], { gotoFails: true }).deps)).status).toBe("unavailable");
    expect((await captureFindMore(cats, rig([{ url: FINDER, text: "x" }], { readFails: true }).deps)).status).toBe("unavailable");
  });
  it("never waits longer than it was told", async () => {
    const r = rig([{ url: FINDER, text: "still loading" }]);
    let waited = 0;
    r.deps.sleep = async (ms) => { waited += ms; };
    r.deps.now = () => waited;
    await captureFindMore(cats, r.deps, 10_000);
    expect(waited).toBeLessThanOrEqual(12_500);
  });
});

describe("findMoreForAudit", () => {
  beforeEach(() => { for (const f of Object.values(h)) f.mockReset(); h.liveWithAppSession.mockImplementation(async (fn: () => Promise<unknown>) => fn()); });
  const biz = { name: "Nizam's Restaurant", city: "Kolkata" };
  it("opens nothing when there are no categories or the browser is not open", async () => {
    expect(await findMoreForAudit(biz, [])).toBeUndefined();
    h.liveState.mockResolvedValue({ open: false });
    expect(await findMoreForAudit(biz, ["Dentist"])).toBeUndefined();
    expect(h.liveStep).not.toHaveBeenCalled();
    expect(h.agentOpenProfile).not.toHaveBeenCalled();
  });
  it("reads Find more and takes the browser back to the profile", async () => {
    h.liveState.mockResolvedValue({ open: true });
    h.liveStep.mockResolvedValue({ ok: true });
    const body = "Related categories\nBiryani restaurant\nIndian restaurant".padEnd(260, " ");
    h.liveText.mockResolvedValue({ ok: true, text: body, url: `${FINDER}?cat=x`, title: "" });
    const out = await findMoreForAudit(biz, [" Dentist ", ""], { ...rig([]).deps, goto: (u) => h.liveStep({ action: "goto", value: u }), text: () => h.liveText(), sleep: async () => undefined, now: (() => { let t = 0; return () => (t += 1500); })() });
    expect(out).toMatchObject({ status: "ok", categories: ["Dentist"] });
    expect(h.agentOpenProfile).toHaveBeenCalledWith(biz);
    expect(h.liveWithAppSession).toHaveBeenCalledTimes(1); // read with the agency's saved GMB Everywhere sign-in
  });
});
