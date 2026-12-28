// Cluvex AI Assistant: GET this month's usage per reseller as a CSV. Counts and estimated cost only.

import { connection } from "next/server";
import { adminRoute } from "@/lib/admin/route";
import { listAccounts } from "@/lib/admin/workspaces";
import { usageSummary } from "@/lib/assistant/admin-store";

const cell = (v: string | number): string => { const s = String(v); const t = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };

export const GET = adminRoute(async () => {
  await connection();
  const names = new Map(listAccounts().map((a) => [a.resellerId, a]));
  const rows = [["reseller", "email", "plan", "messages", "tool runs", "refused", "errors", "tokens in", "tokens out", "est cost USD", "last active"]];
  for (const u of usageSummary().resellers) {
    const a = names.get(u.ws);
    rows.push([a?.name ?? (u.ws === "company" ? "Company" : u.ws), a?.email ?? "", a?.preset ?? "", u.chat, u.tool, u.refused, u.errors, u.tokensIn, u.tokensOut, Number(u.costUsd.toFixed(4)), u.lastDay ?? ""].map(String));
  }
  return new Response(rows.map((r) => r.map(cell).join(",")).join("\n"), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="assistant-usage.csv"', "cache-control": "no-store" } });
});
