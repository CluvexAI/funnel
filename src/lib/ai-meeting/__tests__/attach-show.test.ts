import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

async function load() {
  vi.resetModules();
  const dir = mkdtempSync(join(tmpdir(), "aimeet-attach-"));
  process.env.AI_MEETING_STORE_PATH = join(dir, "store.json");
  process.env.AI_MEETING_DEMOS_PATH = join(dir, "demos.json"); // its own demos file, so these test demos never reach the real list
  const store = await import("../store");
  const persona = store.createPersona({ name: "Mira", kind: "fictional", defaultMode: "presenter" }, "o");
  if (!persona.ok) throw new Error("persona");
  store.updatePersona(persona.value.id, { draft: false }, "o");
  const demo = store.saveDemo({ title: "Webzy", startUrl: "https://example.com", steps: [{ id: "", action: "say", say: "Welcome" }] } as never);
  if (!demo.ok) throw new Error("demo: " + demo.error);
  const meet = (more: object = {}) => {
    const r = store.createMeeting({ personaId: persona.value.id, title: "Call", inHouse: true, mode: "presenter", ...more } as never);
    if (!r.ok) throw new Error("meeting: " + r.error);
    return r.value;
  };
  return { store, demoId: demo.value.id, meet };
}

describe("adding a saved demo to a meeting that already exists", () => {
  it("attaches the demo, ready to start, with the approval choice kept", async () => {
    const { store, demoId, meet } = await load();
    const m = meet();
    expect(m.demoId).toBeUndefined();
    const r = store.attachShow(m.id, { demoId, shareApproved: true });
    expect(r.ok && r.value.demoId).toBe(demoId);
    expect(r.ok && r.value.demo).toEqual({ state: "idle", step: 0 });
    expect(r.ok && r.value.shareApproved).toBe(true);
    expect(store.getMeeting(m.id)?.demoId).toBe(demoId);
  });

  it("takes it off again when neither is given", async () => {
    const { store, demoId, meet } = await load();
    const m = meet({ demoId });
    expect(m.demoId).toBe(demoId);
    const r = store.attachShow(m.id, {});
    expect(r.ok && r.value.demoId).toBeUndefined();
    expect(r.ok && r.value.demo).toBeUndefined();
  });

  it("refuses a demo that is gone, both slides and a demo, a finished meeting and a non-presenter meeting", async () => {
    const { store, demoId, meet } = await load();
    const m = meet();
    expect(store.attachShow(m.id, { demoId: "demo_nope" }).ok).toBe(false);
    expect(store.attachShow(m.id, { demoId, deckId: "deck_x" }).ok).toBe(false);
    expect(store.attachShow("mtg_missing", { demoId })).toMatchObject({ ok: false, status: 404 });
    const attend = meet({ mode: "attend" });
    const noPresent = store.attachShow(attend.id, { demoId });
    expect(!noPresent.ok && noPresent.error).toMatch(/Presenter/);
  });

  it("refuses a Meet call the bot already joined, because it has no screen sharing", async () => {
    const { store, demoId, meet } = await load();
    const m = meet({ inHouse: false, url: "https://meet.google.com/abc-defg-hij" });
    const db = JSON.parse((await import("node:fs")).readFileSync(process.env.AI_MEETING_STORE_PATH!, "utf8"));
    db.meetings.find((x: { id: string }) => x.id === m.id).botId = "bot_1";
    (await import("node:fs")).writeFileSync(process.env.AI_MEETING_STORE_PATH!, JSON.stringify(db));
    vi.resetModules();
    const again = await import("../store");
    const r = again.attachShow(m.id, { demoId });
    expect(!r.ok && r.error).toMatch(/without screen sharing/);
    void store;
  });
});

