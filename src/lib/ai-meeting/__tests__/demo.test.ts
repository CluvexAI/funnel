import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { cleanDemo, demoLine, httpsUrl, privateAddress, publicHostName, sameSite, siteOf } from "../demos";
import type { DemoRunner } from "../demo-runner";
import type { DemoStep } from "../types";

vi.setConfig({ testTimeout: 60_000 }); // the first test imports the whole store, which is slow on a small machine
const ENV = {} as Record<string, string | undefined>;
const noNet = () => { const calls: string[] = []; return { calls, f: (async (url: string, init?: { body?: string }) => { calls.push(`${url} ${init?.body ?? ""}`); return new Response("{}"); }) as unknown as typeof fetch }; };

describe("demo addresses", () => {
  it("refuses addresses that only exist inside a network", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.1", "192.168.1.5", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "198.18.0.1", "224.0.0.1"]) expect(privateAddress(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "93.184.216.34", "172.32.0.1", "192.0.43.8", "2606:4700::1111"]) expect(privateAddress(ip), ip).toBe(false);
  });
  it("accepts public https names only", () => {
    expect(httpsUrl("https://demo.example.com/start")).not.toBeNull();
    for (const bad of ["http://example.com", "https://localhost", "https://app.localhost", "https://intranet", "https://x.internal", "https://127.0.0.1", "https://192.168.1.1", "https://user:pw@example.com", "javascript:alert(1)", "", "not a url"]) expect(httpsUrl(bad), bad).toBeNull();
    expect(publicHostName("localhost", { DEMO_ALLOW_PRIVATE: "1" })).toBe(true);
  });
  it("treats subdomains of one site as the same site", () => {
    expect(siteOf("app.example.com")).toBe("example.com");
    expect(sameSite("app.example.com", "www.example.com")).toBe(true);
    expect(sameSite("example.com", "evil.com")).toBe(false);
  });
});

describe("cleaning a demo", () => {
  const ok = { title: " Tour ", startUrl: "https://demo.example.com", steps: [{ action: "say", say: "Welcome" }, { action: "click", target: "Sign in" }, { action: "type", target: "Email", value: "demo@example.com" }, { action: "press", value: "Enter" }, { action: "scroll", value: "600" }, { action: "wait" }, { action: "goto", value: "https://www.example.com/pricing" }] };
  it("keeps a good script, fills defaults and gives every step an id", () => {
    const r = cleanDemo(ok);
    if (!r.ok) throw new Error(r.error);
    expect(r.title).toBe("Tour");
    expect(r.steps).toHaveLength(7);
    expect(r.steps[0]).toMatchObject({ action: "say", say: "Welcome" });
    expect(new Set(r.steps.map((s) => s.id)).size).toBe(7);
    expect(r.steps[5]).toMatchObject({ action: "wait", value: "1500" });
  });
  it("refuses what cannot work, with the step number", () => {
    const bad = (steps: unknown[], extra: object = {}) => cleanDemo({ ...ok, steps, ...extra });
    expect(bad([{ action: "say" }])).toMatchObject({ ok: false, error: expect.stringContaining("Step 1") });
    expect(bad([{ action: "click" }])).toMatchObject({ ok: false });
    expect(bad([{ action: "type", target: "x" }])).toMatchObject({ ok: false });
    expect(bad([{ action: "press", value: "Delete" }])).toMatchObject({ ok: false });
    expect(bad([{ action: "scroll", value: "99999" }])).toMatchObject({ ok: false });
    expect(bad([{ action: "wait", value: "5" }])).toMatchObject({ ok: false });
    expect(bad([{ action: "goto", value: "https://evil.com/x" }])).toMatchObject({ ok: false, error: expect.stringContaining("same site") });
    expect(bad([{ action: "fly" }])).toMatchObject({ ok: false });
    expect(bad([])).toMatchObject({ ok: false });
    expect(bad(Array.from({ length: 41 }, () => ({ action: "say", say: "x" })))).toMatchObject({ ok: false });
    expect(bad(ok.steps, { startUrl: "https://localhost" })).toMatchObject({ ok: false });
    expect(bad(ok.steps, { title: "  " })).toMatchObject({ ok: false });
  });
  it("describes a step for the model", () => {
    const r = cleanDemo(ok);
    if (!r.ok) throw new Error(r.error);
    expect(demoLine({ title: "Tour", steps: r.steps }, 1)).toContain('clicking "Sign in"');
    expect(demoLine({ title: "Tour", steps: r.steps }, 99)).toContain("step 7 of 7");
  });
});

/** A browser that is not a browser: records what it was asked, fails the steps it is told to. */
interface World { loginForm: boolean; blocker: "captcha" | "code" | null; signedOutHint: boolean; loginOk: boolean; afterStep?: (s: DemoStep) => void }
function fakeRunner(failOn: (s: DemoStep) => boolean = () => false, world: Partial<World> = {}) {
  const log: string[] = [];
  const open = new Set<string>();
  const w: World = { loginForm: false, blocker: null, signedOutHint: false, loginOk: true, ...world };
  const creds: { username: string; password: string }[] = [];
  const r: DemoRunner = {
    inspect: async (id) => (open.has(id) ? { url: "https://demo.example.com/", title: "Welcome", loginForm: w.loginForm, blocker: w.blocker, signedOutHint: w.signedOutHint } : null),
    login: async (_id, who) => { log.push("login"); creds.push(who); if (!w.loginOk) return { ok: false, error: "nope" }; w.loginForm = false; return { ok: true }; },
    open: async (id, url) => { log.push(`open ${url}`); open.add(id); return { ok: true }; },
    step: async (_id, s) => { log.push(`step ${s.action} ${s.target ?? s.value ?? ""}`.trim()); const bad = failOn(s); w.afterStep?.(s); return bad ? { ok: false, error: "Could not find it on the page." } : { ok: true }; },
    frame: async () => null,
    latest: (id) => (open.has(id) ? { seq: 1, bytes: Buffer.from("jpegbytes") } : null),
    page: (id) => (open.has(id) ? { title: "Welcome", url: "https://demo.example.com/" } : null),
    has: (id) => open.has(id),
    thumb: async (id) => (open.has(id) ? Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]) : null),
    close: async (id) => { log.push("close"); open.delete(id); },
  };
  return { r, log, open, w, creds };
}

