// POST /api/client-portals/:id/code — access-code management (CP-3, CP-4):
// { action: "change" | "reset" | "reveal" }, with reveal permissioned + audit-logged.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { changeCode, revealCode } from "@/lib/client-portals/lifecycle";
import { getPortalsDb, mutatePortalsDb, toPortalCard } from "@/lib/client-portals/store";
import { canRevealCode, currentUserId } from "@/lib/client-portals/user";

interface CodeBody {
  action?: string;
  newCode?: string;
  digits?: number;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  await connection();
  const { id } = await params;
  const body = await readJsonBody<CodeBody>(request);
  if (!body.ok) return body.response;

  const { action, newCode, digits } = body.body;
  const actorId = (await currentUserId());
  const now = Date.now();

  if (action === "reveal") {
    const db = getPortalsDb();
    const result = revealCode(db, { portalId: id, actorId, canReveal: await canRevealCode(), now });
    if (!result.ok) return jsonError(result.error, "reveal_denied", 403);
    // The plaintext is returned once to the authorized caller — never stored client-side
    // and the UI auto-hides it after 30 seconds (§9).
    return NextResponse.json({ ok: true, code: result.code, autoHideMs: 30_000 });
  }

  if (action === "change" || action === "reset") {
    // "Reset" generates a fresh code; "change" accepts an agency-chosen one.
    const result = withDbChange(id, action === "change" ? newCode : undefined, digits, actorId, now);
    if (!result.ok) return jsonError(result.error, "code_failed", 400);
    return NextResponse.json({
      ok: true,
      code: result.code,
      message: result.message,
      portal: toPortalCard(getPortalsDb(), result.portal, now),
    });
  }

  return jsonError("Unknown code action.", "bad_request", 400);
}

function withDbChange(
  id: string,
  newCode: string | undefined,
  digits: number | undefined,
  actorId: string,
  now: number,
) {
  let result!: ReturnType<typeof changeCode>;
  mutatePortalsDb((db) => {
    result = changeCode(db, {
      portalId: id,
      newCode: newCode || undefined,
      digits,
      actorType: "agency",
      actorId,
      now,
    });
  });
  return result;
}
