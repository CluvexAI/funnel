// Ideal Customer Persona: the AI writer for personas and their analysis. It runs on OpenAI under the Agent Configuration Center (Admin > AI
// agents): the pause switch, model, extra instructions, key and run log of the ICP agent that made the request all apply (agent-config.ts).
// With no agent named it uses the same key and model setting as the customer analyst (OPENAI_API_KEY, ICP_AGENT_OPENAI_MODEL).
// Each failure says what happened: a key OpenAI refused, a model the account does not have (another one the account has is tried), a busy
// account, a timeout. With no OpenAI key at all it uses the shared writers (Claude or Gemini) as before.

import { generateStructured, type StructuredRequest, type StructuredResult } from "@/lib/content-studio/llm";
import { agentModel, usable, warnBadModel } from "./agent";
import { openIcpCall, pausedMessage, type IcpCall } from "./agent-config";
import { GenerationError } from "./errors";
import { sendWithAvailableModel } from "./openai-models";
import { ICP_AGENTS, isIcpSlug, type IcpSlug } from "./slugs";

/** What a writer returns; `model` is the OpenAI model that wrote it (it can differ from the configured one). */
export type IcpResult<T> = StructuredResult<T> & { model?: string };
export type IcpGenerator = <T>(req: StructuredRequest, fallback: () => T) => Promise<IcpResult<T>>;
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 150_000; // the idea evaluation is a long answer
const OPENAI_URL = "https://api.openai.com/v1";
const ACTION: Record<IcpSlug, string> = { [ICP_AGENTS.persona]: "write_persona", [ICP_AGENTS.analysis]: "write_analysis", [ICP_AGENTS.analyst]: "answer", [ICP_AGENTS.report]: "write_analysis" };
/** Failures OmniRoute may rescue: the model or the account, not the question or the answer. */
const RESCUABLE = new Set(["rejected", "model_missing", "busy", "upstream"]);

/** The JSON object in a reply, or null. json_object mode returns plain JSON; this also copes with a fenced or wrapped one. */
function parseJson(text: string): unknown {
  for (const candidate of [text, text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)]) {
    try { const v = JSON.parse(candidate); if (v && typeof v === "object") return v; } catch { /* try the next form */ }
  }
  return null;
}