async function setup(runner: DemoRunner, steps?: unknown[], login?: { username: string; password: string }) {
  vi.resetModules();
  const dir = mkdtempSync(join(tmpdir(), "aimeet-demo-"));
  process.env.AI_MEETING_STORE_PATH = join(dir, "store.json");
  process.env.CREDITS_STORE_PATH = join(dir, "credits.json");
  process.env.AI_MEETING_DEMOS_PATH = join(dir, "demos.json");
  process.env.AI_MEETING_MEDIA_DIR = join(dir, "media");
  const store = await import("../store");
  const room = await import("../room");
  store.setDemoRunner(runner, 0.001);
  const p = store.createPersona({ name: "Mira", kind: "fictional", role: "Presenter", knowledge: "We review every week." }, "o");
  if (!p.ok) throw new Error("persona");
  const d = store.saveDemo({ title: "Tour", startUrl: "https://demo.example.com", ...(login ? { login } : {}), steps: steps ?? [{ action: "say", say: "First we look at the dashboard." }, { action: "click", target: "Reports", say: "Now the reports." }, { action: "scroll", value: "400" }] });
  if (!d.ok) throw new Error(d.error);
  const m = store.createMeeting({ personaId: p.value.id, inHouse: true, mode: "presenter", demoId: d.value.id });
  if (!m.ok) throw new Error(m.error);
  const net = noNet();
  await store.startMeeting(m.value.id, ENV, net.f);
  return { store, room, id: m.value.id, demoId: d.value.id, net, personaId: p.value.id, file: process.env.AI_MEETING_STORE_PATH as string, demosFile: process.env.AI_MEETING_DEMOS_PATH as string };
}
const until = async (fn: () => boolean, ms = 3000) => { const end = Date.now() + ms; while (!fn() && Date.now() < end) await new Promise((r) => setTimeout(r, 10)); };

