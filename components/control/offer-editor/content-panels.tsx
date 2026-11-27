"use client";

// The Content tab of the offer editor: one accordion panel for each section of the page, each with its Show switch. The fields come from a small
// description of the page copy (below), so a new field is one line. Lists can be added to, removed from and reordered; a placeholder row types
// {price}, {endsOn} and the others at the cursor; every panel can be reset to its default text.

import { useRef, useState } from "react";
import { defaultContent, PLACEHOLDER_KEYS, strayAmounts } from "@/lib/offers/content";
import type { OfferContent, ResellerOffer } from "@/lib/offers/types";

type Kind = "text" | "area" | "num" | "switch" | "icon" | "select";
interface Field { kind: Kind; path: string; label: string; max?: number; options?: [string, string][] }
interface ListField { kind: "list"; path: string; label: string; add: string; max: number; blank: () => Record<string, unknown>; item: Field[] }
interface StringsField { kind: "strings"; path: string; label: string; hint?: string }
type Any = Field | ListField | StringsField;

export type FunnelPage = "landing" | "upload" | "thanks";
interface Section { key: keyof OfferContent; title: string; hint: string; band: string; /** The funnel page the section belongs to (the landing page when left out). */ page?: FunnelPage; fields: Any[] }

const COLORS: [string, string][] = [["accent", "Main colour"], ["second", "Second colour"], ["third", "Third colour"]];

