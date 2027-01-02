// Ideal Customer Persona: finds an OpenAI model the account can really use. The configured model (ICP_AGENT_OPENAI_MODEL, then
// CS_OPENAI_MODEL, then gpt-4o) is tried first. If OpenAI says the model is not found, not allowed or not supported, the account's own model
// list is fetched and the best chat model on it is tried instead (at most three). The one that worked is remembered for an hour, so the
// next request does not fail first. Used by the persona writer, the deep analysis and the customer analyst.

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** Models that suit JSON writing, best first. Anything else on the account follows, by name. */
export const CHAT_PREFERENCE = ["gpt-4o", "gpt-4.1", "gpt-4o-mini", "gpt-4.1-mini", "gpt-4-turbo", "gpt-3.5-turbo"] as const;
const IS_CHAT = /^(gpt-|chatgpt-|o\d)/i;
const NOT_FOR_TEXT = /(audio|realtime|transcribe|tts|whisper|image|embed|moderation|search|instruct|dall|davinci|babbage|codex|computer-use|deep-research)/i;
const REMEMBER_MS = 60 * 60 * 1000;
const MAX_ALTERNATIVES = 3;

/** The model ids worth trying, best first: the known good ones in order, then the plain names before their variants. */
export function rankModels(ids: string[], exclude: string[] = []): string[] {
  const rank = (id: string) => { const i = (CHAT_PREFERENCE as readonly string[]).indexOf(id); return i === -1 ? CHAT_PREFERENCE.length : i; };
  return [...new Set(ids)].filter((id) => IS_CHAT.test(id) && !NOT_FOR_TEXT.test(id) && !exclude.includes(id))
    .sort((a, b) => rank(a) - rank(b) || a.length - b.length || b.localeCompare(a));
}

/** OpenAI's answers that mean "this model, not this key": not found, not allowed for this project, or the request does not suit it. */
export const isModelProblem = (status: number) => status === 400 || status === 403 || status === 404;

/** The ids of the models the key can use, or [] when OpenAI will not say. */
export async function listModels(key: string, fetcher: Fetcher, baseUrl = "https://api.openai.com/v1"): Promise<string[]> {
  try {
    const res = await fetcher(`${baseUrl}/models`, { method: "GET", headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return [];
    const body = (await res.json().catch(() => null)) as { data?: { id?: unknown }[] } | null;
    return (body?.data ?? []).map((m) => m?.id).filter((id): id is string => typeof id === "string");
  } catch {
    return [];
  }
}

const remembered = new Map<string, { model: string; at: number }>();
/** For tests. */
export const forgetModels = () => remembered.clear();

export interface Sent { res: Response; /** The model of the last attempt. */ model: string; /** Every model tried, in order. */ tried: string[]; /** Set when the answer came from a model other than the configured one. */ switchedFrom?: string }

/** Calls `send` with the configured model, then (on a model problem) with models the account has. */
export async function sendWithAvailableModel(opts: { /** The configured model: ICP_AGENT_OPENAI_MODEL and so on, as agentModel() gives it. */ model: string; key: string; /** OpenAI's address up to /v1. */ baseUrl?: string; fetcher: Fetcher; send: (model: string) => Promise<Response>; now?: number }): Promise<Sent> {
  const configured = opts.model;
  const now = opts.now ?? Date.now();
  const memo = remembered.get(configured);
  const first = memo && now - memo.at < REMEMBER_MS ? memo.model : configured;
  const tried = [first];
  let res = await opts.send(first);
  if (res.ok) return { res, model: first, tried, ...(first !== configured ? { switchedFrom: configured } : {}) };
  if (!isModelProblem(res.status)) return { res, model: first, tried };

  // The model is the likely cause: see what this account has
  let model = first;
  const original = res;
  for (const candidate of rankModels(await listModels(opts.key, opts.fetcher, opts.baseUrl), [first]).slice(0, MAX_ALTERNATIVES)) {
    tried.push(candidate);
    model = candidate;
    res = await opts.send(candidate);
    if (res.ok) { remembered.set(configured, { model: candidate, at: now }); return { res, model: candidate, tried, switchedFrom: configured }; }
    if (!isModelProblem(res.status)) return { res, model: candidate, tried, switchedFrom: configured };
  }
  console.warn(`[ideal-persona] no usable OpenAI model: tried ${tried.join(", ")}`);
  return tried.length === 1 ? { res: original, model: first, tried } : { res, model, tried };
}
