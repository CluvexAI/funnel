// GET /api/settings/payments/transactions[?format=csv] — verified payments, newest first.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { listTransactions, paymentTotals } from "@/lib/payments/store";
import type { Transaction } from "@/lib/payments/shared";
import { ownerRoute } from "@/lib/workspace-guard";

/** Never send the server-held claim token to the browser. */
const strip = ({ claimToken: _c, academyId: _a, ...t }: Transaction) => t;

const csvCell = (v: string | number) => {
  const s = String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // spreadsheet formula-injection guard
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  if (request.nextUrl.searchParams.get("format") === "csv") {
    const rows = [["Date", "Type", "Title", "Gateway", "Status", "Amount", "Currency", "Customer", "Email", "Payment id"], ...listTransactions(5000).map((t) => [new Date(t.createdAt).toISOString(), t.kind, t.title, t.gateway, t.status ?? "paid", t.amount, t.currency, t.customerName, t.customerEmail, t.providerPaymentId])];
    return new Response(rows.map((r) => r.map(csvCell).join(",")).join("\n"), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="payments.csv"' } });
  }
  return NextResponse.json({ ok: true, transactions: listTransactions(200).map(strip), totals: paymentTotals() });
}

export const GET = ownerRoute(GET_);
