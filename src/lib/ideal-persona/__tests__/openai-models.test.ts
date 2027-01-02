// Finding an OpenAI model the account can really use: the configured one first, then the best chat model the account has.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetModels, isModelProblem, listModels, rankModels, sendWithAvailableModel } from "../openai-models";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const models = (...ids: string[]) => json({ data: ids.map((id) => ({ id })) });
beforeEach(() => forgetModels());

/** A fake OpenAI: `accepts` says which models answer 200, `others` is what the rest get; the model list is `ids`. */
function fake(accepts: string[], ids: string[], others = 404) {
  const asked: string[] = [];
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/v1/models")) { asked.push("(list)"); return models(...ids); }
    const model = JSON.parse(String(init.body)).model as string;
    asked.push(model);
    return accepts.includes(model) ? json({ ok: true }) : json({}, others);
  });
  const send = (m: string) => fetcher("https://api.openai.com/v1/chat/completions", { method: "POST", body: JSON.stringify({ model: m }) });
  return { fetcher, send, asked };
}
const run = (f: ReturnType<typeof fake>, model = "astra-x") => sendWithAvailableModel({ model, key: "sk-test", fetcher: f.fetcher, send: f.send });

describe("ranking the models on an account", () => {
  it("puts the known good chat models first, in order, then plain names before their variants", () => {
    expect(rankModels(["gpt-4o-mini", "gpt-4.1", "gpt-4o", "gpt-5-nano", "gpt-5", "gpt-5-2025-08-07"])).toEqual(["gpt-4o", "gpt-4.1", "gpt-4o-mini", "gpt-5", "gpt-5-nano", "gpt-5-2025-08-07"]);
  });
  it("leaves out models that cannot write text, and the one that just failed", () => {
    const ids = ["text-embedding-3-small", "whisper-1", "dall-e-3", "gpt-image-1", "gpt-4o-audio-preview", "gpt-4o-realtime-preview", "gpt-4o-transcribe", "gpt-4o-mini-tts", "omni-moderation-latest", "gpt-4o-search-preview", "gpt-3.5-turbo-instruct", "davinci-002", "gpt-4o", "gpt-4o-mini"];
    expect(rankModels(ids)).toEqual(["gpt-4o", "gpt-4o-mini"]);
    expect(rankModels(ids, ["gpt-4o"])).toEqual(["gpt-4o-mini"]);
    expect(rankModels(["o3-mini", "gpt-4o"])).toEqual(["gpt-4o", "o3-mini"]);
  });
  it("treats not found, not allowed and not supported as model problems, and a bad key or a busy account as something else", () => {
    for (const s of [400, 403, 404]) expect(isModelProblem(s), String(s)).toBe(true);
    for (const s of [200, 401, 429, 500, 503]) expect(isModelProblem(s), String(s)).toBe(false);
  });
  it("reads the account's model list, and gives [] when OpenAI will not say", async () => {
    expect(await listModels("k", async () => models("gpt-4o", "whisper-1"))).toEqual(["gpt-4o", "whisper-1"]);
    expect(await listModels("k", async () => json({}, 401))).toEqual([]);
    expect(await listModels("k", async () => { throw new Error("offline"); })).toEqual([]);
    expect(await listModels("k", async () => json({ data: [{ id: 5 }, { id: "gpt-4o" }, null as never] }))).toEqual(["gpt-4o"]);
  });
});

describe("using the model the account has", () => {
  it("uses the configured model when it works, and never asks for the list", async () => {
    const f = fake(["astra-x"], ["gpt-4o"]);
    const r = await run(f);
    expect(r).toMatchObject({ model: "astra-x", tried: ["astra-x"] });
    expect(r.res.ok).toBe(true);
    expect(r.switchedFrom).toBeUndefined();
    expect(f.asked).toEqual(["astra-x"]);
  });
  it("when the model is not found, takes the best chat model the account has", async () => {
    const f = fake(["gpt-4.1"], ["whisper-1", "gpt-4.1", "gpt-4o-mini"]);
    const r = await run(f);
    expect(r).toMatchObject({ model: "gpt-4.1", switchedFrom: "astra-x", tried: ["astra-x", "gpt-4.1"] });
    expect(r.res.ok).toBe(true);
  });
  it("remembers the model that worked, so the next request does not fail first", async () => {
    const f = fake(["gpt-4o-mini"], ["gpt-4o", "gpt-4o-mini"]);
    await run(f);
    f.asked.length = 0;
    const again = await run(f);
    expect(f.asked).toEqual(["gpt-4o-mini"]);
    expect(again).toMatchObject({ model: "gpt-4o-mini", switchedFrom: "astra-x" });
  });
  it("forgets it after an hour, and tries the configured model again", async () => {
    const f = fake(["gpt-4o"], ["gpt-4o"]);
    await sendWithAvailableModel({ model: "astra-x", key: "k", fetcher: f.fetcher, send: f.send, now: 1_000 });
    f.asked.length = 0;
    await sendWithAvailableModel({ model: "astra-x", key: "k", fetcher: f.fetcher, send: f.send, now: 1_000 + 61 * 60 * 1000 });
    expect(f.asked[0]).toBe("astra-x");
  });
  it("does not go looking for another model when the problem is the key, the quota or an outage", async () => {
    for (const status of [401, 429, 500]) {
      const f = fake([], ["gpt-4o"], status);
      const r = await run(f);
      expect(r.res.status).toBe(status);
      expect(f.asked, String(status)).toEqual(["astra-x"]);
    }
  });
  it("gives up after three other models, and reports every one it tried", async () => {
    const f = fake([], ["gpt-4o", "gpt-4.1", "gpt-4o-mini", "gpt-4.1-mini", "gpt-4-turbo"]);
    const r = await run(f);
    expect(r.res.ok).toBe(false);
    expect(r.tried).toEqual(["astra-x", "gpt-4o", "gpt-4.1", "gpt-4o-mini"]);
  });
  it("hands back the original answer when the account's model list cannot be read", async () => {
    const fetcher = vi.fn(async (url: string) => (url.endsWith("/v1/models") ? json({}, 403) : json({}, 404)));
    const r = await sendWithAvailableModel({ model: "astra-x", key: "k", fetcher, send: () => fetcher("https://api.openai.com/v1/chat/completions") });
    expect(r).toMatchObject({ model: "astra-x", tried: ["astra-x"] });
    expect(r.res.status).toBe(404);
  });
});
