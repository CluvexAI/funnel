// Where GitHub sends the reseller back after they approve. The signed-in account must be the one that started the sign-in.

import { connection } from "next/server";
import { NextResponse, type NextRequest } from "next/server";
import { aiCodingEnabled } from "@/lib/ai-coding/config";
import { connectWithCode, stateMatches } from "@/lib/ai-coding/github";
import { callerOf } from "@/lib/ai-coding/route-support";
import { getPolicy } from "@/lib/ruflo/policy";
import { ownerRoute } from "@/lib/workspace-guard";

const back = (request: NextRequest, result: "connected" | "failed") => {
  const url = new URL("/ai-coding-agent", request.url);
  url.searchParams.set("github", result);
  return NextResponse.redirect(url);
};

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  if (!aiCodingEnabled() || !getPolicy().github) return back(request, "failed");
  const q = request.nextUrl.searchParams;
  if (!stateMatches(q.get("state"), callerOf(request))) return back(request, "failed");
  const out = await connectWithCode(q.get("code") ?? "");
  return back(request, out.ok ? "connected" : "failed");
}, ["admin", "reseller"]);
