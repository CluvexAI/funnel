import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { funnelReport } from "@/lib/websites/funnels/report";
import { getFunnel } from "@/lib/websites/funnels/store";

type Ctx = { params: Promise<{ id: string }> };

// The Stats and Contacts tabs: this funnel's videos and leads, and how much each lead watched.
export const GET = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const f = getFunnel((await params).id);
  return f ? done({ ...(await funnelReport(f)) }) : failure({ error: "Funnel not found.", code: "not_found", status: 404 });
}, ["admin", "reseller"]);
