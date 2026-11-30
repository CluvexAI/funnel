// Control Center — Offer claims and CSV export (Admin only).
// GET: list all subscription orders associated with this offer. Supports ?format=csv.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { getOffer } from "@/lib/offers/store";
import { listOrders } from "@/lib/payments/subscriptions";
import { getAccount } from "@/lib/admin/workspaces";

export const GET = adminRoute(async (request: NextRequest, actor: Actor, context?: { params: Promise<{ id: string }> }) => {
  await connection();
  const { id } = await context!.params;
  const offer = getOffer(id);
  if (!offer) return failure({ error: "Offer not found.", code: "not_found", status: 404 });

  const allOrders = listOrders(5000);
  const matchingOrders = allOrders.filter(
    (o) => o.offer?.offerId === offer.id || o.offer?.slug === offer.slug,
  );

  const url = new URL(request.url);
  const format = url.searchParams.get("format");

  const claims = matchingOrders.map((o) => {
    const acc = getAccount(o.subjectId);
    return {
      orderId: o.id,
      resellerId: o.subjectId,
      resellerName: acc?.name || "Unknown",
      resellerEmail: acc?.email || "Unknown",
      status: o.status,
      method: o.method,
      gateway: o.gateway,
      amountInr: o.amountMinor / 100,
      creditsGranted: o.offer?.credits ?? 0,
      accessDaysGranted: o.offer?.accessDays ?? 0,
      appliedAt: o.appliedAt ? new Date(o.appliedAt).toISOString() : null,
      applyError: o.applyError || null,
      createdAt: new Date(o.createdAt).toISOString(),
      paidAt: o.paidAt ? new Date(o.paidAt).toISOString() : null,
      reference: o.reference || null,
      proofUrl: o.proofUrl || null,
      providerPaymentId: o.providerPaymentId || null,
    };
  });

  if (format === "csv") {
    const headers = [
      "Order ID",
      "Reseller ID",
      "Reseller Name",
      "Reseller Email",
      "Status",
      "Method",
      "Gateway",
      "Amount INR",
      "Credits",
      "Access Days",
      "Created At",
      "Paid At",
      "Applied At",
      "Reference",
      "Payment proof",
      "Apply Error",
    ];

    const rows = claims.map((c) => [
      c.orderId,
      c.resellerId,
      `"${c.resellerName.replace(/"/g, '""')}"`,
      `"${c.resellerEmail.replace(/"/g, '""')}"`,
      c.status,
      c.method,
      c.gateway,
      c.amountInr,
      c.creditsGranted,
      c.accessDaysGranted,
      c.createdAt,
      c.paidAt || "",
      c.appliedAt || "",
      c.reference || "",
      c.proofUrl || "",
      `"${(c.applyError || "").replace(/"/g, '""')}"`,
    ]);

    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");

    return new Response(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="claims-${offer.slug}-${Date.now()}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return done({
    offer: { id: offer.id, slug: offer.slug, name: offer.name },
    claims,
    totalClaims: claims.length,
    paidClaims: claims.filter((c) => c.status === "paid").length,
    totalRevenueInr: claims.filter((c) => c.status === "paid").reduce((sum, c) => sum + c.amountInr, 0),
  }, { headers: { "Cache-Control": "no-store" } });
});
