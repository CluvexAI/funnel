// GET /api/client-portals/categories — the create-flow category map. The modal
// renders its picker, promise copy and build-step labels from this, so the UI
// can never drift from what the pipeline actually builds.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { ACCOUNT_LOCK_TERM, CATEGORIES, DUE_GRACE_DAYS, DUE_LOCK_THRESHOLD, classifyCategory } from "@/lib/client-portals/categories";
import { PARITY_MANIFEST } from "@/lib/client-portals/parity";
import { activePricing, getPortalsDb } from "@/lib/client-portals/store";

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  // ?prompt=… → the category the pipeline would pick (null = ask the agency to choose).
  const prompt = request.nextUrl.searchParams.get("prompt");
  return NextResponse.json({
    ok: true,
    ...(prompt !== null ? { detected: classifyCategory(prompt) } : {}),
    pricing: { credits: activePricing(getPortalsDb(), Date.now()).credits },
    categories: CATEGORIES.map((c) => ({ id: c.id, label: c.label, sellMode: c.sellMode, promise: c.promise, steps: c.steps })),
    // One wording for the calculator, the modal and the emails (B-4 / D-7).
    billing: { lockTerm: ACCOUNT_LOCK_TERM, lockThreshold: DUE_LOCK_THRESHOLD, graceDays: DUE_GRACE_DAYS },
    // What "all tools" means — the Parity Contract, for the modal's popover.
    features: PARITY_MANIFEST.map((f) => ({ id: f.id, label: f.label })),
  });
}
