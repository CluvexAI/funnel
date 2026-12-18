// A presenter does not wait for a button: after the introduction, a Presenter meeting with a live demo starts it by itself (or asks the owner), and says so when it cannot.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { DemoRunner } from "../demo-runner";

vi.setConfig({ testTimeout: 60_000 });
const ENV = { RECALL_API_KEY: "k", RECALL_REGION: "us-east-1", MEETING_BOT_PROVIDER: "recall", APP_BASE_URL: "https://app.example.com" };
const ENV_LOCAL = { ...ENV, APP_BASE_URL: "http://localhost:3000" };

function net() {
  const calls: { url: string; method?: string; body?: string }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method, body: typeof init?.body === "string" ? init.body : undefined });
    const body = url.endsWith("/bot/") && init?.method === "POST" ? { id: "bot_1" } : url.endsWith("/bot/bot_1/") ? { status_changes: [{ code: "in_call_recording" }] } : {};
    return new Response(JSON.stringify(body), { status: 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}
function runner(): DemoRunner & { opened: string[] } {
  const open = new Set<string>(), opened: string[] = [];
  const r: DemoRunner = {
    inspect: async () => null,
    login: async () => ({ ok: true }),
    open: async (id: string, url: string) => { open.add(id); opened.push(url); return { ok: true }; },
    step: async () => ({ ok: true }),
    frame: async () => null,
    latest: (id: string) => (open.has(id) ? { seq: 1, bytes: Buffer.from("x") } : null),
    page: (id: string) => (open.has(id) ? { title: "Welcome", url: "https://demo.example.com/" } : null),
    has: (id: string) => open.has(id),
    thumb: async () => null,
    close: async (id: string) => { open.delete(id); },
  };
  return Object.assign(r, { opened });
}

async function setup(over: { shareApproved?: boolean; mode?: string; autoReply?: boolean } = {}, env = ENV) {
  vi.resetModules();
  const dir = mkdtempSync(join(tmpdir(), "aimeet-present-"));
  process.env.AI_MEETING_STORE_PATH = join(dir, "store.json");
  process.env.CREDITS_STORE_PATH = join(dir, "credits.json");
  process.env.AI_MEETING_DEMOS_PATH = join(dir, "demos.json");
  process.env.AI_MEETING_MEDIA_DIR = join(dir, "media");
  const store = await import("../store");
  const r = runner();
  store.setDemoRunner(r, 0.001);
  const p = store.createPersona({ name: "Mira", kind: "fictional", role: "Presenter", knowledge: "We review every week." }, "o");
  if (!p.ok) throw new Error("persona");
  const d = store.saveDemo({ title: "Tour", startUrl: "https://demo.example.com", steps: [{ action: "say", say: "First we look at the dashboard." }] });
  if (!d.ok) throw new Error(d.error);
  const m = store.createMeeting({ personaId: p.value.id, url: "https://meet.google.com/a-b-c", mode: over.mode ?? "presenter", autoReply: over.autoReply, demoId: d.value.id, shareApproved: over.shareApproved });
  if (!m.ok) throw new Error(m.error);
  const n = net();
  const j = await store.startMeeting(m.value.id, env, n.f);
  if (!j.ok) throw new Error(j.error);
  await store.tickMeetings(Date.now(), env, n.f); // refresh: the bot is in the call; then the introduction, then presenting
  return { store, id: m.value.id, n, r };
}
const until = async (fn: () => boolean, ms = 3000) => { const end = Date.now() + ms; while (!fn() && Date.now() < end) await new Promise((r) => setTimeout(r, 10)); };

describe("presenting by itself after the introduction", () => {
  it("starts the demo at once when the owner approved it in advance", async () => {
    const { store, id, n, r } = await setup({ shareApproved: true });
    await until(() => store.getMeeting(id)!.demo?.state === "done" || store.getMeeting(id)!.demo?.state === "running");
    expect(["running", "done"]).toContain(store.getMeeting(id)!.demo?.state);
    expect(r.opened).toEqual(["https://demo.example.com/"]);
    expect(n.calls.some((c) => c.url.endsWith("/output_media/") && c.body?.includes("screenshare"))).toBe(true); // the bot shares its screen
  });
  it("asks the owner first when it was not approved in advance, and starts when they approve", async () => {
    const { store, id, n, r } = await setup({ shareApproved: false });
    const m = store.getMeeting(id)!;
    expect(m.demo?.state).toBe("idle");
    expect(r.opened).toEqual([]);
    const ask = m.approvals.find((a) => a.kind === "share-screen" && !a.decided);
    expect(ask?.text).toContain('live demo "Tour"');
    const ok = await store.decideApproval(id, ask!.id, true, ENV, n.f);
    expect(ok.ok).toBe(true);
    await until(() => store.getMeeting(id)!.demo?.state !== "idle");
    expect(r.opened).toEqual(["https://demo.example.com/"]);
  });
  it("does not ask twice, however many times the meeting is checked", async () => {
    const { store, id, n } = await setup({ shareApproved: false });
    await store.tickMeetings(Date.now(), ENV, n.f);
    await store.tickMeetings(Date.now(), ENV, n.f);
    expect(store.getMeeting(id)!.approvals.filter((a) => a.kind === "share-screen")).toHaveLength(1);
  });
  it("says why when the screen share cannot start (no public address), and tells the room", async () => {
    const { store, id, n, r } = await setup({ shareApproved: true }, ENV_LOCAL);
    const m = store.getMeeting(id)!;
    expect(m.demo?.state).toBe("failed");
    expect(m.demo?.error).toMatch(/public https/);
    expect(r.opened).toEqual([]);
    expect(n.calls.some((c) => c.url.endsWith("/send_chat_message/") && c.body?.includes("explain it in words"))).toBe(true);
  });
  it("leaves the demo alone in other modes or with answers off", async () => {
    for (const over of [{ mode: "attend" }, { autoReply: false }]) {
      const { store, id, r } = await setup({ shareApproved: true, ...over });
      expect(store.getMeeting(id)!.demo?.state).toBe("idle");
      expect(store.getMeeting(id)!.approvals).toEqual([]);
      expect(r.opened).toEqual([]);
    }
  });
});
