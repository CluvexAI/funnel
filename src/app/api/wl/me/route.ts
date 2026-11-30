import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { sessionFromRequest } from "@/lib/auth/session";
import { clientBootstrap, markSignedIn } from "@/lib/white-label/service";

// A white-label client's own bootstrap: its tools and its provider's brand. Works even when the account is frozen (to show the notice).
export async function GET(request: NextRequest) {
  await connection();
  const u = sessionFromRequest(request)?.user;
  if (!u || u.kind !== "reseller" || !u.clientOf) return failure({ error: "Not a client account.", code: "forbidden", status: 403 });
  markSignedIn(u.id);
  const me = clientBootstrap(u.id);
  return me ? done({ me }) : failure({ error: "Account not found.", code: "not_found", status: 404 });
}
