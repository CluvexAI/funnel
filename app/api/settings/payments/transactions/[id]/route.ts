// PATCH  /api/settings/payments/transactions/:id  { action: "paid" } — confirm a manual (COD) order was paid.
//        For a course order this also enrolls the buyer, using the access token they were given at checkout.
// DELETE /api/settings/payments/transactions/:id — cancel a pending manual order.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { enroll, findStudentByEmail } from "@/lib/courses/store";
import { cancelPendingTransaction, getTransaction, markTransactionPaid } from "@/lib/payments/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

async function PATCH_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  let b: { action?: unknown } = {};
  try { b = await request.json(); } catch { /* empty */ }
  if (b.action !== "paid") return bad("Unknown action.");
  const t = getTransaction(id);
  if (!t) return bad("Order not found.", 404);
  if (t.gateway !== "cod" || t.status !== "pending") return bad("Only pending manual orders can be marked as paid.", 409);
  const done = markTransactionPaid(id);
  if (!done) return bad("This order was already updated.", 409);
  if (done.kind === "course" && done.academyId && done.claimToken) {
    // In LMS mode the order was placed by a signed-in student, so the enrollment goes to that account.
    const student = findStudentByEmail(done.academyId, done.customerEmail);
    enroll(done.academyId, done.refId, done.customerName, done.customerEmail, done.amount, `cod_${done.id}`, done.claimToken, student?.id ?? "");
  }
  const { claimToken: _c, academyId: _a, ...pub } = done;
  return NextResponse.json({ ok: true, transaction: pub });
}

async function DELETE_(_r: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  return cancelPendingTransaction(id) ? NextResponse.json({ ok: true }) : bad("Only pending manual orders can be cancelled.", 409);
}

export const PATCH = ownerRoute(PATCH_);
export const DELETE = ownerRoute(DELETE_);
