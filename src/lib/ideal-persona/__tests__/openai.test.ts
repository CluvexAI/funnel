// The persona writer runs on OpenAI with the analyst's key and model setting. Each way it can fail has its own plain message, and none of
// them repeats the key, the request or what OpenAI sent back.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { GenerationError } from "../errors";
import { forgetModels } from "../openai-models";
import { makeIcpGenerator } from "../openai";

beforeEach(() => forgetModels());

const KEY = "sk-test-0123456789abcdefSECRET";
const req = { system: "You write.", prompt: "Write it.", schemaHint: '{"a":1}', maxTokens: 900, temperature: 0.5 };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ok = (content: string) => reply({ choices: [{ message: { content } }] });
type Env = Record<string, string>;
const writer = (env: Env, fetcher: (url: string, init: RequestInit) => Promise<Response>) => makeIcpGenerator({ env: env as NodeJS.ProcessEnv, fetcher });
const failure = async (env: Env, fetcher: (url: string, init: RequestInit) => Promise<Response>) => {
  try { await writer(env, fetcher)(req, () => null); } catch (e) { return e as GenerationError; }
  throw new Error("it did not fail");
};

describe("the persona writer on OpenAI", () => {
  it("sends the key and the analyst's model, asks for JSON, and returns what the model wrote", async () => {
    const fetcher = vi.fn(async () => ok('{"personas":[1]}'));
    const r = await writer({ OPENAI_API_KEY: KEY, ICP_AGENT_OPENAI_MODEL: "my-model" }, fetcher)<{ personas: number[] }>(req, () => ({ personas: [] }));
    expect(r).toMatchObject({ ok: true, provider: "openai", data: { personas: [1] } });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ model: "my-model", max_completion_tokens: 900, response_format: { type: "json_object" } });
    expect(body).not.toHaveProperty("temperature"); // some newer models refuse anything but their default
    expect(body.messages[0].content).toContain('matching: {"a":1}');
    expect(body.messages[1]).toEqual({ role: "user", content: "Write it." });
  });
  it("copes with JSON wrapped in text, and says when the answer is not JSON", async () => {
    const env = { OPENAI_API_KEY: KEY };
    expect((await writer(env, async () => ok('Here you go:\n{"a":2}\nDone'))(req, () => null)).data).toEqual({ a: 2 });
    expect((await failure(env, async () => ok("no json at all"))).code).toBe("bad_answer");
    expect((await failure(env, async () => reply({ choices: [] }))).code).toBe("bad_answer");
  });
  it("tells a refused key, a missing model, a busy account, a bad request and an outage apart", async () => {
    const env = { OPENAI_API_KEY: KEY, ICP_AGENT_OPENAI_MODEL: "astra-x" };
    expect(await failure(env, async () => reply({}, 401))).toMatchObject({ code: "rejected", message: expect.stringContaining("did not accept the key") });
    expect((await failure(env, async () => reply({}, 403))).code).toBe("model_missing"); // not allowed to use this model
    expect(await failure(env, async () => reply({}, 404))).toMatchObject({ code: "model_missing", message: expect.stringContaining('"astra-x"') });
    expect(await failure(env, async () => reply({}, 400))).toMatchObject({ code: "model_missing", message: expect.stringContaining("ICP_AGENT_OPENAI_MODEL") });
    expect((await failure(env, async () => reply({}, 429))).code).toBe("busy");
    expect((await failure(env, async () => reply({}, 500))).code).toBe("upstream");
    expect((await failure(env, async () => { throw new Error("socket hang up"); })).code).toBe("upstream");
  });
  it("never repeats the key or what OpenAI sent back in a message", async () => {
    const env = { OPENAI_API_KEY: KEY };
    for (const status of [400, 401, 403, 404, 429, 500]) {
      const e = await failure(env, async () => reply({ error: { message: `bad key ${KEY} for org-secret-123` } }, status));
      expect(e.message, String(status)).not.toContain(KEY);
      expect(e.message, String(status)).not.toContain("org-secret-123");
    }
    expect((await failure(env, async () => { throw new Error(`failed with ${KEY}`); })).message).not.toContain(KEY);
  });
  it("ignores a model setting that holds a key: it is never sent, and the writer still works on the fallback model", async () => {
    const fetcher = vi.fn(async (_u: string, _i: RequestInit) => reply({ choices: [{ message: { content: '{"personas":[1]}' } }] }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await writer({ OPENAI_API_KEY: KEY, ICP_AGENT_OPENAI_MODEL: "sk-proj-pastedinthewrongplace1234" }, fetcher)<{ personas: number[] }>(req, () => ({ personas: [] }));
    expect(r).toMatchObject({ provider: "openai", model: "gpt-4o", data: { personas: [1] } });
    expect(JSON.stringify(fetcher.mock.calls)).not.toContain("pastedinthewrongplace");
    expect(warn.mock.calls.flat().join(" ")).not.toContain("pastedinthewrongplace");
    warn.mockRestore();
  });
  it("without an OpenAI key it hands over to the shared writers instead of calling OpenAI", async () => {
    const fetcher = vi.fn(async () => ok("{}"));
    const r = await writer({}, fetcher)(req, () => "fallback" as string | null);
    expect(fetcher).not.toHaveBeenCalled();
    expect(r.provider).not.toBe("openai");
  });
});

describe("when the configured model is not on the account", () => {
  const accountHas = (ok: string) => vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/v1/models")) return reply({ data: [{ id: "whisper-1" }, { id: ok }, { id: "gpt-4o-mini" }] });
    return JSON.parse(String(init.body)).model === ok ? ok_('{"personas":[1]}') : reply({ error: { message: "The model does not exist" } }, 404);
  });
  const ok_ = ok;
  it("writes with a model the account has and says which one it used", async () => {
    const fetcher = accountHas("gpt-4.1");
    const r = await writer({ OPENAI_API_KEY: KEY, ICP_AGENT_OPENAI_MODEL: "astra-x" }, fetcher)<{ personas: number[] }>(req, () => ({ personas: [] }));
    expect(r).toMatchObject({ provider: "openai", model: "gpt-4.1", data: { personas: [1] } });
  });
  it("names every model it tried when none worked, never repeating the key", async () => {
    const fetcher = vi.fn(async (url: string) => (url.endsWith("/v1/models") ? reply({ data: [{ id: "gpt-4o" }, { id: "gpt-4.1" }] }) : reply({}, 404)));
    const e = await failure({ OPENAI_API_KEY: KEY, ICP_AGENT_OPENAI_MODEL: "astra-x" }, fetcher);
    expect(e.code).toBe("model_missing");
    expect(e.message).toContain('"astra-x"');
    expect(e.message).toContain('"gpt-4o"');
    expect(e.message).toContain('"gpt-4.1"');
    expect(e.message).not.toContain(KEY);
  });
});
