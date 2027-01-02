// POST {audience, smsFrom, emailSenderId}: how many people match right now and why others are left out. Saves nothing.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { previewAudience } from "@/lib/reactivation/preview";
import { ownerRoute } from "@/lib/workspace-guard";

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return done({ preview: previewAudience(r.body) });
}, ["admin", "reseller"]);
