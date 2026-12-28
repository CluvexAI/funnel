// GMB Everywhere connection for AI Audit: ONE for the whole platform. The admin signs in once, in the built-in browser on the server (never the person's own browser); it is saved
// (encrypted) and every reseller's audits use it, so resellers never sign in. Only the admin can connect or disconnect; a reseller can only see the state.
// GET: status, the browser's state and the newest connection attempt (add ?tools=1, admin only, to ask GMB Everywhere for its tools again).
// POST {username, password}: start connecting (admin). The password goes to the browser for that one sign-in and is kept nowhere. DELETE: disconnect (admin).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";
import { accessToken, disconnect, markSignedOut, saveTools, status } from "@/lib/ai-audit/gmbe/store";
import { GmbeAuthError, listTools } from "@/lib/ai-audit/gmbe/client";
import { currentJob, startBrowserConnect, validCredentials } from "@/lib/ai-audit/gmbe/browser-connect";
import { isBuiltin } from "@/lib/ai-audit/gmbe/live-browser";
import { ensureOmbRunning } from "@/lib/openmausbot/supervisor";

const redirectUriFor = (request: NextRequest): string => `${process.env.APP_ORIGIN || process.env.NEXT_PUBLIC_APP_ORIGIN || request.nextUrl.origin}/gmb-everywhere/done`;

// A few attempts per workspace, so a wrong password can not be tried over and over from here.
const starts = new Map<string, number[]>();
function allowed(now = Date.now()): boolean {
  const k = currentWorkspace() ?? "agency";
  const l = (starts.get(k) ?? []).filter((t) => now - t < 10 * 60_000);
  if (l.length >= 5) { starts.set(k, l); return false; }
  starts.set(k, [...l, now]);
  return true;
}

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const sp = request.nextUrl.searchParams;
  const admin = g.user?.kind === "admin";
  let problem = "";
  if (sp.get("tools") && admin) {
    const token = await accessToken();
    if (!token) problem = "Connect GMB Everywhere first.";
    else try { saveTools(await listTools(token)); } catch (e) {
      if (e instanceof GmbeAuthError) { markSignedOut(); problem = "The GMB Everywhere sign-in ended. Connect again."; } else problem = "GMB Everywhere could not be reached.";
    }
  }
  // The status page polls while a connection is being made; the browser check is only needed when it is not.
  const job = currentJob();
  // Asking also starts the OpenMausBot browser when it is down, so opening this page is enough to bring it up.
  const b = sp.get("poll") ? null : isBuiltin() ? { state: "up" as const, message: "The built-in browser is ready." } : await ensureOmbRunning();
  const browser = b ? { configured: true, reachable: b.state === "up", message: b.message } : undefined;
  // A reseller sees the agency's connection (read only): no tool list, no browser details, nothing to sign in to.
  const s = status();
  return NextResponse.json(admin
    ? { ok: true, ...s, canConnect: true, job, ...(browser ? { browser } : {}), ...(problem ? { problem } : {}) }
    : { ok: true, connected: s.connected, appSignedIn: s.appSignedIn, connectedAt: s.connectedAt, tools: [], toolsAt: null, canConnect: false, job: null });
}

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin"]);
  if (!g.ok) return failure({ error: g.status === 403 ? "Only your admin can connect GMB Everywhere; once it is connected, every audit uses it." : g.error, code: "forbidden", status: g.status });
  const who = validCredentials((r.body as Record<string, unknown>)?.username, (r.body as Record<string, unknown>)?.password);
  if (!who) return failure({ error: "Enter the email and password of your GMB Everywhere account.", code: "invalid", status: 400 });
  if (!allowed()) return failure({ error: "Too many sign-in attempts. Wait a few minutes and try again.", code: "throttled", status: 429 });
  const out = await startBrowserConnect({ ...who, redirectUri: redirectUriFor(request) });
  if (!out.ok) return failure({ error: out.error, code: "browser_unavailable", status: out.status });
  return NextResponse.json({ ok: true, job: out.job }, { status: 202 });
}

async function DELETE_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin"]);
  if (!g.ok) return failure({ error: g.status === 403 ? "Only your admin can disconnect GMB Everywhere." : g.error, code: "forbidden", status: g.status });
  disconnect();
  return NextResponse.json({ ok: true, ...status(), job: null });
}

export const GET = ownerRoute(GET_);
export const POST = ownerRoute(POST_, ["admin"]);
export const DELETE = ownerRoute(DELETE_, ["admin"]);
