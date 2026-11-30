import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { publicRoute } from "@/lib/workspace-guard";
import { getSiteBySlug } from "@/lib/websites/store";

type Ctx = { params: Promise<{ slug: string }> };

// Public: the published snapshot of a website, found in the workspace that owns the slug. A draft is never served.
export const GET = publicRoute(
  async (_request: NextRequest, { params }: Ctx) => { const slug = (await params).slug.toLowerCase(); return () => getSiteBySlug(slug)?.published; },
  async (_request: NextRequest, { params }: Ctx) => {
    await connection();
    const s = getSiteBySlug((await params).slug.toLowerCase());
    if (!s?.published) return failure({ error: "This website is not published.", code: "not_found", status: 404 });
    return done({ name: s.name, version: s.published.version, doc: s.published.doc });
  },
);
