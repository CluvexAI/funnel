// One live demo: DELETE removes it (refused while a live meeting uses it).
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { deleteDemo } from "@/lib/ai-meeting/store";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const r = deleteDemo(id);
  return r.ok ? done({ removed: true }) : failure({ error: r.error, code: "invalid", status: r.status ?? 400 });
});
