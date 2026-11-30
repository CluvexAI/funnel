"use client";

/**
 * Paid Ads → Inserts: the business's default values. Filled in once; the ad builder and the AI use them whenever an ad is
 * written and launched (copy variables, verified facts, website, area, business). Stored in this browser per portal and read
 * after mount so the first render matches the server.
 */

import { useCallback, useEffect, useState } from "react";
import { EMPTY_INSERTS, MAX_CUSTOM_INSERTS, sanitizeInserts, type AdInserts } from "@/lib/client-portals/ad-inserts";

const storeKey = (slug: string) => `adoll:ad-portal:${slug}:inserts`;

/** Saved inserts for one portal. Until something is saved, `seed()` (the Ad Portal profile) provides the starting values. */
export function useAdInserts(slug: string, ready: boolean, seed: () => AdInserts) {
  const [inserts, setInsertsState] = useState<AdInserts>(EMPTY_INSERTS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!ready) return;
    let next: AdInserts | null = null;
    try {
      const raw = window.localStorage.getItem(storeKey(slug));
      if (raw) next = sanitizeInserts(JSON.parse(raw));
    } catch {
      next = null;
    }
    setInsertsState(next ?? sanitizeInserts(seed()));
    setLoaded(true);
    // `seed` is read once when the portal opens — later edits are the owner's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, ready]);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(storeKey(slug), JSON.stringify(inserts));
    } catch {
      /* storage unavailable — the values last until reload */
    }
  }, [inserts, loaded, slug]);

  const setInserts = useCallback((next: AdInserts) => setInsertsState(next), []);
  return { inserts, setInserts, loaded };
}

const DIALS = ["+91", "+1", "+44", "+971", "+61", "+65"];

function splitPhone(phone: string): { dial: string; rest: string } {
  const dial = DIALS.find((d) => phone.startsWith(d)) ?? "+91";
  return { dial, rest: phone.startsWith(dial) ? phone.slice(dial.length).trim() : phone };
}

const LABEL: React.CSSProperties = { display: "block", fontSize: "0.72rem", color: "#3F4DA8", marginBottom: 2 };
const INPUT: React.CSSProperties = { width: "100%", border: "none", outline: "none", background: "transparent", fontSize: "0.9rem", color: "#1F2937", padding: 0 };
const BOX: React.CSSProperties = { display: "block", background: "#FFFFFF", border: "1px solid #E3E9EF", borderRadius: 4, padding: "0.55rem 0.9rem 0.5rem" };

function Box({ label, value, onChange, placeholder, type = "text", inputMode }: { label: string; value: string; onChange: (v: string) => void; placeholder: string; type?: string; inputMode?: "url" | "tel" | "text" }) {
  return (
    <label style={BOX}>
      <span style={LABEL}>{label}</span>
      <input type={type} inputMode={inputMode} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} style={INPUT} />
    </label>
  );
}