describe("a live demo in a Cluvex room", () => {
  it("runs the steps in order, narrates them, and finishes", async () => {
    const { r, log } = fakeRunner();
    const { store, id, net } = await setup(r);
    const s = await store.startDemo(id, ENV, net.f);
    expect(s.ok).toBe(true);
    await until(() => store.getMeeting(id)!.demo?.state === "done");
    expect(store.getMeeting(id)!.demo?.state).toBe("done");
    expect(log).toEqual(["open https://demo.example.com/", "step click Reports", "step scroll 400"]);
    const said = store.getMeeting(id)!.transcript.filter((l) => l.ai).map((l) => l.text);
    expect(said[0]).toContain("Tour");
    expect(said).toContain("First we look at the dashboard.");
    expect(said).toContain("Now the reports.");
    expect(said[said.length - 1]).toContain("end of the demo");
  });
  it("shows the demo to everyone in the room, then clears it", async () => {
    const { r } = fakeRunner();
    const { store, room, id, net } = await setup(r);
    const j = room.join(id, "Sam");
    if (!j.ok) throw new Error("join");
    await store.startDemo(id, ENV, net.f);
    await until(() => store.getMeeting(id)!.demo?.state === "done");
    const ev = (await room.poll(id, j.peer, 0, 0)).events.filter((e) => e.kind === "demo");
    expect(ev.length).toBeGreaterThan(1);
    expect(ev[0]).toMatchObject({ demo: { title: "Tour", total: 3 } });
    await store.stopDemo(id, ENV, net.f);
    expect((await room.poll(id, j.peer, 0, 0)).events.filter((e) => e.kind === "demo").pop()).toMatchObject({ demo: null });
  });
  it("still finishes when a browser in the room says it is speaking and never says it has stopped", async () => {
    const { r, log } = fakeRunner();
    const { store, room, id, net } = await setup(r);
    const j = room.join(id, "Sam");
    if (!j.ok) throw new Error("join");
    room.setSpeech(id, true); // stuck: no "done" report ever comes
    await store.startDemo(id, ENV, net.f);
    await until(() => store.getMeeting(id)!.demo?.state === "done", 8000);
    expect(store.getMeeting(id)!.demo?.state).toBe("done"); // the wait for the voice is capped, so the demo is never held for ever
    expect(log.filter((l) => l.startsWith("step")).length).toBe(2);
  });
  it("asks for 30 seconds to answer a question, and goes on at once when somebody answers, after the AI has replied", async () => {
    const { r, log } = fakeRunner();
    const { store, room, id, net } = await setup(r, [{ action: "say", say: "Does that make sense so far?" }, { action: "click", target: "Reports", say: "Now the reports." }]);
    const j = room.join(id, "Sam");
    if (!j.ok) throw new Error("join");
    await store.startDemo(id, ENV, net.f);
    await until(() => store.getMeeting(id)!.transcript.some((l) => l.text === "Does that make sense so far?"));
    expect(log.some((l) => l.startsWith("step click"))).toBe(false); // it has asked, and is waiting
    store.roomLine(id, "Sam", "Yes, go on please", false);
    await until(() => store.getMeeting(id)!.demo?.state === "done", 8000);
    expect(store.getMeeting(id)!.demo?.state).toBe("done");
    expect(log.some((l) => l.startsWith("step click"))).toBe(true);
  });
  it("tells a question from a statement", async () => {
    const { asksQuestion } = await import("../store");
    expect(asksQuestion("Does that make sense?")).toBe(true);
    expect(asksQuestion('Do you see it? ')).toBe(true);
    expect(asksQuestion("क्या आप समझ गए?")).toBe(true);
    expect(asksQuestion('He said "is it ready?"')).toBe(true);
    expect(asksQuestion("Now the reports.")).toBe(false);
    expect(asksQuestion("Ask me anything? Then we go on.")).toBe(false);
    const { ANSWER_WAIT_MS } = await import("../types");
    expect(ANSWER_WAIT_MS).toBe(30_000);
  });
  it("stops after three failed steps with a spoken apology, and closes the browser", async () => {
    const { r, log } = fakeRunner((s) => s.action !== "say");
    const { store, id, net } = await setup(r, [{ action: "click", target: "A" }, { action: "click", target: "B" }, { action: "click", target: "C" }, { action: "click", target: "D" }]);
    await store.startDemo(id, ENV, net.f);
    await until(() => store.getMeeting(id)!.demo?.state === "failed");
    const m = store.getMeeting(id)!;
    expect(m.demo?.state).toBe("failed");
    expect(m.demo?.error).toContain("Step 3");
    expect(log.filter((l) => l.startsWith("step"))).toHaveLength(3);
    expect(m.transcript.filter((l) => l.ai).pop()?.text).toContain("trouble");
  });
  it("pauses, resumes and stops, and closing it frees the browser", async () => {
    const { r, log, open } = fakeRunner();
    const { store, id, net } = await setup(r, [{ action: "wait", value: "200", say: "Look at the page for a moment, please." }, { action: "scroll", value: "300" }]);
    store.setDemoRunner(r, 1); // real pace so there is time to pause
    await store.startDemo(id, ENV, net.f);
    expect(store.pauseDemo(id, true)).toMatchObject({ ok: true });
    expect(store.getMeeting(id)!.demo?.state).toBe("paused");
    expect(store.pauseDemo(id, false)).toMatchObject({ ok: true });
    expect(store.getMeeting(id)!.demo?.state).toBe("running");
    const stop = await store.stopDemo(id, ENV, net.f);
    expect(stop.ok).toBe(true);
    expect(open.size).toBe(0);
    expect(log).toContain("close");
    expect(store.pauseDemo(id, true)).toMatchObject({ ok: false });
  });
  it("is closed when the meeting ends", async () => {
    const { r, open } = fakeRunner();
    const { store, id, net } = await setup(r, [{ action: "say", say: "Hello." }, { action: "wait", value: "200" }]);
    store.setDemoRunner(r, 1);
    await store.startDemo(id, ENV, net.f);
    expect(open.size).toBe(1);
    await store.stopMeeting(id, ENV, net.f, "done");
    expect(open.size).toBe(0);
  });
  it("tells the AI what step it is on and lets it see the same picture", async () => {
    const { r } = fakeRunner();
    const { store, id, net } = await setup(r, [{ action: "say", say: "Hello." }, { action: "wait", value: "200" }]);
    store.setDemoRunner(r, 1);
    await store.startDemo(id, ENV, net.f);
    const v = store.stageView(id)!;
    expect(v.demo).toMatchObject({ title: "Tour", total: 2 });
    expect(v.live).toBe(true);
    await store.stopDemo(id, ENV, net.f);
  });
  it("will not start without a demo, before the AI is in the call, or together with slides", async () => {
    const { r } = fakeRunner();
    const { store, id, net, demoId, personaId } = await setup(r);
    const plain = store.createMeeting({ personaId, inHouse: true, mode: "presenter" });
    if (!plain.ok) throw new Error(plain.error);
    await store.startMeeting(plain.value.id, ENV, net.f);
    expect(await store.startDemo(plain.value.id, ENV, net.f)).toMatchObject({ ok: false });
    expect(await store.startDemo("nope", ENV, net.f)).toMatchObject({ ok: false, status: 404 });
    const d = store.saveDeck({ title: "D", slides: [{ title: "A", notes: "x" }] });
    if (!d.ok) throw new Error("deck");
    expect(store.createMeeting({ personaId, inHouse: true, mode: "presenter", demoId, deckId: d.value.id })).toMatchObject({ ok: false });
    expect(store.createMeeting({ personaId, inHouse: true, mode: "presenter", demoId: "demo_missing" })).toMatchObject({ ok: false });
    const waiting = store.createMeeting({ personaId, inHouse: true, mode: "presenter", demoId });
    if (!waiting.ok) throw new Error(waiting.error);
    expect(await store.startDemo(waiting.value.id, ENV, net.f)).toMatchObject({ ok: false, error: expect.stringContaining("not in the call") });
    expect(id).toBeTruthy();
  });
  it("a browser that cannot open the start page fails the demo with the reason, not the meeting", async () => {
    const { r } = fakeRunner();
    r.open = async () => ({ ok: false, error: "That page would not open." });
    const { store, id, net } = await setup(r);
    const s = await store.startDemo(id, ENV, net.f);
    expect(s).toMatchObject({ ok: false, error: "That page would not open." });
    expect(store.getMeeting(id)!.demo).toMatchObject({ state: "failed", error: "That page would not open." });
    expect(store.getMeeting(id)!.state).toBe("live");
  });
  it("saves, edits and deletes demos, and refuses to delete one that is in a live meeting", async () => {
    const { r } = fakeRunner();
    const { store, demoId, id } = await setup(r);
    expect(store.listDemos()).toHaveLength(1);
    expect(store.saveDemo({ id: demoId, title: "Renamed", startUrl: "https://demo.example.com", steps: [{ action: "say", say: "Hi" }] })).toMatchObject({ ok: true, value: { title: "Renamed" } });
    expect(store.saveDemo({ id: "demo_gone", title: "x", startUrl: "https://demo.example.com", steps: [{ action: "say", say: "Hi" }] })).toMatchObject({ ok: false, status: 404 });
    expect(store.deleteDemo(demoId)).toMatchObject({ ok: false, error: expect.stringContaining("in a meeting") });
    await store.stopMeeting(id, ENV, noNet().f, "done");
    expect(store.deleteDemo(demoId)).toMatchObject({ ok: true });
    expect(store.getMeeting(id)!.demoId).toBeUndefined();
  });
});


