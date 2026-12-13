// POST /api/p/:slug/ai-content — AI Content Agent for Client Portal Store Studio.
// Generates the buyer-facing story/tagline copy (Claude when ANTHROPIC_API_KEY is
// configured, polished builtin templates otherwise), product/cover imagery
// (gpt-image-1 when OPENAI_API_KEY is set, designed SVG art otherwise) and an
// optional Seedance brand video (fal.ai when FAL_KEY is set). Generated media is
// persisted to uploads/ exactly like /api/upload so /api/uploads serves it.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { guardOwner } from "@/lib/client-portals/guard";
import { getPortalsDb } from "@/lib/client-portals/store";
import { effectiveAccent } from "@/lib/client-portals/appearance";
import { storeTemplateById } from "@/lib/client-portals/store-templates";
import { resolveStoreBackground } from "@/lib/client-portals/backgrounds";
import {
  generateBrandVideo,
  generateStoreContent,
  generateStoreImage,
} from "@/lib/client-portals/ai-content";

// In-memory rate limiting per portal (generation calls hit paid upstreams).
const rateLimits = new Map<string, { count: number; resetAt: number }>();

const ACTIONS = new Set(["copy", "image", "video"]);

export const maxDuration = 300;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  // Rate limiting guardrail: max 10 generations per 5 minutes per portal.
  const now = Date.now();
  const rateKey = guard.portal.id;
  const limit = rateLimits.get(rateKey) ?? { count: 0, resetAt: now + 5 * 60 * 1000 };
  if (now > limit.resetAt) {
    limit.count = 0;
    limit.resetAt = now + 5 * 60 * 1000;
  }
  if (limit.count >= 10) {
    return NextResponse.json(
      { ok: false, error: "Rate limit exceeded. Please wait a few minutes before generating more content." },
      { status: 429 },
    );
  }
  limit.count++;
  rateLimits.set(rateKey, limit);

  const body = await readJsonBody<{
    action?: string;
    prompt?: string;
    imageKind?: "product" | "cover";
    itemName?: string;
    itemType?: string;
    /** The studio's live accent / canvas mode (unsaved edits included); the saved appearance is used when absent. */
    accent?: string;
    mode?: string;
  }>(request);
  if (!body.ok) return body.response;

  // Generation only runs through authored actions — unknown ones are rejected.
  const action = typeof body.body.action === "string" ? body.body.action.trim() : "";
  if (!ACTIONS.has(action)) {
    return jsonError("Unknown action.", "bad_request", 400);
  }

  // Owner-authored hints are copy, not code — clamp them to sane lengths before
  // they reach any model prompt.
  const prompt = typeof body.body.prompt === "string" ? body.body.prompt.trim().slice(0, 2000) : "";
  const imageKind = body.body.imageKind;
  if (imageKind !== undefined && imageKind !== "product" && imageKind !== "cover") {
    return jsonError("imageKind must be \"product\" or \"cover\".", "bad_request", 400);
  }
  const itemName = typeof body.body.itemName === "string" ? body.body.itemName.trim().slice(0, 80) : "";
  const itemType = typeof body.body.itemType === "string" ? body.body.itemType.trim().slice(0, 32) : "";

  const { businessName, niche, city } = guard.portal;

  if (action === "copy") {
    // Story copy is written for the products the store actually has (name + type).
    const products = getPortalsDb()
      .products.filter((p) => p.portalId === guard.portal.id)
      .map((p) => ({ name: p.name, type: p.type ?? "" }));
    const draft = await generateStoreContent({ businessName, niche, city, prompt, products });
    return NextResponse.json({ ok: true, draft });
  }

  if (action === "image") {
    // The hero banner is made in the store's own colours: the studio's live accent when sent, else the saved appearance.
    let palette: { accent: string; mode: "dark" | "light" } | undefined;
    if ((imageKind ?? "product") === "cover") {
      const settings = getPortalsDb().settings.find((s) => s.portalId === guard.portal.id);
      const tpl = storeTemplateById(settings?.branding?.templateKey);
      const saved = settings?.appearance ? effectiveAccent(settings.appearance, tpl.primary) : tpl.primary;
      const sentAccent = typeof body.body.accent === "string" && /^#[0-9a-f]{6}$/i.test(body.body.accent.trim()) ? body.body.accent.trim().toUpperCase() : null;
      const mode = body.body.mode === "light" || body.body.mode === "dark"
        ? body.body.mode
        : resolveStoreBackground(settings?.appearance?.background, tpl.bg).mode;
      palette = { accent: sentAccent ?? saved, mode };
    }
    const result = await generateStoreImage({
      ...(palette ? { palette } : {}),
      kind: imageKind ?? "product",
      name: itemName || businessName,
      type: itemType || undefined,
      businessName,
      niche,
    });
    return NextResponse.json({ ok: true, url: result.url, engine: result.engine });
  }

  // action === "video" — optional polish: null means "unavailable", not an error.
  const video = await generateBrandVideo({ businessName, niche, prompt });
  return NextResponse.json({ ok: true, url: video?.url ?? null });
}