export function InsertsTab({ inserts, onChange }: { inserts: AdInserts; onChange: (next: AdInserts) => void }) {
  const set = (patch: Partial<AdInserts>) => onChange({ ...inserts, ...patch });
  const { dial, rest } = splitPhone(inserts.phone);
  const custom = inserts.custom;
  const setCustom = (i: number, patch: Partial<{ key: string; value: string }>) => set({ custom: custom.map((c, ix) => (ix === i ? { ...c, ...patch } : c)) });

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", padding: "0 1.25rem", background: "#EEF4FD", borderTop: "1px solid #E3E9EF" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 9, padding: "1rem 0.9rem", color: "#2E4FBF", fontSize: "0.85rem", borderBottom: "2px solid #2E4FBF" }}>
          <span aria-hidden="true" style={{ fontSize: "1rem" }}>{"{ }"}</span> Inserts
        </div>
      </div>

      <div style={{ background: "#F4F7F9", padding: "3rem 1.25rem 3rem" }}>
        <div style={{ maxWidth: 545, margin: "0 auto" }}>
          <div style={{ fontSize: "0.75rem", color: "#2A4DA8" }}>Personalize Ads</div>
          <div style={{ fontSize: "1.2rem", color: "#1F2937", margin: "4px 0 6px" }}>Business Default Values</div>
          <p style={{ margin: "0 0 1.2rem", fontSize: "0.82rem", color: "#7B8794", lineHeight: 1.55 }}>
            Saved here once and used automatically whenever your ad is written and launched: the AI mentions only what you list, and variables like {"{{Business Phone}}"} are filled in.
          </p>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 10 }}>
            <Box label="Business Name" value={inserts.businessName} onChange={(v) => set({ businessName: v })} placeholder="Enter Business Name" />
            <Box label="Owner Name" value={inserts.ownerName} onChange={(v) => set({ ownerName: v })} placeholder="Enter Business Owner Name" />
            <Box label="Business Website" value={inserts.website} onChange={(v) => set({ website: v })} placeholder="Enter Your Business Website Address" inputMode="url" />
            <Box label="Privacy Policy URL" value={inserts.privacyUrl} onChange={(v) => set({ privacyUrl: v })} placeholder="Enter Your Privacy Policy Link" inputMode="url" />
            <Box label="Target Area Name" value={inserts.area} onChange={(v) => set({ area: v })} placeholder="Enter Target Area Name" />
            <div style={BOX}>
              <span style={LABEL}>Business Phone</span>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <select aria-label="Country code" value={dial} onChange={(e) => set({ phone: rest ? `${e.target.value} ${rest}` : "" })} style={{ border: "none", background: "transparent", fontSize: "0.85rem", color: "#374151", outline: "none", cursor: "pointer" }}>
                  {DIALS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
                <span style={{ width: 1, height: 18, background: "#CBD5E1" }} />
                <input type="tel" value={rest} onChange={(e) => set({ phone: e.target.value.trim() ? `${dial} ${e.target.value}` : "" })} placeholder="98301 15813" style={{ ...INPUT, flex: 1, minWidth: 0 }} />
              </div>
            </div>
          </div>

          <label style={{ ...BOX, marginTop: 10 }}>
            <span style={LABEL}>Business Address</span>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2E4FBF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></svg>
              <span style={{ width: 1, height: 18, background: "#CBD5E1" }} />
              <input value={inserts.address} onChange={(e) => set({ address: e.target.value })} placeholder="Enter Business Address" style={INPUT} />
            </div>
          </label>

          <div style={{ fontSize: "1.2rem", color: "#1F2937", margin: "2.2rem 0 6px" }}>Custom Insert</div>
          <p style={{ margin: "0 0 1rem", fontSize: "0.82rem", color: "#7B8794", lineHeight: 1.55 }}>
            Your own details, such as an opening-hours line or a special service. Use one in ad copy as {"{{Name}}"}; the AI may also mention it, since you wrote it.
          </p>
          <div style={{ display: "grid", gap: 10 }}>
            {custom.map((c, i) => (
              <div key={i} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 2fr) auto", gap: 10, alignItems: "stretch" }}>
                <Box label="Name" value={c.key} onChange={(v) => setCustom(i, { key: v })} placeholder="e.g. Opening Hours" />
                <Box label="Value" value={c.value} onChange={(v) => setCustom(i, { value: v })} placeholder="e.g. Mon–Sat, 10am–8pm" />
                <button type="button" aria-label={`Remove ${c.key || "insert"}`} onClick={() => set({ custom: custom.filter((_, ix) => ix !== i) })} style={{ background: "#FFFFFF", border: "1px solid #E3E9EF", borderRadius: 4, color: "#B91C1C", padding: "0 0.9rem", cursor: "pointer", fontSize: "1.1rem" }}>
                  ×
                </button>
              </div>
            ))}
          </div>
          {custom.length < MAX_CUSTOM_INSERTS ? (
            <button type="button" onClick={() => set({ custom: [...custom, { key: "", value: "" }] })} style={{ marginTop: 12, background: "#E4ECFB", color: "#2E4FBF", border: "none", borderRadius: 4, padding: "0.65rem 1.1rem", fontSize: "0.88rem", cursor: "pointer" }}>
              + Add custom insert
            </button>
          ) : null}

          <div style={{ marginTop: "1.6rem", fontSize: "0.78rem", color: "#7B8794" }}>✓ Saved automatically in this browser.</div>
        </div>
      </div>
    </div>
  );
}
