// Message templates: {{variables}}, fallbacks, missing-variable handling and the footer every email must carry.

import type { Prospect } from "./model";

export const VARIABLES = ["first_name", "last_name", "company_name", "title", "domain", "icebreaker", "sender_name"] as const;

export function variablesFor(p: Pick<Prospect, "firstName" | "lastName" | "company" | "title" | "domain"> & { icebreaker?: string }, senderName: string): Record<string, string> {
  return { first_name: p.firstName, last_name: p.lastName, company_name: p.company, title: p.title, domain: p.domain, icebreaker: p.icebreaker ?? "", sender_name: senderName };
}

export interface Rendered { text: string; missing: string[] }

/** {{first_name}} or {{first_name|there}} (fallback). {{unsubscribe}} and {{link:url}} are handled by the sender, not here. */
export function render(template: string, vars: Record<string, string>): Rendered {
  const missing: string[] = [];
  const text = template.replace(/\{\{\s*([a-z_]+)\s*(?:\|([^}]*))?\}\}/gi, (whole, name: string, fallback?: string) => {
    const key = name.toLowerCase();
    if (key === "unsubscribe") return whole;
    const v = vars[key];
    if (v) return v;
    if (fallback !== undefined) return fallback.trim();
    if (!(key in vars)) return whole; // unknown variable: leave it visible so the author sees it
    missing.push(key);
    return "";
  });
  // A variable that came out empty (an unused {{icebreaker|}}) must not leave a blank paragraph behind.
  return { text: text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n"), missing: [...new Set(missing)] };
}

/** Variables used in a template (so the editor can warn before launch). */
export const variablesIn = (template: string): string[] => [...new Set([...template.matchAll(/\{\{\s*([a-z_]+)\s*(?:\|[^}]*)?\}\}/gi)].map((m) => m[1].toLowerCase()))].filter((v) => v !== "unsubscribe");

export function withUnsubscribe(text: string, url: string, postalLine: string): string {
  const link = `Don't want these emails? Unsubscribe: ${url}`;
  const body = /\{\{\s*unsubscribe\s*\}\}/i.test(text) ? text.replace(/\{\{\s*unsubscribe\s*\}\}/gi, link) : `${text}\n\n${link}`;
  return postalLine ? `${body}\n${postalLine}` : body;
}

/** HTML for the message: escaped text, line breaks kept, links made clickable (and optionally click-tracked). */
export function toHtml(text: string, wrapLink: (url: string) => string = (u) => u, pixel = ""): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const body = esc(text).replace(/https?:\/\/[^\s<]+/g, (u) => { const raw = u.replace(/&amp;/g, "&"); return `<a href="${esc(wrapLink(raw))}">${u}</a>`; });
  return `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.5;white-space:pre-wrap">${body}</div>${pixel}`;
}

export const linksIn = (text: string): string[] => [...new Set(text.match(/https?:\/\/[^\s<]+/g) ?? [])];
