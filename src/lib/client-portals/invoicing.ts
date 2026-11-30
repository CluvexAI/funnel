// Owner dashboard → Invoice ("InvoiceFlow"): GST invoices, payments, WhatsApp
// reminders, expenses and the monthly summary. Pure helpers shared by the API
// route (validation) and the UI (status, totals, summaries) — no I/O here.

import type {
  InvoiceLineItem,
  InvoiceSettings,
  InvoiceStatus,
  PortalExpense,
  PortalInvoice,
} from "./types";

export const GST_RATES = [0, 5, 12, 18, 28] as const;
export const EXPENSE_CATEGORIES = ["General", "Rent", "Salaries", "Stock / Materials", "Marketing", "Utilities", "Transport", "Other"] as const;
export type ReminderTone = InvoiceSettings["reminderTone"];

export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export function defaultInvoiceSettings(portalId: string, businessName: string, phone = "", email = "", address = ""): InvoiceSettings {
  return {
    portalId,
    businessName,
    gstin: "",
    defaultGst: 18,
    gstFormat: "cgst_sgst",
    prefix: `INV-${String(new Date().getFullYear()).slice(2)}`,
    address,
    phone,
    email,
    reminderTone: "friendly",
    nextNumber: 1,
  };
}

// ─── Totals & status ────────────────────────────────────────────────────────

export const UNITS = ["pcs", "unit", "kg", "g", "ton", "quintal", "litre", "ml", "metre", "sq ft", "box", "pack", "dozen", "pair", "set", "hour", "day", "month", "service"] as const;
export const PAYMENT_MODES: { key: "cash" | "online"; label: string }[] = [
  { key: "cash", label: "Cash" },
  { key: "online", label: "Online (UPI / Card / Bank)" },
];

export const itemAmount = (i: Pick<InvoiceLineItem, "qty" | "rate">): number => round2(i.qty * i.rate);
const itemRate = (i: InvoiceLineItem, fallback: number): number => (typeof i.gstPercent === "number" ? i.gstPercent : fallback);

/** Totals with per-item GST (items without their own rate use `gstPercent`). */
export function computeTotals(items: InvoiceLineItem[], gstPercent: number): { subtotal: number; gstAmount: number; total: number } {
  const subtotal = round2(items.reduce((sum, i) => sum + itemAmount(i), 0));
  const gstAmount = round2(items.reduce((sum, i) => sum + (itemAmount(i) * itemRate(i, gstPercent)) / 100, 0));
  return { subtotal, gstAmount, total: round2(subtotal + gstAmount) };
}

export interface GstRow {
  rate: number;
  taxable: number;
  gst: number;
}

/** GST grouped by rate — the "GST @ 18%: taxable / CGST / SGST" summary. */
export function gstBreakdown(items: InvoiceLineItem[], gstPercent: number): GstRow[] {
  const map = new Map<number, GstRow>();
  for (const i of items) {
    const rate = itemRate(i, gstPercent);
    const row = map.get(rate) ?? { rate, taxable: 0, gst: 0 };
    const amt = itemAmount(i);
    row.taxable = round2(row.taxable + amt);
    row.gst = round2(row.gst + (amt * rate) / 100);
    map.set(rate, row);
  }
  return [...map.values()].sort((a, b) => a.rate - b.rate);
}

export function invoiceStatus(inv: Pick<PortalInvoice, "total" | "paidAmount" | "dueDate">, now: number = Date.now()): InvoiceStatus {
  if (inv.paidAmount >= inv.total - 0.005) return "paid";
  if (inv.dueDate < now) return "overdue";
  if (inv.paidAmount > 0) return "partial";
  return "unpaid";
}

export const balanceOf = (inv: Pick<PortalInvoice, "total" | "paidAmount">): number => round2(Math.max(0, inv.total - inv.paidAmount));

export function formatInvoiceNumber(prefix: string, n: number): string {
  return `${prefix}-${String(n).padStart(3, "0")}`;
}

