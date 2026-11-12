// POST /api/booking/settings/integrations { provider, added } — the owner pressed "Add to …" (added: true)
// or "Disconnect" (added: false). Real connection status comes from the provider fetching the feed.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { PROVIDERS, type CalendarProvider } from "@/lib/booking/shared";
import { setIntegrationAdded } from "@/lib/booking/store";
import { ownerRoute } from "@/lib/workspace-guard";

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  let body: { provider?: unknown; added?: unknown } = {};
  try { body = await request.json(); } catch { /* empty */ }
  if (!PROVIDERS.includes(body.provider as CalendarProvider)) return NextResponse.json({ ok: false, error: "Unknown calendar." }, { status: 400 });
  const s = setIntegrationAdded(body.provider as CalendarProvider, body.added !== false);
  return NextResponse.json({ ok: true, integrations: s.integrations });
}

export const POST = ownerRoute(POST_);
