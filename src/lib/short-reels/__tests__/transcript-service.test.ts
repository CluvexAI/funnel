// Short Video Reels: the fast transcript from the youtube-transcript.ai service. The network is a stand-in: nothing is sent.
import { describe, expect, it } from "vitest";
import { fetchCaptions } from "../captions";
import { fetchFromService, readMarkdown, serviceKey } from "../transcript-service";
import { parseTranscriptText } from "../transcript";

const MD = `# Transcript: How To Earn 10 Crores Using AI

Source video: https://www.youtube.com/watch?v=YdI_VNF0cOY
Language: hi · Duration: 3:27 · Words: 481
Other available languages: a-en (en) [auto], de-DE (de-DE)

[0:00] आज हम बात करेंगे कि AI से पैसे कैसे कमाएं।

[0:19] सबसे पहले अपना workflow बनाइए,
और फिर उसे automate कीजिए।

[1:05] यही असली तरीका है।

[3:00] धन्यवाद।
`;
const reply = (body: string, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch;
const URL_ = "https://youtu.be/YdI_VNF0cOY?si=abc";

describe("reading the service's Markdown", () => {
  it("makes cues from the [m:ss] paragraphs, each until the next, with the language and length", () => {
    const r = readMarkdown(MD);
    expect(r.language).toBe("hi");
    expect(r.durationSec).toBe(207);
    expect(r.cues).toEqual([
      [0, 19, "आज हम बात करेंगे कि AI से पैसे कैसे कमाएं।"],
      [19, 46, "सबसे पहले अपना workflow बनाइए, और फिर उसे automate कीजिए।"],
      [65, 115, "यही असली तरीका है।"],
      [180, 27, "धन्यवाद।"],
    ]);
  });
});

describe("the transcript service", () => {
  it("sends only the video id and the key, and gives SRT the transcript reader accepts", async () => {
    let seen: { url: string; auth: string | null } = { url: "", auth: null };
    const f = (async (u: string, init?: RequestInit) => { seen = { url: u, auth: new Headers(init?.headers).get("authorization") }; return new Response(MD, { status: 200 }); }) as unknown as typeof fetch;
    const c = await fetchFromService(URL_, { fetchFn: f, env: { YOUTUBE_TRANSCRIPT_API_KEY: "k_test" }, timeoutMs: 1000 });
    expect(seen).toEqual({ url: "https://youtube-transcript.ai/transcript/YdI_VNF0cOY.txt", auth: "Bearer k_test" });
    expect(c).toMatchObject({ videoId: "YdI_VNF0cOY", lines: 4, durationSec: 207, track: { code: "hi" } });
    expect(parseTranscriptText(c.srt, 207)).toMatchObject({ ok: true });
  });

  it("says in words when there is no key, the key is refused, the limit is used up, or there are no captions", async () => {
    const env = { YOUTUBE_TRANSCRIPT_API_KEY: "k" };
    await expect(fetchFromService(URL_, { env: {} })).rejects.toThrow("YOUTUBE_TRANSCRIPT_API_KEY");
    await expect(fetchFromService(URL_, { fetchFn: reply("", 401), env })).rejects.toThrow("did not accept the API key");
    await expect(fetchFromService(URL_, { fetchFn: reply("", 429), env })).rejects.toThrow("free limit");
    await expect(fetchFromService(URL_, { fetchFn: reply("", 404), env })).rejects.toThrow("no captions");
    await expect(fetchFromService(URL_, { fetchFn: reply("# Transcript\n[0:00] one", 200), env })).rejects.toThrow("almost empty");
    await expect(fetchFromService("https://www.youtube.com/playlist?list=PLx", { fetchFn: reply(MD), env })).rejects.toThrow("not a single video");
    expect(serviceKey({ YOUTUBE_TRANSCRIPT_API_KEY: "  k  " })).toBe("k");
  });

  it("is tried first when there is a key, and the captions are read the other way when it fails", async () => {
    const ok = await fetchCaptions(URL_, {}, { fetchFn: reply(MD), env: { YOUTUBE_TRANSCRIPT_API_KEY: "k" }, timeoutMs: 1000 });
    expect(ok.lines).toBe(4);
    // The service fails, and the other way is not installed here either: the service's reason is what is said.
    const bad = fetchCaptions(URL_, { spawnFn: (() => { throw Object.assign(new Error("x"), { code: "ENOENT" }); }) as never, env: {}, kill: () => undefined, timeoutMs: 500 }, { fetchFn: reply("", 429), env: { YOUTUBE_TRANSCRIPT_API_KEY: "k" }, timeoutMs: 1000 });
    await expect(bad).rejects.toThrow();
  });
});