export const SECTIONS: Section[] = [
  { key: "topBar", title: "Top bar", hint: "The coloured line at the very top.", band: "hero", fields: [{ kind: "switch", path: "enabled", label: "Show the top bar" }, { kind: "icon", path: "icon", label: "Icon" }, { kind: "text", path: "text", label: "Text" }] },
  { key: "marquee", title: "Scrolling ticker", hint: "Short phrases that scroll under the top bar. Switch it on or off in Design.", band: "hero", fields: [{ kind: "strings", path: "items", label: "Phrases" }] },
  { key: "stamps", title: "Floating stamps", hint: "The round stamps behind the headline (the first two show on a phone). Switch them on or off in Design.", band: "hero", fields: [
    { kind: "switch", path: "enabled", label: "Show the stamps" },
    { kind: "list", path: "items", label: "Stamps", add: "Add a stamp", max: 4, blank: () => ({ line1: "NEW", line2: "STAMP", color: "accent" }), item: [{ kind: "text", path: "line1", label: "Line 1", max: 14 }, { kind: "text", path: "line2", label: "Line 2", max: 14 }, { kind: "select", path: "color", label: "Colour", options: COLORS }] },
  ] },
  { key: "hero", title: "Headline, ticket and countdown", hint: "The top of the page.", band: "hero", fields: [
    { kind: "text", path: "pill", label: "Small label above the headline" }, { kind: "text", path: "kicker", label: "Line under the label" },
    { kind: "text", path: "headline.0", label: "Headline, line 1 (gets the gradient)", max: 40 }, { kind: "text", path: "headline.1", label: "Headline, line 2", max: 40 },
    { kind: "area", path: "sub", label: "Sentence under the headline (**bold** works)", max: 220 },
    { kind: "switch", path: "ticket.enabled", label: "Show the ticket" }, { kind: "text", path: "ticket.label", label: "Ticket label" }, { kind: "text", path: "ticket.big", label: "Ticket big text" },
    { kind: "text", path: "ticket.validLabel", label: "Ticket: valid label" }, { kind: "text", path: "ticket.validValue", label: "Ticket: valid on" }, { kind: "text", path: "ticket.validNote", label: "Ticket: note" }, { kind: "text", path: "ticket.footer", label: "Ticket: footer" },
    { kind: "switch", path: "helpPill.enabled", label: "Show the help line" }, { kind: "text", path: "helpPill.text", label: "Help line" },
    { kind: "switch", path: "countdown.enabled", label: "Show the countdown" }, { kind: "text", path: "countdown.label", label: "Countdown label" },
    { kind: "switch", path: "validity.enabled", label: "Show the valid-from and end dates" }, { kind: "text", path: "validity.text", label: "Dates line (the dates are set in Settings)" },
  ] },
  { key: "priceCard", title: "Price card", hint: "The card with the price, the bullets and the button.", band: "pricing", fields: [
    { kind: "text", path: "badge", label: "Badge" }, { kind: "text", path: "chip", label: "Chip" }, { kind: "text", path: "title", label: "Title" }, { kind: "text", path: "priceNote", label: "Note under the price" },
    { kind: "list", path: "bullets", label: "Bullets", add: "Add a bullet", max: 8, blank: () => ({ icon: "✓", text: "New bullet" }), item: [{ kind: "icon", path: "icon", label: "Icon" }, { kind: "text", path: "text", label: "Text" }] },
    { kind: "text", path: "cta", label: "Button" }, { kind: "text", path: "footnote", label: "Small print" },
  ] },
  { key: "chips", title: "Three info boxes", hint: "YOU PAY / YOU GET and the like.", band: "pricing", fields: [
    { kind: "switch", path: "enabled", label: "Show the boxes" },
    { kind: "list", path: "items", label: "Boxes", add: "Add a box", max: 3, blank: () => ({ label: "LABEL", value: "Value" }), item: [{ kind: "text", path: "label", label: "Label", max: 20 }, { kind: "text", path: "value", label: "Value", max: 30 }] },
  ] },
  { key: "divider", title: "Scissors line", hint: "A dashed line between the price and the founder.", band: "pricing", fields: [{ kind: "switch", path: "enabled", label: "Show the line" }, { kind: "text", path: "text", label: "Text on the line" }] },
  { key: "founder", title: "Founder commitment", hint: "What you promise to do for the people who buy.", band: "founder", fields: [
    { kind: "switch", path: "enabled", label: "Show this section" }, { kind: "icon", path: "icon", label: "Icon" }, { kind: "text", path: "pill", label: "Label" },
    { kind: "text", path: "title", label: "Title" }, { kind: "strings", path: "titleHighlights", label: "Words in the title to colour", hint: "Each is painted in the three colours in turn." },
    { kind: "area", path: "body", label: "Text", max: 600 },
    { kind: "list", path: "cards", label: "Cards", add: "Add a card", max: 6, blank: () => ({ icon: "⭐", title: "New card", text: "What this means for the buyer." }), item: [{ kind: "icon", path: "icon", label: "Icon" }, { kind: "text", path: "title", label: "Title" }, { kind: "area", path: "text", label: "Text" }] },
  ] },
  { key: "calculator", title: "Income calculator", hint: "A slider that shows how many months it takes to earn the price back. It is an illustration.", band: "calculator", fields: [
    { kind: "switch", path: "enabled", label: "Show the calculator" }, { kind: "text", path: "eyebrow", label: "Label" }, { kind: "text", path: "heading", label: "Heading" }, { kind: "text", path: "title", label: "Slider title" }, { kind: "text", path: "sub", label: "Text under the heading" },
    { kind: "num", path: "perSaleInr", label: "Amount earned per sale (₹)" }, { kind: "num", path: "minSales", label: "Slider from (sales)" }, { kind: "num", path: "maxSales", label: "Slider to (sales)" }, { kind: "num", path: "defaultSales", label: "Starts at (sales)" },
    { kind: "area", path: "recoverText", label: "Disclaimer shown under the result", max: 160 },
  ] },
  { key: "closing", title: "Closing card", hint: "The last push before the payment card.", band: "closing", fields: [
    { kind: "switch", path: "enabled", label: "Show this section" }, { kind: "text", path: "stamp.0", label: "Stamp line 1", max: 14 }, { kind: "text", path: "stamp.1", label: "Stamp line 2", max: 14 }, { kind: "text", path: "heading", label: "Heading" }, { kind: "area", path: "body", label: "Text", max: 600 },
    { kind: "list", path: "tiles", label: "Big numbers", add: "Add a number", max: 3, blank: () => ({ value: "0", label: "LABEL", tone: "accent" }), item: [{ kind: "text", path: "value", label: "Value", max: 20 }, { kind: "text", path: "label", label: "Label", max: 20 }, { kind: "select", path: "tone", label: "Colour", options: [["second", "Second colour"], ["accent", "Main colour"]] }] },
    { kind: "text", path: "cta", label: "Button" },
  ] },
  { key: "final", title: "Payment card", hint: "The card the payment is made in.", band: "final", fields: [
    { kind: "switch", path: "enabled", label: "Show this section" }, { kind: "text", path: "eyebrow", label: "Label" }, { kind: "text", path: "heading", label: "Heading" }, { kind: "icon", path: "icon", label: "Icon" },
    { kind: "text", path: "title", label: "Card title" }, { kind: "text", path: "body", label: "Card text" }, { kind: "text", path: "cta", label: "Pay button" }, { kind: "text", path: "pill", label: "Line under the payment" },
  ] },
  { key: "footer", title: "Footer", hint: "The line at the bottom.", band: "final", fields: [{ kind: "text", path: "text", label: "Text" }] },
  { key: "upload", title: "Screenshot page (page 2)", hint: "/offer/<slug>/pay: after paying online the buyer uploads a screenshot of the payment.", band: "upload", page: "upload", fields: [
    { kind: "text", path: "eyebrow", label: "Label" }, { kind: "text", path: "heading", label: "Heading" }, { kind: "area", path: "sub", label: "Text under the heading", max: 400 },
    { kind: "text", path: "cardTitle", label: "Card title" }, { kind: "text", path: "boxHint", label: "Words in the upload box" }, { kind: "text", path: "note", label: "Small note under the box" },
    { kind: "text", path: "sendLabel", label: "Send button" }, { kind: "text", path: "skipLabel", label: "Skip link" },
  ] },
  { key: "thanks", title: "Thank-you page (page 3)", hint: "/offer/<slug>/thank-you: shown after the screenshot is sent or skipped. Colours follow the Design tab.", band: "thanks", page: "thanks", fields: [
    { kind: "icon", path: "icon", label: "Icon" }, { kind: "text", path: "eyebrow", label: "Label" }, { kind: "text", path: "heading", label: "Heading ({buyerName} is the buyer's name)" }, { kind: "area", path: "sub", label: "Text under the heading", max: 400 },
    { kind: "list", path: "steps", label: "What happens next", add: "Add a step", max: 5, blank: () => ({ icon: "⭐", title: "New step", text: "What happens in this step." }), item: [{ kind: "icon", path: "icon", label: "Icon" }, { kind: "text", path: "title", label: "Title" }, { kind: "area", path: "text", label: "Text" }] },
    { kind: "text", path: "cta", label: "Button" }, { kind: "text", path: "ctaHref", label: "Button leads to (a page on this site, for example /apps)" }, { kind: "area", path: "note", label: "Small note", max: 160 },
  ] },
  { key: "terms", title: "Terms and disclaimer", hint: "Opens from a link under the payment card. Keep the earnings disclaimer here.", band: "final", fields: [{ kind: "area", path: "text", label: "Text", max: 1500 }] },
];

