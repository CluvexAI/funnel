import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { getPresets, savePreset, TOOLS } from "@/lib/admin/access";
import { recordAudit } from "@/lib/admin/audit";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";

export const GET = adminRoute(async () => {
  await connection();
  return done({ presets: getPresets(), tools: TOOLS });
});

// {preset: "trial" | "active", tools?, quotas?, startingCredits?, mayTopUp?, reason?}. Applies to accounts without their own override.
export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const name = str(r.body.preset);
  if (name !== "trial" && name !== "active") return failure({ error: "Unknown plan.", code: "invalid", status: 400 });
  const saved = savePreset(name, {
    tools: r.body.tools as Record<string, boolean> | undefined, quotas: r.body.quotas as never,
    startingCredits: typeof r.body.startingCredits === "number" ? r.body.startingCredits : undefined, mayTopUp: typeof r.body.mayTopUp === "boolean" ? r.body.mayTopUp : undefined,
  });
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "plan.update", targetType: "plan", targetId: name, reason: str(r.body.reason) || "Plan changed", details: { startingCredits: saved.startingCredits, quotas: saved.quotas } });
  return done({ presets: getPresets() });
});
