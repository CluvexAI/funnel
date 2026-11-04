// POST /api/webhooks/whatsapp — inbound WhatsApp Cloud API webhook stub. Payloads are
// logged for observability; the real adapter verifies the hub signature and routes
// messages to the conversation flow (§11.1).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { logInboundWebhook } from "@/lib/client-portals/whatsapp";
import { mutatePortalsDb } from "@/lib/client-portals/store";

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  let payload: Record<string, unknown> = {};
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    payload = { raw: "unparseable payload" };
  }
  mutatePortalsDb((db) => logInboundWebhook(db, payload, Date.now()));
  return NextResponse.json({ ok: true });
}

/** Meta's webhook verification handshake (hub.challenge). */
export async function GET(request: NextRequest): Promise<Response> {
  const url = new URL(request.url);
  const challenge = url.searchParams.get("hub.challenge");
  if (challenge) return new Response(challenge, { status: 200 });
  return NextResponse.json({ ok: true, provider: "whatsapp-cloud-api (simulated)" });
}