// ── path helpers ────────────────────────────────────────────────────────────

function getAt(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);
}
function setAt<T>(obj: T, path: string, value: unknown): T {
  const [head, ...rest] = path.split(".");
  const copy: unknown = Array.isArray(obj) ? [...obj] : { ...(obj as object) };
  const cur = (copy as Record<string, unknown>)[head];
  (copy as Record<string, unknown>)[head] = rest.length ? setAt(cur, rest.join("."), value) : value;
  return copy as T;
}

const inputStyle: React.CSSProperties = { width: "100%", boxSizing: "border-box" };
const lbl: React.CSSProperties = { display: "grid", gap: 4, fontSize: "0.76rem", fontWeight: 600, color: "var(--text-secondary)" };

interface Ctx { pricing: ResellerOffer["pricing"]; onFocusField: (el: HTMLInputElement | HTMLTextAreaElement) => void }

function Leaf({ f, value, onChange, ctx }: { f: Field; value: unknown; onChange: (v: unknown) => void; ctx: Ctx }) {
  if (f.kind === "switch") return <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.84rem", fontWeight: 600 }}><input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} /> {f.label}</label>;
  if (f.kind === "select") return <label style={lbl}>{f.label}<select className="input" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>{f.options!.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>;
  if (f.kind === "num") return <label style={lbl}>{f.label}<input className="input" type="number" min={0} value={Number(value ?? 0)} onChange={(e) => onChange(Number(e.target.value))} style={inputStyle} /></label>;
  const text = String(value ?? "");
  const stray = f.kind === "icon" ? [] : strayAmounts(text, ctx.pricing);
  const common = { value: text, onFocus: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => ctx.onFocusField(e.currentTarget), onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value), style: inputStyle, maxLength: f.max ?? 160 } as const;
  return (
    <label style={lbl}>
      {f.label}
      {f.kind === "area" ? <textarea className="input" rows={3} {...common} /> : <input className="input" {...common} style={{ ...inputStyle, ...(f.kind === "icon" ? { width: 90 } : {}) }} />}
      {f.kind === "area" ? <span style={{ fontSize: "0.68rem", color: "var(--text-muted)", fontWeight: 400 }}>{text.length}/{f.max ?? 160}</span> : null}
      {stray.length ? <span role="note" style={{ fontSize: "0.7rem", color: "var(--amber-400, #f59e0b)", fontWeight: 400 }}>{stray.join(", ")} is typed by hand and is not the real price. Use {"{price}"}, {"{total}"} or {"{credits}"} so the page can never disagree with the charge.</span> : null}
    </label>
  );
}

