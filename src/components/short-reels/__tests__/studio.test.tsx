// @vitest-environment jsdom
// Short Video Reels in a browser-like page: a video goes into Media (uploaded, or downloaded from a link or YouTube, with its progress shown), is used for a project, and the agent's reels are reviewed and approved.
// The Media section lists every video, with the disk, and lets one be used again or deleted. fetch and EventSource are stand-ins.
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
Object.defineProperty(window, "scrollTo", { value: vi.fn(), configurable: true });

type Call = { url: string; method: string; body: unknown };
const calls: Call[] = [];
let stt = false;
let projectStatus: "draft" | "running" | "review" = "draft";
let reelStatus: "review" | "approved" = "review";
let needsTranscriptOnce = true;
let created = false;

interface M { id: string; name: string; url: string; sizeBytes: number; durationSec: number; width: number; height: number; hasAudio: boolean; source: "upload" | "link" | "youtube"; link: string; status: "downloading" | "ready" | "failed"; error: string; createdAt: number; usedBy: { id: string; name: string }[]; progress: { received: number; total: number; phase: string } | null }
const mk = (id: string, name: string, over: Partial<M> = {}): M => ({ id, name, url: `/api/uploads/${id}.mp4`, sizeBytes: 150_000_000, durationSec: 634.6, width: 1920, height: 1080, hasAudio: true, source: "upload", link: "", status: "ready", error: "", createdAt: Date.now(), usedBy: [], progress: null, ...over });
let mediaList: M[] = [];

const project = () => ({ id: "srp_1", mediaId: "m_used", sourceUrl: "/api/uploads/reel-src-1.mp4", name: "talk", sourceName: "talk.mp4", durationSec: 2400, width: 1920, height: 1080, hasAudio: true, goal: "Get agency owners to try our AI sales agent", audience: "Agency owners", lengthSec: 45, count: 4, platforms: ["ig", "yt"], status: projectStatus, stages: { ingest: "done", transcribe: "done", analyze: "done", edit: projectStatus === "review" ? "done" : "running", verify: projectStatus === "review" ? "done" : "pending", thumbnail: projectStatus === "review" ? "done" : "pending" }, progress: projectStatus === "review" ? 100 : 40, message: "Cutting and captioning…", error: "", costEstimate: 44, costActual: 0, goalMatchMin: 85, maxLoops: 3, transcriptEngine: "import", analysisEngine: "rules", createdAt: 1, updatedAt: 1 });
const reel = (i: number) => ({ id: `srr_${i}`, projectId: "srp_1", candidateId: `c${i}`, index: i, title: `Moment ${i + 1}`, start: 100 + i * 300, end: 145 + i * 300, length: 45, status: i === 0 ? reelStatus : "review", loopCount: 2, goalMatch: 91, needsHumanReview: false, topText: "WHY MOST LAUNCHES FAIL", copy: { topText: "WHY MOST LAUNCHES FAIL", hookText: "", postTitle: "t", postDescription: "d", hashtags: ["#a"], firstComment: "", thumbTitle: "Why launches fail", thumbAt: 120 }, issues: [], error: "", postId: null, videoUrl: `/api/uploads/reel-${i}.mp4`, thumbUrl: `/api/uploads/thumb-${i}.jpg`, thumbWideUrl: null, scores: { hook: 90, goal: 88, audience: 80, standalone: 75, payoff: 70, share: 60 }, virality: 82, tam: "high", momentEngine: "rules", loops: [{ loopNo: 1, passed: false, goalMatch: 80, issues: [{ type: "ends-mid-thought" }], fixes: [], engine: "rules" }, { loopNo: 2, passed: true, goalMatch: 91, issues: [], fixes: [], engine: "rules" }] });

vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const method = (init?.method ?? "GET").toUpperCase();
  let body: unknown = undefined;
  if (typeof init?.body === "string") body = JSON.parse(init.body); else if (init?.body) body = "(bytes)";
  calls.push({ url, method, body });
  const ok = (o: object, status = 200) => new Response(JSON.stringify({ ok: true, ...o }), { status });
  const no = (error: string, status = 400) => new Response(JSON.stringify({ ok: false, error }), { status });
  if (url === "/api/short-reels/projects" && method === "GET") return ok({ projects: created ? [project()] : [], stt, credits: 200, defaults: { goalMatchMin: 85, maxLoops: 3 } });
  if (url === "/api/short-reels/media" && method === "GET") return ok({ items: mediaList, stats: { count: mediaList.filter((m) => m.status === "ready").length, usedBytes: mediaList.filter((m) => m.status === "ready").reduce((s, m) => s + m.sizeBytes, 0), quotaBytes: 100_000_000_000, freeBytes: 129_000_000_000, diskBytes: 201_000_000_000 } });
  if (url.startsWith("/api/short-reels/media/") && method === "DELETE") {
    const m = mediaList.find((x) => url.endsWith(x.id));
    if (m?.usedBy.length) return no(`This video is used by the project "${m.usedBy[0].name}". Delete it first.`, 409);
    mediaList = mediaList.filter((x) => !url.endsWith(x.id));
    return ok({});
  }
  if (/^\/api\/short-reels\/media\/[^/]+\/transcript/.test(url)) {
    if (method === "POST") return ok({ jobId: "tj_1" }, 202);
    return ok({ state: "done", fraction: 1, error: "", srt: "1\n00:00:02,000 --> 00:00:05,500\nWhy most AI launches fail in week one.\n", text: "Why most AI launches fail in week one.", language: "en", lines: 1 });
  }
  if (url === "/api/short-reels/uploads" && method === "POST") {
    const b = body as { action?: string; url?: string; confirmRights?: boolean; id?: string };
    if (b.action === "cancel") return ok({});
    if (b.action === "captions") return ok({ captions: { videoId: "aqz-KE-bpKQ", track: { code: "hi", name: "hi", generated: false, translated: false }, tracks: [], srt: "1\n00:00:00,000 --> 00:00:19,000\nआज हम बात करेंगे\n", lines: 1, durationSec: 207 } });
    if (b.action === "inspect") return /youtu/.test(b.url ?? "") ? ok({ preview: { id: "aqz-KE-bpKQ", url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ", title: "How To Earn 10 Crores Using AI", channel: "Nitin Bajaj", durationSec: 1133, thumbnail: "https://i.ytimg.com/vi/aqz-KE-bpKQ/hq.jpg", options: [{ height: 1080, sizeBytes: 300_000_000 }, { height: 720, sizeBytes: 149_240_000 }, { height: 360, sizeBytes: 51_340_000 }] } }) : no("A preview is only available for YouTube links.");
    if (b.action === "finish") { mediaList = [mk("mu1", "talk.mp4"), ...mediaList]; return ok({ mediaId: "mu1" }); }
    if (b.action === "link" && /slow/.test(b.url ?? "")) return ok({ uploadId: "ln_slow" });
    if (b.action === "link") return /youtube\.com|youtu\.be/.test(b.url ?? "") && b.confirmRights !== true ? no("Tick the box to confirm you own this video or have permission to use it.") : ok({ uploadId: "ln_1" });
    return ok({ uploadId: "up_1", chunkBytes: 50 * 1024 * 1024 });
  }
  if (url === "/api/short-reels/uploads?id=ln_slow" && method === "GET") return ok({ state: "downloading", received: 42_000_000, total: 120_000_000, error: "", name: "video", phase: "Downloading the video…", mediaId: "" });
  if (url === "/api/short-reels/uploads?id=ln_1" && method === "GET") {
    if (!mediaList.some((m) => m.id === "ml1")) mediaList = [mk("ml1", "Big Buck Bunny.mp4", { source: "youtube", link: "https://www.youtube.com/watch?v=aqz-KE-bpKQ" }), ...mediaList];
    return ok({ state: "ready", received: 155_000_000, total: 155_000_000, error: "", name: "Big Buck Bunny.mp4", phase: "Saved to Media.", mediaId: "ml1" });
  }
  if (url.startsWith("/api/short-reels/uploads?") && method === "PUT") return ok({ received: 5 });
  if (url === "/api/short-reels/projects" && method === "POST") { created = true; return ok({ project: project() }, 201); }
  if (url === "/api/short-reels/projects/srp_1" && method === "GET") return ok({ project: project(), counts: { total: 4, review: 3, approved: reelStatus === "approved" ? 1 : 0, scheduled: 0, failed: 0 }, transcript: null });
  if (url === "/api/short-reels/projects/srp_1/transcript" && method === "POST") return ok({ words: 5000, quality: { wpm: 130, avgConf: null, gapRatio: 0, ok: true, problems: ["The word times were worked out from the line times, so captions follow the speech only roughly."] } });
  if (url === "/api/short-reels/projects/srp_1/transcript") return ok({ transcript: { provider: "import", estimated: true, language: "auto", duration: 2400, quality: {}, segments: [{ start: 110, end: 130, text: "Most launches fail in week one because nobody planned week two." }] } });
  if (url === "/api/short-reels/projects/srp_1/run" && method === "POST") {
    const b = body as { confirm?: boolean };
    if (!b.confirm) { const nt = needsTranscriptOnce && !stt; needsTranscriptOnce = false; return ok({ needsConfirm: true, estimate: 44, credits: 200, needsTranscript: nt }); }
    projectStatus = "running";
    return ok({ started: true, estimate: 44 }, 202);
  }
  if (url === "/api/short-reels/projects/srp_1/reels") return ok({ reels: [0, 1, 2, 3].map(reel), counts: { total: 4, review: 3, approved: reelStatus === "approved" ? 1 : 0, scheduled: 0, failed: 0 } });
  if (url === "/api/short-reels/reels/srr_0/approve" && method === "POST") { reelStatus = "approved"; return ok({}); }
  if (url === "/api/social/brands") return ok({ brands: [{ id: "br_1", name: "My brand", timezone: "UTC" }] });
  return new Response("{}", { status: 404 });
});

/** EventSource stand-in: the test sends the events. */
class FakeEs {
  static last: FakeEs | null = null;
  listeners: Record<string, ((e: MessageEvent) => void)[]> = {};
  onerror: (() => void) | null = null;
  constructor(public url: string) { FakeEs.last = this; }
  addEventListener(t: string, f: (e: MessageEvent) => void) { (this.listeners[t] ??= []).push(f); }
  emit(t: string, data: unknown) { for (const f of this.listeners[t] ?? []) f({ data: JSON.stringify(data) } as MessageEvent); }
  close() { /* nothing */ }
}
vi.stubGlobal("EventSource", FakeEs);

const { ReelStudio } = await import("../studio");

let host: HTMLDivElement | null = null;
let root: Root | null = null;
const settle = async (ms = 80) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const button = (name: string | RegExp) => [...document.body.querySelectorAll("button")].find((b) => (typeof name === "string" ? b.textContent === name : name.test(b.textContent ?? ""))) as HTMLButtonElement;
const click = async (el: Element | undefined | null) => { if (!el) throw new Error("not found"); await act(async () => { (el as HTMLElement).click(); }); await settle(); };
const typeInto = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value); el.dispatchEvent(new Event("input", { bubbles: true })); });
};
const mount = async () => { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); await act(async () => { root!.render(<ReelStudio />); }); await settle(150); };
const pick = async (el: HTMLSelectElement, value: string) => { await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, value); el.dispatchEvent(new Event("change", { bubbles: true })); }); };
const byLabel = (label: string) => document.querySelector(`button[aria-label="${label}"]`);
const media = () => document.querySelector('section[aria-label="Media"]') as HTMLElement;

