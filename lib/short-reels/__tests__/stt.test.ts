// Short Video Reels: the adapter for your own speech-to-text service, against a stand-in that follows the contract. No network.
import { describe, expect, it } from "vitest";
import { httpTranscriptProvider, sttConfigured } from "../stt";

interface Call { url: string; method: string; body: Record<string, unknown>; auth: string }

/** A service that answers each job after `polls` "processing" answers; its words for a chunk are 3 words starting at 1 s of THAT chunk. */
function service(opts: { polls?: number; fail500?: number; failJob?: boolean } = {}) {
  const calls: Call[] = [];
  const jobs = new Map<string, number>();
  let n = 0, errs = opts.fail500 ?? 0;
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : {}, auth: String((init?.headers as Record<string, string>)?.Authorization ?? "") });
    if (errs > 0) { errs--; return new Response("{}", { status: 503 }); }
    if (method === "POST") { const id = `stt_${++n}`; jobs.set(id, 0); return new Response(JSON.stringify({ job_id: id, status: "queued" })); }
    const id = url.split("/").pop()!;
    const seen = (jobs.get(id) ?? 0) + 1;
    jobs.set(id, seen);
    if (opts.failJob) return new Response(JSON.stringify({ status: "failed", error: "model crashed" }));
    if (seen <= (opts.polls ?? 1)) return new Response(JSON.stringify({ status: "processing" }));
    return new Response(JSON.stringify({ status: "done", language: "en", duration: 600, words: [{ w: "one", start: 1, end: 1.4, conf: 0.9 }, { w: "two", start: 1.5, end: 1.9, conf: 0.9 }, { w: "three.", start: 2, end: 2.5, conf: 0.9 }], segments: [] }));
  }) as typeof fetch;
  return { fetcher, calls };
}

const deps = (svc: ReturnType<typeof service>, env: Record<string, string>) => {
  const extracted: { offset: number; length: number; name: string }[] = [], removed: string[] = [];
  return { extracted, removed, d: { fetcher: svc.fetcher, env: env as NodeJS.ProcessEnv, sleep: async () => undefined, extract: async (_f: string, offset: number, length: number, name: string) => { extracted.push({ offset, length, name }); }, remove: async (name: string) => { removed.push(name); } } };
};

describe("the speech-to-text adapter", () => {
  it("is off until the service address is set", () => {
    expect(sttConfigured({} as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(sttConfigured({ STT_BASE_URL: "https://stt.example.com" } as unknown as NodeJS.ProcessEnv)).toBe(true);
  });

  it("sends one job with word timestamps asked for, polls it, and removes the audio afterwards", async () => {
    const svc = service({ polls: 2 });
    const x = deps(svc, { STT_BASE_URL: "https://stt.example.com/", STT_API_KEY: "k-123", APP_ORIGIN: "https://app.example.com" });
    const out = await httpTranscriptProvider(x.d).transcribe({ file: "v.mp4", duration: 400 });
    const post = svc.calls.find((c) => c.method === "POST")!;
    expect(post.url).toBe("https://stt.example.com/v1/transcriptions");
    expect(post.body).toMatchObject({ word_timestamps: true, language: "auto" });
    expect(String(post.body.audio_url)).toMatch(/^https:\/\/app\.example\.com\/api\/uploads\/stt-.*\.wav$/);
    expect(post.auth).toBe("Bearer k-123");
    expect(svc.calls.filter((c) => c.method === "GET")).toHaveLength(3); // two "processing", then done
    expect(out.words.map((w) => w.w)).toEqual(["one", "two", "three."]);
    expect(x.removed).toHaveLength(1);
    expect(x.extracted).toEqual([{ offset: 0, length: 400, name: expect.stringMatching(/\.wav$/) }]);
  });

  it("sends a long video in chunks with an overlap when the service has a limit, then stitches the answers", async () => {
    const svc = service({ polls: 0 });
    const x = deps(svc, { STT_BASE_URL: "https://stt.example.com", STT_MAX_AUDIO_SECONDS: "600" });
    const out = await httpTranscriptProvider(x.d).transcribe({ file: "v.mp4", duration: 1300 });
    expect(svc.calls.filter((c) => c.method === "POST")).toHaveLength(3);
    expect(x.extracted.map((e) => e.offset).sort((a, b) => a - b)).toEqual([0, 598, 1196]);
    expect(out.words.length).toBeGreaterThan(5);
    expect(out.words.every((w, i, a) => i === 0 || w.start >= a[i - 1].start)).toBe(true);
    expect(out.duration).toBeGreaterThan(1190);
    expect(x.removed).toHaveLength(3);
  });

  it("tries again when the service answers with a server error, and says so when it never recovers", async () => {
    const ok = deps(service({ fail500: 1, polls: 0 }), { STT_BASE_URL: "https://stt.example.com" });
    expect((await httpTranscriptProvider(ok.d).transcribe({ file: "v.mp4", duration: 100 })).words).toHaveLength(3);
    const down = deps(service({ fail500: 99 }), { STT_BASE_URL: "https://stt.example.com" });
    await expect(httpTranscriptProvider(down.d).transcribe({ file: "v.mp4", duration: 100 })).rejects.toThrow(/could not be reached/);
    expect(down.removed).toHaveLength(1); // the audio is removed even when it failed
  });

  it("reports a failed job in words, and a missing setting", async () => {
    const bad = deps(service({ failJob: true }), { STT_BASE_URL: "https://stt.example.com" });
    await expect(httpTranscriptProvider(bad.d).transcribe({ file: "v.mp4", duration: 100 })).rejects.toThrow(/model crashed/);
    const none = deps(service(), {});
    await expect(httpTranscriptProvider(none.d).transcribe({ file: "v.mp4", duration: 100 })).rejects.toThrow(/STT_BASE_URL/);
  });
});
