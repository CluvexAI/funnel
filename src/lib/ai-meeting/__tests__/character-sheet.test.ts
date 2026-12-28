import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

async function load() {
  vi.resetModules();
  process.env.AI_MEETING_STORE_PATH = join(mkdtempSync(join(tmpdir(), "aimeet-sheet-")), "store.json");
  process.env.AI_MEETING_MEDIA_DIR = join(mkdtempSync(join(tmpdir(), "aimeet-sheet-media-")), "m");
  return { store: await import("../store"), media: await import("../media"), sheet: await import("../character-sheet") };
}

/** A pretend Kie AI: upload, create task, check task, download. Records what it was asked. */
function fakeKie(sheetPng: Buffer, o: { failTask?: boolean } = {}) {
  const calls: { url: string; body?: string }[] = [];
  let polls = 0;
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: typeof init?.body === "string" ? init.body : undefined });
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (url.includes("file-stream-upload")) return json({ code: 200, data: { downloadUrl: "https://files.example/face.png" } });
    if (url.endsWith("/createTask")) return json({ code: 200, data: { taskId: "task-1234" } });
    if (url.includes("/recordInfo")) {
      if (o.failTask) return json({ code: 200, data: { state: "fail", failMsg: "bad photo" } });
      return json({ code: 200, data: ++polls < 2 ? { state: "generating" } : { state: "success", resultJson: JSON.stringify({ resultUrls: ["https://files.example/sheet.png"] }) } });
    }
    if (url === "https://files.example/sheet.png") return new Response(new Uint8Array(sheetPng), { status: 200, headers: { "content-type": "image/png" } });
    return new Response("nope", { status: 404 });
  }) as typeof fetch;
  return { f, calls };
}

const wait = async (get: () => { status: string; error?: string }, ms = 20_000) => { const t0 = Date.now(); while (get().status === "working" && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 100)); return get(); };

describe("sheetPrompt", () => {
  it("asks for the same person in every pose, never describes a face, and forbids text", async () => {
    const { sheet } = await load();
    const p = sheet.sheetPrompt({ role: "Sales coach" });
    expect(p).toMatch(/exact same person as in the reference photo/);
    expect(p).toMatch(/front view/); expect(p).toMatch(/profile/); expect(p).toMatch(/back of the head/);
    expect(p).toMatch(/expressions/);
    expect(p).toMatch(/No text/);
    expect(sheet.sheetInput(p, "https://x/y.png")).toMatchObject({ image_urls: ["https://x/y.png"], output_format: "png", aspect_ratio: "16:9" });
  });
});

describe("character sheet job", () => {
  it("uploads the photo, makes the sheet and saves it with the persona", async () => {
    const { store, media, sheet } = await load();
    const made = store.createPersona({ name: "Mira", kind: "fictional", role: "Sales coach" }, "o");
    if (!made.ok) throw new Error("persona");
    const id = made.value.id;
    const png = await sharp({ create: { width: 64, height: 36, channels: 3, background: "#888" } }).png().toBuffer();
    const kie = fakeKie(png);
    const r = sheet.startSheet({ id, name: "Mira", role: "Sales coach" }, { bytes: png, mime: "image/png" }, { KIE_API_KEY: "test-key" }, kie.f);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // a second one for the same persona waits for the first
    const again = sheet.startSheet({ id, name: "Mira" }, { bytes: png, mime: "image/png" }, { KIE_API_KEY: "test-key" }, kie.f);
    expect(again.ok).toBe(false);
    const done = await wait(() => sheet.sheetJob(r.jobId, id)!);
    expect(done.status, done.error).toBe("done");
    const saved = media.readMedia(id, "sheet");
    expect(saved?.mime).toBe("image/png");
    expect(saved?.bytes.length).toBeGreaterThan(0);
    expect(store.getPersona(id)?.media?.sheet?.mime).toBe("image/png");
    // the request to Kie named the edit model and the uploaded photo
    const create = kie.calls.find((c) => c.url.endsWith("/createTask"))!;
    expect(JSON.parse(create.body!)).toMatchObject({ model: "google/nano-banana-edit", input: { image_urls: ["https://files.example/face.png"] } });
    // a job is only readable under its own persona
    expect(sheet.sheetJob(r.jobId, "other-persona")).toBeNull();
  }, 40_000);

  it("reports Kie's reason and saves nothing when the sheet cannot be made", async () => {
    const { store, media, sheet } = await load();
    const made = store.createPersona({ name: "Mira", kind: "fictional" }, "o");
    if (!made.ok) throw new Error("persona");
    const id = made.value.id;
    const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#888" } }).png().toBuffer();
    const kie = fakeKie(png, { failTask: true });
    const r = sheet.startSheet({ id, name: "Mira" }, { bytes: png, mime: "image/png" }, { KIE_API_KEY: "test-key" }, kie.f);
    if (!r.ok) throw new Error("start");
    const done = await wait(() => sheet.sheetJob(r.jobId, id)!);
    expect(done.status).toBe("failed");
    expect(done.error).toMatch(/bad photo/);
    expect(media.readMedia(id, "sheet")).toBeNull();
  }, 40_000);

  it("does not start without a Kie key", async () => {
    const { sheet } = await load();
    const r = sheet.startSheet({ id: "per_abcd", name: "Mira" }, { bytes: Buffer.from("x"), mime: "image/png" }, {}, fakeKie(Buffer.from("x")).f);
    expect(r).toMatchObject({ ok: false, status: 503 });
  });
});
