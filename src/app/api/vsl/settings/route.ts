// Video Sales Letter settings. GET: the current settings. POST {autoScript}: turn "write the script when an audit finishes" on or off.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { getSettings, saveSettings } from "@/lib/vsl/auto";
import { ownerRoute } from "@/lib/workspace-guard";

export const GET = ownerRoute(async () => {
  await connection();
  return done({ settings: getSettings() });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return done({ settings: saveSettings(r.body) });
}, ["admin", "reseller"]);
