// The safeguard (guard.ts) applied to a call to a model: what is sent is scrubbed of banking details and backend secrets, and so is what comes back, including a reply
// that arrives as a stream. Every agent's model call goes through modelFetch, which uses these, so no agent, tool loop, conversation or background job is outside it.

import { scrubDeep, scrubSensitive, StreamScrubber } from "./guard";

/** The request body with every string in the system prompt and the messages scrubbed. A body that is not JSON is left alone. */
export function guardRequestInit(init?: RequestInit): RequestInit | undefined {
  if (!init || typeof init.body !== "string") return init;
  try {
    const body = JSON.parse(init.body) as Record<string, unknown>;
    if (body && typeof body === "object") {
      if (body.system !== undefined) body.system = scrubDeep(body.system);
      if (body.messages !== undefined) body.messages = scrubDeep(body.messages);
      return { ...init, body: JSON.stringify(body) };
    }
  } catch { /* not JSON: send as it was */ }
  return init;
}

const withoutLength = (h: Headers): Headers => { const n = new Headers(h); n.delete("content-length"); n.delete("content-encoding"); return n; };

/** The reply with the model's words scrubbed. */
export async function guardResponse(res: Response): Promise<Response> {
  if (!res.body) return res;
  const type = res.headers.get("content-type") ?? "";
  if (type.includes("text/event-stream")) return guardStream(res as Response & { body: ReadableStream<Uint8Array> });
  if (!type.includes("json")) return res;
  let j: Record<string, unknown> | null = null;
  try { j = (await res.clone().json()) as Record<string, unknown>; } catch { return res; }
  if (!j || typeof j !== "object") return res;
  if (Array.isArray(j.content)) j.content = (j.content as Record<string, unknown>[]).map((b) => (b && b.type === "text" && typeof b.text === "string" ? { ...b, text: scrubSensitive(b.text) } : b));
  if (Array.isArray(j.choices)) j.choices = scrubDeep(j.choices);
  return new Response(JSON.stringify(j), { status: res.status, statusText: res.statusText, headers: withoutLength(res.headers) });
}

/** A server-sent stream: the text pieces of each answer go through a StreamScrubber, everything else passes untouched. */
function guardStream(res: Response & { body: ReadableStream<Uint8Array> }): Response {
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  let buf = "";
  const scrubbers = new Map<number, StreamScrubber>();
  const scrubber = (i: number) => { let s = scrubbers.get(i); if (!s) { s = new StreamScrubber(); scrubbers.set(i, s); } return s; };
  const deltaEvent = (index: number, text: string) => `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index, delta: { type: "text_delta", text } })}\n\n`;
  const flushAll = (): string => {
    let out = "";
    for (const [i, s] of scrubbers) { const rest = s.flush(); if (rest) out += deltaEvent(i, rest); }
    return out;
  };

  const handle = (ev: string): string => {
    const lines = ev.split("\n");
    const dataAt = lines.findIndex((l) => l.startsWith("data:"));
    if (dataAt < 0) return ev + "\n\n";
    let j: { type?: string; index?: number; delta?: { type?: string; text?: string } };
    try { j = JSON.parse(lines[dataAt].slice(5).trim()); } catch { return ev + "\n\n"; }
    const index = typeof j.index === "number" ? j.index : 0;
    if (j.type === "content_block_delta" && j.delta?.type === "text_delta" && typeof j.delta.text === "string") {
      const safe = scrubber(index).push(j.delta.text);
      if (!safe) return "";
      j.delta.text = safe;
      lines[dataAt] = `data: ${JSON.stringify(j)}`;
      return lines.join("\n") + "\n\n";
    }
    if (j.type === "content_block_stop") {
      const rest = scrubbers.get(index)?.flush() ?? "";
      scrubbers.delete(index);
      return (rest ? deltaEvent(index, rest) : "") + ev + "\n\n";
    }
    if (j.type === "message_stop" || j.type === "message_delta") return flushAll() + ev + "\n\n";
    return ev + "\n\n";
  };

  const ts = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctl) {
      buf += dec.decode(chunk, { stream: true }).replace(/\r\n/g, "\n");
      let i: number;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const ev = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const out = handle(ev);
        if (out) ctl.enqueue(enc.encode(out));
      }
    },
    flush(ctl) {
      buf += dec.decode();
      const rest = buf.trim() ? handle(buf.trimEnd()) : "";
      const tail = flushAll();
      if (tail) ctl.enqueue(enc.encode(tail));
      if (rest) ctl.enqueue(enc.encode(rest));
    },
  });
  return new Response(res.body.pipeThrough(ts), { status: res.status, statusText: res.statusText, headers: withoutLength(res.headers) });
}
