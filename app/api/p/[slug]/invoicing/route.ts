// GET/POST /api/p/:slug/invoicing — the owner's invoice book (Owner dashboard →
// Invoice): GST invoices, payments, expenses and settings. Behind the owner
// code gate; every response returns the full, fresh state so the UI stays in sync.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { guardOwner } from "@/lib/client-portals/guard";
import {
  balanceOf,
  computeTotals,
  defaultInvoiceSettings,
  formatInvoiceNumber,
  parseExpenseInput,
  parseInvoiceInput,
  round2,
  sanitizeInvoiceSettings,
} from "@/lib/client-portals/invoicing";
import { getPortalsDb, mutatePortalsDb, uid } from "@/lib/client-portals/store";
import type { ClientPortal, InvoiceSettings, PortalsDb } from "@/lib/client-portals/types";

function settingsFor(db: PortalsDb, portal: ClientPortal): InvoiceSettings {
  return (
    db.invoiceSettings.find((s) => s.portalId === portal.id) ??
    defaultInvoiceSettings(portal.id, portal.businessName, portal.phone, portal.email, [portal.address, portal.city].filter(Boolean).join(", "))
  );
}

function stateOf(db: PortalsDb, portal: ClientPortal, message?: string) {
  return {
    ok: true as const,
    settings: settingsFor(db, portal),
    invoices: db.invoices.filter((i) => i.portalId === portal.id).sort((a, b) => b.createdAt - a.createdAt),
    expenses: db.expenses.filter((e) => e.portalId === portal.id).sort((a, b) => b.date - a.date),
    ...(message ? { message } : {}),
  };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;
  return NextResponse.json(stateOf(getPortalsDb(), guard.portal));
}

type Body = Record<string, unknown> & { action?: string };

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;
  const parsed = await readJsonBody<Body>(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const portalId = guard.portal.id;
  const now = Date.now();

  return mutatePortalsDb((db) => {
    const portal = db.portals.find((p) => p.id === portalId);
    if (!portal) return jsonError("Portal not found.", "not_found", 404);
    const ensureSettings = (): InvoiceSettings => {
      let s = db.invoiceSettings.find((x) => x.portalId === portalId);
      if (!s) {
        s = settingsFor(db, portal);
        db.invoiceSettings.push(s);
      }
      return s;
    };

    switch (body.action) {
      case "saveSettings": {
        const current = ensureSettings();
        const next = sanitizeInvoiceSettings((body.settings ?? {}) as Record<string, unknown>, current);
        Object.assign(current, next);
        return NextResponse.json(stateOf(db, portal, "Settings saved."));
      }

      case "setReminderTone": {
        const current = ensureSettings();
        const tone = body.tone;
        if (tone === "friendly" || tone === "formal" || tone === "urgent") current.reminderTone = tone;
        return NextResponse.json(stateOf(db, portal));
      }

      case "createInvoice": {
        const settings = ensureSettings();
        const input = parseInvoiceInput(body, { gstPercent: settings.defaultGst, gstMode: settings.gstFormat }, now);
        if (!input.ok) return jsonError(input.error, "bad_request", 400);
        const totals = computeTotals(input.value.items, input.value.gstPercent);
        const invoice = {
          id: uid("inv"),
          portalId,
          number: formatInvoiceNumber(settings.prefix, settings.nextNumber),
          ...input.value,
          ...totals,
          paidAmount: 0,
          createdAt: now,
          updatedAt: now,
        };
        settings.nextNumber += 1;
        db.invoices.push(invoice);
        return NextResponse.json({ ...stateOf(db, portal, `Invoice ${invoice.number} created.`), invoice });
      }

      case "updateInvoice": {
        const inv = db.invoices.find((i) => i.id === body.id && i.portalId === portalId);
        if (!inv) return jsonError("Invoice not found.", "not_found", 404);
        const settings = ensureSettings();
        const input = parseInvoiceInput(body, { gstPercent: inv.gstPercent ?? settings.defaultGst, gstMode: inv.gstMode }, now);
        if (!input.ok) return jsonError(input.error, "bad_request", 400);
        const totals = computeTotals(input.value.items, input.value.gstPercent);
        // Number, id and recorded payments are kept; the paid amount can't exceed the new total.
        Object.assign(inv, input.value, totals, {
          paidAmount: round2(Math.min(inv.paidAmount, totals.total)),
          updatedAt: now,
        });
        return NextResponse.json({ ...stateOf(db, portal, `Invoice ${inv.number} updated.`), invoice: inv });
      }

      case "recordPayment": {
        const inv = db.invoices.find((i) => i.id === body.id && i.portalId === portalId);
        if (!inv) return jsonError("Invoice not found.", "not_found", 404);
        const amount = body.markPaid === true ? balanceOf(inv) : round2(Number(body.amount));
        if (!Number.isFinite(amount) || amount <= 0) return jsonError("Enter a payment amount greater than 0.", "bad_request", 400);
        inv.paidAmount = round2(Math.min(inv.total, inv.paidAmount + amount));
        if (body.paymentMode === "cash" || body.paymentMode === "online") inv.paymentMode = body.paymentMode;
        inv.updatedAt = now;
        return NextResponse.json(stateOf(db, portal, inv.paidAmount >= inv.total ? `${inv.number} marked paid.` : "Payment recorded."));
      }

      case "deleteInvoice": {
        const before = db.invoices.length;
        db.invoices = db.invoices.filter((i) => !(i.id === body.id && i.portalId === portalId));
        if (db.invoices.length === before) return jsonError("Invoice not found.", "not_found", 404);
        return NextResponse.json(stateOf(db, portal, "Invoice deleted."));
      }

      case "addExpense": {
        const input = parseExpenseInput(body, now);
        if (!input.ok) return jsonError(input.error, "bad_request", 400);
        db.expenses.push({ id: uid("exp"), portalId, ...input.value, createdAt: now });
        return NextResponse.json(stateOf(db, portal, "Expense added."));
      }

      case "deleteExpense": {
        const before = db.expenses.length;
        db.expenses = db.expenses.filter((e) => !(e.id === body.id && e.portalId === portalId));
        if (db.expenses.length === before) return jsonError("Expense not found.", "not_found", 404);
        return NextResponse.json(stateOf(db, portal, "Expense deleted."));
      }

      default:
        return jsonError("Unknown action.", "bad_request", 400);
    }
  });
}
