import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { deleteScan, getScan, setAuto } from "@/lib/seo-geo/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const missing = () => failure({ error: "Scan not found.", code: "not_found", status: 404 });

export const GET = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const s = getScan((await params).id);
  return s ? done({ scan: s }) : missing();
}, ["admin", "reseller"]);

// {auto: boolean}: turn the monthly re-scan on or off for a finished live scan.
export const PATCH = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const s = setAuto((await params).id, r.body.auto === true);
  return s ? done({ auto: !!s.auto }) : failure({ error: "Only a finished scan of a live address can be re-scanned every month.", code: "invalid", status: 400 });
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  return deleteScan((await params).id) ? done({}) : missing();
}, ["admin", "reseller"]);
