import { describe, expect, it } from "vitest";
import {
  balanceOf,
  computeTotals,
  formatInvoiceNumber,
  gstBreakdown,
  invoiceStatus,
  monthSummary,
  parseExpenseInput,
  parseInvoiceInput,
  reminderMessage,
  trend,
  whatsappLink,
} from "../invoicing";
import type { PortalExpense, PortalInvoice } from "../types";

const DAY = 86_400_000;
const NOW = new Date(2026, 10, 15, 12).getTime(); // 15 Nov 2026

function inv(over: Partial<PortalInvoice> = {}): PortalInvoice {
  return {
    id: "i1",
    portalId: "p1",
    number: "INV-26-001",
    customerName: "Asha",
    customerPhone: "9876543210",
    items: [{ description: "Service", qty: 1, rate: 1000 }],
    gstPercent: 18,
    gstMode: "cgst_sgst",
    subtotal: 1000,
    gstAmount: 180,
    total: 1180,
    paidAmount: 0,
    issueDate: NOW - 2 * DAY,
    dueDate: NOW + 10 * DAY,
    notes: "",
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  };
}

describe("totals", () => {
  it("adds GST on the subtotal and rounds to paise", () => {
    expect(computeTotals([{ description: "a", qty: 3, rate: 33.33 }], 18)).toEqual({ subtotal: 99.99, gstAmount: 18, total: 117.99 });
  });
  it("supports 0% GST", () => {
    expect(computeTotals([{ description: "a", qty: 2, rate: 50 }], 0).total).toBe(100);
  });
});

describe("invoiceStatus", () => {
  it("unpaid → partial → paid", () => {
    expect(invoiceStatus(inv(), NOW)).toBe("unpaid");
    expect(invoiceStatus(inv({ paidAmount: 500 }), NOW)).toBe("partial");
    expect(invoiceStatus(inv({ paidAmount: 1180 }), NOW)).toBe("paid");
  });
  it("is overdue once past due and not fully paid, but never when paid", () => {
    expect(invoiceStatus(inv({ dueDate: NOW - DAY }), NOW)).toBe("overdue");
    expect(invoiceStatus(inv({ dueDate: NOW - DAY, paidAmount: 100 }), NOW)).toBe("overdue");
    expect(invoiceStatus(inv({ dueDate: NOW - DAY, paidAmount: 1180 }), NOW)).toBe("paid");
  });
  it("balance never goes negative", () => {
    expect(balanceOf(inv({ paidAmount: 5000 }))).toBe(0);
  });
});

describe("numbering", () => {
  it("zero-pads", () => expect(formatInvoiceNumber("INV-26", 7)).toBe("INV-26-007"));
});

describe("input validation", () => {
  const defaults = { gstPercent: 18, gstMode: "cgst_sgst" as const };
  it("requires a customer and at least one real item", () => {
    expect(parseInvoiceInput({ customerName: "", items: [] }, defaults, NOW).ok).toBe(false);
    expect(parseInvoiceInput({ customerName: "A", items: [{ description: "", qty: 1, rate: 5 }] }, defaults, NOW).ok).toBe(false);
  });
  it("clamps garbage and falls back to defaults", () => {
    const r = parseInvoiceInput({ customerName: "A", items: [{ description: "x", qty: 2, rate: -50 }], gstPercent: 500 }, defaults, NOW);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.items[0].rate).toBe(0);
      expect(r.value.gstPercent).toBe(100);
      expect(r.value.dueDate).toBeGreaterThanOrEqual(r.value.issueDate);
    }
  });
  it("validates expenses", () => {
    expect(parseExpenseInput({ title: "Rent", amount: 0 }, NOW).ok).toBe(false);
    expect(parseExpenseInput({ title: "Rent", amount: "1500" }, NOW).ok).toBe(true);
  });
});

