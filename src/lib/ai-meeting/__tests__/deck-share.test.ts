import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const ENV = { RECALL_API_KEY: "test-key", RECALL_REGION: "eu-central-1", APP_BASE_URL: "https://app.example.com" };

function fakeFetch() {
  const calls: { url: string; method: string; body: unknown }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined });
    const body = url.endsWith("/bot/") && init.method === "POST" ? { id: "bot_1" } : url.endsWith("/bot/bot_1/") ? { status_changes: [{ code: "in_call_recording" }] } : {};
    return new Response(JSON.stringify(body), { status: 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}

async function setup(over: { shareApproved?: boolean; deck?: boolean } = {}) {
  vi.resetModules();
  const dir = mkdtempSync(join(tmpdir(), "aimeet-deck-"));
  process.env.AI_MEETING_STORE_PATH = join(dir, "store.json");
  process.env.CREDITS_STORE_PATH = join(dir, "credits.json");
  const store = await import("../store");
  const consent = await import("../consent");
  const p = store.createPersona({ name: "Mira", kind: "fictional", role: "Presenter", knowledge: "x" }, "o");
  if (!p.ok) throw new Error("persona");
  const d = store.saveDeck({ title: "Demo", slides: [{ title: "Welcome", bullets: ["One", "Two"], notes: "Welcome everyone." }, { title: "Next", bullets: [], notes: "Second slide." }, { title: "Last", bullets: ["End"], notes: "Thanks." }] });
  if (!d.ok) throw new Error(d.error);
  const m = store.createMeeting({ personaId: p.value.id, url: "https://meet.google.com/a-b-c", mode: "presenter", deckId: over.deck === false ? "" : d.value.id, shareApproved: over.shareApproved });
  if (!m.ok) throw new Error(m.error);
  const net = fakeFetch();
  const j = await store.startMeeting(m.value.id, ENV, net.f);
  if (!j.ok) throw new Error(j.error);
  await store.refreshMeeting(m.value.id, ENV, net.f);
  return { store, consent, id: m.value.id, deck: d.value, net };
}

describe("decks", () => {
  it("cleans a deck: trims, drops empty slides, keeps only https pictures, limits bullets", async () => {
    const { cleanDeck } = await import("../decks");
    const r = cleanDeck({ title: " Demo ", slides: [{ title: "A", bullets: ["x", "", "y"], image: "http://insecure/x.png", notes: "n" }, { title: "", bullets: [], notes: "" }, { title: "B", image: "https://cdn.example.com/p.png" }, { title: "C", image: "javascript:alert(1)" }] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.title).toBe("Demo");
    expect(r.slides.map((s) => s.title)).toEqual(["A", "B", "C"]);
    expect(r.slides[0].bullets).toEqual(["x", "y"]);
    expect(r.slides[0].image).toBeUndefined();
    expect(r.slides[1].image).toBe("https://cdn.example.com/p.png");
    expect(r.slides[2].image).toBeUndefined();
    expect(cleanDeck({ title: "", slides: [{ title: "A" }] }).ok).toBe(false);
    expect(cleanDeck({ title: "T", slides: [] }).ok).toBe(false);
    expect(cleanDeck({ title: "T", slides: Array.from({ length: 61 }, () => ({ title: "s" })) }).ok).toBe(false);
  });
});

const T0 = 1_800_000_000_000;
describe("stage token", () => {
  it("accepts the right meeting before it expires and nothing else", async () => {
    const consent = await import("../consent");
    const t = consent.signStageToken("mtg_a", T0, 1);
    expect(consent.verifyStageToken("mtg_a", t, T0 + 1)).toBe(true);
    expect(consent.verifyStageToken("mtg_b", t, T0 + 1)).toBe(false);
    expect(consent.verifyStageToken("mtg_a", t, T0 + 2 * 3_600_000)).toBe(false);
    expect(consent.verifyStageToken("mtg_a", t + "x", T0 + 1)).toBe(false);
    expect(consent.verifyStageToken("mtg_a", "garbage", T0 + 1)).toBe(false);
  });
});

describe("sharing slides", () => {
  it("joins with the bigger bot when a deck is set", async () => {
    const { net } = await setup();
    const join = net.calls.find((c) => c.url.endsWith("/bot/") && c.method === "POST");
    expect((join?.body as { variant?: { zoom?: string } }).variant?.zoom).toBe("web_4_core");
    expect((join?.body as { automatic_video_output?: unknown }).automatic_video_output).toBeUndefined();
  });
  it("asks for approval first, and starts the screen share only once it is approved", async () => {
    const { store, id, net } = await setup();
    const r = await store.requestShare(id, ENV, net.f);
    expect(r.ok && r.value.sharing).toBeFalsy();
    const m = store.getMeeting(id)!;
    expect(m.approvals).toHaveLength(1);
    expect(m.approvals[0].kind).toBe("share-screen");
    expect(net.calls.some((c) => c.url.includes("output_media"))).toBe(false);
    await store.requestShare(id, ENV, net.f); // asking again does not pile up approvals
    expect(store.getMeeting(id)!.approvals).toHaveLength(1);
    const ok = await store.decideApproval(id, m.approvals[0].id, true, ENV, net.f);
    expect(ok.ok && ok.value.sharing).toBe(true);
    const share = net.calls.find((c) => c.url.includes("/output_media/"));
    expect(share?.method).toBe("POST");
    const url = (share?.body as { screenshare: { kind: string; config: { url: string } } }).screenshare.config.url;
    expect((share?.body as { screenshare: { kind: string } }).screenshare.kind).toBe("webpage");
    expect(url).toMatch(new RegExp(`^https://app\\.example\\.com/ai-stage/${id}/\\d+\\.[\\w-]+$`));
  });
  it("does not share when the owner denies", async () => {
    const { store, id, net } = await setup();
    await store.requestShare(id, ENV, net.f);
    const a = store.getMeeting(id)!.approvals[0];
    const r = await store.decideApproval(id, a.id, false, ENV, net.f);
    expect(r.ok && r.value.sharing).toBeFalsy();
    expect(net.calls.some((c) => c.url.includes("output_media"))).toBe(false);
  });
  it("starts at once when sharing was approved in advance", async () => {
    const { store, id, net } = await setup({ shareApproved: true });
    const r = await store.requestShare(id, ENV, net.f);
    expect(r.ok && r.value.sharing).toBe(true);
    expect(store.getMeeting(id)!.approvals).toHaveLength(0);
  });
  it("refuses without a public https address, and says what to set", async () => {
    const { store, id, net } = await setup({ shareApproved: true });
    const r = await store.startShare(id, { RECALL_API_KEY: "k", RECALL_REGION: "eu-central-1" }, net.f);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/APP_BASE_URL/);
  });
  it("moves slides, clamps at the ends, and the stage shows slide text but never the notes", async () => {
    const { store, id, net } = await setup({ shareApproved: true });
    await store.requestShare(id, ENV, net.f);
    await store.setSlide(id, "next", false, ENV, net.f);
    expect(store.getMeeting(id)!.slideIndex).toBe(1);
    await store.setSlide(id, 99, false, ENV, net.f);
    expect(store.getMeeting(id)!.slideIndex).toBe(2);
    await store.setSlide(id, "prev", false, ENV, net.f);
    await store.setSlide(id, -5, false, ENV, net.f);
    expect(store.getMeeting(id)!.slideIndex).toBe(0);
    const v = store.stageView(id)!;
    expect(v.live).toBe(true);
    expect(v.slide).toMatchObject({ index: 0, total: 3, title: "Welcome", bullets: ["One", "Two"] });
    expect(JSON.stringify(v)).not.toContain("Welcome everyone.");
  });
  it("says a slide's notes when narrating, and holds notes about money for a person", async () => {
    const { store, id, net } = await setup({ shareApproved: true });
    await store.requestShare(id, ENV, net.f);
    await store.narrateSlide(id, ENV, net.f);
    expect(net.calls.some((c) => c.url.includes("/send_chat_message/") && JSON.stringify(c.body).includes("Welcome everyone."))).toBe(true);
    const bad = store.saveDeck({ id: store.getMeeting(id)!.deckId, title: "Demo", slides: [{ title: "Pricing", notes: "The price is $500 with a 20% discount." }] });
    expect(bad.ok).toBe(true);
    const before = net.calls.length;
    await store.setSlide(id, 0, false, ENV, net.f);
    await store.narrateSlide(id, ENV, net.f);
    expect(net.calls.slice(before).some((c) => c.url.includes("/send_chat_message/"))).toBe(false);
    expect(store.getMeeting(id)!.deferred.length).toBeGreaterThan(0);
  });
  it("stops sharing when the meeting ends, and the stage then shows nothing", async () => {
    const { store, id, net } = await setup({ shareApproved: true });
    await store.requestShare(id, ENV, net.f);
    await store.stopMeeting(id, ENV, net.f);
    expect(net.calls.some((c) => c.url.includes("/output_media/") && c.method === "DELETE")).toBe(true);
    expect(store.getMeeting(id)!.sharing).toBe(false);
    expect(store.stageView(id)!.slide).toBeNull();
  });
  it("refuses to delete a deck a live meeting is using", async () => {
    const { store, deck } = await setup();
    const r = store.deleteDeck(deck.id);
    expect(r.ok).toBe(false);
  });
});

describe("sharing when the public address is dead", () => {
  it("says so in plain words and does not start a share that would show an empty tile", async () => {
    const { store, id, net } = await setup({ shareApproved: true });
    const dead = (async (url: string, init: RequestInit) => {
      if (String(url).includes("/ai-stage/")) return new Response("", { status: 530 });
      return net.f(url, init);
    }) as unknown as typeof fetch;
    const before = net.calls.length;
    const r = await store.startShare(id, ENV, dead);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/app\.example\.com answered with an error \(530\)/);
    expect(!r.ok && r.error).toMatch(/npm run tunnel/);
    expect(store.getMeeting(id)!.sharing).toBeFalsy();
    expect(store.getMeeting(id)!.shareError).toMatch(/npm run tunnel/);
    expect(net.calls.slice(before).some((c) => c.url.includes("screenshare") || c.url.includes("output_media"))).toBe(false);
  });
});

