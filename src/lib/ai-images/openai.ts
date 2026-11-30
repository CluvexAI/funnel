// One small helper for OpenAI image generation (gpt-image-1), shared by tools that need a picture. Returns null on ANY failure (no key, auth, non-2xx,
// bad answer), so the caller can fall back to designed art. The prompt is the caller's; callers must keep text and logos out of it.

const URL = "https://api.openai.com/v1/images/generations";

export const openAiImagesConfigured = (env: NodeJS.ProcessEnv = process.env): boolean => !!env.OPENAI_API_KEY?.trim();

export async function openAiImage(opts: { prompt: string; size?: "1536x1024" | "1024x1024" | "1024x1536"; timeoutMs?: number }, env: NodeJS.ProcessEnv = process.env, fetcher: typeof fetch = fetch): Promise<Buffer | null> {
  const key = env.OPENAI_API_KEY?.trim();
  if (!key) return null;
  try {
    const res = await fetcher(URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: "gpt-image-1", n: 1, size: opts.size ?? "1536x1024", prompt: opts.prompt }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { data?: { b64_json?: unknown }[] };
    const b64 = j.data?.[0]?.b64_json;
    if (typeof b64 !== "string" || !b64) return null;
    const png = Buffer.from(b64, "base64");
    return png.length ? png : null;
  } catch {
    return null;
  }
}