describe("monthSummary / trend", () => {
  const invoices = [
    inv({ id: "a" }),
    inv({ id: "b", gstMode: "igst", subtotal: 2000, gstAmount: 360, total: 2360, paidAmount: 2360 }),
    inv({ id: "c", issueDate: new Date(2026, 9, 5).getTime() }), // October
  ];
  const expenses: PortalExpense[] = [
    { id: "e1", portalId: "p1", title: "Rent", amount: 700, category: "Rent", date: NOW, note: "", createdAt: NOW },
  ];
  it("sums the month only", () => {
    const s = monthSummary(invoices, expenses, 2026, 10);
    expect(s.invoiceCount).toBe(2);
    expect(s.revenue).toBe(3000);
    expect(s.gst).toBe(540);
    expect(s.igst).toBe(360);
    expect(s.cgst).toBe(90);
    expect(s.sgst).toBe(90);
    expect(s.profit).toBe(2300);
    expect(s.outstanding).toBe(1180);
  });
  it("builds six months, oldest first, ending now", () => {
    const t = trend(invoices, expenses, 2026, 10);
    expect(t).toHaveLength(6);
    expect(t[5].month).toBe(10);
    expect(t[4].revenue).toBe(1000); // October
  });
});

describe("reminders", () => {
  it("changes wording by tone and includes the balance", () => {
    const i = inv({ paidAmount: 180 });
    const f = reminderMessage("friendly", i, "Shop", NOW);
    const u = reminderMessage("urgent", i, "Shop", NOW);
    expect(f).toContain("₹1,000");
    expect(u.startsWith("URGENT")).toBe(true);
    expect(f).not.toBe(u);
  });
  it("builds a wa.me link, assuming +91 for 10-digit numbers", () => {
    expect(whatsappLink("98765 43210", "hi there")).toBe("https://wa.me/919876543210?text=hi%20there");
  });
});

describe("per-item GST, units and breakdown", () => {
  const items = [
    { description: "Rice", qty: 10, unit: "kg", rate: 50, gstPercent: 5 },
    { description: "Service", qty: 1, unit: "service", rate: 1000, gstPercent: 18 },
    { description: "Legacy line", qty: 2, rate: 100 }, // no own rate → invoice default
  ];
  it("applies each item's own GST, falling back to the invoice rate", () => {
    const t = computeTotals(items, 12);
    expect(t.subtotal).toBe(1700);
    expect(t.gstAmount).toBe(25 + 180 + 24);
    expect(t.total).toBe(1700 + 229);
  });
  it("groups GST by rate for the summary", () => {
    const rows = gstBreakdown(items, 12);
    expect(rows.map((r) => r.rate)).toEqual([5, 12, 18]);
    expect(rows[2]).toEqual({ rate: 18, taxable: 1000, gst: 180 });
  });
  it("keeps unit, HSN, address and payment mode when parsing", () => {
    const r = parseInvoiceInput(
      {
        customerName: "Ravi",
        customerAddress: "12 MG Road, Pune",
        paymentMode: "online",
        paymentRef: "UPI123",
        items: [{ description: "Sand", qty: 3, unit: "ton", rate: 900, gstPercent: 5, hsn: "2505 " }],
      },
      { gstPercent: 18, gstMode: "cgst_sgst" },
      NOW,
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.customerAddress).toBe("12 MG Road, Pune");
      expect(r.value.paymentMode).toBe("online");
      expect(r.value.paymentRef).toBe("UPI123");
      expect(r.value.items[0]).toMatchObject({ unit: "ton", gstPercent: 5, hsn: "2505" });
    }
  });
  it("defaults to cash and drops the reference unless online", () => {
    const r = parseInvoiceInput({ customerName: "A", paymentRef: "x", items: [{ description: "x", qty: 1, rate: 1 }] }, { gstPercent: 18, gstMode: "cgst_sgst" }, NOW);
    expect(r.ok && r.value.paymentMode).toBe("cash");
    expect(r.ok && r.value.paymentRef).toBe("");
  });
});
