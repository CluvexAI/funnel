import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { deleteLogo, getLogo, saveSpec, updateLogo } from "@/lib/logos/store";
import { cleanProjectName, validateShortlist, validateSpec } from "@/lib/logos/validate";

type Ctx = { params: Promise<{ id: string }> };
const missing = () => failure({ error: "Logo not found.", code: "not_found", status: 404 });

export const GET = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const l = getLogo((await params).id);
  return l ? done({ logo: l }) : missing();
}, ["admin", "reseller"]);

// Autosave: {spec, baseRev}. 409 when another tab saved first.
export const PUT = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const spec = validateSpec(r.body.spec);
  if (!spec.ok) return failure({ error: spec.error, code: "invalid", status: 400 });
  const out = saveSpec((await params).id, spec.value, typeof r.body.baseRev === "number" ? r.body.baseRev : -1);
  if (out.ok) return done({ rev: out.rev });
  if (out.reason === "missing") return missing();
  return failure({ error: "This logo was changed somewhere else. Reload to see the latest.", code: "conflict", status: 409 });
}, ["admin", "reseller"]);

// {name?, shortlist?}
export const PATCH = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const patch: { name?: string; shortlist?: ReturnType<typeof validateShortlist> } = {};
  if (r.body.name !== undefined) {
    const name = cleanProjectName(r.body.name);
    if (name.length < 2) return failure({ error: "Give the logo a name (2–40 characters).", code: "name", status: 400 });
    patch.name = name;
  }
  if (r.body.shortlist !== undefined) patch.shortlist = validateShortlist(r.body.shortlist);
  const l = updateLogo((await params).id, patch);
  return l ? done({ logo: l }) : missing();
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  return deleteLogo((await params).id) ? done({}) : missing();
}, ["admin", "reseller"]);
