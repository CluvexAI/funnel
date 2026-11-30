import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { recordAudit } from "@/lib/admin/audit";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { DEFAULT_CONFIG, discardDraft, getThemeState, publish, resetToDefault, rollback, saveDraft } from "@/lib/theme/store";

export const GET = adminRoute(async () => {
  await connection();
  return done({ state: getThemeState(), defaults: DEFAULT_CONFIG });
});

// {action: "draft" | "publish" | "discard" | "rollback" | "reset", config?, versionId?, note?}
export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const action = str(r.body.action);
  const note = str(r.body.note);
  const audit = (a: string, details?: Record<string, unknown>) => recordAudit({ actorId: actor.id, actorEmail: actor.email, action: a, targetType: "theme", targetId: "dashboard", reason: note || a, details });
  if (action === "draft") return done({ state: saveDraft(r.body.config) });
  if (action === "discard") return done({ state: discardDraft() });
  if (action === "publish") {
    const s = publish(actor.email, note, r.body.config);
    audit("theme.publish", { accent: s.published?.accent, scheme: s.published?.scheme, mode: s.published?.mode });
    return done({ state: s });
  }
  if (action === "rollback") {
    const s = rollback(str(r.body.versionId), actor.email);
    if (!s) return failure({ error: "That version no longer exists.", code: "not_found", status: 404 });
    audit("theme.rollback", { versionId: str(r.body.versionId) });
    return done({ state: s });
  }
  if (action === "reset") { const s = resetToDefault(actor.email); audit("theme.reset"); return done({ state: s }); }
  return failure({ error: "Unknown action.", code: "invalid", status: 400 });
});
