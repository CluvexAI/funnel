// Renders an invoice to A4 canvases (1240×1754 = A4 @150dpi) and turns them
// into a downloadable PDF or a print window. One renderer for both, so what the
// owner prints is exactly what they download. Canvas text keeps the ₹ symbol and
// every Indian-language name intact (standard PDF fonts can't). Browser-only.

import {
  balanceOf,
  gstBreakdown,
  inr,
  invoiceStatus,
} from "./invoicing";
import type { InvoiceSettings, PortalInvoice } from "./types";

const W = 1240;
const H = 1754;
const M = 70; // page margin
const FONT = '"Segoe UI", system-ui, -apple-system, Roboto, Helvetica, Arial, sans-serif';
const INK = "#0F172A";
const MUTED = "#64748B";
const ORANGE = "#D97706";
const LINE = "#E2E8F0";

const fmtDate = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
  return `${t}…`;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 4): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width > maxWidth && cur) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = ellipsize(ctx, `${kept[maxLines - 1]} ${lines.slice(maxLines).join(" ")}`, maxWidth);
    return kept;
  }
  return lines;
}

function newPage(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not supported in this browser.");
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";
  return { canvas, ctx };
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, o: { size?: number; weight?: string; color?: string; align?: CanvasTextAlign; max?: number } = {}): void {
  ctx.font = `${o.weight ?? "400"} ${o.size ?? 28}px ${FONT}`;
  ctx.fillStyle = o.color ?? INK;
  ctx.textAlign = o.align ?? "left";
  ctx.fillText(o.max ? ellipsize(ctx, s, o.max) : s, x, y);
}