function Strings({ f, value, onChange, ctx }: { f: StringsField; value: string[]; onChange: (v: string[]) => void; ctx: Ctx }) {
  const list = Array.isArray(value) ? value : [];
  return (
    <div>
      <div style={{ ...lbl, marginBottom: 4 }}>{f.label}</div>
      {f.hint ? <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", margin: "0 0 6px" }}>{f.hint}</p> : null}
      {list.map((t, i) => (
        <div key={i} style={{ display: "flex", gap: 6, marginBottom: 6 }}>
          <input className="input" aria-label={`${f.label} ${i + 1}`} value={t} maxLength={80} onFocus={(e) => ctx.onFocusField(e.currentTarget)} onChange={(e) => onChange(list.map((x, j) => (j === i ? e.target.value : x)))} style={{ flex: 1 }} />
          <button type="button" className="btn-secondary" aria-label="Move up" disabled={i === 0} onClick={() => { const n = [...list]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; onChange(n); }}>↑</button>
          <button type="button" className="btn-secondary" aria-label="Move down" disabled={i === list.length - 1} onClick={() => { const n = [...list]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; onChange(n); }}>↓</button>
          <button type="button" className="btn-secondary" aria-label="Remove" onClick={() => onChange(list.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <button type="button" className="btn-secondary" disabled={list.length >= 12} onClick={() => onChange([...list, ""])} style={{ fontSize: "0.74rem" }}>+ Add</button>
    </div>
  );
}

function ListEditor({ f, value, onChange, ctx }: { f: ListField; value: Record<string, unknown>[]; onChange: (v: Record<string, unknown>[]) => void; ctx: Ctx }) {
  const list = Array.isArray(value) ? value : [];
  const move = (i: number, d: number) => { const n = [...list]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; onChange(n); };
  return (
    <div>
      <div style={{ ...lbl, marginBottom: 4 }}>{f.label}</div>
      {list.map((it, i) => (
        <div key={i} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 10, marginBottom: 8, display: "grid", gap: 8 }}>
          {f.item.map((sf) => <Leaf key={sf.path} f={sf} value={getAt(it, sf.path)} onChange={(v) => onChange(list.map((x, j) => (j === i ? (setAt(x, sf.path, v) as Record<string, unknown>) : x)))} ctx={ctx} />)}
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" className="btn-secondary" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
            <button type="button" className="btn-secondary" aria-label="Move down" disabled={i === list.length - 1} onClick={() => move(i, 1)}>↓</button>
            <button type="button" className="btn-secondary" onClick={() => onChange(list.filter((_, j) => j !== i))}>Remove</button>
          </div>
        </div>
      ))}
      <button type="button" className="btn-secondary" disabled={list.length >= f.max} onClick={() => onChange([...list, f.blank()])} style={{ fontSize: "0.74rem" }}>+ {f.add}</button>
    </div>
  );
}

/** Types `{name}` into the field that had the cursor last. */
function insertAtCursor(el: HTMLInputElement | HTMLTextAreaElement | null, token: string) {
  if (!el || !el.isConnected) return;
  const start = el.selectionStart ?? el.value.length, end = el.selectionEnd ?? start;
  const next = el.value.slice(0, start) + token + el.value.slice(end);
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, next); // React listens to the native setter + an input event
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.focus();
  el.setSelectionRange(start + token.length, start + token.length);
}

export const PAGE_TITLES: Record<FunnelPage, string> = { landing: "Landing page", upload: "Screenshot page", thanks: "Thank-you page" };
export const sectionsOf = (page: FunnelPage): Section[] => SECTIONS.filter((s) => (s.page ?? "landing") === page);

/** The edit panels of ONE page of the funnel: choosing a page shows only that page's sections. */
export function ContentPanels({ content, onChange, pricing, onOpenSection, page = "landing" }: { page?: FunnelPage; content: OfferContent; onChange: (c: OfferContent) => void; pricing: ResellerOffer["pricing"]; onOpenSection?: (band: string, page: FunnelPage) => void }) {
  const sections = sectionsOf(page);
  const [open, setOpen] = useState<string>(sections[0]?.key ?? "");
  // Choosing another page opens that page's first panel.
  const shownPage = useRef(page);
  if (shownPage.current !== page) { shownPage.current = page; if (open !== (sections[0]?.key ?? "")) setOpen(sections[0]?.key ?? ""); }
  const focused = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const ctx: Ctx = { pricing, onFocusField: (el) => { focused.current = el; } };
  const defaults = defaultContent();

  return (
    <div>
      <div style={{ marginBottom: 10 }}>
        <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-secondary)", marginBottom: 4 }}>Insert a value (click a field first). These fill from the real price and dates.</div>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {PLACEHOLDER_KEYS.map((k) => (
            <button key={k} type="button" className="btn-secondary" onMouseDown={(e) => e.preventDefault()} onClick={() => insertAtCursor(focused.current, `{${k}}`)} style={{ fontSize: "0.68rem", padding: "2px 7px" }}>{`{${k}}`}</button>
          ))}
        </div>
      </div>

      {sections.map((s) => {
        const isOpen = open === s.key;
        const sec = content[s.key] as unknown;
        const on = (getAt(sec, "enabled") as boolean | undefined);
        return (
          <section key={s.key} style={{ border: "1px solid var(--border)", borderRadius: 12, marginBottom: 8, overflow: "hidden" }}>
            <button type="button" aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? "" : s.key); if (!isOpen) onOpenSection?.(s.band, s.page ?? "landing"); }} style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 12px", background: "var(--bg-hover, rgba(127,127,127,.06))", border: 0, cursor: "pointer", color: "var(--text-primary)", fontWeight: 700, fontSize: "0.86rem" }}>
              <span>{s.title}{on === false ? <span style={{ marginLeft: 8, fontSize: "0.68rem", fontWeight: 600, color: "var(--text-muted)" }}>hidden</span> : null}</span>
              <span aria-hidden>{isOpen ? "⌃" : "⌄"}</span>
            </button>
            {isOpen ? (
              <div style={{ padding: 12, display: "grid", gap: 10 }}>
                <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", margin: 0 }}>{s.hint}</p>
                {s.fields.map((f) => {
                  const v = getAt(sec, f.path);
                  const set = (nv: unknown) => onChange({ ...content, [s.key]: setAt(sec, f.path, nv) } as OfferContent);
                  if (f.kind === "list") return <ListEditor key={f.path} f={f} value={v as Record<string, unknown>[]} onChange={set} ctx={ctx} />;
                  if (f.kind === "strings") return <Strings key={f.path} f={f} value={v as string[]} onChange={set} ctx={ctx} />;
                  return <Leaf key={f.path} f={f} value={v} onChange={set} ctx={ctx} />;
                })}
                <div><button type="button" className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => onChange({ ...content, [s.key]: defaults[s.key] })}>Reset this section to default</button></div>
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
