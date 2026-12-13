// Consent page of a person whose persona someone else made. GET: what they are asked to agree to. POST { agree, name }:
// their answer. No sign-in; the signed link is the only way in, and each request can be answered once.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { verifyConsentToken } from "@/lib/ai-meeting/consent";
import { consentView, getPersona, respondConsent } from "@/lib/ai-meeting/store";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ token: string }> };
const probe = async (_request: NextRequest, { params }: Ctx) => {
  const t = verifyConsentToken((await params).token);
  return () => (t.ok ? getPersona(t.personaId) : null);
};

export const GET = publicRoute(probe, async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const t = verifyConsentToken((await params).token);
  if (!t.ok) return failure({ error: t.reason === "expired" ? "This link has expired. Ask for a new one." : "This link is not valid.", code: t.reason, status: t.reason === "expired" ? 410 : 404 });
  const view = consentView(t.personaId);
  return view ? done({ request: view }) : failure({ error: "This request was already answered.", code: "answered", status: 410 });
});

export const POST = publicRoute(probe, async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const t = verifyConsentToken((await params).token);
  if (!t.ok) return failure({ error: t.reason === "expired" ? "This link has expired. Ask for a new one." : "This link is not valid.", code: t.reason, status: t.reason === "expired" ? 410 : 404 });
  const j = await readJson(request);
  if ("blocked" in j) return j.blocked;
  const r = respondConsent(t.personaId, j.body.agree === true, str(j.body.name));
  return r.ok ? done({ agreed: r.value.agreed }) : failure({ error: r.error, code: "invalid", status: r.status ?? 400 });
});