afterEach(async () => { await act(async () => root?.unmount()); host?.remove(); root = null; host = null; calls.length = 0; projectStatus = "draft"; reelStatus = "review"; needsTranscriptOnce = true; stt = false; created = false; mediaList = []; FakeEs.last = null; vi.restoreAllMocks(); try { window.localStorage.clear(); } catch { /* none */ } });

describe("the studio", () => {
  it("takes an uploaded video into Media, shows the cost first, runs the agent, and lets you review and approve a reel", async () => {
    await mount();
    expect(document.body.textContent).toContain("AI Clipping");
    expect(document.body.textContent).toContain("Transcript (needed)"); // this server has no speech-to-text service
    // No video yet: the button is not greyed out; pressing it says what is missing.
    expect(button("Process video").disabled).toBe(false);
    expect(document.querySelector('[data-testid="process-hint"]')!.textContent).toContain("Add a video first");
    await click(button("Process video"));
    expect(document.body.textContent).toContain("Add a video first: upload one, paste a link, or choose one from Media.");
    expect(calls.some((c) => c.url === "/api/short-reels/projects" && c.method === "POST")).toBe(false);
    expect(media().textContent).toContain("No videos yet");

    // The full video goes up in chunks and then into Media, where it is chosen for the project.
    const input = document.querySelector('input[aria-label="Upload the full video"]') as HTMLInputElement;
    await act(async () => { Object.defineProperty(input, "files", { value: [new File([new Uint8Array(200_000)], "talk.mp4", { type: "video/mp4" })], configurable: true }); input.dispatchEvent(new Event("change", { bubbles: true })); });
    await settle(250);
    expect(calls.find((c) => (c.body as { action?: string })?.action === "start")!.body).toMatchObject({ name: "talk.mp4", size: 200_000 });
    expect(calls.some((c) => (c.body as { action?: string })?.action === "finish")).toBe(true);
    expect(media().textContent).toContain("talk.mp4"); // it is in Media
    const source = document.querySelector('[data-testid="source-video"]')!;
    expect(source.textContent).toContain("talk.mp4");
    expect(source.textContent).toContain("150 MB");
    expect(source.querySelector("video")!.getAttribute("src")).toBe("/api/uploads/mu1.mp4");

    await typeInto(document.getElementById("sr-goal") as HTMLTextAreaElement, "Get agency owners to try our AI sales agent");
    await typeInto(document.getElementById("sr-aud") as HTMLInputElement, "Agency owners");
    await pick(document.getElementById("sr-length") as HTMLSelectElement, "30"); await pick(document.getElementById("sr-length") as HTMLSelectElement, "45");
    await click(document.querySelector('button[aria-label="Retro Gold"]')); await click(button("16:9 Landscape"));
    await typeInto(document.getElementById("sr-instr") as HTMLTextAreaElement, "Keep the scene with the cat");
    await click(button("Process video"));
    await settle(150);
    expect(calls.find((c) => c.url === "/api/short-reels/projects" && c.method === "POST")!.body).toMatchObject({ mediaId: "mu1", lengthSec: 45, count: 4, platforms: ["ig", "yt"], format: "16:9", captionStyle: "retro-gold", instructions: "Keep the scene with the cat" });
    expect(document.body.textContent).toContain("no speech-to-text service"); // and nothing was charged

    await typeInto(document.querySelector('textarea[aria-label="Transcript text"]') as HTMLTextAreaElement, "1\n00:00:02,000 --> 00:00:05,000\nHello there.");
    await click(button("Run AI Reel Agent"));
    await settle(150);
    const dialog = document.querySelector('[role="dialog"][aria-label="Cost estimate"]')!;
    expect(dialog.textContent).toContain("up to 44 Build Credits");
    await click([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Run"));
    await settle(100);
    expect(FakeEs.last?.url).toBe("/api/short-reels/projects/srp_1/events");
    await act(async () => { FakeEs.last!.emit("stage", { status: "running", stages: { ingest: "done", transcribe: "done", analyze: "done", edit: "running", verify: "pending", thumbnail: "pending" }, progress: 52, message: "Cutting and captioning reel 2 (pass 1)…", error: "", updatedAt: 2 }); });
    expect(document.querySelector('[data-testid="stepper"]')!.textContent).toContain("Cutting and captioning reel 2 (pass 1)…");

    projectStatus = "review";
    await act(async () => { FakeEs.last!.emit("end", "review"); });
    await settle(200);
    // The result: the reel playing, its panel, and every clip as a cover under "All clips from …".
    expect(document.body.textContent).toContain("All clips from talk.mp4");
    expect(document.querySelectorAll('section[aria-label="Generated reels"] button[aria-pressed]')).toHaveLength(4);
    expect((document.querySelector('video[aria-label="Reel preview"]') as HTMLVideoElement).getAttribute("src")).toBe("/api/uploads/reel-0.mp4");
    expect([...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual(["Actions", "Transcript", "Scores"]);
    const download = () => document.getElementById("download-btn") as HTMLButtonElement;
    expect(download().disabled).toBe(true); // not until it is approved
    await click(document.getElementById("approve-btn"));
    await settle(150);
    expect(download().disabled).toBe(false);
    expect(document.body.textContent).toContain("Instagram Reels and YouTube Shorts will be shared directly to your connected accounts at the scheduled time.");
    // Another clip is chosen from the grid and plays in the player; the tabs switch.
    await click(document.querySelector('button[aria-label="Clip 2: Moment 2"]'));
    expect(document.querySelector('[aria-label="Results"] > div')!.textContent).toContain("Moment 2");
    await click([...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === "Transcript"));
    expect(document.getElementById("transcript-highlight")).not.toBeNull();
    await click([...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === "Scores"));
    expect(document.body.textContent).toContain("Goal match");
  }, 60_000);

  it("Process video with only a link pasted: downloads it into Media, then makes the project from it", async () => {
    await mount();
    await typeInto(document.getElementById("sr-link") as HTMLInputElement, "https://cdn.example.com/talk.mp4");
    expect(document.querySelector('[data-testid="process-hint"]')!.textContent).toContain("download the link into Media");
    await click(button("Process video"));
    expect(calls.some((c) => (c.body as { action?: string })?.action === "link")).toBe(true);
    await settle(1500); // the download is read every second; the project follows by itself
    const made = calls.find((c) => c.url === "/api/short-reels/projects" && c.method === "POST");
    expect(made?.body).toMatchObject({ mediaId: "ml1", goal: "Find the most engaging, high-retention moments", platforms: ["ig", "yt"] });
  }, 30_000);

  it("Process video says what is wrong instead of doing nothing: a YouTube link without the ownership box, and an empty goal", async () => {
    await mount();
    await typeInto(document.getElementById("sr-link") as HTMLInputElement, "https://youtu.be/aqz-KE-bpKQ");
    await click(button("Process video"));
    expect(document.body.textContent).toContain("Tick the box to confirm you own this video");
    expect(calls.some((c) => (c.body as { action?: string })?.action === "link")).toBe(false);
  }, 30_000);

  it("Create transcript works from a pasted YouTube link, with no video chosen: it reads the captions with their times", async () => {
    await mount();
    const create = () => document.querySelector('[data-testid="create-transcript"]') as HTMLButtonElement;
    expect(create().disabled).toBe(true);
    expect(document.querySelector('[data-testid="transcript-hint"]')!.textContent).toContain("paste a link");
    await typeInto(document.getElementById("sr-link") as HTMLInputElement, "https://youtu.be/aqz-KE-bpKQ");
    expect(create().disabled).toBe(false);
    await click(create());
    expect(calls.some((c) => (c.body as { action?: string })?.action === "captions")).toBe(true);
    expect((document.querySelector('textarea[aria-label="Transcript text"]') as HTMLTextAreaElement).value).toContain("00:00:00,000 --> 00:00:19,000");
    expect(document.body.textContent).toContain("Transcript created from the video's captions");
  }, 30_000);

  it("Create transcript writes the words of the chosen video into the Transcript box", async () => {
    mediaList = [mk("a", "Interview.mp4")];
    await mount();
    const create = () => document.querySelector('[data-testid="create-transcript"]') as HTMLButtonElement;
    expect(create().disabled).toBe(true); // no video chosen yet
    await click(media().querySelector('article[aria-label="Interview.mp4"] button.btn-primary'));
    expect(create().disabled).toBe(false);
    await click(create());
    await settle(1800); // the job is read every 1.5 seconds
    expect((document.querySelector('textarea[aria-label="Transcript text"]') as HTMLTextAreaElement).value).toContain("Why most AI launches fail in week one.");
    expect(document.body.textContent).toContain("Transcript created: 1 lines");
    expect(button("Download transcript")).toBeTruthy();
  }, 30_000);

  it("shows the video as soon as a YouTube link is pasted, with each quality and its size, and downloads the one chosen", async () => {
    await mount();
    await typeInto(document.getElementById("sr-link") as HTMLInputElement, "https://youtu.be/aqz-KE-bpKQ");
    await settle(900); // the link is read a moment after it stops changing
    const p = document.querySelector('[data-testid="youtube-preview"]')!;
    expect(p.textContent).toContain("How To Earn 10 Crores Using AI");
    expect(p.textContent).toContain("Nitin Bajaj");
    expect(p.textContent).toContain("18 min 53 s");
    expect(p.textContent).toContain("720p");
    expect(p.textContent).toContain("about 149 MB");
    expect(p.querySelector("img")!.getAttribute("src")).toBe("https://i.ytimg.com/vi/aqz-KE-bpKQ/hq.jpg");
    const dl = p.querySelector('button[aria-label="Download 720p"]') as HTMLButtonElement;
    expect(dl.disabled).toBe(true); // not until the ownership box is ticked
    await click(document.querySelector("label input[type='checkbox']") as HTMLInputElement);
    await click(p.querySelector('button[aria-label="Download 720p"]') as HTMLButtonElement);
    const sent = calls.find((c) => (c.body as { action?: string })?.action === "link")!.body as { height: number; confirmRights: boolean };
    expect(sent).toMatchObject({ height: 720, confirmRights: true });
    expect(document.querySelector('[data-testid="link-download"]')).not.toBeNull();
  }, 30_000);

  it("shows a YouTube download as it happens: how much has arrived, of how much, and what it is doing, then saves it to Media", async () => {
    await mount();
    const box = document.getElementById("sr-link") as HTMLInputElement;
    await typeInto(box, "https://youtu.be/aqz-KE-bpKQ");
    expect(document.body.textContent).toContain("I own this video or have permission to use it");
    expect(button("Get video").disabled).toBe(true); // not until it is ticked
    await click(document.querySelector("label input[type='checkbox']") as HTMLInputElement);
    await click(button("Get video"));
    expect((calls.find((c) => (c.body as { action?: string })?.action === "link")!.body as { confirmRights: boolean }).confirmRights).toBe(true);
    // At once: a status card with a moving bar, before any data has arrived.
    const card = document.querySelector('[data-testid="link-download"]')!;
    expect(card.textContent).toContain("Downloading your video from YouTube");
    expect(card.textContent).toContain("Waiting for the first data");
    await settle(1300); // the status is read every second
    expect(document.body.textContent).toContain("Saved to Media: Big Buck Bunny.mp4");
    expect(document.querySelector('[data-testid="link-download"]')).toBeNull();
    expect(media().textContent).toContain("Big Buck Bunny.mp4");
    expect(media().textContent).toContain("From YouTube");
    expect(media().querySelector('a[href="https://www.youtube.com/watch?v=aqz-KE-bpKQ"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="source-video"] video')!.getAttribute("src")).toBe("/api/uploads/ml1.mp4"); // chosen for the project
  }, 30_000);

  it("shows the amount downloaded of the whole, with the phase, and lets you cancel", async () => {
    await mount();
    await typeInto(document.getElementById("sr-link") as HTMLInputElement, "https://cdn.example.com/slow.mp4");
    await click(button("Get video"));
    await settle(1300);
    expect(document.querySelector('[data-testid="download-amount"]')!.textContent).toBe("42 MB of 120 MB (35%)");
    expect(document.querySelector('[data-testid="link-download"]')!.textContent).toContain("Downloading the video…");
    expect(document.querySelector('[data-testid="link-download"] [role="progressbar"]')!.getAttribute("aria-valuenow")).toBe("35");
    expect(button("Get video")).toBeUndefined(); // it is Cancel while it downloads
    await click(button("Cancel"));
    expect(calls.some((c) => (c.body as { action?: string; id?: string })?.action === "cancel" && (c.body as { id: string }).id === "ln_slow")).toBe(true);
    expect(document.body.textContent).toContain("Download cancelled.");
    expect(button("Get video")).toBeDefined();
  }, 30_000);

  it("sends a direct file link without any ownership box", async () => {
    await mount();
    await typeInto(document.getElementById("sr-link") as HTMLInputElement, "https://cdn.example.com/talk.mp4");
    expect(document.body.textContent).not.toContain("I own this video");
    await click(button("Get video"));
    expect(calls.find((c) => (c.body as { action?: string })?.action === "link")!.body).toMatchObject({ url: "https://cdn.example.com/talk.mp4", confirmRights: false });
  }, 30_000);
});

describe("Media", () => {
  it("lists a download in progress and a failed one, with the reason", async () => {
    mediaList = [mk("d", "cdn.example.com/talk.mp4", { status: "downloading", sizeBytes: 0, progress: { received: 50_000_000, total: 200_000_000, phase: "Downloading…" } }), mk("f", "youtube.com/watch?v=x", { status: "failed", error: "YouTube said no." })];
    await mount();
    const m = media();
    expect(m.querySelector('article[aria-label="cdn.example.com/talk.mp4"]')!.textContent).toContain("50 MB of 200 MB");
    expect(m.querySelector('[role="progressbar"][aria-label="Download of cdn.example.com/talk.mp4"]')!.getAttribute("aria-valuenow")).toBe("25");
    expect(m.querySelector('article[aria-label="youtube.com/watch?v=x"]')!.textContent).toContain("YouTube said no.");
    expect(m.querySelector('[data-testid="media-stats"]')!.textContent).toContain("0 videos · 0 KB of");
  });

  it("lists every video with its size, length, source and the disk, and the 100 GB quota", async () => {
    mediaList = [mk("a", "Interview.mp4", { source: "link", link: "https://cdn.example.com/interview.mp4", sizeBytes: 2_500_000_000, durationSec: 3725 }), mk("b", "Launch talk.mp4", { usedBy: [{ id: "srp_9", name: "Launch reels" }] })];
    await mount();
    const m = media();
    expect(m.textContent).toContain("You can keep at least 100 GB here.");
    expect(m.querySelector('[data-testid="media-stats"]')!.textContent).toBe("2 videos · 2.65 GB of 100.0 GB usedServer disk: 129.0 GB free of 201.0 GB");
    const a = m.querySelector('article[aria-label="Interview.mp4"]')!;
    expect(a.textContent).toContain("1 h 2 min");
    expect(a.textContent).toContain("2.50 GB");
    expect(a.textContent).toContain("From a link");
    expect(a.querySelector("video")!.getAttribute("src")).toBe("/api/uploads/a.mp4#t=1");
    expect(m.querySelector('article[aria-label="Launch talk.mp4"]')!.textContent).toContain("Used by: Launch reels");
  });

  it("uses a video again for a new project, without downloading it twice", async () => {
    mediaList = [mk("a", "Interview.mp4")];
    await mount();
    expect(document.querySelector('[data-testid="source-video"]')).toBeNull();
    await click(button("Use for a new project"));
    expect(document.querySelector('[data-testid="source-video"]')!.textContent).toContain("Interview.mp4");
    expect(button("Selected")).toBeDefined();
    await typeInto(document.getElementById("sr-goal") as HTMLTextAreaElement, "Get agency owners to try our AI sales agent");
    await typeInto(document.getElementById("sr-aud") as HTMLInputElement, "Agency owners");
    await click(button("Process video"));
    await settle(150);
    expect(calls.find((c) => c.url === "/api/short-reels/projects" && c.method === "POST")!.body).toMatchObject({ mediaId: "a" });
    expect(calls.some((c) => (c.body as { action?: string })?.action === "link")).toBe(false); // nothing was downloaded
  }, 30_000);

  it("deletes a video after asking, and refuses one a project still uses, saying which", async () => {
    mediaList = [mk("a", "Interview.mp4"), mk("b", "Launch talk.mp4", { usedBy: [{ id: "srp_9", name: "Launch reels" }] })];
    await mount();
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    await click(byLabel("Delete Interview.mp4"));
    expect(ask).toHaveBeenCalledWith(expect.stringContaining("Interview.mp4"));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    ask.mockReturnValue(true);
    await click(byLabel("Delete Interview.mp4"));
    await settle(100);
    expect(calls.find((c) => c.method === "DELETE")!.url).toBe("/api/short-reels/media/a");
    expect(media().textContent).not.toContain("Interview.mp4");
    await click(byLabel("Delete Launch talk.mp4"));
    await settle(100);
    expect(media().querySelector('[role="alert"]')!.textContent).toContain('used by the project "Launch reels"');
    expect(media().textContent).toContain("Launch talk.mp4"); // still there
  }, 30_000);
});
