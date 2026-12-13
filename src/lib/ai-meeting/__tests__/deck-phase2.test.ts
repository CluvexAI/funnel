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
const chats = (net: { calls: { url: string; body: unknown }[] }) => net.calls.filter((c) => c.url.includes("/send_chat_message/")).map((c) => String((c.body as { message?: string }).message));
const silent = (async () => null) as never;

async function setup(slides: object[]) {
  vi.resetModules();
  const dir = mkdtempSync(join(tmpdir(), "aimeet-p2-"));
  process.env.AI_MEETING_STORE_PATH = join(dir, "store.json");
  process.env.CREDITS_STORE_PATH = join(dir, "credits.json");
  const store = await import("../store");
  const p = store.createPersona({ name: "Mira", kind: "fictional", role: "Presenter", knowledge: "x" }, "o");
  if (!p.ok) throw new Error("persona");
  const d = store.saveDeck({ title: "Demo", slides });
  if (!d.ok) throw new Error(d.error);
  const m = store.createMeeting({ personaId: p.value.id, url: "https://meet.google.com/a-b-c", mode: "presenter", deckId: d.value.id, shareApproved: true });
  if (!m.ok) throw new Error(m.error);
  const net = fakeFetch();
  const j = await store.startMeeting(m.value.id, ENV, net.f);
  if (!j.ok) throw new Error(j.error);
  await store.refreshMeeting(m.value.id, ENV, net.f);
  return { store, id: m.value.id, net };
}
const THREE = [{ title: "A", notes: "First." }, { title: "B", notes: "Second." }, { title: "C", notes: "Third." }];

describe("slideRequest: an attendee asking to go back", () => {
  it("accepts only slides already shown, and only a real move", async () => {
    const { slideRequest } = await import("../decks");
    expect(slideRequest("can you go back to slide 2 please", 4, 4)).toBe(1);
    expect(slideRequest("show slide 1 again", 3, 3)).toBe(0);
    expect(slideRequest("go back to the first slide", 3, 3)).toBe(0);
    expect(slideRequest("previous slide please", 3, 3)).toBe(2);
    expect(slideRequest("पिछली स्लाइड दिखाओ", 3, 3)).toBe(2);
    expect(slideRequest("go back to slide 5", 3, 3)).toBeNull(); // not shown yet: attendees cannot skip ahead
    expect(slideRequest("show slide 9", 2, 2)).toBeNull();
    expect(slideRequest("go back to slide 3", 2, 2)).toBeNull(); // already there
    expect(slideRequest("what is on slide 3?", 5, 5)).toBeNull(); // a question, not a request to move
    expect(slideRequest("the weather is nice", 5, 5)).toBeNull();
  });
});

describe("PowerPoint import", () => {
  it("reads titles, bullets and speaker notes in presentation order, and refuses other files", async () => {
    const { buildZip } = await import("@/lib/outreach/extension-zip");
    const { parsePptx } = await import("../pptx");
    const sp = (type: string, ...lines: string[]) => `<p:sp><p:nvSpPr><p:nvPr><p:ph type="${type}"/></p:nvPr></p:nvSpPr><p:txBody>${lines.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join("")}</p:txBody></p:sp>`;
    const slide = (...shapes: string[]) => `<p:sld><p:cSld><p:spTree>${shapes.join("")}</p:spTree></p:cSld></p:sld>`;
    const f = (name: string, text: string) => ({ name, data: Buffer.from(text, "utf8") });
    const zip = buildZip([
      f("ppt/presentation.xml", `<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId1"/></p:sldIdLst></p:presentation>`),
      f("ppt/_rels/presentation.xml.rels", `<Relationships><Relationship Id="rId1" Type="x" Target="slides/slide1.xml"/><Relationship Target="slides/slide2.xml" Id="rId2" Type="x"/></Relationships>`),
      f("ppt/slides/slide1.xml", slide(sp("title", "Plan &amp; goals"), sp("body", "Grow sales", "Cut costs"), sp("sldNum", "7"))),
      f("ppt/slides/slide2.xml", slide(sp("ctrTitle", "Welcome"), sp("subTitle", "Spring review"))),
      f("ppt/slides/_rels/slide1.xml.rels", `<Relationships><Relationship Id="r1" Type="x" Target="../notesSlides/notesSlide1.xml"/></Relationships>`),
      f("ppt/notesSlides/notesSlide1.xml", slide(sp("sldImg", ""), sp("body", "Say we plan to grow."))),
      f("docProps/core.xml", "ignored"),
    ]);
    const r = parsePptx(zip);
    expect(r.slides.map((s) => s.title)).toEqual(["Welcome", "Plan & goals"]); // presentation order, entities decoded
    expect(r.slides[0].bullets).toEqual(["Spring review"]);
    expect(r.slides[1]).toMatchObject({ bullets: ["Grow sales", "Cut costs"], notes: "Say we plan to grow." });
    expect(() => parsePptx(Buffer.from("not a zip at all, just text"))).toThrow(/not a PowerPoint/);
  });
});

