"use client";

// How a found business is shown (Lead Finder and AI Audit), and the filters over a result list.

import { useState } from "react";
import type { FoundBusiness } from "@/lib/lead-finder/search";

const SOCIAL_LABEL = { instagram: "Instagram", facebook: "Facebook", linkedin: "LinkedIn", tiktok: "TikTok", youtube: "YouTube", x: "X" } as const;

export type FilterKey = "email" | "contact" | "website" | "noWebsite" | "social" | "pin";
const FILTERS: [FilterKey, string][] = [["email", "Has email"], ["contact", "Has phone / WhatsApp"], ["website", "Has website"], ["noWebsite", "No website"], ["social", "Has social links"], ["pin", "Has pin code"]];

const TESTS: Record<FilterKey, (b: FoundBusiness) => boolean> = {
  email: (b) => !!b.email,
  contact: (b) => !!(b.phone || b.whatsapp),
  website: (b) => !!b.website,
  noWebsite: (b) => !b.website,
  social: (b) => !!b.socials && Object.keys(b.socials).length > 0,
  pin: (b) => !!b.pinCode,
};

export function useResultFilters() {
  const [on, setOn] = useState<Set<FilterKey>>(new Set());
  const toggle = (k: FilterKey) => setOn((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); if (k === "website") n.delete("noWebsite"); if (k === "noWebsite") n.delete("website"); return n; });
  const apply = (list: FoundBusiness[]) => list.filter((b) => [...on].every((k) => TESTS[k](b)));
  return { on, toggle, apply };
}

export function ResultFilters({ filters, shown, total }: { filters: ReturnType<typeof useResultFilters>; shown: number; total: number }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", alignItems: "center", marginBottom: "0.75rem" }} role="group" aria-label="Filter results">
      <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Show only:</span>
      {FILTERS.map(([k, t]) => {
        const active = filters.on.has(k);
        return (
          <button key={k} type="button" aria-pressed={active} onClick={() => filters.toggle(k)}
            style={{ border: "1px solid " + (active ? "var(--border-accent)" : "var(--border)"), background: active ? "var(--accent-glow)" : "transparent", color: active ? "var(--accent-light)" : "var(--text-secondary)", borderRadius: 999, padding: "0.2rem 0.65rem", fontSize: "0.7rem", fontWeight: 600, cursor: "pointer" }}>{t}</button>
        );
      })}
      {filters.on.size > 0 ? <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{shown} of {total}</span> : null}
    </div>
  );
}

const link = { color: "var(--accent-light)" } as const;
const dim = { color: "var(--text-muted)" } as const;
const waLink = (n: string) => `https://wa.me/${n.replace(/\D/g, "")}`;

/** Every detail we have about one business, as compact lines. Missing ones are simply left out. */
export function BusinessDetails({ b }: { b: FoundBusiness }) {
  const socials = Object.entries(b.socials ?? {}) as [keyof typeof SOCIAL_LABEL, string][];
  const place = [b.street, b.city, b.state, b.pinCode].filter(Boolean).join(", ");
  return (
    <div style={{ display: "grid", gap: "0.2rem", fontSize: "0.72rem", color: "var(--text-secondary)" }}>
      <div style={dim}>{[b.category, b.rating != null ? `★ ${b.rating.toFixed(1)}${b.reviews != null ? ` (${b.reviews} reviews)` : ""}` : ""].filter(Boolean).join(" · ")}</div>
      <div>
        {b.phone ? <>📞 <a href={`tel:${b.phone.replace(/\s/g, "")}`} style={link}>{b.phone}</a></> : <span style={dim}>no phone</span>}
        {b.whatsapp ? <> · <a href={waLink(b.whatsapp)} target="_blank" rel="noopener noreferrer" style={link}>WhatsApp {b.whatsapp}</a></> : null}
        {b.email ? <> · ✉ <a href={`mailto:${b.email}`} style={link}>{b.email}</a></> : null}
      </div>
      <div>
        {b.website ? <a href={b.website} target="_blank" rel="noopener noreferrer" style={link}>{b.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</a> : <span style={{ color: "var(--red-400)" }}>no website</span>}
        {b.mapsUrl ? <> · <a href={b.mapsUrl} target="_blank" rel="noopener noreferrer" style={link}>Google Business Profile</a></> : null}
        {b.listingUrl ? <> · <a href={b.listingUrl} target="_blank" rel="noopener noreferrer" style={link}>Listed on {b.source?.label ?? "a directory"}</a></> : null}
      </div>
      <div style={dim}>{place || b.address}{b.pinCode && !place.includes(b.pinCode) ? ` ${b.pinCode}` : ""}{b.distanceKm !== undefined ? ` · ${b.distanceKm} km from the pin` : ""}</div>
      {socials.length ? <div>{socials.map(([k, u], i) => <span key={k}>{i ? " · " : ""}<a href={u} target="_blank" rel="noopener noreferrer" style={link}>{SOCIAL_LABEL[k]}</a></span>)}</div> : null}
    </div>
  );
}
