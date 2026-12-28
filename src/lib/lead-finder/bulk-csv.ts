// Large searches: the leads as a spreadsheet file. Pure.

import type { FoundBusiness } from "./search";

const COLUMNS: [string, (b: FoundBusiness) => string | number | null | undefined][] = [
  ["Name", (b) => b.name], ["Category", (b) => b.category], ["Phone", (b) => b.phone], ["WhatsApp", (b) => b.whatsapp], ["Email", (b) => b.email],
  ["Website", (b) => b.website], ["Address", (b) => b.address], ["City", (b) => b.city], ["State", (b) => b.state], ["PIN code", (b) => b.pinCode],
  ["Rating", (b) => b.rating], ["Reviews", (b) => b.reviews], ["Google Maps link", (b) => b.mapsUrl],
];

/** A cell that starts with = + - @ (or a tab or return) would run as a formula when the file is opened in Excel or Sheets: it is written as text instead. */
export function csvCell(v: string | number | null | undefined): string {
  let t = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(t) && !/^[+-]?\d[\d\s().-]*$/.test(t)) t = `'${t}`; // a phone number like +91 98765 43210 is left as it is
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export function leadsToCsv(leads: FoundBusiness[]): string {
  const rows = [COLUMNS.map(([h]) => h).join(",")];
  for (const b of leads) rows.push(COLUMNS.map(([, get]) => csvCell(get(b))).join(","));
  return "\uFEFF" + rows.join("\r\n") + "\r\n"; // the BOM makes Excel read it as UTF-8
}