const PW = "Sup3r-Secret-Pa55!", USER = "demo.account@example.com";
const LOGIN = { username: USER, password: PW };
const model = (replies: string[]) => { const calls: { system: string; user: string; image?: unknown }[] = []; let i = 0; const fn = (async (c: { system: string; user: string; image?: unknown }) => { calls.push(c); const text = replies[Math.min(i++, replies.length - 1)]; return text === undefined ? null : { text, tokensIn: 1, tokensOut: 1, latencyMs: 1 }; }) as never; return { calls, fn }; };

describe("demo sign-in: saving it", () => {
  it("validates what is saved", () => {
    const base = { title: "T", startUrl: "https://demo.example.com", steps: [{ action: "say", say: "Hi" }] };
    expect(cleanDemo({ ...base, login: { username: USER, password: PW } })).toMatchObject({ ok: true, login: { kind: "set", username: USER, password: PW } });
    expect(cleanDemo(base)).toMatchObject({ ok: true, login: { kind: "keep" } });
    expect(cleanDemo({ ...base, login: { username: "", password: "" } })).toMatchObject({ ok: true, login: { kind: "clear" } });
    expect(cleanDemo({ ...base, login: { username: USER, clear: true } })).toMatchObject({ ok: true, login: { kind: "clear" } });
    expect(cleanDemo({ ...base, login: { username: USER, password: "" } })).toMatchObject({ ok: false });
    expect(cleanDemo({ ...base, login: { username: USER, password: "" } }, ENV, { username: USER })).toMatchObject({ ok: true, login: { kind: "set", password: null } });
    expect(cleanDemo({ ...base, login: { username: "", password: "x" } })).toMatchObject({ ok: false });
    expect(cleanDemo({ ...base, login: { username: USER, password: "x".repeat(201) } })).toMatchObject({ ok: false });
    expect(cleanDemo({ ...base, login: { username: `a\u0000b\nc`, password: "p" } })).toMatchObject({ ok: true, login: { kind: "set", username: "abc" } });
  });
  it("only allows a Log in step when there is a saved sign-in", () => {
    const base = { title: "T", startUrl: "https://demo.example.com", steps: [{ action: "login" }] };
    expect(cleanDemo(base)).toMatchObject({ ok: false, error: expect.stringContaining("Step 1") });
    expect(cleanDemo({ ...base, login: { username: USER, password: PW } })).toMatchObject({ ok: true });
    expect(cleanDemo(base, ENV, { username: USER })).toMatchObject({ ok: true });
  });
  it("keeps the password encrypted, hides it from the browser, and keeps or removes it as asked", async () => {
    const { r } = fakeRunner();
    const { store, demoId, file } = await setup(r, undefined, LOGIN);
    const shown = JSON.stringify(store.listDemos());
    expect(shown).toContain(USER);
    expect(shown).toContain('"hasPassword":true');
    expect(shown).not.toContain(PW);
    expect(shown).not.toContain("secret");
    expect(readFileSync(file, "utf8")).not.toContain(PW);
    const { openPassword } = await import("../demo-secret");
    expect(openPassword(store.getDemo(demoId)!.login!.secret)).toBe(PW);
    const same = store.saveDemo({ id: demoId, title: "Tour", startUrl: "https://demo.example.com", steps: [{ action: "say", say: "Hi" }], login: { username: USER, password: "" } });
    expect(same).toMatchObject({ ok: true, value: { login: { username: USER, hasPassword: true } } });
    expect(openPassword(store.getDemo(demoId)!.login!.secret)).toBe(PW);
    store.saveDemo({ id: demoId, title: "Tour", startUrl: "https://demo.example.com", steps: [{ action: "say", say: "Hi" }], login: { username: "other@example.com", password: "" } });
    expect(store.getDemo(demoId)!.login!.username).toBe("other@example.com");
    expect(openPassword(store.getDemo(demoId)!.login!.secret)).toBe(PW);
    expect(store.saveDemo({ id: demoId, title: "Tour", startUrl: "https://demo.example.com", steps: [{ action: "say", say: "Hi" }], login: { clear: true } })).toMatchObject({ ok: true });
    expect(store.getDemo(demoId)!.login).toBeUndefined();
    expect(store.listDemos()[0].login).toBeUndefined();
  });
});

