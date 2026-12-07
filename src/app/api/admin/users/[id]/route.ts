import type { NextRequest } from "next/server";
import { refreshAuthDb } from "@/lib/auth/store";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { resetPassword, resetTotp, setUserStatus } from "@/lib/auth/service";
import { markEmailVerified } from "@/lib/auth/email-verify";
import { guard } from "@/lib/auth/session";

// {action: "reset-password" | "reset-totp" | "verify-email" | "disable" | "enable"}
export async function POST(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  await refreshAuthDb(); // see changes made on another server instance (e.g. a password reset)
  const g = guard(request, ["admin"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const { id } = await ctx.params;
  const action = str(r.body.action);
  if (action === "reset-password") {
    const out = await resetPassword(id);
    return out.ok ? done({ temporaryPassword: out.temporaryPassword }) : failure(out);
  }
  if (action === "reset-totp") {
    const out = resetTotp(id);
    return out.ok ? done({}) : failure(out);
  }
  if (action === "verify-email") return markEmailVerified(id) ? done({}) : failure({ error: "Account not found.", code: "no_user", status: 404 });
  if (action === "disable" || action === "enable") {
    const out = setUserStatus(id, action === "disable" ? "disabled" : "active", g.user?.id ?? "");
    return out.ok ? done({}) : failure(out);
  }
  return failure({ error: "Unknown action.", code: "action", status: 400 });
}
