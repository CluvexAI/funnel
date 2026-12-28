// Cluvex AI Assistant: GET which Apps and Tool Library tools the admin has turned off for the assistant, so the "Your tools" panel
// can show them as off. Read only; the admin changes it in the control center (/control/assistant).

import { connection } from "next/server";
import { done } from "@/lib/auth/http";
import { accessFlags } from "@/lib/assistant/admin-store";
import { ownerRoute } from "@/lib/workspace-guard";

export const GET = ownerRoute(async () => {
  await connection();
  const a = accessFlags();
  return done({ offApps: Object.keys(a.apps).filter((k) => a.apps[k] === false) });
}, ["admin", "reseller"]);
