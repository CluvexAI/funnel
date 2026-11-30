"use client";

// The business search used by Lead Finder and AI Audit: quick categories, category, city or map pin, how many leads.
// Searches run on the Maps scraper engine (see lib/lead-finder/engine.ts): start a job, poll it, show rows as they arrive.

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/pipeline/ui";
import type { FoundBusiness } from "@/lib/lead-finder/search";

const QUICK = ["Restaurants", "Clinics", "Gyms", "Salons", "Real Estate", "Coaching Classes", "Hotels", "Dental Clinics", "Bakeries", "Pharmacies", "Clothing Stores", "Auto Garages"];
const COUNTS = [5, 10, 15, 20, 25, 30];

interface Params { query: string; count: number; city?: string; state?: string; country?: string; lat?: number; lon?: number }
interface Info { credits: number | null; price: number; auditPrice?: number; deepPrice?: number }

export function useLeadSearch() {
  const [found, setFound] = useState<FoundBusiness[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [searched, setSearched] = useState(false);
  const [notConfigured, setNotConfigured] = useState(false);
  const [info, setInfo] = useState<Info | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const refreshInfo = useCallback(async () => {
    const r = await fetch("/api/lead-finder/engine", { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    if (!alive.current || !r) return;
    if (r.configured === false) setNotConfigured(true);
    else if (r.ok) setInfo({ credits: r.credits, price: r.price, auditPrice: r.auditPrice, deepPrice: r.deepPrice });
  }, []);
  useEffect(() => { void refreshInfo(); }, [refreshInfo]);

  const run = async (p: Params) => {
    setBusy(true);
    setProgress(0);
    setFound([]);
    try {
      const res = await fetch("/api/lead-finder/engine", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p) });
      const r = (await res.json().catch(() => ({ ok: false, error: "Something went wrong." }))) as { ok: boolean; configured?: boolean; id?: string; error?: string };
      if (r.configured === false) { setSearched(true); setNotConfigured(true); return; }
      if (!r.ok || !r.id) { toast(String(r.error ?? "Search failed."), "error"); void refreshInfo(); return; }
      setNotConfigured(false);
      setSearched(true);
      void refreshInfo(); // the charge has been taken
      for (let i = 0; i < 150 && alive.current; i++) { // ~5 minutes, the engine's own limit
        await new Promise((ok) => setTimeout(ok, 2000));
        const pr = await fetch(`/api/lead-finder/engine?id=${encodeURIComponent(r.id)}`, { cache: "no-store" });
        const j = (await pr.json().catch(() => null)) as { ok: boolean; error?: string; job?: { status: string; percent: number; error: string }; businesses?: FoundBusiness[] } | null;
        if (!j?.ok || !j.job) { toast(String(j?.error ?? "Lost the search."), "error"); return; }
        setProgress(j.job.percent);
        setFound(j.businesses ?? []);
        if (j.job.status === "ok") return;
        if (j.job.status === "failed") { toast(j.job.error || "The search failed. Try again.", "error"); void refreshInfo(); return; }
      }
      toast("The search is taking too long. Try a narrower area.", "error");
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  return { found, busy, progress, searched, notConfigured, info, run };
}

export type LeadSearch = ReturnType<typeof useLeadSearch>;

const chip = (on: boolean): React.CSSProperties => ({
  border: "1px solid " + (on ? "var(--border-accent)" : "var(--border)"), background: on ? "var(--accent-glow)" : "color-mix(in srgb, var(--white) 4%, transparent)",
  color: on ? "var(--accent-light)" : "var(--text-secondary)", borderRadius: 999, padding: "0.3rem 0.8rem", fontSize: "0.75rem", fontWeight: 600, cursor: "pointer",
});
const label: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 600, color: "var(--text-secondary)", marginBottom: "0.4rem" };

export function LeadSearchForm({ search }: { search: LeadSearch }) {
  const { busy, progress, info, notConfigured } = search;
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"city" | "map">("city");
  const [city, setCity] = useState("");
  const [state, setState] = useState("Maharashtra");
  const [country, setCountry] = useState("India");
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");
  const [count, setCount] = useState(20);
  const [hits, setHits] = useState<{ city: string; state: string; country: string }[]>([]);

  // Suggest cities as they type; once the text is a city we know, fill State and Country from it.
  useEffect(() => {
    if (city.trim().length < 2) { setHits([]); return; }
    let stale = false;
    const t = setTimeout(async () => {
      const r = await fetch(`/api/lead-finder/cities?q=${encodeURIComponent(city.trim())}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
      if (!stale && r?.ok) setHits(r.cities ?? []);
    }, 250);
    return () => { stale = true; clearTimeout(t); };
  }, [city]);

  const pick = (h: { city: string; state: string; country: string }) => { setCity(h.city); if (h.state) setState(h.state); if (h.country) setCountry(h.country); };
  const settle = () => { // leaving the box with a city we know: take the biggest match's state and country
    const h = hits.find((x) => x.city.toLowerCase() === city.trim().toLowerCase());
    if (h) pick(h);
  };

  const price = info?.price ?? 1;
  const cost = count * price;
  const broke = info?.credits != null && info.credits < price * COUNTS[0];
  const short = info?.credits != null && info.credits < cost;

  const locate = () => {
    if (!navigator.geolocation) return toast("Your browser can't share its location. Type the coordinates instead.", "error");
    navigator.geolocation.getCurrentPosition((p) => { setLat(p.coords.latitude.toFixed(5)); setLon(p.coords.longitude.toFixed(5)); }, () => toast("Location was not shared.", "error"), { timeout: 8000 });
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === "map") {
      if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon)) || !lat || !lon) return toast("Enter the latitude and longitude of the area.", "error");
      return void search.run({ query, count, lat: Number(lat), lon: Number(lon) });
    }
    void search.run({ query, count, city, state, country });
  };

  return (
    <>
      {broke ? (
        <div className="card" role="status" style={{ marginBottom: "1rem", borderColor: "var(--red-400)" }}>
          <b>Out of credits</b>
          <span style={{ color: "var(--text-secondary)", fontSize: "0.82rem" }}> — ask your admin to top up to keep finding leads.</span>
        </div>
      ) : null}

      <form onSubmit={submit} className="card animate-fade-up" style={{ display: "grid", gap: "1rem", marginBottom: "1.25rem", maxWidth: 760 }} aria-busy={busy}>
        <div>
          <span style={{ ...label, marginBottom: "0.5rem" }}>Quick Select Category:</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
            {QUICK.map((q) => <button key={q} type="button" style={chip(query.toLowerCase() === q.toLowerCase())} onClick={() => setQuery(q)}>{q}</button>)}
          </div>
        </div>

        <div>
          <label style={label} htmlFor="ls-cat">Business Category *</label>
          <input id="ls-cat" className="input" placeholder="e.g. Dentists, Restaurants, Gyms" value={query} onChange={(e) => setQuery(e.target.value)} maxLength={80} required />
        </div>

        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem", gap: "0.5rem", flexWrap: "wrap" }}>
            <span style={{ ...label, marginBottom: 0 }}>Where to search *</span>
            <div role="tablist" aria-label="Search area" style={{ display: "flex", gap: 4, padding: 4, border: "1px solid var(--border)", borderRadius: "var(--radius-md)" }}>
              {([["city", "By City"], ["map", "Pin on Map"]] as const).map(([k, t]) => (
                <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => setMode(k)}
                  style={{ ...chip(mode === k), borderRadius: "var(--radius-sm)", padding: "0.35rem 0.9rem" }}>{t}</button>
              ))}
            </div>
          </div>
          {mode === "city" ? (
            <div style={{ display: "grid", gap: "0.75rem", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
              <div><label style={{ ...label, fontSize: "0.72rem" }} htmlFor="ls-city">City *</label><input id="ls-city" className="input" list="ls-city-list" autoComplete="off" placeholder="e.g. Pune, Mumbai, Delhi" value={city}
                onChange={(e) => { const v = e.target.value; setCity(v); const exact = hits.find((x) => `${x.city}, ${x.state}`.toLowerCase() === v.toLowerCase()); if (exact) pick(exact); }} onBlur={settle} maxLength={60} required />
                <datalist id="ls-city-list">{hits.map((h) => <option key={`${h.city}|${h.state}|${h.country}`} value={`${h.city}, ${h.state}`.replace(/, $/, "")} label={h.country} />)}</datalist></div>
              <div><label style={{ ...label, fontSize: "0.72rem" }} htmlFor="ls-state">State</label><input id="ls-state" className="input" value={state} onChange={(e) => setState(e.target.value)} maxLength={60} /></div>
              <div><label style={{ ...label, fontSize: "0.72rem" }} htmlFor="ls-country">Country</label><input id="ls-country" className="input" value={country} onChange={(e) => setCountry(e.target.value)} maxLength={60} /></div>
            </div>
          ) : (
            <div style={{ display: "grid", gap: "0.75rem", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", alignItems: "end" }}>
              <div><label style={{ ...label, fontSize: "0.72rem" }} htmlFor="ls-lat">Latitude</label><input id="ls-lat" className="input" inputMode="decimal" placeholder="18.5204" value={lat} onChange={(e) => setLat(e.target.value)} /></div>
              <div><label style={{ ...label, fontSize: "0.72rem" }} htmlFor="ls-lon">Longitude</label><input id="ls-lon" className="input" inputMode="decimal" placeholder="73.8567" value={lon} onChange={(e) => setLon(e.target.value)} /></div>
              <button type="button" className="btn-secondary" style={{ fontSize: "0.8rem", height: "2.5rem" }} onClick={locate}>Use my location</button>
              <p style={{ gridColumn: "1 / -1", fontSize: "0.72rem", color: "var(--text-muted)", margin: 0 }}>Tip: in Google Maps, right-click a spot and click the numbers to copy its coordinates.</p>
            </div>
          )}
        </div>

        <div>
          <span style={label}>How many leads? <span style={{ fontWeight: 400, color: "var(--text-muted)" }}>({price} credit{price === 1 ? "" : "s"} each)</span></span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
            {COUNTS.map((n) => <button key={n} type="button" style={{ ...chip(count === n), minWidth: 48, padding: "0.6rem 0.9rem" }} aria-pressed={count === n} onClick={() => setCount(n)}>{n}</button>)}
          </div>
          {info?.credits != null ? <p style={{ fontSize: "0.72rem", color: short ? "var(--red-400)" : "var(--text-muted)", margin: "0.5rem 0 0" }}>{info.credits} credits left · this search costs {cost}</p> : null}
        </div>

        <button className="btn-primary" type="submit" disabled={busy || notConfigured || short} style={{ fontSize: "0.9rem", height: "2.8rem", width: "100%" }}>
          {busy ? `Searching… ${progress}%` : `🔍 Find ${count} Businesses`}
        </button>
      </form>
    </>
  );
}