describe("demo sign-in: running it", () => {
  const stepsOk = [{ action: "click", target: "Reports" }, { action: "scroll", value: "300" }];
  it("signs in by itself when the start page asks for it, and never says or sends the password", async () => {
    const { r, creds } = fakeRunner(() => false, { loginForm: true });
    const { store, id, net } = await setup(r, stepsOk, LOGIN);
    const m = model(["{}"]);
    await store.startDemo(id, ENV, net.f, m.fn);
    await until(() => store.getMeeting(id)!.demo?.state === "done");
    expect(creds).toEqual([LOGIN]);
    const meeting = store.getMeeting(id)!;
    expect(meeting.demo?.state).toBe("done");
    expect(meeting.transcript.some((l) => l.ai && /log in/i.test(l.text))).toBe(true);
    for (const text of [JSON.stringify(meeting), JSON.stringify(m.calls), net.calls.join(" ")]) { expect(text).not.toContain(PW); expect(text).not.toContain(USER); }
  });
  it("does not sign in when the start page does not ask", async () => {
    const { r, creds } = fakeRunner();
    const { store, id, net } = await setup(r, stepsOk, LOGIN);
    await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
    await until(() => store.getMeeting(id)!.demo?.state === "done");
    expect(creds).toEqual([]);
  });
  it("signs in at a Log in step", async () => {
    const { r, creds, log } = fakeRunner(() => false, { loginForm: true });
    const { store, id, net } = await setup(r, [{ action: "login", say: "Now we are in." }, { action: "click", target: "Reports" }], LOGIN);
    await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
    await until(() => store.getMeeting(id)!.demo?.state === "done");
    expect(creds).toHaveLength(1);
    expect(log.indexOf("login")).toBeLessThan(log.indexOf("step click Reports"));
    expect(store.getMeeting(id)!.transcript.some((l) => l.text === "Now we are in.")).toBe(true);
  });
  it("signs in again when the app logs it out in the middle of a step, then carries on", async () => {
    let outOnce = true;
    const { r, creds, log, w } = fakeRunner((s) => s.target === "Reports" && outOnce, { loginForm: true });
    w.afterStep = (s) => { if (s.target === "Reports" && outOnce) { outOnce = false; w.loginForm = true; } };
    const { store, id, net } = await setup(r, [{ action: "login" }, { action: "click", target: "Reports" }, { action: "scroll", value: "300" }], LOGIN);
    await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
    await until(() => store.getMeeting(id)!.demo?.state === "done");
    expect(store.getMeeting(id)!.demo?.state).toBe("done");
    expect(creds).toHaveLength(2);
    expect(log.filter((l) => l === "step click Reports")).toHaveLength(2); // tried again after signing back in
    expect(store.getMeeting(id)!.transcript.some((l) => l.ai && /logged out/i.test(l.text))).toBe(true);
    expect(store.getMeeting(id)!.demo?.info).toContain("signed in again");
  });
  it("notices a logout before the next step too", async () => {
    const { r, creds, w } = fakeRunner(() => false, { loginForm: true });
    w.afterStep = (s) => { if (s.action === "scroll") w.loginForm = true; };
    const { store, id, net } = await setup(r, [{ action: "login" }, { action: "scroll", value: "300" }, { action: "click", target: "Reports" }], LOGIN);
    await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
    await until(() => store.getMeeting(id)!.demo?.state === "done");
    expect(creds).toHaveLength(2);
    expect(store.getMeeting(id)!.demo?.state).toBe("done");
  });
  it("gives up honestly when the app keeps signing it out", async () => {
    const { r, creds, w } = fakeRunner(() => false, { loginForm: true });
    w.afterStep = () => { w.loginForm = true; };
    const { store, id, net } = await setup(r, [{ action: "login" }, ...["A", "B", "C", "D", "E"].map((t) => ({ action: "click", target: t }))], LOGIN);
    await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
    await until(() => store.getMeeting(id)!.demo?.state === "failed");
    expect(store.getMeeting(id)!.demo).toMatchObject({ state: "failed", error: expect.stringContaining("keeps signing") });
    expect(creds).toHaveLength(4); // the first sign-in and three more
    expect(store.getMeeting(id)!.transcript.filter((l) => l.ai).pop()?.text).toContain("logging me out");
  });
  it("stops with a plain message when the saved details do not work", async () => {
    const { r } = fakeRunner(() => false, { loginForm: true, loginOk: false });
    const { store, id, net } = await setup(r, stepsOk, LOGIN);
    await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
    await until(() => store.getMeeting(id)!.demo?.state === "failed");
    const m = store.getMeeting(id)!;
    expect(m.demo?.error).toContain("sign-in did not work");
    expect(m.transcript.filter((l) => l.ai).pop()?.text).toContain("could not log in");
    expect(JSON.stringify(m)).not.toContain(PW);
  });
  it("stops and hands over when the site asks for a human check or a code, and never tries to get past it", async () => {
    for (const [blocker, word] of [["captcha", "robot"], ["code", "verification code"]] as const) {
      const { r, log } = fakeRunner(() => false, { blocker });
      const { store, id, net } = await setup(r, stepsOk, LOGIN);
      await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
      await until(() => store.getMeeting(id)!.demo?.state === "failed");
      const m = store.getMeeting(id)!;
      expect(m.demo?.error).toContain(word);
      expect(m.transcript.filter((l) => l.ai).pop()?.text).toContain(word);
      expect(log.filter((l) => l.startsWith("step"))).toEqual([]);
    }
  });
});

describe("demo recovery with the AI's own judgment", () => {
  it("closes a banner that is in the way, then tries the step again", async () => {
    let blocked = true;
    const { r, log } = fakeRunner((s) => s.target === "Reports" && blocked, {});
    const baseStep = r.step;
    r.step = async (id, s) => { if (s.target === "Accept") blocked = false; return baseStep(id, s); };
    const m = model(['{"action":"click","target":"Accept","reason":"a cookie banner covers the menu"}']);
    const { store, id, net } = await setup(r, [{ action: "click", target: "Reports" }], LOGIN);
    await store.startDemo(id, ENV, net.f, m.fn);
    await until(() => store.getMeeting(id)!.demo?.state === "done");
    expect(log.filter((l) => l.startsWith("step"))).toEqual(["step click Reports", "step click Accept", "step click Reports"]);
    expect(store.getMeeting(id)!.demo?.state).toBe("done");
    expect(store.getMeeting(id)!.demo?.info).toContain("cookie banner");
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0].image).toBeTruthy(); // it looked at the screen
    expect(m.calls[0].system).toContain("never type");
    expect(JSON.stringify(m.calls)).not.toContain(PW);
  });
  it("refuses a risky action the model proposes, and counts the step as failed", async () => {
    const { r, log } = fakeRunner((s) => s.target === "Reports");
    const m = model(['{"action":"click","target":"Delete account","reason":"x"}']);
    const { store, id, net } = await setup(r, [{ action: "click", target: "Reports" }]);
    await store.startDemo(id, ENV, net.f, m.fn);
    await until(() => store.getMeeting(id)!.demo?.state === "done");
    expect(log).not.toContain("step click Delete account");
    expect(store.getMeeting(id)!.demo?.error).toContain("Step 1 did not work");
  });
  it("does nothing more when the model gives up or there is no model", async () => {
    for (const replies of [['{"action":"giveup","reason":"nothing helps"}'], []]) {
      const { r, log } = fakeRunner((s) => s.target === "Reports");
      const { store, id, net } = await setup(r, [{ action: "click", target: "Reports" }]);
      await store.startDemo(id, ENV, net.f, model(replies).fn);
      await until(() => store.getMeeting(id)!.demo?.state === "done");
      expect(log.filter((l) => l.startsWith("step"))).toEqual(["step click Reports"]);
    }
  });
});

