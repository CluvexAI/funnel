// Content Studio — Meta webhook receiver (plan §4, §13 POST /webhooks/meta).
// GET verifies the subscription (hub.challenge + verify token). POST ingests status,
// comment and permission-revocation events; revocations flip connections to
// "Reconnect needed". Page-scoped events resolve the client via the stored Page id.

import { connection } from "next/server";
import { NextResponse, type NextRequest } from "next/server";
import { jsonOk } from "@/lib/client-portals/api-helpers";
import { getCsDb, mutateCsDb, listJobs } from "@/lib/content-studio/store";
import { pushAlert } from "@/lib/content-studio/scheduler";
import { markRevoked } from "@/lib/content-studio/connections";

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  const expected = process.env.META_WEBHOOK_VERIFY_TOKEN || "cluvex-meta-verify";
  if (mode === "subscribe" && token === expected && challenge) {
    return new NextResponse(challenge, { status: 200 });
  }
  return NextResponse.json({ ok: false, error: "Verification failed." }, { status: 403 });
}

interface MetaEvent {
  field?: string;
  value?: Record<string, unknown>;
  id?: string;
}

interface MetaEntry {
  id?: string;
  time?: number;
  changes?: MetaEvent[];
  messaging?: unknown[];
}

/** Map a Meta page/user id back to the client that connected it. */
function portalForExternalId(externalId: string): string | null {
  const db = getCsDb();
  const conn = db.connections.find((c) => c.externalId === externalId);
  return conn?.portalId ?? null;
}

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const body = (await request.json().catch(() => ({}))) as { entry?: MetaEntry[]; object?: string };
  const entries = Array.isArray(body.entry) ? body.entry : [];

  for (const entry of entries) {
    const portalId = entry.id ? portalForExternalId(entry.id) : null;
    if (!portalId) continue;
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      if (change.field === "feed" && value.verb === "remove") {
        // Post deleted on the platform side — flag any published variant.
        const postId = String(value.post_id ?? "");
        mutateCsDb((db) => {
          for (const variant of db.variants.filter((v) => v.portalId === portalId && v.externalPostId === postId)) {
            variant.error = "Removed on the platform (webhook).";
            variant.updatedAt = Date.now();
          }
          pushAlert(db, portalId, "post_removed", `A published post was removed on the platform (${postId}).`, postId);
        });
      }
      if (change.field === "permissions" && (value as { status?: string }).status === "revoked") {
        markRevoked(portalId, "facebook", entry.id ?? "");
      }
    }
    for (const messaging of entry.messaging ?? []) {
      // Comment/reply events — surfaced as alerts for the (later) reply assistant.
      const msg = messaging as { message?: { text?: string }; sender?: { id?: string } };
      if (msg.message?.text) {
        mutateCsDb((db) => {
          pushAlert(db, portalId, "comment", `New comment/message: ${msg.message!.text!.slice(0, 120)}`, msg.sender?.id ?? "");
        });
      }
    }
  }

  return jsonOk({ received: entries.length });
}

/** Keep the queue view import used for webhook-driven job inspection. */
export function portalJobs(portalId: string) {
  return listJobs(getCsDb(), portalId);
}
