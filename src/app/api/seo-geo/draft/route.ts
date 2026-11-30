import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { migrateDoc } from "@/components/builder/model";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { scanDraft } from "@/lib/seo-geo/draft";
import { cleanText } from "@/components/builder/site-seo";
import { ownerRoute } from "@/lib/workspace-guard";

// POST {doc, name, slug}: how ready the document on screen is for search and AI, as three scores and the top things to fix. Used by the
// "SEO" badge in the Website Builder editor. It reads only what it is sent: no network, no model, no credits, nothing is stored.
export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const doc = migrateDoc(r.body.doc);
  if (!doc) return failure({ error: "That is not a website.", code: "invalid", status: 400 });
  const slug = str(r.body.slug).toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 60) || "site";
  const host = (request.headers.get("host") ?? "").slice(0, 120);
  const origin = `${/^localhost|^127\./.test(host) ? "http" : "https"}://${host}`;
  const out = scanDraft(doc, cleanText(r.body.name, 80) || doc.title, { origin, prefix: `/site/${slug}` });
  return done({ scores: { geo: out.scores.geo, seo: out.scores.seo, aeo: out.scores.aeo }, top: out.actions.slice(0, 4).map((a) => ({ title: a.title, tier: a.tier })), open: out.actions.length });
}, ["admin", "reseller"]);