describe("one voice, one line at a time", () => {
  const VOICE = "voice_abcdef12";
  type Stub = { calls: string[]; fail: (text: string) => boolean; delay: (text: string) => number };
  const stubTts = (st: Stub) => {
    process.env.ELEVENLABS_API_KEY = "test-key";
    vi.stubGlobal("fetch", (async (url: string, init?: { body?: string }) => {
      if (!String(url).includes("/text-to-speech/")) return new Response("{}");
      const text = (JSON.parse(init?.body ?? "{}") as { text?: string }).text ?? "";
      await new Promise((r) => setTimeout(r, st.delay(text)));
      st.calls.push(text);
      return st.fail(text) ? new Response("{}", { status: 500 }) : new Response(new Uint8Array(200), { status: 200, headers: { "Content-Type": "audio/mpeg" } });
    }) as never);
  };
  const said = async (room: { poll: (id: string, peer: string, seq: number, wait: number) => Promise<{ events: { kind: string; text?: string; clip?: string; mute?: boolean }[] }> }, id: string, peer: string) =>
    (await room.poll(id, peer, 0, 0)).events.filter((e) => e.kind === "ai-say");
  const lines = [{ action: "say", say: "First we look at the dashboard." }, { action: "say", say: "Second, the reports." }, { action: "say", say: "Third, the settings." }];

  it("says the lines in order even when an earlier one is slower to make", async () => {
    const st: Stub = { calls: [], fail: () => false, delay: (t) => (t.startsWith("First") ? 160 : 5) };
    const { r } = fakeRunner();
    const { store, room, id, net, personaId } = await setup(r, lines);
    stubTts(st);
    store.setPersonaVoiceId(personaId, VOICE);
    const j = room.join(id, "Sam");
    if (!j.ok) throw new Error("join");
    await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
    await until(() => store.getMeeting(id)!.demo?.state === "done", 8000);
    await until(() => st.calls.length >= 5, 8000);
    const ev = await said(room, id, j.peer);
    expect(ev.map((e) => e.text).filter((t) => lines.some((l) => l.say === t))).toEqual(lines.map((l) => l.say));
    expect(ev.every((e) => e.clip && !e.mute)).toBe(true);
    expect(st.calls.indexOf(lines[0].say!)).toBeLessThan(st.calls.indexOf(lines[1].say!)); // made in order too, not in parallel
    vi.unstubAllGlobals();
  });
  it("never lets another voice take over one line: a line whose voice failed is chat only", async () => {
    const st: Stub = { calls: [], fail: (t) => t.startsWith("Second"), delay: () => 1 };
    const { r } = fakeRunner();
    const { store, room, id, net, personaId } = await setup(r, lines);
    stubTts(st);
    store.setPersonaVoiceId(personaId, VOICE);
    const j = room.join(id, "Sam");
    if (!j.ok) throw new Error("join");
    await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
    await until(() => store.getMeeting(id)!.demo?.state === "done", 8000);
    await until(() => st.calls.filter((t) => t.startsWith("Second")).length >= 2, 8000); // it was tried twice
    const ev = await said(room, id, j.peer);
    const second = ev.find((e) => e.text === lines[1].say)!;
    expect(second.mute).toBe(true);
    expect(second.clip).toBeUndefined();
    expect(ev.filter((e) => e.text !== lines[1].say).every((e) => e.clip && !e.mute)).toBe(true);
    vi.unstubAllGlobals();
  });
  it("uses the browser voice for every line only when the persona has no voice of its own", async () => {
    const st: Stub = { calls: [], fail: () => false, delay: () => 1 };
    const { r } = fakeRunner();
    const { store, room, id, net } = await setup(r, lines);
    stubTts(st);
    const j = room.join(id, "Sam");
    if (!j.ok) throw new Error("join");
    await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
    await until(() => store.getMeeting(id)!.demo?.state === "done", 8000);
    const ev = await said(room, id, j.peer);
    expect(ev.length).toBeGreaterThan(3);
    expect(ev.every((e) => !e.clip && !e.mute)).toBe(true);
    expect(st.calls).toEqual([]);
    vi.unstubAllGlobals();
  });
  it("keeps the chosen ready-made voice when its list can not be read for a moment", async () => {
    vi.resetModules();
    process.env.ELEVENLABS_API_KEY = "test-key";
    const { elevenVoiceFor } = await import("../lipsync");
    const down = (async () => new Response("{}", { status: 500 })) as unknown as typeof fetch;
    expect(await elevenVoiceFor({ voiceId: "mine_voice1", voiceChoice: { mode: "library", id: "premade_one1", name: "Rachel" } }, down)).toBe("premade_one1");
    expect(await elevenVoiceFor({ voiceId: "mine_voice1", voiceChoice: { mode: "browser" } }, down)).toBe("");
    expect(await elevenVoiceFor({ voiceId: "mine_voice1" }, down)).toBe("mine_voice1");
  });
});

