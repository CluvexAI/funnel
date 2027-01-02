// Authoritative lead submit for funnel and builder forms. The response means "the lead is stored": the browser waits for it
// before showing the thank-you page. Idempotent on `eventId` (a retry never creates a second lead), then fans the conversion out
// server-to-server to the ad platforms the admin configured. Open to the internet by design: size/rate limited and whitelisted.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clientIp } from "@/lib/auth/http";
import { appendCapture, appendCaptureTo } from "@/lib/crm/store";
import { pageKeyFor } from "@/lib/crm/recent";
import { workspaceOfPage } from "@/lib/sync/store";
import { buildEvent, dispatchEvent, EVENT_ID_RE, sanitizeAttribution } from "@/lib/tracking/dispatch";
import { getEvent } from "@/lib/tracking/store";
import { runInWorkspace } from "@/lib/workspace-context";
import { websiteLeadOwner } from "@/lib/websites/lead-owner";
import { getFunnel } from "@/lib/websites/funnels/store";
import { linkLeadToViewer } from "@/lib/websites/funnels/watch-lead";
import { VISITOR_COOKIE, VISITOR_MAX_AGE_S } from "@/lib/websites/funnels/watch-page";

const MAX_BODY = 40_000;
const perIp = new Map<string, number[]>();
const global_: number[] = [];
function over(list: number[], now: number, windowMs: number, max: number): boolean {
  while (list.length && now - list[0] > windowMs) list.shift();
  if (list.length >= max) return true;
  list.push(now);
  return false;
}
const json = (b: object, status = 200) => NextResponse.json(b, { status, headers: { "cache-control": "no-store" } });

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const now = Date.now();
  const ip = clientIp(request);
  if (perIp.size > 5000) perIp.clear();
  const mine = perIp.get(ip) ?? [];
  perIp.set(ip, mine);
  if (over(mine, now, 60_000, 15) || over(global_, now, 60_000, 300)) return json({ ok: false, error: "Too many submissions. Try again in a minute." }, 429);
  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return json({ ok: false, error: "Submission too large." }, 413);
    body = JSON.parse(text);
    if (!body || typeof body !== "object") throw new Error("shape");
  } catch { return json({ ok: false, error: "Invalid submission." }, 400); }

  const eventId = typeof body.eventId === "string" ? body.eventId : "";
  if (!EVENT_ID_RE.test(eventId)) return json({ ok: false, error: "Invalid submission." }, 400);
  if (typeof body.website === "string" && body.website.trim()) return json({ ok: true, eventId }); // honeypot: pretend success
  if (getEvent(eventId)) return json({ ok: true, eventId, duplicate: true }); // retry of a lead that is already stored

  const meta = (body.sourceMeta ?? {}) as Record<string, unknown>;
  // A website form names no page id: its owner is found from the website's address.
  const website = body.sourcePageId ? null : websiteLeadOwner(meta.url);
  const out = website ? appendCaptureTo(website.ws, body, now) : appendCapture(body, now);
  if (!out.ok) return json({ ok: false, error: out.error }, out.status);

  const ws = website ? website.ws : (workspaceOfPage(pageKeyFor(typeof body.sourcePageId === "string" ? body.sourcePageId : null, typeof meta.url === "string" ? meta.url : undefined)) ?? null);
  const consent = body.consent as { consented?: boolean } | undefined;
  const attribution = sanitizeAttribution(meta.attribution);
  // The funnel's own ad accounts. Its consent banner, and its "sends a form" switch, apply to what the server sends too.
  const funnel = website && typeof meta.funnelId === "string" ? runInWorkspace(website.ws, () => getFunnel(meta.funnelId as string)) : null;
  void dispatchEvent(buildEvent({
    funnelId: funnel && funnel.ads?.events.lead !== false ? funnel.id : undefined, withheld: !!funnel?.ads?.consent && meta.adsAllowed !== true,
    id: eventId, workspaceId: ws, pipelineId: String(body.pipelineId ?? "").slice(0, 80), page: String(body.sourcePageId ?? "").slice(0, 200), consented: consent?.consented === true,
    email: typeof body.email === "string" ? body.email : undefined, phone: typeof body.phone === "string" ? body.phone : undefined, fullName: typeof body.name === "string" ? body.name : undefined,
    ip: ip === "local" ? undefined : ip, ua: request.headers.get("user-agent")?.slice(0, 300) ?? undefined, url: typeof meta.url === "string" ? meta.url.slice(0, 800) : undefined, attribution, at: now,
  })).catch((e) => console.error("[tracking] dispatch failed:", e instanceof Error ? e.message : e));
  const res = json({ ok: true, eventId });
  const viewer = website ? linkLeadToViewer(website.ws, eventId, request.cookies.get(VISITOR_COOKIE)?.value, meta.funnelId) : null;
  if (viewer) res.cookies.set(VISITOR_COOKIE, viewer, { path: "/", maxAge: VISITOR_MAX_AGE_S, sameSite: "lax", httpOnly: true, secure: request.nextUrl.protocol === "https:" });
  return res;
}
