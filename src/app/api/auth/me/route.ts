import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { toPublic } from "@/lib/auth/service";
import { sessionFromRequest } from "@/lib/auth/session";
import { authActive, getAuthDb } from "@/lib/auth/store";

// Who is signed in? `setupNeeded` stays true until the first admin exists (the login page then offers to create one).
export function GET(request: NextRequest) {
  const db = getAuthDb();
  const s = sessionFromRequest(request);
  return done({
    setupNeeded: !db.users.some((u) => u.kind === "admin"),
    enforced: authActive(db),
    user: s ? toPublic(s.user) : null,
  });
}
