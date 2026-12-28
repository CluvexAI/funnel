// Cluvex AI Assistant: who is asking. The signed-in person's id keeps one person's chats apart from a colleague's inside the same
// workspace. With no sign-in (local development before the first admin exists) everything belongs to "owner".

import type { NextRequest } from "next/server";
import { guard } from "@/lib/auth/session";

export function whoOf(request: NextRequest): { ok: true; user: string; name: string } | { ok: false; error: string; status: number } {
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return { ok: false, error: g.error, status: g.status };
  return { ok: true, user: g.user?.id ?? "owner", name: g.user?.name ?? "" };
}