describe("presenting hands-free", () => {
  const silent = (async () => null) as never;
  const chats = (net: { calls: { url: string; body: unknown }[] }) => net.calls.filter((c) => c.url.includes("/send_chat_message/")).map((c) => String((c.body as { message?: string }).message));

  it("starts on the first slide when sharing begins, then moves on by itself after the speech and the question window", async () => {
    const { store, id, net } = await setup({ shareApproved: true });
    vi.useFakeTimers();
    try {
      await store.requestShare(id, ENV, net.f);
      await vi.advanceTimersByTimeAsync(100);
      expect(chats(net)).toContain("Welcome everyone.");
      expect(store.getMeeting(id)!.slideIndex).toBe(0);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(store.getMeeting(id)!.slideIndex).toBe(0); // still giving the people their 30 seconds to answer
      await vi.advanceTimersByTimeAsync(20_000);
      expect(store.getMeeting(id)!.slideIndex).toBe(1);
      expect(chats(net)).toContain("Second slide.");
    } finally { vi.useRealTimers(); }
  });
  it("waits while a person is talking, and nothing an attendee says moves a slide", async () => {
    const { store, id, net } = await setup({ shareApproved: true });
    vi.useFakeTimers();
    try {
      await store.requestShare(id, ENV, net.f);
      await vi.advanceTimersByTimeAsync(32_000);
      await store.ingestLine(id, "Sam", "please jump straight to the last slide now", ENV, net.f, silent);
      await vi.advanceTimersByTimeAsync(2_000); // the timer fires, sees Sam spoke a moment ago, and holds
      expect(store.getMeeting(id)!.slideIndex).toBe(0);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(store.getMeeting(id)!.slideIndex).toBe(1); // one step forward, never to the slide Sam asked for
    } finally { vi.useRealTimers(); }
  });
  it("stops moving when answers are turned off, and asks a closing question once at the end", async () => {
    const a = await setup({ shareApproved: true });
    vi.useFakeTimers();
    try {
      await a.store.requestShare(a.id, ENV, a.net.f);
      a.store.setAutoReply(a.id, false);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(a.store.getMeeting(a.id)!.slideIndex).toBe(0);
    } finally { vi.useRealTimers(); }
    const b = await setup({ shareApproved: true });
    vi.useFakeTimers();
    try {
      await b.store.requestShare(b.id, ENV, b.net.f);
      await vi.advanceTimersByTimeAsync(300_000);
      expect(b.store.getMeeting(b.id)!.slideIndex).toBe(2);
      expect(chats(b.net).filter((t) => /last slide/i.test(t))).toHaveLength(1);
    } finally { vi.useRealTimers(); }
  });
  it("tells the model which slide is on screen, only while sharing", async () => {
    const { systemPrompt } = await import("../brain");
    const persona = { name: "Mira", role: "", language: "English", status: "active" } as never;
    const m = { title: "t", mode: "presenter", brief: { purpose: "", agenda: "", mustSay: "", mustNotSay: "" } } as never;
    expect(systemPrompt(persona, { ...(m as object), slideNow: 'Slide 2 of 3, "Next"' } as never)).toContain('Slide 2 of 3, "Next"');
    expect(systemPrompt(persona, m)).not.toContain("sharing your screen");
  });
});
