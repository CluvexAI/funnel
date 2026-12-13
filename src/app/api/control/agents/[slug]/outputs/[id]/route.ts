// Download one file saved by an agent's Output option (admin accounts only). Always sent as a download, never rendered in the page.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { getOutput } from "@/lib/agents/output-store";

type Ctx = { params: Promise<{ slug: string; id: string }> };

export const GET = adminRoute(async (_request: NextRequest, _actor: Actor, ctx: Ctx) => {
  await connection();
  const { slug, id } = await ctx.params;
  const f = getOutput(slug, id);
  if (!f) return failure({ error: "That file was not found.", code: "missing", status: 404 });
  const body = f.b64 ? new Uint8Array(Buffer.from(f.b64, "base64")) : new TextEncoder().encode(f.text ?? "");
  const name = f.name.replace(/[^\w.\- ]+/g, "_");
  return new Response(body, {
    headers: {
      "Content-Type": f.mime,
      "Content-Disposition": `attachment; filename="${name}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
      "Cache-Control": "no-store",
    },
  });
});
