// Cluvex AI Assistant, admin side. GET: the switch, plan limits, overrides, access lists and usage (counts and cost only, never chat text).
// POST {action, reason?, ...}: set-enabled, set-plan, set-override, clear-override, set-access. Every change is written to the audit log.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { recordAudit, listAudit } from "@/lib/admin/audit";
import { adminRoute } from "@/lib/admin/route";
import { listAccounts, getAccount, type Actor } from "@/lib/admin/workspaces";
import { accessFlags, assistantOn, clearOverride, dailySeries, listOverrides, planLimits, setAccess, setAssistantOn, setOverride, setPlanLimit, usageSummary, PLANS, type AccessKind } from "@/lib/assistant/admin-store";
import { BASE_TOOL_INFO, openableKeys } from "@/lib/assistant/catalogue";
import { LIBRARY_TOOLS } from "@/lib/tool-library/catalogue";
import { APPS } from "@/lib/nav/registry";

export const GET = adminRoute(async (request: NextRequest) => {
  await connection();
  const detail = request.nextUrl.searchParams.get("reseller");
  if (detail !== null) return done({ series: dailySeries(detail), override: listOverrides()[detail] ?? null });
  const names = new Map(listAccounts().map((a) => [a.resellerId, a]));
  const usage = usageSummary();
  const overrides = listOverrides();
  const access = accessFlags();
  return done({
    enabled: assistantOn(),
    plans: planLimits(),
    overrides: Object.entries(overrides).map(([ws, o]) => ({ ws, name: names.get(ws)?.name ?? ws, ...o })),
    usage: { today: usage.today, month: usage.month, activeToday: usage.activeToday },
    resellers: listAccounts().map((a) => {
      const u = usage.resellers.find((r) => r.ws === a.resellerId);
      return { ws: a.resellerId, name: a.name, email: a.email, plan: a.preset, chat: u?.chat ?? 0, today: u?.today ?? 0, tool: u?.tool ?? 0, refused: u?.refused ?? 0, errors: u?.errors ?? 0, costUsd: u?.costUsd ?? 0, lastDay: u?.lastDay ?? null, override: !!overrides[a.resellerId] };
    }),
    company: usage.resellers.find((r) => r.ws === "company") ?? null,
    access: {
      apps: APPS.filter((a) => a.key !== "payments").map((a) => ({ key: a.key, name: a.name, on: access.apps[a.key] !== false, openable: openableKeys().includes(a.key) })),
      library: LIBRARY_TOOLS.map((t) => ({ key: t.key, name: t.name, group: t.group, status: t.status, on: access.library[t.key] === true, openable: t.status === "active" && !!t.href })),
      tools: BASE_TOOL_INFO.map((t) => ({ ...t, on: access.tools[t.name] !== false })),
    },
    audit: listAudit({ q: "assistant.", limit: 100 }),
  });
});

const whole = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);

export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const action = str(r.body.action);
  const reason = str(r.body.reason).slice(0, 300);
  const log = (what: string, targetType: string, targetId: string, details: Record<string, unknown>) =>
    recordAudit({ actorId: actor.id, actorEmail: actor.email, action: `assistant.${what}`, targetType, targetId, reason: reason || "Changed", details });

  if (action === "set-enabled") {
    if (typeof r.body.enabled !== "boolean") return failure({ error: "Say on or off.", code: "invalid", status: 400 });
    setAssistantOn(r.body.enabled); log("enabled", "settings", "assistant", { enabled: r.body.enabled });
    return done({ enabled: r.body.enabled });
  }
  if (action === "set-plan") {
    const plan = str(r.body.plan);
    if (!(PLANS as readonly string[]).includes(plan)) return failure({ error: "Unknown plan.", code: "invalid", status: 400 });
    const before = planLimits()[plan as "trial" | "active"];
    const saved = setPlanLimit(plan as "trial" | "active", { daily: r.body.daily, monthly: r.body.monthly, enabled: r.body.enabled });
    if (!saved) return failure({ error: "Daily messages: 1 to 1000. Monthly: 0 (no cap) to 100000.", code: "invalid", status: 400 });
    log("plan", "plan", plan, { before: { daily: before.daily, monthly: before.monthly, enabled: before.enabled }, after: saved });
    return done({ plans: planLimits() });
  }
  if (action === "set-override") {
    const ws = str(r.body.ws);
    if (!ws || !getAccount(ws)) return failure({ error: "Pick a reseller.", code: "invalid", status: 400 });
    if (!reason) return failure({ error: "Give a reason.", code: "invalid", status: 400 });
    const out = setOverride(ws, { daily: r.body.daily, monthly: r.body.monthly, paused: r.body.paused, expiresAt: whole(r.body.expiresAt) ?? null, reason, setBy: actor.email });
    if (typeof out === "string") return failure({ error: out, code: "invalid", status: 400 });
    log("override", "reseller", ws, { daily: out.daily, monthly: out.monthly, paused: !!out.paused, expiresAt: out.expiresAt });
    return done({ override: out });
  }
  if (action === "clear-override") {
    const ws = str(r.body.ws);
    if (!clearOverride(ws)) return failure({ error: "That reseller has no override.", code: "state", status: 404 });
    log("override.clear", "reseller", ws, {});
    return done({});
  }
  if (action === "set-access") {
    const kind = str(r.body.kind) as AccessKind, key = str(r.body.key);
    const known = kind === "apps" ? APPS.some((a) => a.key === key) : kind === "library" ? LIBRARY_TOOLS.some((t) => t.key === key) : kind === "tools" ? BASE_TOOL_INFO.some((t) => t.name === key) : false;
    if (!known || typeof r.body.on !== "boolean") return failure({ error: "Unknown app or tool.", code: "invalid", status: 400 });
    setAccess(kind, key, r.body.on);
    log("access", kind, key, { on: r.body.on });
    return done({});
  }
  return failure({ error: "Unknown action.", code: "action", status: 400 });
});
