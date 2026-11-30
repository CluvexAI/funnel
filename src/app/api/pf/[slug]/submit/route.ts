// POST /api/pf/[slug]/submit { name, email, phone, message, consent, website } - a visitor of a published pipeline page signs up. Open to the internet by design: the answers are checked and
// cleaned here, the call is rate limited, and a filled-in hidden "website" field (a bot) is answered with success and dropped. The lead goes to the CRM inbox of the workspace that owns the page,
// where the console files it in the pipeline's first stage.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { clientIp, done, failure, readJson } from "@/lib/auth/http";
import { appendCaptureTo } from "@/lib/crm/store";
import { checkSubmission } from "@/lib/pipeline-forms/shared";
import { getFormBySlug, recordSubmission } from "@/lib/pipeline-forms/store";
import { tooMany } from "@/lib/social/throttle";
import { currentWorkspace } from "@/lib/workspace-context";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ slug: string }> };

async function POST_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const { slug } = await ctx.params;
  const ip = clientIp(request);
  if (tooMany(`pf:${ip}`, 8, 60_000) || tooMany(`pf-slug:${slug}`, 120, 60_000)) return failure({ error: "Too many submissions. Try again in a minute.", code: "rate_limited", status: 429 });
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const form = getFormBySlug(slug);
  if (!form || !form.published) return failure({ error: "This page is not available.", code: "not_found", status: 404 });
  if (typeof r.body.website === "string" && r.body.website.trim()) return done({ ok: true, message: form.successMessage }); // a bot filled the hidden field
  const c = checkSubmission(form, r.body);
  if (!c.ok) return failure({ error: c.error, code: "invalid", status: 400 });
  const s = c.value;
  const channels = [...(s.email ? ["email"] : []), ...(s.phone ? ["sms", "call"] : [])];
  const out = appendCaptureTo(currentWorkspace(), {
    pipelineId: form.pipelineId, name: s.name, email: s.email, phone: s.phone,
    formSnapshot: s.message ? [{ question: "Message", fieldType: "text", answer: s.message, order: 0 }] : [],
    sourcePageId: `join/${form.slug}`,
    sourceMeta: { pageTitle: form.title, url: `/join/${form.slug}`, referrer: request.headers.get("referer")?.slice(0, 500) || undefined },
    consent: form.consentText && s.consent ? { consented: true, channels, text: form.consentText } : undefined,
    dedupeWindowHours: 24,
  });
  if (!out.ok) return failure({ error: out.status === 404 ? "This page is not available." : "We could not save your details. Please try again shortly.", code: out.status === 404 ? "not_found" : "unavailable", status: out.status });
  recordSubmission(form.slug);
  return done({ ok: true, message: form.successMessage });
}

// Public page: runs inside the workspace that owns this address (see lib/workspace-guard.ts).
const owning = async (_request: unknown, ctx: Ctx) => { const { slug } = await ctx.params; return () => getFormBySlug(slug); };
export const POST = publicRoute(owning, POST_);
