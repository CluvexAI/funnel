import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { migrateDoc } from "@/components/builder/model";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { removeSiteDomain } from "@/lib/websites/domain";
import { deleteFunnelsForSite } from "@/lib/websites/funnels/store";
import { deleteSite, getSite, renameSite, saveDoc, setSiteSettings, summaryOf } from "@/lib/websites/store";
import { removeViews, viewsFor } from "@/lib/websites/views";

type Ctx = { params: Promise<{ id: string }> };
const missing = () => failure({ error: "Website not found.", code: "not_found", status: 404 });

export const GET = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const s = getSite((await params).id);
  return s ? done({ site: { ...summaryOf(s), doc: s.doc }, views: viewsFor(s.id) }) : missing();
}, ["admin", "reseller"]);

// Autosave: {doc, baseRev}. 409 when another tab saved first.
export const PUT = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  if (JSON.stringify(r.body.doc ?? "").length > 6_000_000) return failure({ error: "This website is too large to save.", code: "too_large", status: 413 });
  const doc = migrateDoc(r.body.doc);
  if (!doc) return failure({ error: "That is not a valid website.", code: "invalid", status: 400 });
  const out = saveDoc((await params).id, doc, typeof r.body.baseRev === "number" ? r.body.baseRev : -1);
  if (out.ok) return done({ rev: out.rev });
  if (out.reason === "missing") return missing();
  return failure({ error: "This website was changed somewhere else. Reload to see the latest.", code: "conflict", status: 409 });
}, ["admin", "reseller"]);

export const PATCH = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const id = (await params).id;
  // Either the site switches or a new name.
  if (r.body.settings && typeof r.body.settings === "object") {
    const raw = r.body.settings as Record<string, unknown>;
    const patch = Object.fromEntries((["sitemap", "pageViews"] as const).filter((k) => typeof raw[k] === "boolean").map((k) => [k, raw[k] as boolean]));
    const s = setSiteSettings(id, patch);
    return s ? done({ site: summaryOf(s) }) : missing();
  }
  const name = str(r.body.name).trim();
  if (name.length < 2 || name.length > 60) return failure({ error: "Give the website a name (2–60 characters).", code: "name", status: 400 });
  const s = renameSite(id, name);
  return s ? done({ site: summaryOf(s) }) : missing();
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const id = (await params).id;
  removeSiteDomain(id); // gives back the DNS zone and the certificate, and takes the host out of the index
  if (!deleteSite(id)) return missing();
  removeViews(id);
  deleteFunnelsForSite(id);
  return done({});
}, ["admin", "reseller"]);
