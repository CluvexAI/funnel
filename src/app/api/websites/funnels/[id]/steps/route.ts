import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { runStep } from "@/lib/websites/funnels/steps";

type Ctx = { params: Promise<{ id: string }> };

// {action: "create" | "connect" | "duplicate" | "variant" | "relink" | "delete", baseRev, stepType?, pageId?, nodeId?, deletePage?, slug?}
export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const out = runStep((await params).id, {
    action: str(r.body.action), stepType: str(r.body.stepType), pageId: str(r.body.pageId), nodeId: str(r.body.nodeId), slug: str(r.body.slug),
    deletePage: r.body.deletePage === true, baseRev: typeof r.body.baseRev === "number" ? r.body.baseRev : -1,
  });
  return out.ok ? done({ graph: out.graph, rev: out.rev, pages: out.pages }) : failure({ error: out.error, code: out.code, status: out.status });
}, ["admin", "reseller"]);