export function renderInvoicePages(inv: PortalInvoice, settings: InvoiceSettings, now: number = Date.now()): HTMLCanvasElement[] {
  const pages: HTMLCanvasElement[] = [];
  const igst = inv.gstMode === "igst";
  const status = invoiceStatus(inv, now);
  const breakdown = gstBreakdown(inv.items, inv.gstPercent);
  const paymentLabel = inv.paymentMode === "online" ? `Online${inv.paymentRef ? ` · Ref ${inv.paymentRef}` : ""}` : "Cash";

  // Columns (right-aligned numbers)
  const col = { no: M, item: M + 56, hsn: 640, qty: 760, rate: 900, gst: 1000, amt: W - M };

  let { canvas, ctx } = newPage();
  pages.push(canvas);

  // ── Header band ──
  ctx.fillStyle = "#111827";
  ctx.fillRect(0, 0, W, 270);
  text(ctx, settings.businessName || "Your Business", M, 110, { size: 54, weight: "800", color: "#FFFFFF", max: 640 });
  let hy = 154;
  const headLines = [settings.gstin ? `GSTIN: ${settings.gstin}` : "", settings.address, [settings.phone, settings.email].filter(Boolean).join("  ·  ")].filter(Boolean);
  for (const l of headLines.slice(0, 3)) {
    text(ctx, l, M, hy, { size: 24, color: "#CBD5E1", max: 640 });
    hy += 36;
  }
  text(ctx, inv.number, W - M, 112, { size: 58, weight: "800", color: "#FBBF24", align: "right" });
  text(ctx, `Date: ${fmtDate(inv.issueDate)}`, W - M, 160, { size: 26, color: "#CBD5E1", align: "right" });
  text(ctx, `Due: ${fmtDate(inv.dueDate)}`, W - M, 198, { size: 26, color: "#CBD5E1", align: "right" });
  ctx.strokeStyle = "#FBBF24";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(W - M - 190, 218, 190, 38, 19);
  ctx.stroke();
  text(ctx, "TAX INVOICE", W - M - 95, 245, { size: 20, weight: "800", color: "#FBBF24", align: "center" });

  // ── Bill to + payment ──
  let y = 340;
  text(ctx, "BILL TO", M, y, { size: 22, weight: "800", color: ORANGE });
  y += 46;
  text(ctx, inv.customerName, M, y, { size: 40, weight: "800", max: 640 });
  ctx.font = `400 26px ${FONT}`;
  const billLines: string[] = [];
  if (inv.customerBusiness) billLines.push(inv.customerBusiness);
  if (inv.customerAddress) billLines.push(...wrap(ctx, inv.customerAddress, 640, 3));
  if (inv.customerGstin) billLines.push(`GSTIN: ${inv.customerGstin}`);
  const contact = [inv.customerPhone, inv.customerEmail].filter(Boolean).join("  ·  ");
  if (contact) billLines.push(contact);
  for (const l of billLines) {
    y += 38;
    text(ctx, l, M, y, { size: 26, color: "#334155", max: 700 });
  }
  // right column: payment mode + status
  text(ctx, "PAYMENT", W - M, 340, { size: 22, weight: "800", color: ORANGE, align: "right" });
  text(ctx, paymentLabel, W - M, 386, { size: 30, weight: "700", align: "right", max: 440 });
  const stColor = status === "paid" ? "#047857" : status === "overdue" ? "#B91C1C" : status === "partial" ? "#6D28D9" : "#B45309";
  text(ctx, status.toUpperCase(), W - M, 438, { size: 34, weight: "800", color: stColor, align: "right" });

  y = Math.max(y + 60, 560);

  // ── Table ──
  const drawTableHead = () => {
    ctx.fillStyle = "#FEF3C7";
    ctx.fillRect(M, y, W - 2 * M, 54);
    const hy2 = y + 36;
    text(ctx, "#", col.no + 10, hy2, { size: 20, weight: "800", color: "#92400E" });
    text(ctx, "ITEM / SERVICE", col.item, hy2, { size: 20, weight: "800", color: "#92400E" });
    text(ctx, "HSN", col.hsn, hy2, { size: 20, weight: "800", color: "#92400E", align: "right" });
    text(ctx, "QTY", col.qty, hy2, { size: 20, weight: "800", color: "#92400E", align: "right" });
    text(ctx, "RATE", col.rate, hy2, { size: 20, weight: "800", color: "#92400E", align: "right" });
    text(ctx, "GST%", col.gst + 34, hy2, { size: 20, weight: "800", color: "#92400E", align: "right" });
    text(ctx, "AMOUNT", col.amt - 8, hy2, { size: 20, weight: "800", color: "#92400E", align: "right" });
    y += 54;
  };
  drawTableHead();

  const ROW = 64;
  const TOTALS_H = 470;
  const footer = (pg: number, total: number) => {
    ctx.fillStyle = "#F8FAFC";
    ctx.fillRect(0, H - 90, W, 90);
    text(ctx, "This is a computer-generated invoice. No signature required.", M, H - 38, { size: 20, color: MUTED });
    text(ctx, `InvoiceFlow · Page ${pg}/${total}`, W - M, H - 38, { size: 20, color: MUTED, align: "right" });
  };

  inv.items.forEach((it, idx) => {
    if (y + ROW > H - 130) {
      ({ canvas, ctx } = newPage());
      pages.push(canvas);
      y = M + 20;
      text(ctx, `${inv.number} (continued)`, M, y + 30, { size: 30, weight: "800", color: ORANGE });
      y += 60;
      drawTableHead();
    }
    const rate = typeof it.gstPercent === "number" ? it.gstPercent : inv.gstPercent;
    const ty = y + 40;
    text(ctx, String(idx + 1), col.no + 10, ty, { size: 24, color: MUTED });
    text(ctx, it.description, col.item, ty, { size: 26, weight: "600", max: col.hsn - col.item - 110 });
    text(ctx, it.hsn || "–", col.hsn, ty, { size: 22, color: MUTED, align: "right" });
    text(ctx, `${it.qty} ${it.unit ?? ""}`.trim(), col.qty, ty, { size: 24, align: "right" });
    text(ctx, inr(it.rate), col.rate, ty, { size: 24, align: "right" });
    text(ctx, `${rate}%`, col.gst + 34, ty, { size: 24, color: MUTED, align: "right" });
    text(ctx, inr(it.qty * it.rate), col.amt - 8, ty, { size: 26, weight: "700", align: "right" });
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(M, y + ROW);
    ctx.lineTo(W - M, y + ROW);
    ctx.stroke();
    y += ROW;
  });

  // ── Totals (own page if it doesn't fit) ──
  if (y + TOTALS_H > H - 130) {
    ({ canvas, ctx } = newPage());
    pages.push(canvas);
    y = M + 20;
    text(ctx, `${inv.number} (summary)`, M, y + 30, { size: 30, weight: "800", color: ORANGE });
    y += 70;
  } else {
    y += 40;
  }

  // GST summary (left)
  const top = y;
  text(ctx, "GST SUMMARY", M, y + 6, { size: 22, weight: "800", color: MUTED });
  let gy = y + 52;
  if (inv.gstPercent === 0 && breakdown.every((b) => b.rate === 0)) {
    text(ctx, "No GST charged", M, gy, { size: 24, color: MUTED });
  } else {
    for (const b of breakdown.filter((r) => r.rate > 0).slice(0, 6)) {
      text(ctx, `GST @ ${b.rate}%`, M, gy, { size: 24, weight: "700" });
      gy += 34;
      const parts = igst ? `Taxable ${inr(b.taxable)}   ·   IGST ${inr(b.gst)}` : `Taxable ${inr(b.taxable)}   ·   CGST ${inr(b.gst / 2)}   ·   SGST ${inr(b.gst / 2)}`;
      text(ctx, parts, M, gy, { size: 22, color: MUTED, max: 560 });
      gy += 48;
    }
  }

  // Totals (right)
  const tx = 700;
  let ty2 = top + 10;
  const line = (label: string, value: string, color = INK) => {
    text(ctx, label, tx, ty2, { size: 26, color: MUTED });
    text(ctx, value, W - M, ty2, { size: 26, weight: "700", color, align: "right" });
    ty2 += 46;
  };
  line("Subtotal (excl. GST)", inr(inv.subtotal));
  if (inv.gstAmount > 0) {
    if (igst) line("Total IGST", inr(inv.gstAmount), "#2563EB");
    else {
      line("Total CGST", inr(inv.gstAmount / 2), "#2563EB");
      line("Total SGST", inr(inv.gstAmount / 2), "#7C3AED");
    }
    line("Total GST", inr(inv.gstAmount), ORANGE);
  }
  ctx.strokeStyle = "#F59E0B";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(tx, ty2 - 18);
  ctx.lineTo(W - M, ty2 - 18);
  ctx.stroke();
  ty2 += 14;
  text(ctx, "Grand Total", tx, ty2, { size: 34, weight: "800" });
  text(ctx, inr(inv.total), W - M, ty2, { size: 38, weight: "800", color: ORANGE, align: "right" });
  ty2 += 56;
  if (inv.paidAmount > 0) line("Paid", inr(inv.paidAmount), "#047857");
  line("Balance due", inr(balanceOf(inv)), balanceOf(inv) > 0 ? "#B91C1C" : "#047857");

  y = Math.max(gy, ty2) + 30;
  if (inv.notes) {
    ctx.font = `400 24px ${FONT}`;
    text(ctx, "NOTES", M, y, { size: 20, weight: "800", color: MUTED });
    wrap(ctx, inv.notes, W - 2 * M, 4).forEach((l, i) => text(ctx, l, M, y + 38 + i * 34, { size: 24, color: "#334155" }));
  }

  // Footers with page numbers
  const total = pages.length;
  pages.forEach((c, i) => {
    const cctx = c.getContext("2d");
    if (!cctx) return;
    ctx = cctx;
    footer(i + 1, total);
  });
  return pages;
}

