// Test room, fast path: the answer streamed as newline-delimited JSON, one finished sentence at a time ({"sentence":"…"} … {"done":true,…}),
// so the page can start speaking on the first sentence. Nothing is posted to any meeting.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure, readJson, str } from "@/lib/auth/http";
import { previewStream } from "@/lib/ai-meeting/store";
import { ownerRoute } from "@/lib/workspace-guard";

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const j = await readJson(request);
  if ("blocked" in j) return j.blocked;
  const r = previewStream(str(j.body.personaId), str(j.body.text), { history: j.body.history, next: j.body.next === true });
  if (!r.ok) return failure({ error: r.error, code: "invalid", status: r.status ?? 400 });
  const enc = new TextEncoder();
  const gen = r.value;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const n = await gen.next();
      if (n.done) { controller.close(); return; }
      controller.enqueue(enc.encode(`${JSON.stringify(n.value)}\n`));
    },
    cancel() { void gen.return(undefined); },
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
});
