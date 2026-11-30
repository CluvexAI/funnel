// POST /api/w/:slug/register — visitor registration (name + email, + phone when the webinar collects it).
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { normalizePhone } from "@/lib/webinars/shared";
import { addRegistration, getWebinarBySlug, recordEvent } from "@/lib/webinars/store";
import { publicRoute } from "@/lib/workspace-guard";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function POST_(request: NextRequest, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
  await connection();
  const { slug } = await params;
  const w = getWebinarBySlug(slug);
  if (!w || w.status !== "live") return NextResponse.json({ ok: false, error: "This webinar isn't available." }, { status: 404 });
  let body: { name?: unknown; email?: unknown; phone?: unknown; sessionId?: unknown } = {};
  try { body = await request.json(); } catch { /* empty */ }
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  const email = typeof body.email === "string" ? body.email.trim().slice(0, 200) : "";
  if (!name) return NextResponse.json({ ok: false, error: "Please enter your name." }, { status: 400 });
  if (!EMAIL.test(email)) return NextResponse.json({ ok: false, error: "Please enter a valid email." }, { status: 400 });
  // Phone is required when the webinar collects it; otherwise a valid one is kept if offered.
  const phone = normalizePhone(body.phone);
  if (w.collectPhone && !phone) return NextResponse.json({ ok: false, error: "Please enter a valid phone number (7–15 digits)." }, { status: 400 });
  const sessionId = typeof body.sessionId === "string" ? body.sessionId.slice(0, 60) : "anon";
  addRegistration(w.id, name, email, phone ?? undefined, sessionId);
  recordEvent({ webinarId: w.id, type: "register", sessionId, name });
  return NextResponse.json({ ok: true });
}

// Public page: runs inside the workspace that owns this name (see lib/workspace-guard.ts).
const owning = async (_request: unknown, ctx: { params: Promise<{ slug: string }> }) => { const { slug } = await ctx.params; return () => getWebinarBySlug(slug); };
export const POST = publicRoute(owning, POST_);
