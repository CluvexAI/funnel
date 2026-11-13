// POST /api/p/:slug/ai-products — AI Product Agent for Client Portal Store Studio.
// Generates classified categories, products, smart INR pricing, compare-at prices,
// badges and image URLs. Uses Claude (ANTHROPIC_API_KEY, server-side only) when
// configured, otherwise falls back to the deterministic industry engine. Every run
// passes through the shared validation guardrail (schema, dedupe, clamp, cap).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { readJsonBody } from "@/lib/client-portals/api-helpers";
import { guardOwner } from "@/lib/client-portals/guard";
import { getPortalsDb } from "@/lib/client-portals/store";
import {
  generateCatalogFromPrompt,
  validateGeneratedProducts,
} from "@/lib/client-portals/ai-products";
import { generateWithClaude } from "@/lib/client-portals/ai-products-server";

// In-memory rate limiting per portal (max 15 runs per 5 minutes)
const rateLimits = new Map<string, { count: number; resetAt: number }>();

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  // Rate limiting guardrail (plan §3: per-store cap)
  const now = Date.now();
  const rateKey = guard.portal.id;
  const limit = rateLimits.get(rateKey) ?? { count: 0, resetAt: now + 5 * 60 * 1000 };
  if (now > limit.resetAt) {
    limit.count = 0;
    limit.resetAt = now + 5 * 60 * 1000;
  }
  if (limit.count >= 15) {
    return NextResponse.json(
      { ok: false, error: "Rate limit exceeded. Please wait a few minutes before generating more items." },
      { status: 429 },
    );
  }
  limit.count++;
  rateLimits.set(rateKey, limit);

  const body = await readJsonBody<{
    prompt?: string;
    businessCategory?: string;
    productCategory?: string;
    productType?: "menu_item" | "service" | "digital" | "physical";
  }>(request);

  if (!body.ok) return body.response;

  const promptText = (body.body.prompt || "").trim();
  const categoryHint = (body.body.businessCategory || guard.portal.niche || "").toLowerCase();
  const explicitType = body.body.productType;
  const productCategory = body.body.productCategory?.trim() || undefined;

  // Existing product names — the validator drops AI items that duplicate them.
  const db = getPortalsDb();
  const existing = db.products
    .filter((p) => p.portalId === guard.portal.id)
    .map((p) => ({ name: p.name }));

  // 1) Claude when a key is configured; 2) deterministic engine as fallback.
  let generated: {
    category: string;
    categories: string[];
    products: unknown[];
  } | null = null;
  let engine: "claude" | "builtin" = "builtin";

  try {
    generated = await generateWithClaude({
      prompt: promptText || `${guard.portal.niche} store products`,
      businessCategory: categoryHint || guard.portal.niche,
      productCategory,
      existingNames: existing.map((e) => e.name),
    });
    if (generated) engine = "claude";
  } catch (e) {
    // Malformed model output after one retry, auth failure, or timeout → friendly error.
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "AI generation failed. Please try again." },
      { status: 502 },
    );
  }

  if (!generated) {
    generated = generateCatalogFromPrompt({
      prompt: promptText,
      portalNiche: guard.portal.niche,
      businessName: guard.portal.businessName,
      categoryHint,
      productCategory,
      explicitType,
    });
  }

  // Shared validation guardrail: schema check, dedupe, price clamp, cap, confidence.
  const validation = validateGeneratedProducts(generated.products, existing);

  return NextResponse.json({
    ok: true,
    engine,
    businessCategory: generated.category,
    categories: generated.categories,
    products: validation.products,
    stats: {
      droppedDuplicates: validation.droppedDuplicates,
      droppedInvalid: validation.droppedInvalid,
      lowConfidence: validation.lowConfidence,
      capped: validation.capped,
    },
  });
}
