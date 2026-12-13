// Gemini picture generation: the request it sends, and a clear reason for every way it can fail. No network.
import { describe, expect, it } from "vitest";
import { GEMINI_IMAGE_FALLBACK_MODEL, GEMINI_IMAGE_MODEL, geminiImage, lastGeminiImageError } from "../gemini";

const PNG = Buffer.from("89504e470d0a1a0a", "hex");
const ok = (mime = "image/png") => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "here" }, { inlineData: { mimeType: mime, data: PNG.toString("base64") } }] } }] }), { status: 200 });
const err = (status: number, message = "x") => new Response(JSON.stringify({ error: { message } }), { status });

describe("geminiImage", () => {
  it("sends the prompt with the key in a header (never in the address) and returns the picture", async () => {
    const seen: { url: string; key: string | null; body: { contents: { parts: { text: string }[] }[]; generationConfig: { responseModalities: string[]; imageConfig: { aspectRatio: string } } } }[] = [];
    const out = await geminiImage({ prompt: "A plate of noodles", key: "KEY-123", aspect: "16:9" }, {}, (async (url: URL | string, init?: RequestInit) => {
      seen.push({ url: String(url), key: new Headers(init?.headers).get("x-goog-api-key"), body: JSON.parse(String(init?.body)) });
      return ok();
    }) as typeof fetch);
    expect(out).toMatchObject({ mime: "image/png", model: GEMINI_IMAGE_MODEL });
    expect(out!.bytes.equals(PNG)).toBe(true);
    expect(seen[0].url).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_IMAGE_MODEL}:generateContent`);
    expect(seen[0].url).not.toContain("KEY-123");
    expect(seen[0].key).toBe("KEY-123");
    expect(seen[0].body.contents[0].parts[0].text).toBe("A plate of noodles");
    expect(seen[0].body.generationConfig).toEqual({ responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "16:9" } });
  });
  it("keeps a jpeg as a jpeg, and uses the model the admin names", async () => {
    let url = "";
    const out = await geminiImage({ prompt: "p", key: "k" }, { GEMINI_IMAGE_MODEL: "gemini-3-pro-image" }, (async (u: URL | string) => { url = String(u); return ok("image/jpeg"); }) as typeof fetch);
    expect(out?.mime).toBe("image/jpeg");
    expect(url).toContain("/gemini-3-pro-image:");
  });
  it("says what to do when the quota is used up, and does not try the older model for it", async () => {
    let calls = 0;
    const out = await geminiImage({ prompt: "p", key: "k" }, {}, (async () => { calls++; return err(429); }) as typeof fetch);
    expect(out).toBeNull();
    expect(calls).toBe(1);
    expect(lastGeminiImageError()).toMatch(/quota.*billing/i);
  });
  it("says the key was refused", async () => {
    expect(await geminiImage({ prompt: "p", key: "k" }, {}, (async () => err(403)) as typeof fetch)).toBeNull();
    expect(lastGeminiImageError()).toMatch(/refused the key \(403\)/);
  });
  it("tries the older model when the main one is unknown to the key", async () => {
    const models: string[] = [];
    const out = await geminiImage({ prompt: "p", key: "k" }, {}, (async (u: URL | string) => { models.push(String(u).split("/models/")[1].split(":")[0]); return models.length === 1 ? err(404) : ok(); }) as typeof fetch);
    expect(models).toEqual([GEMINI_IMAGE_MODEL, GEMINI_IMAGE_FALLBACK_MODEL]);
    expect(out?.model).toBe(GEMINI_IMAGE_FALLBACK_MODEL);
  });
  it("reports a blocked or empty answer, a missing key, and a slow or unreachable Google", async () => {
    expect(await geminiImage({ prompt: "p", key: "k" }, {}, (async () => new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }), { status: 200 })) as typeof fetch)).toBeNull();
    expect(lastGeminiImageError()).toMatch(/SAFETY/);
    expect(await geminiImage({ prompt: "p", key: "k" }, {}, (async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "no picture" }] } }] }), { status: 200 })) as typeof fetch)).toBeNull();
    expect(lastGeminiImageError()).toMatch(/no picture/);
    expect(await geminiImage({ prompt: "p", key: "  " })).toBeNull();
    expect(lastGeminiImageError()).toMatch(/No Gemini key/);
    expect(await geminiImage({ prompt: "p", key: "k" }, {}, (async () => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); }) as typeof fetch)).toBeNull();
    expect(lastGeminiImageError()).toMatch(/did not answer in time/);
    expect(await geminiImage({ prompt: "p", key: "k" }, {}, (async () => { throw new Error("offline"); }) as typeof fetch)).toBeNull();
    expect(lastGeminiImageError()).toMatch(/Could not reach Google/);
  });
});
