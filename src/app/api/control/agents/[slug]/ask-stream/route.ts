// "Ask this agent" with live progress (admin accounts only). The answer comes back as newline-delimited JSON, one event per line:
// {type:"status"|"start"|"text"|"usage"} while it runs, then {type:"done", result} (or {type:"error", error}) as the last line.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { askAgent } from "@/lib/agents/ask";

export const maxDuration = 90;
type Ctx = { params: Promise<{ slug: string }> };

export const POST = adminRoute(async (request: NextRequest, _actor: Actor, ctx: Ctx) => {
  await connection();
  const origin = request.headers.get("origin");
  if ((origin && new URL(origin).host !== request.headers.get("host")) || request.headers.get("sec-fetch-site") === "cross-site") {
    return failure({ error: "Cross-site requests aren't allowed here.", code: "forbidden", status: 403 });
  }
  const { slug } = await ctx.params;
  const b = (await request.json().catch(() => ({}))) as { message?: unknown; which?: unknown };
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (o: unknown) => { if (open) { try { controller.enqueue(enc.encode(JSON.stringify(o) + "\n")); } catch { open = false; } } };
      try {
        send({ type: "status", step: "checking", text: "Checking the agent, its version and key…", at: 0 });
        const out = await askAgent(slug, { message: typeof b.message === "string" ? b.message : "", which: b.which === "live" ? "live" : "draft" }, { onEvent: send });
        send(out.ok ? { type: "done", result: out.result } : { type: "error", error: out.error });
      } catch {
        send({ type: "error", error: "The ask failed on the server. Try again." });
      } finally {
        open = false;
        try { controller.close(); } catch { /* already closed */ }
      }
    },
    cancel() { /* the browser left: the model call finishes on its own and is still logged */ },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
});
