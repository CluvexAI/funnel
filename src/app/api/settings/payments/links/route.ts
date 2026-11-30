// GET/POST /api/settings/payments/links — payment links (service / product / webinar / landing page …).
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { blankLink, sanitizeLinkPatch } from "@/lib/payments/shared";
import { createLink, listLinks } from "@/lib/payments/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

/** A reseller workspace may create landing-page links only; the platform's own (agency) workspace is not restricted. */
const landingOnly = (): boolean => currentWorkspace() !== null;

async function GET_(): Promise<Response> {
  await connection();
  return NextResponse.json({ ok: true, links: listLinks(), landingOnly: landingOnly() });
}

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  let body: unknown = {};
  try { body = await request.json(); } catch { /* empty */ }
  const { patch, error } = sanitizeLinkPatch(body, { landingOnly: landingOnly() });
  if (error) return NextResponse.json({ ok: false, error }, { status: 400 });
  if (!patch.title || !patch.amount) return NextResponse.json({ ok: false, error: "A title and an amount are required." }, { status: 400 });
  const link = createLink({ ...blankLink(), ...(landingOnly() ? { kind: "landing" as const } : {}), ...patch });
  return NextResponse.json({ ok: true, link }, { status: 201 });
}

export const GET = ownerRoute(GET_);
export const POST = ownerRoute(POST_);
