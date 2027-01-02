// Small rules for the Funnel & Website CRM board: where a lead came from, the header counts and the WhatsApp link.

import { csvCell } from "@/lib/lead-finder/bulk-csv";
import type { CrmLead } from "./types";

export const FULL_AT = 90;

/** Ads are named only when the link says it was paid; a bare Facebook click id also comes from unpaid posts. */
export function sourceOf(lead: CrmLead): string {
  const a = lead.sourceMeta?.attribution;
  const t = a?.lastTouch ?? a?.firstTouch;
  if (!t) return lead.sourceMeta?.url ? "Direct" : "Added by hand";
  const src = (t.utm_source ?? "").toLowerCase();
  const paid = /paid|cpc|ppc|ads?$/i.test(t.utm_medium ?? "") || !!(t.cx_cid || t.cx_ad);
  const name = /^(fb|facebook|ig|instagram|meta)$/.test(src) || t.fbclid ? (src === "ig" || src === "instagram" ? "Instagram" : "Facebook")
    : src === "google" || t.gclid ? "Google" : src === "tiktok" || t.ttclid ? "TikTok" : "";
  if (name) return paid || (name === "Google" && t.gclid) ? `${name} Ads` : name;
  return t.utm_source || "Direct";
}

export interface FunnelCounts { signups: number; joined: number; half: number; full: number; clicks: number }

export function countsOf(leads: CrmLead[], percentOf: (l: CrmLead) => number, clicked: (l: CrmLead) => boolean = () => false): FunnelCounts {
  const seen = leads.map(percentOf);
  return { signups: leads.length, joined: seen.filter((p) => p > 0).length, half: seen.filter((p) => p >= 50).length, full: seen.filter((p) => p >= FULL_AT).length, clicks: leads.filter(clicked).length };
}

export const share = (part: number, whole: number): number => (whole ? Math.round((part / whole) * 100) : 0);

/** wa.me needs the country code; a 10 digit number (or one with a leading 0) is taken as Indian. Empty when there is no usable number. */
export function whatsAppLink(phone: string, message: string): string {
  let digits = phone.replace(/\D/g, "");
  if (!phone.trim().startsWith("+")) {
    digits = digits.replace(/^00/, "");
    if (/^0\d{10}$/.test(digits)) digits = digits.slice(1);
    if (digits.length === 10) digits = `91${digits}`;
  }
  return digits.length < 10 ? "" : `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export const greeting = (name: string): string => `Hi ${name.trim().split(/\s+/)[0] || "there"}, thanks for signing up. Did you get a chance to watch the demo?`;

/** The lead's own link: watching from it counts for them in whichever browser they open it. */
export function personalLink(link: string, eventId: string | undefined): string {
  return link && eventId ? `${link}${link.includes("?") ? "&" : "?"}fl=${encodeURIComponent(eventId)}` : link;
}

export const recordingMessage = (name: string, link: string): string => `Hi ${name.trim().split(/\s+/)[0] || "there"}, here is the demo recording: ${link}`;

export interface CsvExtras { stage(l: CrmLead): string; funnel(l: CrmLead): string; percent(l: CrmLead): number; clicked(l: CrmLead): boolean }

/** One row per lead, with a column for every form question any of them answered. Cells are safe to open in a spreadsheet. */
export function leadsCsv(leads: CrmLead[], x: CsvExtras): string {
  const questions = [...new Set(leads.flatMap((l) => l.formSnapshot.map((a) => a.question)))];
  const head = ["Name", "Phone", "Email", "Signed up", "Stage", "Source", "Funnel", "Campaign", "Ad", "Watched %", "Clicked button", ...questions];
  const rows = leads.map((l) => {
    const touch = l.sourceMeta?.attribution?.lastTouch ?? l.sourceMeta?.attribution?.firstTouch;
    return [l.name, l.phone, l.email, new Date(l.createdAt).toISOString(), x.stage(l), sourceOf(l), x.funnel(l), touch?.utm_campaign ?? "", touch?.utm_content ?? "",
      x.percent(l), x.clicked(l) ? "Yes" : "No", ...questions.map((q) => l.formSnapshot.find((a) => a.question === q)?.answer ?? "")];
  });
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
}