describe("opening the demo's start page", () => {
  it("shows what the browser sees, and explains a sign-in form, a human check or a failure", async () => {
    const f = fakeRunner(undefined, { loginForm: true });
    const { store } = await setup(f.r);
    const ok = await store.checkDemoStart("https://demo.example.com/start");
    expect(ok).toMatchObject({ ok: true, value: { title: "Welcome", note: expect.stringContaining("sign-in form") } });
    if (ok.ok) expect(Buffer.from(ok.value.shot!, "base64").toString()).toBe("jpegbytes");
    expect(f.open.size).toBe(0); // closed again
    f.w.loginForm = false; f.w.blocker = "captcha";
    expect(await store.checkDemoStart("https://demo.example.com/")).toMatchObject({ ok: true, value: { note: expect.stringContaining("human check") } });
    f.r.open = async () => ({ ok: false, error: "The start page did not open: that address could not be found." });
    expect(await store.checkDemoStart("https://demo.example.com/")).toMatchObject({ ok: false, status: 502, error: expect.stringContaining("could not be found") });
    expect(await store.checkDemoStart("http://localhost:3000")).toMatchObject({ ok: false });
    expect(await store.checkDemoStart("")).toMatchObject({ ok: false });
  });
  it("says why a page did not open in plain words", async () => {
    const { navError } = await import("../demo-runner");
    expect(navError(new Error("page.goto: net::ERR_NAME_NOT_RESOLVED at https://x"))).toContain("could not be found");
    expect(navError(new Error("net::ERR_CERT_AUTHORITY_INVALID"))).toContain("certificate");
    expect(navError(new Error("net::ERR_CONNECTION_REFUSED"))).toContain("refused");
    expect(navError(new Error("net::ERR_BLOCKED_BY_CLIENT"))).toContain("not allowed");
    expect(navError(new Error("Timeout 35000ms exceeded."))).toContain("35 seconds");
    expect(navError(new Error("something odd"))).toBe("something odd");
  });
  it("ends the demo before any step when the start page shows a human check", async () => {
    const { r, log } = fakeRunner(() => false, { blocker: "captcha" });
    const { store, id, net } = await setup(r, [{ action: "click", target: "Reports" }]);
    await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
    await until(() => store.getMeeting(id)!.demo?.state === "failed");
    expect(log.filter((l) => l.startsWith("step"))).toEqual([]);
    expect(store.getMeeting(id)!.demo?.error).toContain("robot");
  });
});

describe("saved demos stay until the owner removes them", () => {
  const demoFields = { title: "Kept", startUrl: "https://demo.example.com", steps: [{ action: "say", say: "Hi" }] };
  it("keeps them in a file of their own, apart from the meetings", async () => {
    const { r } = fakeRunner();
    const { store, demosFile, file } = await setup(r);
    expect(JSON.parse(readFileSync(demosFile, "utf8")).demos).toHaveLength(1);
    expect(JSON.parse(readFileSync(file, "utf8")).demos).toBeUndefined();
    expect(store.listDemos()).toHaveLength(1);
  });
  it("survives another writer saving the main store without knowing about demos (an older copy of the server)", async () => {
    const { r } = fakeRunner();
    const { store, file, id } = await setup(r);
    const main = JSON.parse(readFileSync(file, "utf8"));
    delete main.demos; writeFileSync(file, JSON.stringify({ version: 1, personas: main.personas, meetings: main.meetings, decks: [] })); // what an old build writes
    await store.stopMeeting(id, ENV, noNet().f, "done");
    expect(store.listDemos()).toHaveLength(1);
    expect(store.listDemos()[0].title).toBe("Tour");
  });
  it("survives a meeting ending, a persona being deleted and a restart", async () => {
    const { r } = fakeRunner();
    const { store, id, personaId } = await setup(r);
    await store.stopMeeting(id, ENV, noNet().f, "done");
    store.deletePersona(personaId);
    expect(store.listDemos()).toHaveLength(1);
    vi.resetModules(); // a restart: nothing in memory
    const again = await import("../store");
    expect(again.listDemos()).toHaveLength(1);
  });
  it("moves demos saved in the old place over, once, and removes nothing", async () => {
    vi.resetModules();
    const dir = mkdtempSync(join(tmpdir(), "aimeet-demo-old-"));
    process.env.AI_MEETING_STORE_PATH = join(dir, "store.json");
    process.env.AI_MEETING_DEMOS_PATH = join(dir, "demos.json");
    process.env.CREDITS_STORE_PATH = join(dir, "credits.json");
    const old = { id: "demo_old1", title: "Old", startUrl: "https://demo.example.com", steps: [{ id: "s1", action: "say", say: "Hi" }], createdAt: 1, updatedAt: 1 };
    writeFileSync(process.env.AI_MEETING_STORE_PATH, JSON.stringify({ version: 1, personas: [], meetings: [], decks: [], demos: [old] }));
    const store = await import("../store");
    expect(store.listDemos().map((d) => d.id)).toEqual(["demo_old1"]);
    expect(JSON.parse(readFileSync(process.env.AI_MEETING_DEMOS_PATH, "utf8")).demos).toHaveLength(1);
    expect(store.saveDemo({ ...demoFields })).toMatchObject({ ok: true });
    expect(store.listDemos()).toHaveLength(2);
  });
  it("is only removed by deleting it by hand, which also tidies the meetings that used it", async () => {
    const { r } = fakeRunner();
    const { store, demoId, id, net } = await setup(r);
    await store.stopMeeting(id, ENV, net.f, "done");
    expect(store.listDemos()).toHaveLength(1);
    expect(store.deleteDemo(demoId)).toMatchObject({ ok: true });
    expect(store.listDemos()).toHaveLength(0);
    expect(store.getMeeting(id)!.demoId).toBeUndefined();
  });
  it("keeps fields it does not know when the main store is saved", async () => {
    const { r } = fakeRunner();
    const { store, file, personaId } = await setup(r);
    const main = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify({ ...main, futureThing: { keep: "me" } }));
    store.setPersonaVoiceId(personaId, "voice_abcdef12"); // any write to the main store
    expect(JSON.parse(readFileSync(file, "utf8")).futureThing).toEqual({ keep: "me" });
  });
});

