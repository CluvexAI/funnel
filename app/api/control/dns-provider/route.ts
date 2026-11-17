import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import { recordAudit } from "@/lib/admin/audit";
import type { Actor } from "@/lib/admin/workspaces";
import { clearDnsCredentials, dnsProviderStatus, saveDnsCredentials, verifyCloudflareCredentials } from "@/lib/link-in-bio/dns-settings";

// The DNS provider behind "change name servers". GET: is it set up (never the token). POST {action:"save", token, accountId} checks the
// credentials with Cloudflare, then keeps them encrypted; POST {action:"clear"} removes the ones saved here (server settings are untouched).
export const GET = adminRoute(async () => {
  await connection();
  return done({ status: dnsProviderStatus() });
});

export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const action = str(r.body.action);
  if (action === "clear") {
    clearDnsCredentials();
    recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "dns-provider.clear", targetType: "platform", targetId: "dns-provider", reason: "DNS provider credentials removed" });
    return done({ status: dnsProviderStatus() });
  }
  if (action !== "save") return failure({ error: "Unknown action.", code: "invalid", status: 400 });
  const token = str(r.body.token), accountId = str(r.body.accountId);
  const check = await verifyCloudflareCredentials(token, accountId);
  if (!check.ok) return failure({ error: check.error, code: "invalid", status: 400 });
  saveDnsCredentials(token, accountId, actor.email);
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "dns-provider.save", targetType: "platform", targetId: "dns-provider", reason: "DNS provider credentials saved", details: { accountLast4: accountId.trim().slice(-4) } });
  return done({ status: dnsProviderStatus() });
});
