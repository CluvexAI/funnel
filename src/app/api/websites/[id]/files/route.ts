import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { applyFileAction, type FileAction } from "@/lib/websites/files";
import { filesPayload } from "@/lib/websites/files-view";
import { getSite } from "@/lib/websites/store";

type Ctx = { params: Promise<{ id: string }> };
const missing = () => failure({ error: "Website not found.", code: "not_found", status: 404 });
const payload = (id: string, request: NextRequest) => {
  const rec = getSite(id);
  return rec ? done(filesPayload(rec, { host: request.headers.get("host") ?? "", proto: request.headers.get("x-forwarded-proto") ?? "http" })) : missing();
};

export const GET = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  return payload((await params).id, request);
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const id = (await params).id;
  if (!getSite(id)) return missing();
  const error = applyFileAction(id, r.body as unknown as FileAction);
  return error ? failure({ error, code: "invalid", status: 400 }) : payload(id, request);
}, ["admin", "reseller"]);