// ── PDF (one JPEG per A4 page) ───────────────────────────────────────────────

function dataUrlToBytes(url: string): Uint8Array {
  const bin = atob(url.split(",")[1] ?? "");
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function pagesToPdf(pages: HTMLCanvasElement[]): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (b: Uint8Array | string) => {
    const bytes = typeof b === "string" ? enc.encode(b) : b;
    chunks.push(bytes);
    length += bytes.length;
  };
  const obj = (n: number, body: () => void) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
    body();
    push("\nendobj\n");
  };

  const PW = 595.28;
  const PH = 841.89;
  const count = pages.length;
  // object numbers: 1 catalog, 2 pages, then per page: page, image, content
  const pageObj = (i: number) => 3 + i * 3;
  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  obj(1, () => push("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => push(`<< /Type /Pages /Count ${count} /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(" ")}] >>`));
  pages.forEach((c, i) => {
    const jpeg = dataUrlToBytes(c.toDataURL("image/jpeg", 0.92));
    const p = pageObj(i);
    obj(p, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 ${p + 1} 0 R >> >> /Contents ${p + 2} 0 R >>`));
    obj(p + 1, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
      push(jpeg);
      push("\nendstream");
    });
    const content = `q ${PW} 0 0 ${PH} 0 0 cm /Im0 Do Q`;
    obj(p + 2, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
  });
  const xref = length;
  const total = 3 + count * 3;
  push(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let n = 1; n < total; n++) push(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);

  const all = new Uint8Array(length);
  let o = 0;
  for (const c of chunks) {
    all.set(c, o);
    o += c.length;
  }
  return new Blob([all], { type: "application/pdf" });
}

const safeName = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "invoice";

export function downloadInvoicePdf(inv: PortalInvoice, settings: InvoiceSettings): void {
  const blob = pagesToPdf(renderInvoicePages(inv, settings));
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${safeName(inv.number)}-${safeName(inv.customerName)}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Opens a print-ready window (A4, one image per page) and triggers the print dialog. */
export function printInvoice(inv: PortalInvoice, settings: InvoiceSettings): boolean {
  // Open synchronously (inside the click) so pop-up blockers allow it.
  const w = window.open("", "_blank");
  if (!w) return false;
  const imgs = renderInvoicePages(inv, settings)
    .map((c) => `<img src="${c.toDataURL("image/jpeg", 0.92)}" alt="">`)
    .join("");
  w.document.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>${inv.number.replace(/[<>&]/g, "")}</title><style>
@page{size:A4;margin:0}html,body{margin:0;background:#e5e7eb}
img{display:block;width:210mm;height:297mm;margin:0 auto 8px;background:#fff;page-break-after:always}
@media print{html,body{background:#fff}img{margin:0}}
</style></head><body>${imgs}<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},250)})</script></body></html>`,
  );
  w.document.close();
  return true;
}
