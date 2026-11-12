// Numbers and "needs you" items for the Admin Overview.

import { getPortalsDb } from "@/lib/client-portals/store";
import { listApplications } from "@/lib/signups/store";
import { listAudit } from "./audit";
import { listAccounts } from "./workspaces";

const DAY = 86_400_000;
export const LOW_CREDIT_FRACTION = 0.2;

export interface Attention { kind: "applications" | "trial-ending" | "low-credits" | "quota" | "held"; text: string; href: string }

export function overview(now = Date.now()) {
  const accounts = listAccounts();
  const byState: Record<string, number> = { trial: 0, paid: 0, expired: 0, suspended: 0 };
  for (const a of accounts) byState[a.accountState ?? "paid"] = (byState[a.accountState ?? "paid"] ?? 0) + 1;
  const trialsEnding = accounts.filter((a) => a.accountState === "trial" && a.trialEndsAt != null && a.trialEndsAt > now && a.trialEndsAt - now <= 7 * DAY);
  const held = accounts.filter((a) => a.hold);
  const lowCredits = accounts.filter((a) => {
    const start = a.preset === "active" ? 500 : 100;
    return !a.hold && a.credits <= start * LOW_CREDIT_FRACTION;
  });
  const quotaHits = listAudit({ action: "quota.refused", limit: 500 }).filter((e) => now - e.at < DAY);
  const newApps = listApplications("new").length;
  const portals = getPortalsDb().portals.filter((p) => p.status !== "deleted");

  const attention: Attention[] = [];
  if (newApps) attention.push({ kind: "applications", text: `${newApps} new reseller application${newApps === 1 ? "" : "s"} to review`, href: "/reselling" });
  for (const a of trialsEnding) attention.push({ kind: "trial-ending", text: `${a.name}'s trial ends in ${Math.max(1, Math.ceil(((a.trialEndsAt as number) - now) / DAY))} day(s)`, href: "/control/accounts" });
  for (const a of lowCredits) attention.push({ kind: "low-credits", text: `${a.name} is low on credits (${a.credits} left)`, href: "/control/credits" });
  for (const e of quotaHits) attention.push({ kind: "quota", text: `${e.targetId} hit a limit: ${e.reason}`, href: "/control/audit" });
  for (const a of held) attention.push({ kind: "held", text: `${a.name} is ${a.hold!.kind}`, href: "/control/accounts" });

  const usageToday: Record<string, number> = {};
  for (const a of accounts) for (const [t, n] of Object.entries(a.usageToday)) usageToday[t] = (usageToday[t] ?? 0) + n;

  return {
    counts: { resellers: accounts.length, ...byState, held: held.length, trialsEnding: trialsEnding.length, lowCredits: lowCredits.length, newApplications: newApps, portals: portals.length },
    companyCredits: getPortalsDb().creditBalance,
    usageToday,
    attention: attention.slice(0, 30),
  };
}