describe("a Test room rehearsal", () => {
  it("is a short Cluvex-room meeting flagged as a test, with the demo attached and share pre-approved", async () => {
    const { store, demoId, meet } = await load();
    const m = meet({ test: true, demoId, shareApproved: true, durationMin: 240 });
    expect(m.test).toBe(true);
    expect(m.platform).toBe("cluvex");
    expect(m.durationMin).toBe(store.TEST_MAX_MIN);
    expect(m.demoId).toBe(demoId);
    expect(m.shareApproved).toBe(true);
    expect(meet({}).test).toBeUndefined();
  });

  it("must run in a Cluvex room, never in an outside call", async () => {
    const { store } = await load();
    const made = store.createPersona({ name: "Nina", kind: "fictional", defaultMode: "presenter" }, "o");
    if (!made.ok) throw new Error("persona");
    store.updatePersona(made.value.id, { draft: false }, "o");
    const r = store.createMeeting({ personaId: made.value.id, title: "x", url: "https://meet.google.com/abc-defg-hij", mode: "presenter", test: true } as never);
    expect(!r.ok && r.error).toMatch(/Cluvex room/);
  });

  it("starts at once in the room and opens it for the attendee", async () => {
    const { store, meet } = await load();
    const m = meet({ test: true });
    const started = await store.startMeeting(m.id);
    expect(started.ok && started.value.state).toBe("live");
    expect(started.ok && started.value.botId).toMatch(/^room_/);
    const link = store.roomLink(m.id, "http://localhost:3000");
    expect(link).toMatch(/\/room\/mtg_/);
    await store.stopMeeting(m.id);
  });

  it("remembers which browser the demo should run in for this rehearsal, only for a demo and only a known one", async () => {
    const { demoId, meet } = await load();
    expect(meet({ test: true, demoId, demoBrowser: "openmausbot" }).demoBrowser).toBe("openmausbot");
    expect(meet({ test: true, demoId, demoBrowser: "firefox" }).demoBrowser).toBeUndefined();
    expect(meet({ test: true, demoBrowser: "openmausbot" }).demoBrowser).toBeUndefined();
  });

  it("makes its room link from the address you are on, not the public tunnel", async () => {
    const { store, meet } = await load();
    const m = meet({ test: true });
    const tunnel = { MEETING_WEBHOOK_BASE_URL: "https://old-tunnel.trycloudflare.com" };
    expect(store.roomLink(m.id, "http://localhost:3000", tunnel)).toMatch(/^https:\/\/old-tunnel\.trycloudflare\.com\/room\//);
    expect(store.roomLink(m.id, "http://localhost:3000", { MEETING_WEBHOOK_BASE_URL: "" })).toMatch(/^http:\/\/localhost:3000\/room\//);
  });

  it("takes the browser chosen for the meeting, else the demo's own, else OpenMausBot when it is set up, else the built-in one", async () => {
    const { store } = await load();
    const withKey = { OPENMAUSBOT_DEMO_KEY: "k", OPENMAUSBOT_DEMO_URL: "http://127.0.0.1:8812" };
    expect(store.demoBrowserOf({ demoBrowser: "playwright" }, { browser: "openmausbot" }, withKey)).toEqual({ kind: "playwright", auto: false });
    expect(store.demoBrowserOf({}, { browser: "playwright" }, withKey)).toEqual({ kind: "playwright", auto: false });
    expect(store.demoBrowserOf({}, { browser: "openmausbot" }, {})).toEqual({ kind: "openmausbot", auto: false });
    expect(store.demoBrowserOf({}, {}, withKey)).toEqual({ kind: "openmausbot", auto: true });
    expect(store.demoBrowserOf({}, {}, {})).toEqual({ kind: "playwright", auto: true });
  });

  it("keeps an explicit built-in choice on a saved demo, and 'automatic' saves no choice", async () => {
    const { store } = await load();
    const mk = (browser?: string) => store.saveDemo({ title: `Demo ${browser}`, startUrl: "https://example.com", steps: [{ id: "", action: "say", say: "Hi" }], ...(browser ? { browser } : {}) } as never);
    const a = mk("playwright"), b = mk("openmausbot"), c = mk("auto"), d = mk();
    expect(a.ok && a.value.browser).toBe("playwright");
    expect(b.ok && b.value.browser).toBe("openmausbot");
    expect(c.ok && c.value.browser).toBeUndefined();
    expect(d.ok && d.value.browser).toBeUndefined();
    expect(store.saveDemo({ title: "x", startUrl: "https://example.com", steps: [{ id: "", action: "say", say: "Hi" }], browser: "firefox" } as never).ok).toBe(false);
  });

  it("changes the browser when a demo is attached to an existing meeting", async () => {
    const { store, demoId, meet } = await load();
    const m = meet();
    const r = store.attachShow(m.id, { demoId, demoBrowser: "openmausbot" });
    expect(r.ok && r.value.demoBrowser).toBe("openmausbot");
    const again = store.attachShow(m.id, { demoId });
    expect(again.ok && again.value.demoBrowser).toBeUndefined();
  });
});

describe("starting a meeting that is over, to show the demo again", () => {
  it("opens the room again and puts the demo back at the start", async () => {
    const { store, demoId, meet } = await load();
    const m = meet({ demoId, shareApproved: true });
    await store.startMeeting(m.id);
    const db = JSON.parse((await import("node:fs")).readFileSync(process.env.AI_MEETING_STORE_PATH!, "utf8"));
    const row = db.meetings.find((x: { id: string }) => x.id === m.id);
    row.state = "ended"; row.demo = { state: "done", step: 2 }; row.shareError = "old problem";
    (await import("node:fs")).writeFileSync(process.env.AI_MEETING_STORE_PATH!, JSON.stringify(db));
    vi.resetModules();
    const again = await import("../store");
    const r = await again.startMeeting(m.id);
    expect(r.ok && r.value.state).toBe("live");
    expect(r.ok && r.value.demo).toEqual({ state: "idle", step: 0 });
    expect(r.ok && r.value.shareError).toBeUndefined();
    expect(again.roomLink(m.id, "http://localhost:3000", {})).toMatch(/\/room\//);
    await again.stopMeeting(m.id);
  });
  it("still refuses to start a meeting the AI is already in", async () => {
    const { store, meet } = await load();
    const m = meet();
    await store.startMeeting(m.id);
    const second = await store.startMeeting(m.id);
    expect(second.ok).toBe(false);
    await store.stopMeeting(m.id);
  });
});

describe("choosing the browser on the Live tab", () => {
  it("sets it, clears it for automatic, and refuses an unknown one, a meeting with no demo, or a running demo", async () => {
    const { store, demoId, meet } = await load();
    const m = meet({ demoId });
    expect(store.setDemoBrowser(m.id, "openmausbot")).toMatchObject({ ok: true, value: { demoBrowser: "openmausbot" } });
    expect(store.setDemoBrowser(m.id, "playwright")).toMatchObject({ ok: true, value: { demoBrowser: "playwright" } });
    const auto = store.setDemoBrowser(m.id, "");
    expect(auto.ok && auto.value.demoBrowser).toBeUndefined();
    expect(store.setDemoBrowser(m.id, "firefox").ok).toBe(false);
    expect(store.setDemoBrowser(meet().id, "openmausbot").ok).toBe(false); // no demo on that meeting
    expect(store.setDemoBrowser("mtg_missing", "openmausbot")).toMatchObject({ ok: false, status: 404 });
    const db = JSON.parse((await import("node:fs")).readFileSync(process.env.AI_MEETING_STORE_PATH!, "utf8"));
    db.meetings.find((x: { id: string }) => x.id === m.id).demo = { state: "running", step: 1 };
    (await import("node:fs")).writeFileSync(process.env.AI_MEETING_STORE_PATH!, JSON.stringify(db));
    vi.resetModules();
    const again = await import("../store");
    expect(again.setDemoBrowser(m.id, "openmausbot").ok).toBe(false);
  });
  it("never sends a second bot into a call that another meeting already joined", async () => {
    const { meet } = await load();
    const first = meet({ inHouse: false, url: "https://meet.google.com/abc-defg-hij" });
    const second = meet({ inHouse: false, url: "https://meet.google.com/abc-defg-hij?hs=49" });
    const fs = await import("node:fs");
    const db = JSON.parse(fs.readFileSync(process.env.AI_MEETING_STORE_PATH!, "utf8"));
    db.meetings.find((x: { id: string }) => x.id === first.id).state = "live";
    fs.writeFileSync(process.env.AI_MEETING_STORE_PATH!, JSON.stringify(db));
    vi.resetModules();
    const again = await import("../store");
    const r = await again.startMeeting(second.id, {} as never, (async () => { throw new Error("must not call out"); }) as never);
    expect(!r.ok && r.error).toMatch(/already has an AI in this call/);
  });
});
