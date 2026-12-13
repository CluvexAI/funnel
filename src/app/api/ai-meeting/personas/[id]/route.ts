// One persona: PATCH edits it (or records consent), POST { action: "revoke" } withdraws consent, DELETE removes it.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { ownerRoute } from "@/lib/workspace-guard";
import { appBaseUrl } from "@/lib/auth/mail";
import { deletePersona, requestConsent, revokePersona, updatePersona } from "@/lib/ai-meeting/store";

type Ctx = { params: Promise<{ id: string }> };
const bad = (r: { error: string; status?: number }) => failure({ error: r.error, code: "invalid", status: r.status ?? 400 });

export const PATCH = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const j = await readJson(request);
  if ("blocked" in j) return j.blocked;
  const g = guard(request, ["admin", "reseller"]);
  const by = (g.ok && g.user?.email) || "owner";
  const r = updatePersona(id, j.body, by);
  return r.ok ? done({ persona: r.value }) : bad(r);
});

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const j = await readJson(request);
  if ("blocked" in j) return j.blocked;
  const action = str(j.body.action);
  if (action === "request-consent") {
    const c = requestConsent(id);
    if (!c.ok) return bad(c);
    const path = `/ai-consent/${c.value.token}`;
    const base = appBaseUrl();
    return done({ link: base ? `${base}${path}` : path, subjectName: c.value.subjectName, subjectEmail: c.value.subjectEmail });
  }
  if (action !== "revoke") return failure({ error: "Unknown action.", code: "invalid", status: 400 });
  const r = await revokePersona(id);
  return r.ok ? done({ persona: r.value }) : bad(r);
});

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const r = deletePersona(id);
  return r.ok ? done({}) : bad(r);
});
