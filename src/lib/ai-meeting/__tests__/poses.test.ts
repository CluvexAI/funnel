import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { GESTURE_KEYS, POSES, POSE_KEYS, SLOT_MS, gestureAt, isPoseKey, poseMedia, posePrompt } from "../poses";

describe("posture catalogue", () => {
  it("has a base, a smile, an open mouth and several gestures, each with its own media kind", () => {
    expect(POSE_KEYS).toEqual(expect.arrayContaining(["rest", "smile", "open", "palm", "point", "chest"]));
    expect(GESTURE_KEYS.length).toBeGreaterThanOrEqual(4);
    expect(GESTURE_KEYS).not.toContain("rest");
    expect(GESTURE_KEYS).not.toContain("smile");
    expect(poseMedia("palm")).toBe("pose-palm");
    expect(isPoseKey("palm")).toBe(true);
    expect(isPoseKey("nope")).toBe(false);
  });

  it("asks for the same person and framing, changes only the posture, and forbids text", () => {
    for (const d of POSES) {
      const p = posePrompt(d, { role: "Sales coach" });
      expect(p).toMatch(/same person/i);
      expect(p).toMatch(/No text/i);
    }
  });
});

describe("gestureAt", () => {
  const keys = GESTURE_KEYS;
  it("is deterministic for a given moment and seed", () => {
    for (let t = 0; t < 20_000; t += 700) expect(gestureAt(t, keys, 7)).toBe(gestureAt(t, keys, 7));
  });

  it("only returns known gestures, and returns to the base between them", () => {
    let gestures = 0, bases = 0;
    for (let t = 0; t < 60_000; t += 250) {
      const g = gestureAt(t, keys, 3);
      if (g === null) bases++; else { gestures++; expect(keys).toContain(g); }
    }
    expect(gestures).toBeGreaterThan(0);
    expect(bases).toBeGreaterThan(0);
  });

  it("does not repeat the previous slot's gesture and stays calm at the start of a line", () => {
    expect(gestureAt(100, keys, 3)).toBeNull();
    const mid = (n: number) => gestureAt(n * SLOT_MS + SLOT_MS * 0.5, keys, 5);
    for (let n = 1; n < 40; n++) {
      const a = mid(n - 1), b = mid(n);
      if (a && b) expect(b).not.toBe(a);
    }
  });

  it("shows nothing when no gesture is available", () => {
    expect(gestureAt(5000, [], 1)).toBeNull();
  });
});

async function load() {
  vi.resetModules();
  process.env.AI_MEETING_STORE_PATH = join(mkdtempSync(join(tmpdir(), "aimeet-pose-")), "store.json");
  process.env.AI_MEETING_MEDIA_DIR = join(mkdtempSync(join(tmpdir(), "aimeet-pose-media-")), "m");
  return { store: await import("../store"), media: await import("../media"), sheet: await import("../character-sheet") };
}

/** A pretend Kie AI that draws a picture per task; `failOn` makes the nth task fail. */
function fakeKie(png: Buffer, o: { failOn?: number } = {}) {
  const prompts: string[] = [];
  const refs: string[][] = [];
  let tasks = 0;
  const state = new Map<string, number>();
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("file-stream-upload")) return json({ code: 200, data: { downloadUrl: `https://files.example/up${Math.random().toString(36).slice(2, 7)}.png` } });
    if (url.endsWith("/createTask")) {
      const body = JSON.parse(String(init?.body)) as { input: { prompt: string; image_urls: string[] } };
      prompts.push(body.input.prompt); refs.push(body.input.image_urls);
      const n = ++tasks;
      state.set(`task-${n}`, n);
      return json({ code: 200, data: { taskId: `task-${n}` } });
    }
    if (url.includes("/recordInfo")) {
      const id = new URL(url).searchParams.get("taskId") ?? "";
      const n = state.get(id) ?? 0;
      if (o.failOn === n) return json({ code: 200, data: { state: "fail", failMsg: "nope" } });
      return json({ code: 200, data: { state: "success", resultJson: JSON.stringify({ resultUrls: ["https://files.example/out.png"] }) } });
    }
    if (url === "https://files.example/out.png") return new Response(new Uint8Array(png), { status: 200, headers: { "content-type": "image/png" } });
    return new Response("nope", { status: 404 });
  }) as typeof fetch;
  return { f, prompts, refs };
}

const wait = async (get: () => { status: string }, ms = 60_000) => { const t0 = Date.now(); while (get().status === "working" && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 40)); return get() as { status: string; error?: string; done: number; total: number; made: string[] }; };

describe("avatar postures job", () => {
  it("draws the base first, then every other posture, and saves each with the persona", async () => {
    const { store, media, sheet } = await load();
    const made = store.createPersona({ name: "Mira", kind: "fictional", role: "Sales coach" }, "o");
    if (!made.ok) throw new Error("persona");
    const id = made.value.id;
    const png = await sharp({ create: { width: 64, height: 36, channels: 3, background: "#888" } }).png().toBuffer();
    const kie = fakeKie(png);
    const r = sheet.startPoses({ id, name: "Mira", role: "Sales coach" }, { bytes: png, mime: "image/png" }, null, { KIE_API_KEY: "test-key" }, kie.f);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const again = sheet.startPoses({ id, name: "Mira" }, { bytes: png, mime: "image/png" }, null, { KIE_API_KEY: "test-key" }, kie.f);
    expect(again.ok).toBe(false);
    const done = await wait(() => sheet.poseJob(r.jobId, id)!);
    expect(done.status, done.error).toBe("done");
    expect(done.total).toBe(POSE_KEYS.length);
    const p = store.getPersona(id)!;
    for (const k of POSE_KEYS) {
      expect(p.media?.[poseMedia(k)]?.mime, k).toBe("image/png");
      expect(media.readMedia(id, poseMedia(k))?.bytes.length).toBeGreaterThan(0);
    }
    // the base is drawn first and then used as an extra reference for the others
    expect(kie.prompts[0]).toMatch(/relaxed/i);
    expect(kie.refs[0]).toHaveLength(1);
    expect(kie.refs[1].length).toBeGreaterThanOrEqual(2);
    expect(sheet.poseJob(r.jobId, "other-persona")).toBeNull();
  }, 90_000);

  it("keeps the postures that worked when one fails", async () => {
    const { store, sheet } = await load();
    const made = store.createPersona({ name: "Mira", kind: "fictional" }, "o");
    if (!made.ok) throw new Error("persona");
    const id = made.value.id;
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#888" } }).png().toBuffer();
    const kie = fakeKie(png, { failOn: 4 });
    const r = sheet.startPoses({ id, name: "Mira" }, { bytes: png, mime: "image/png" }, null, { KIE_API_KEY: "test-key" }, kie.f);
    if (!r.ok) throw new Error("start");
    const done = await wait(() => sheet.poseJob(r.jobId, id)!);
    const saved = POSE_KEYS.filter((k) => store.getPersona(id)?.media?.[poseMedia(k)]);
    expect(saved.length).toBe(POSE_KEYS.length - 1);
    expect(done.status).not.toBe("working");
  }, 90_000);

  it("does not start without a Kie key", async () => {
    const { sheet } = await load();
    const r = sheet.startPoses({ id: "per_abcd", name: "Mira" }, { bytes: Buffer.from("x"), mime: "image/png" }, null, {}, fakeKie(Buffer.from("x")).f);
    expect(r).toMatchObject({ ok: false, status: 503 });
  });
});
