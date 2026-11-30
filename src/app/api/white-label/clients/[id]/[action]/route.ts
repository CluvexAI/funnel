import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { appBaseUrl } from "@/lib/auth/mail";
import { ownerRoute } from "@/lib/workspace-guard";
import { actOnClient, changeEmail, payNow, recordPayment, type ClientAction } from "@/lib/white-label/service";
import { wlContext } from "@/lib/white-label/route-ctx";

type Ctx = { params: Promise<{ id: string; action: string }> };
const SIMPLE = ["pause", "resume", "archive", "delete", "resend-welcome"];

// POST /clients/:id/{pause|resume|archive|delete|resend-welcome|pay|payments|email}
export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const c = wlContext(request);
  if (!c.ok) return c.response;
  const { id, action } = await params;
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { ws, name, email } = c.ctx;
  if (SIMPLE.includes(action)) {
    const out = await actOnClient(ws, email, name, id, action as ClientAction, appBaseUrl());
    return out.ok ? done({ client: out.client, emailed: out.emailed }) : failure(out);
  }
  if (action === "pay") {
    const out = payNow(ws, email, id);
    return out.ok ? done({ client: out.client, balanceAfter: out.balanceAfter }) : failure(out);
  }
  if (action === "payments") {
    const out = recordPayment(ws, id, r.body);
    return out.ok ? done({ client: out.client }) : failure(out);
  }
  if (action === "email") {
    const out = await changeEmail(ws, email, id, str(r.body.email), appBaseUrl(), name);
    return out.ok ? done({ client: out.client }) : failure(out);
  }
  return failure({ error: "Unknown action.", code: "invalid", status: 400 });
}, ["admin", "reseller"]);