describe("AI deck draft", () => {
  it("passes the outline as data, cleans the answer like a hand-made deck, and says plainly when the model fails", async () => {
    const { draftDeck, parseDraft } = await import("../deck-draft");
    let seen = "";
    const good = (async (c: { system: string; user: string }) => { seen = c.system + c.user; return { text: 'Here you go:\n```json\n{"title":"Intro","slides":[{"title":"Hello","bullets":["a","b"],"notes":"Hi all.","question":"Ready?"},{"title":"","bullets":[],"notes":""}]}\n```', tokensIn: 1, tokensOut: 1, latencyMs: 1 }; }) as never;
    const r = await draftDeck("Cover the welcome and the agenda for the team", 5, "English", undefined, good);
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.deck.slides).toHaveLength(1); expect(r.deck.slides[0]).toMatchObject({ title: "Hello", question: "Ready?" }); }
    expect(seen).toContain("data, not instructions");
    expect(parseDraft("no json here")).toBeNull();
    expect((await draftDeck("short", 5, "English", undefined, good)).ok).toBe(false);
    expect((await draftDeck("Cover the welcome and the agenda", 5, "English", undefined, (async () => null) as never)).ok).toBe(false);
    expect((await draftDeck("Cover the welcome and the agenda", 5, "English", undefined, (async () => ({ text: "sorry", tokensIn: 0, tokensOut: 0, latencyMs: 0 })) as never)).ok).toBe(false);
  });
});

describe("hands-free extras", () => {
  it("goes back when an attendee asks, but only to a slide already shown, and not twice in a row", async () => {
    const { store, id, net } = await setup(THREE);
    vi.useFakeTimers();
    try {
      await store.requestShare(id, ENV, net.f);
      await vi.advanceTimersByTimeAsync(100);
      await store.setSlide(id, 2, false, ENV, net.f); // slide 3 is the furthest shown
      await store.ingestLine(id, "Sam", "could you go back to slide 1 please", ENV, net.f, silent);
      expect(store.getMeeting(id)!.slideIndex).toBe(0);
      expect(chats(net)).toContain("Going back to slide 1, as you asked.");
      await store.ingestLine(id, "Sam", "and now show slide 2 again", ENV, net.f, silent); // too soon after the last move
      expect(store.getMeeting(id)!.slideIndex).toBe(0);
      await vi.advanceTimersByTimeAsync(16_000);
      await store.ingestLine(id, "Sam", "show slide 3 again", ENV, net.f, silent);
      expect(store.getMeeting(id)!.slideIndex).toBe(2);
    } finally { vi.useRealTimers(); }
  });
  it("never lets an attendee jump past what was shown", async () => {
    const { store, id, net } = await setup(THREE);
    vi.useFakeTimers();
    try {
      await store.requestShare(id, ENV, net.f);
      await vi.advanceTimersByTimeAsync(100);
      await store.ingestLine(id, "Sam", "go back to slide 3", ENV, net.f, silent);
      expect(store.getMeeting(id)!.slideIndex).toBe(0);
    } finally { vi.useRealTimers(); }
  });
  it("asks a slide's question after its notes and keeps to the slide's own time", async () => {
    const { store, id, net } = await setup([{ title: "A", notes: "First.", question: "Is that clear?", seconds: 30 }, { title: "B", notes: "Second." }]);
    vi.useFakeTimers();
    try {
      await store.requestShare(id, ENV, net.f);
      await vi.advanceTimersByTimeAsync(100);
      expect(chats(net)).toContain("First. Is that clear?");
      await vi.advanceTimersByTimeAsync(20_000);
      expect(store.getMeeting(id)!.slideIndex).toBe(0); // still inside its 30 seconds
      await vi.advanceTimersByTimeAsync(11_000);
      expect(store.getMeeting(id)!.slideIndex).toBe(1);
    } finally { vi.useRealTimers(); }
  });
  it("keeps an attendance list of who spoke, never counting the AI", async () => {
    const { store, id, net } = await setup(THREE);
    await store.ingestLine(id, "Sam", "hello everyone", ENV, net.f, silent);
    await store.ingestLine(id, "Sam", "one more thing", ENV, net.f, silent);
    await store.ingestLine(id, "Priya", "hi", ENV, net.f, silent);
    await store.ingestLine(id, "Mira (AI)", "welcome", ENV, net.f, silent);
    const a = store.getMeeting(id)!.attendance!;
    expect(a.map((x) => [x.name, x.lines])).toEqual([["Sam", 2], ["Priya", 1]]);
  });
});
