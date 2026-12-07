import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { toPublic } from "@/lib/auth/service";
import { sessionFromRequest } from "@/lib/auth/session";
import { authActive, getAuthDb, refreshAuthDb } from "@/lib/auth/store";

// Who is signed in? `setupNeeded` stays true until the first admin exists (the login page then offers to create one).
//
// Each server instance keeps its own in-memory copy of the accounts. An admin extending a trial (or marking an account paid)
// changes the stored copy, so this route reloads it: always while the session reads "expired" (the Trial Ended page asks
// here whether the block has lifted) and otherwise at most every few seconds, so the page and the sign-in gate catch up.
let lastRefresh = 0;
const REFRESH_EVERY_MS = 5_000;

export async function GET(request: NextRequest) {
  let s = sessionFromRequest(request);
  const now = Date.now();
  if (!s || s.user.accountState === "expired" || now - lastRefresh > REFRESH_EVERY_MS) {
    lastRefresh = now;
    await refreshAuthDb();
    s = sessionFromRequest(request);
  }
  const db = getAuthDb();
  return done({
    setupNeeded: !db.users.some((u) => u.kind === "admin"),
    enforced: authActive(db),
    user: s ? toPublic(s.user) : null,
  });
}
