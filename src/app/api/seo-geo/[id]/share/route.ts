import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { getScan, shareScan, unshareScan } from "@/lib/seo-geo/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

// Gives a finished report a public link (/seo-report/<name>), or turns it off. Anyone with the link can read it; it shows the report and the
// reseller's contact details from Settings → Branding, never the proposed fixes or the Website Builder site behind it.
export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const id = (await params).id;
  if (!getScan(id)) return failure({ error: "Scan not found.", code: "not_found", status: 404 });
  const g = guard(request, ["admin", "reseller"]);
  const s = shareScan(id, g.ok ? g.user?.name ?? "" : "");
  return s?.slug ? done({ slug: s.slug, path: `/seo-report/${s.slug}` }) : failure({ error: "The report is not finished yet.", code: "not_ready", status: 409 });
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  return unshareScan((await params).id) ? done({}) : failure({ error: "Scan not found.", code: "not_found", status: 404 });
}, ["admin", "reseller"]);
