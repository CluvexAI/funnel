// GET /api/social/[brand]/icps - the ideal customer profiles (?archived=1 includes archived ones).
// POST { profiles: [...] } - save profiles written by hand. POST { generate: true } - "Generate ICPs": the AI proposes 3 to 5 from the company and product details; they are saved, and a profile that is
// the same audience as one already saved is skipped. Costs credits; limited to 5 generations an hour per brand.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";
import { unknownBrandAi } from "@/lib/social-ai/http";
import { generateIcps } from "@/lib/social-ai/ai";
import { addIcps, getCompany, getProduct, listIcps } from "@/lib/social-ai/store";
import { tooMany } from "@/lib/social/throttle";

type Ctx = { params: Promise<{ brand: string }> };

export const GET = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const brand = (await ctx.params).brand;
  return unknownBrandAi(brand) ?? done({ ok: true, icps: listIcps(brand, request.nextUrl.searchParams.get("archived") === "1") });
});

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const brand = (await ctx.params).brand;
  const missing = unknownBrandAi(brand);
  if (missing) return missing;
  if (r.body.generate === true) {
    const company = getCompany(brand);
    if (!company) return failure({ error: "Add the company details first (steps 1 and 2).", code: "invalid", status: 400 });
    if (tooMany(`icp-gen:${brand}`, 5, 3_600_000)) return failure({ error: "You have generated a lot of profiles just now. Try again in a little while.", code: "rate_limited", status: 429 });
    const gen = await metered(currentWorkspace(), "social-ai", () => generateIcps(company, getProduct(brand), listIcps(brand)));
    if (!gen.ok) return failure({ error: gen.error, code: gen.code, status: gen.status });
    const saved = addIcps(brand, gen.value.icps, "ai");
    return saved.ok ? done({ ok: true, icps: saved.value.added, skipped: saved.value.skipped, provider: gen.value.provider }) : failure({ error: saved.error, code: saved.status === 409 ? "conflict" : "invalid", status: saved.status });
  }
  const profiles = Array.isArray(r.body.profiles) ? r.body.profiles.slice(0, 12) : [];
  if (!profiles.length) return failure({ error: "Add at least one profile.", code: "invalid", status: 400 });
  const out = addIcps(brand, profiles, "manual");
  return out.ok ? done({ ok: true, icps: out.value.added, skipped: out.value.skipped }) : failure({ error: out.error, code: out.status === 409 ? "conflict" : out.status === 404 ? "not_found" : "invalid", status: out.status });
});