export function makeIcpGenerator(opts: { env?: NodeJS.ProcessEnv; fetcher?: Fetcher; open?: typeof openIcpCall } = {}): IcpGenerator {
  return async function icpGenerate<T>(req: StructuredRequest, fallback: () => T): Promise<IcpResult<T>> {
    const env = opts.env ?? process.env;
    const slug = isIcpSlug(req.agent) ? req.agent : null;
    const call: IcpCall | null = slug ? (opts.open ?? openIcpCall)(slug, { maxTokens: req.maxTokens ?? 2048, task: req.prompt.slice(0, 200), action: ACTION[slug], env }) : null;
    if (call?.stopped) throw new GenerationError(pausedMessage(call.why), "paused");

    const key = (call ? call.key : env.OPENAI_API_KEY)?.trim();
    if (!key) return generateStructured(req, fallback);
    warnBadModel(env); // a key pasted into a model setting is ignored, never sent and never a reason to stop

    const system = `${call ? call.system(req.system) : req.system}\nRespond with JSON only, matching: ${req.schemaHint}`;
    const maxTokens = call ? Math.min(req.maxTokens ?? 2048, call.maxTokens) : req.maxTokens ?? 2048;
    const baseUrl = call?.baseUrl ?? OPENAI_URL;
    const configured = usable(call?.model) || agentModel(env);
    const fetcher: Fetcher = opts.fetcher ?? ((url, init) => fetch(url, init));
    const started = Date.now();
    const note = (r: Omit<Parameters<IcpCall["log"]>[0], "input" | "fallback" | "latencyMs">) => call?.log({ input: req.prompt.slice(0, 300), fallback: false, latencyMs: Date.now() - started, outcome: slug ? ACTION[slug] : "", ...r });

    const ask = (model: string) => fetcher(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      // No temperature: some newer models accept only their default, and refuse the request otherwise.
      body: JSON.stringify({ model, max_completion_tokens: maxTokens, response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: req.prompt }] }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    const attempt = async (): Promise<IcpResult<T>> => {
      let res: Response, model: string, tried: string[];
      try {
        ({ res, model, tried } = await sendWithAvailableModel({ model: configured, key, baseUrl, fetcher, send: ask }));
      } catch {
        call?.failed(configured, "timeout");
        console.warn("[ideal-persona] OpenAI did not answer in time");
        throw new GenerationError("The AI writer did not answer in time. Try again.", "upstream");
      }
      if (!res.ok) {
        call?.failed(model, String(res.status)); // out of quota, a refused key, a server error: this model rests, so the next calls go straight to the chain
        console.warn(`[ideal-persona] OpenAI answered HTTP ${res.status} for model ${model}`); // the status only: never the body, which can echo account details
        const others = tried.length > 1 ? ` (also tried ${tried.slice(1).map((m) => `"${m}"`).join(", ")})` : "";
        if (res.status === 401) throw new GenerationError("OpenAI did not accept the key. Ask your admin to check the key (in AI agents, or OPENAI_API_KEY).", "rejected");
        if (res.status === 404) throw new GenerationError(`The model "${tried[0]}" was not found on the OpenAI account${others}. Ask your admin to set a model the account can use on the agent in AI agents (or ICP_AGENT_OPENAI_MODEL).`, "model_missing");
        if (res.status === 429) throw new GenerationError("OpenAI is busy or the account is out of quota. Try again in a minute.", "busy");
        if (res.status === 400 || res.status === 403) throw new GenerationError(`OpenAI did not accept the request for the model "${tried[0]}"${others}, or the key is not allowed to use it. Ask your admin to set a model the account can use on the agent in AI agents (or ICP_AGENT_OPENAI_MODEL).`, "model_missing");
        throw new GenerationError("The AI writer could not answer right now. Try again.", "upstream");
      }
      const body = (await res.json().catch(() => null)) as { choices?: { message?: { content?: unknown } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } } | null;
      const raw = body?.choices?.[0]?.message?.content;
      const data = typeof raw === "string" ? parseJson(raw) : null;
      if (data === null) throw new GenerationError("The writer's answer could not be used. Try again.", "bad_answer");
      note({ output: (raw as string).slice(0, 600), ok: true, engine: "openai", model, tokensIn: Number(body?.usage?.prompt_tokens) || 0, tokensOut: Number(body?.usage?.completion_tokens) || 0 });
      return { ok: true, data: data as T, provider: "openai", raw: raw as string, model };
    };

    // OpenAI could not answer: the agent's Decision chain (Admin > AI agents > Decision model) is tried in order, then OmniRoute, before the person sees an error
    const rescue = async (code: string): Promise<IcpResult<T> | null> => {
      if (!call) return null;
      const r = await call.backup({ system, user: req.prompt, maxTokens }, code, configured).catch(() => null);
      const parsed = r ? parseJson(r.text) : null;
      if (!r || !parsed) return null;
      note({ output: r.text.slice(0, 600), ok: true, engine: r.via === "omniroute" ? "omniroute-backup" : "provider-backup", model: r.model, backupModel: r.model, failoverReason: r.reason, tokensIn: r.tokensIn, tokensOut: r.tokensOut });
      return { ok: true, data: parsed as T, provider: r.via === "claude" ? "anthropic" : r.via === "omniroute" ? "omniroute" : "openai", raw: r.text, model: r.model };
    };

    // A model that just ran out of quota is left alone: go straight to the chain, and ask OpenAI again only if the chain cannot answer.
    if (call?.resting(configured)) {
      const early = await rescue("cooling-down");
      if (early) return early;
    }
    try {
      return await attempt();
    } catch (e) {
      if (e instanceof GenerationError && RESCUABLE.has(e.code)) {
        const rescued = await rescue(e.code);
        if (rescued) return rescued;
      }
      if (e instanceof GenerationError) note({ output: e.message.slice(0, 300), ok: false, engine: "openai" });
      throw e;
    }
  };
}

/** The writer the persona and analysis routes use. */
export const icpGenerate: IcpGenerator = makeIcpGenerator();