export const inr = (n: number): string => `₹${round2(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

// ─── Input validation (server) ──────────────────────────────────────────────

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const money = (v: unknown, max = 100_000_000): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? round2(Math.min(max, Math.max(0, n))) : 0;
};

/** "2026-11-20" → end of that day (ms). Falls back to `fallback`. */
export function parseDateInput(v: unknown, fallback: number): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return fallback;
  const t = Date.parse(`${v}T23:59:59`);
  return Number.isFinite(t) ? t : fallback;
}

export interface InvoiceInput {
  customerName: string;
  customerPhone: string;
  customerBusiness: string;
  customerGstin: string;
  customerEmail: string;
  customerAddress: string;
  paymentMode: "cash" | "online";
  paymentRef: string;
  items: InvoiceLineItem[];
  gstPercent: number;
  gstMode: "cgst_sgst" | "igst";
  issueDate: number;
  dueDate: number;
  notes: string;
}

export function parseInvoiceInput(raw: Record<string, unknown>, defaults: { gstPercent: number; gstMode: "cgst_sgst" | "igst" }, now: number): { ok: true; value: InvoiceInput } | { ok: false; error: string } {
  const customerName = text(raw.customerName, 120);
  if (!customerName) return { ok: false, error: "Enter the customer's name." };
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items: InvoiceLineItem[] = rawItems
    .slice(0, 50)
    .map((i) => {
      const o = (i ?? {}) as Record<string, unknown>;
      const unit = text(o.unit, 20);
      const g = o.gstPercent === undefined || o.gstPercent === "" ? NaN : Number(o.gstPercent);
      return {
        description: text(o.description, 200),
        qty: money(o.qty, 1_000_000),
        unit: unit || "pcs",
        rate: money(o.rate),
        gstPercent: Number.isFinite(g) ? Math.min(100, Math.max(0, g)) : undefined,
        hsn: text(o.hsn, 12).replace(/[^0-9A-Za-z]/g, ""),
      } as InvoiceLineItem;
    })
    .filter((i) => i.description && i.qty > 0);
  if (items.length === 0) return { ok: false, error: "Add at least one item with a quantity." };
  const gst = Number(raw.gstPercent);
  const gstPercent = Number.isFinite(gst) ? Math.min(100, Math.max(0, gst)) : defaults.gstPercent;
  const issueDate = parseDateInput(raw.issueDate, now);
  const dueDate = parseDateInput(raw.dueDate, now + 15 * 86_400_000);
  return {
    ok: true,
    value: {
      customerName,
      customerPhone: text(raw.customerPhone, 30),
      customerBusiness: text(raw.customerBusiness, 120),
      customerGstin: text(raw.customerGstin, 20).toUpperCase(),
      customerEmail: text(raw.customerEmail, 120),
      customerAddress: text(raw.customerAddress, 300),
      paymentMode: raw.paymentMode === "online" ? "online" : "cash",
      paymentRef: raw.paymentMode === "online" ? text(raw.paymentRef, 80) : "",
      items,
      gstPercent,
      gstMode: raw.gstMode === "igst" ? "igst" : raw.gstMode === "cgst_sgst" ? "cgst_sgst" : defaults.gstMode,
      issueDate,
      dueDate: Math.max(dueDate, issueDate),
      notes: text(raw.notes, 500),
    },
  };
}

export function parseExpenseInput(raw: Record<string, unknown>, now: number): { ok: true; value: Omit<PortalExpense, "id" | "portalId" | "createdAt"> } | { ok: false; error: string } {
  const title = text(raw.title, 120);
  const amount = money(raw.amount);
  if (!title) return { ok: false, error: "Describe the expense." };
  if (amount <= 0) return { ok: false, error: "Enter an amount greater than 0." };
  const category = text(raw.category, 40) || "General";
  return { ok: true, value: { title, amount, category, date: parseDateInput(raw.date, now), note: text(raw.note, 300) } };
}

export function sanitizeInvoiceSettings(raw: Record<string, unknown>, current: InvoiceSettings): InvoiceSettings {
  const gst = Number(raw.defaultGst);
  const tone = raw.reminderTone;
  return {
    ...current,
    businessName: text(raw.businessName, 120) || current.businessName,
    gstin: text(raw.gstin, 20).toUpperCase(),
    defaultGst: Number.isFinite(gst) ? Math.min(100, Math.max(0, gst)) : current.defaultGst,
    gstFormat: raw.gstFormat === "igst" ? "igst" : "cgst_sgst",
    prefix: text(raw.prefix, 20).replace(/[^A-Za-z0-9-_/]/g, "") || current.prefix,
    address: text(raw.address, 300),
    phone: text(raw.phone, 30),
    email: text(raw.email, 120),
    reminderTone: tone === "formal" || tone === "urgent" || tone === "friendly" ? tone : current.reminderTone,
  };
}

// ─── Summaries (run in the browser so "this month" is the viewer's month) ───

export interface MonthSummary {
  invoiceCount: number;
  revenue: number; // Σ subtotal (excl. GST) of invoices issued in the month
  gst: number;
  cgst: number;
  sgst: number;
  igst: number;
  expenses: number;
  expenseCount: number;
  profit: number;
  paid: number;
  outstanding: number;
}

const inMonth = (ts: number, year: number, month: number): boolean => {
  const d = new Date(ts);
  return d.getFullYear() === year && d.getMonth() === month;
};

export function monthSummary(invoices: PortalInvoice[], expenses: PortalExpense[], year: number, month: number): MonthSummary {
  const inv = invoices.filter((i) => inMonth(i.issueDate, year, month));
  const exp = expenses.filter((e) => inMonth(e.date, year, month));
  const revenue = round2(inv.reduce((s, i) => s + i.subtotal, 0));
  const gst = round2(inv.reduce((s, i) => s + i.gstAmount, 0));
  const igst = round2(inv.filter((i) => i.gstMode === "igst").reduce((s, i) => s + i.gstAmount, 0));
  const split = round2((gst - igst) / 2);
  const expenseTotal = round2(exp.reduce((s, e) => s + e.amount, 0));
  return {
    invoiceCount: inv.length,
    revenue,
    gst,
    cgst: split,
    sgst: split,
    igst,
    expenses: expenseTotal,
    expenseCount: exp.length,
    profit: round2(revenue - expenseTotal),
    paid: round2(inv.reduce((s, i) => s + Math.min(i.paidAmount, i.total), 0)),
    outstanding: round2(inv.reduce((s, i) => s + balanceOf(i), 0)),
  };
}

/** Last `count` months ending at (year, month), oldest first. */
export function trend(invoices: PortalInvoice[], expenses: PortalExpense[], year: number, month: number, count = 6) {
  const out: { label: string; year: number; month: number; revenue: number; expenses: number }[] = [];
  for (let k = count - 1; k >= 0; k--) {
    const d = new Date(year, month - k, 1);
    const s = monthSummary(invoices, expenses, d.getFullYear(), d.getMonth());
    out.push({ label: d.toLocaleString("en-IN", { month: "short" }), year: d.getFullYear(), month: d.getMonth(), revenue: s.revenue, expenses: s.expenses });
  }
  return out;
}

// ─── WhatsApp reminders ─────────────────────────────────────────────────────

export function reminderMessage(tone: ReminderTone, inv: PortalInvoice, businessName: string, now: number = Date.now()): string {
  const due = new Date(inv.dueDate).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  const amt = inr(balanceOf(inv));
  const status = invoiceStatus(inv, now);
  const overdue = status === "overdue";
  if (tone === "formal") {
    return `Dear ${inv.customerName},\n\nThis is a reminder that invoice ${inv.number} from ${businessName} for ${amt} ${overdue ? "was due on" : "is due on"} ${due}. Kindly arrange the payment at your earliest convenience.\n\nRegards,\n${businessName}`;
  }
  if (tone === "urgent") {
    return `URGENT: ${inv.customerName}, invoice ${inv.number} (${amt}) ${overdue ? `is overdue since ${due}` : `falls due on ${due}`}. Please clear it today to avoid any disruption. — ${businessName}`;
  }
  return `Hi ${inv.customerName}! 😊 A gentle reminder from ${businessName}: invoice ${inv.number} for ${amt} ${overdue ? `was due on ${due}` : `is due on ${due}`}. You can pay whenever convenient — thank you!`;
}

/** wa.me link; digits only, India (+91) assumed for bare 10-digit numbers. */
export function whatsappLink(phone: string, message: string): string {
  let digits = phone.replace(/\D/g, "");
  if (digits.length === 10) digits = `91${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