describe("the demo is saved with the meeting after it is over", () => {
  const steps = [{ action: "say", say: "Welcome to the tour." }, { action: "click", target: "Reports", say: "Reports." }, { action: "type", target: "Search", value: "top-secret-value" }, { action: "scroll", value: "400" }];
  it("keeps what happened, step by step, with small pictures, after the meeting ends", async () => {
    const { r } = fakeRunner();
    const { store, id, net, demoId } = await setup(r, steps, LOGIN);
    await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
    await until(() => (store.getMeeting(id)!.demoRecords?.length ?? 0) === 1, 8000);
    await store.stopMeeting(id, ENV, net.f, "done");
    const m = store.getMeeting(id)!;
    expect(m.state).toBe("ended");
    expect(m.demoRecords).toHaveLength(1);
    const rec = m.demoRecords![0];
    expect(rec).toMatchObject({ demoId, title: "Tour", outcome: "finished", total: 4, stepsDone: 4 });
    expect(rec.steps.map((x) => x.label)).toEqual(["Said: Welcome to the tour.", 'Clicked "Reports"', 'Typed into "Search"', "Scrolled down"]);
    expect(rec.steps.map((x) => Boolean(x.shot))).toEqual([false, true, true, true]); // a picture for every step except the ones that only talk
    expect(store.demoRecordShot(id, rec.run, 1)!.subarray(0, 2).toString("hex")).toBe("ffd8");
    expect(store.demoRecordShot(id, rec.run, 0)).toBeNull();
    expect(JSON.stringify(m)).not.toContain("top-secret-value"); // what was typed is not copied into the record
    expect(JSON.stringify(m)).not.toContain(PW);
    expect(store.listDemos()).toHaveLength(1); // and the demo itself is still there
  });
  it("saves a run that was stopped by hand, or that the meeting's end cut short", async () => {
    const { r } = fakeRunner();
    const { store, id, net } = await setup(r, [{ action: "wait", value: "200" }, { action: "wait", value: "200" }, { action: "wait", value: "200" }]);
    store.setDemoRunner(r, 1);
    await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
    await store.stopDemo(id, ENV, net.f);
    await until(() => (store.getMeeting(id)!.demoRecords?.length ?? 0) === 1, 8000);
    expect(store.getMeeting(id)!.demoRecords![0].outcome).toBe("stopped");
    await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
    await store.stopMeeting(id, ENV, net.f, "done");
    await until(() => (store.getMeeting(id)!.demoRecords?.length ?? 0) === 2, 8000);
    expect(store.getMeeting(id)!.demoRecords!.map((x) => x.outcome)).toEqual(["stopped", "stopped"]);
    expect(store.getMeeting(id)!.demoRecords!.map((x) => x.run)).toEqual([0, 1]);
  });
  it("saves a run that ended with a problem, with the reason", async () => {
    const { r } = fakeRunner(() => false, { blocker: "captcha" });
    const { store, id, net } = await setup(r, [{ action: "click", target: "Reports" }]);
    await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
    await until(() => (store.getMeeting(id)!.demoRecords?.length ?? 0) === 1, 8000);
    expect(store.getMeeting(id)!.demoRecords![0]).toMatchObject({ outcome: "failed", error: expect.stringContaining("robot"), stepsDone: 0 });
  });
  it("records a recovery and a sign-in in its notes, and keeps only the last five runs", async () => {
    const { r } = fakeRunner(() => false, { loginForm: true });
    const { store, id, net } = await setup(r, [{ action: "login" }, { action: "scroll", value: "100" }], LOGIN);
    await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
    await until(() => (store.getMeeting(id)!.demoRecords?.length ?? 0) === 1, 8000);
    expect(store.getMeeting(id)!.demoRecords![0].notes).toContain("The AI signed in.");
    for (let i = 0; i < 6; i++) { await store.startDemo(id, ENV, net.f, model(["{}"]).fn); await until(() => store.getMeeting(id)!.demoRecords!.length >= Math.min(5, i + 2) && store.getMeeting(id)!.demo?.state === "done", 8000); }
    expect(store.getMeeting(id)!.demoRecords!.length).toBeLessThanOrEqual(5);
  });
  it("removes the pictures with the meeting's persona, and never serves a picture of another meeting", async () => {
    const { r } = fakeRunner();
    const { store, id, net, personaId } = await setup(r, [{ action: "scroll", value: "100" }]);
    await store.startDemo(id, ENV, net.f, model(["{}"]).fn);
    await until(() => (store.getMeeting(id)!.demoRecords?.length ?? 0) === 1, 8000);
    const run = store.getMeeting(id)!.demoRecords![0].run;
    expect(store.demoRecordShot(id, run, 0)).not.toBeNull();
    expect(store.demoRecordShot("mtg_other", run, 0)).toBeNull();
    expect(store.demoRecordShot(id, -1, 0)).toBeNull();
    expect(store.demoRecordShot("../../etc", run, 0)).toBeNull();
    await store.stopMeeting(id, ENV, net.f, "done");
    expect(store.deletePersona(personaId)).toMatchObject({ ok: true });
    expect(store.demoRecordShot(id, run, 0)).toBeNull();
  });
});
