"use client";

// The business search used by Lead Finder and AI Audit: quick categories, category, city or map pin, how many leads.
// Searches run on the Maps scraper engine (see lib/lead-finder/engine.ts): start a job, poll it, show rows as they arrive.

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/pipeline/ui";
import type { FoundBusiness } from "@/lib/lead-finder/search";
import { matchCountry, matchState } from "@/lib/geo/world";
import { CountrySelect, StateSelect } from "./geo-select";
import { MapPicker } from "./map-picker";
import { RADIUS_KM } from "@/lib/lead-finder/radius";
import { BULK_COUNTS, durationText, estimateMinutes, LEADS_PER_CITY } from "@/lib/lead-finder/bulk-sizes";
import { BULK_CHANGED } from "./bulk-searches";

const QUICK = ["Restaurants", "Clinics", "Gyms", "Salons", "Real Estate", "Coaching Classes", "Hotels", "Dental Clinics", "Bakeries", "Pharmacies", "Clothing Stores", "Auto Garages"];
const COUNTS = [5, 10, 15, 20, 25, 30];

interface Params { query: string; count: number; city?: string; state?: string; country?: string; lat?: number; lon?: number; /** Pin on map: only businesses within this many km of the pin. */ radiusKm?: number; /** Pasted links (a business's website or a directory page): this sends the search to the directory reader too. */ urls?: string[]; followLinks?: boolean; /** Directory search: which directories (this sends the search to the directory reader instead of the Maps engine). */ sources?: string[]; followWebsites?: boolean }
interface Report { id: string; label: string; status: string; found: number; message: string }
interface DirInfo { configured: boolean; up: boolean; sources: { id: string; label: string; region: string }[] }
const STATUS_LABEL: Record<string, string> = { ok: "Read", empty: "Nothing readable", robots: "Not allowed by the site", blocked: "Refused by the site", unreachable: "Could not open", missing: "No matching page", no_url: "Needs a city", budget: "Page limit reached", pending: "Waiting" };
interface Info { credits: number | null; price: number; auditPrice?: number; deepPrice?: number }

export function useLeadSearch() {
  const [found, setFound] = useState<FoundBusiness[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [searched, setSearched] = useState(false);
  const [notConfigured, setNotConfigured] = useState(false);
  const [info, setInfo] = useState<Info | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [dir, setDir] = useState<DirInfo | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const refreshInfo = useCallback(async () => {
    const r = await fetch("/api/lead-finder/engine", { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    if (!alive.current || !r) return;
    if (r.configured === false) setNotConfigured(true);
    else if (r.ok) setInfo({ credits: r.credits, price: r.price, auditPrice: r.auditPrice, deepPrice: r.deepPrice });
  }, []);
  useEffect(() => { void refreshInfo(); }, [refreshInfo]);
  useEffect(() => { // is the directory reader set up and running?
    void fetch("/api/lead-finder/directories", { cache: "no-store" }).then((x) => x.json()).then((r) => { if (alive.current && r) setDir({ configured: r.configured !== false, up: !!r.up, sources: Array.isArray(r.sources) ? r.sources : [] }); }).catch(() => undefined);
  }, []);

  const run = async (p: Params) => {
    setBusy(true);
    setProgress(0);
    setFound([]);
    setReports([]);
    const viaReader = !!(p.sources || p.urls);
    const base = viaReader ? "/api/lead-finder/directories" : "/api/lead-finder/engine";
    try {
      const res = await fetch(base, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p) });
      const r = (await res.json().catch(() => ({ ok: false, error: "Something went wrong." }))) as { ok: boolean; configured?: boolean; id?: string; error?: string };
      if (r.configured === false) { setSearched(true); if (viaReader) setDir({ configured: false, up: false, sources: [] }); else setNotConfigured(true); return; }
      if (!r.ok || !r.id) { toast(String(r.error ?? "Search failed."), "error"); void refreshInfo(); return; }
      if (!viaReader) setNotConfigured(false);
      setSearched(true);
      void refreshInfo(); // the charge has been taken
      for (let i = 0; i < 150 && alive.current; i++) { // ~5 minutes, the engine's own limit
        await new Promise((ok) => setTimeout(ok, 2000));
        const pr = await fetch(`${base}?id=${encodeURIComponent(r.id)}`, { cache: "no-store" });
        const j = (await pr.json().catch(() => null)) as { ok: boolean; error?: string; job?: { status: string; percent: number; error: string; sources?: Report[] }; businesses?: FoundBusiness[] } | null;
        if (!j?.ok || !j.job) { toast(String(j?.error ?? "Lost the search."), "error"); return; }
        setProgress(j.job.percent);
        setFound(j.businesses ?? []);
        if (j.job.sources) setReports(j.job.sources);
        if (j.job.status === "ok") return;
        if (j.job.status === "failed") { toast(j.job.error || "The search failed. Try again.", "error"); void refreshInfo(); return; }
      }
      toast("The search is taking too long. Try a narrower area.", "error");
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  return { found, busy, progress, searched, notConfigured, info, run, reports, dir, refreshInfo };
}

export type LeadSearch = ReturnType<typeof useLeadSearch>;

const chip = (on: boolean): React.CSSProperties => ({
  border: "1px solid " + (on ? "var(--border-accent)" : "var(--border)"), background: on ? "var(--accent-glow)" : "color-mix(in srgb, var(--white) 4%, transparent)",
  color: on ? "var(--accent-light)" : "var(--text-secondary)", borderRadius: 999, padding: "0.3rem 0.8rem", fontSize: "0.75rem", fontWeight: 600, cursor: "pointer",
});
const label: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 600, color: "var(--text-secondary)", marginBottom: "0.4rem" };

/** `bulk`: also offer the large searches (50 to 10,000 leads, run in the background). Lead Finder turns it on; AI Audit does not. */
export function LeadSearchForm({ search, bulk = false }: { search: LeadSearch; bulk?: boolean }) {
  const { busy, progress, info, notConfigured, reports, dir, refreshInfo } = search;
  const [starting, setStarting] = useState(false);
  const [withSites, setWithSites] = useState(false);
  const [where, setWhere] = useState<"maps" | "directories" | "link">("maps");
  const [links, setLinks] = useState("");
  const [followLinks, setFollowLinks] = useState(true);
  const [picked, setPicked] = useState<string[]>([]);
  const [followSites, setFollowSites] = useState(true);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"city" | "map">("city");
  const [city, setCity] = useState("");
  const [state, setState] = useState("Maharashtra");
  const [country, setCountry] = useState("India");
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");
  const [radius, setRadius] = useState<number>(RADIUS_KM[0]);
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

  // A city we know brings its state and country; they are matched to the dropdown lists ("NCT of Delhi" is Delhi), and kept as given when they are not in them.
  const pick = (h: { city: string; state: string; country: string }) => {
    setCity(h.city);
    const c = matchCountry(h.country);
    if (h.country) setCountry(c?.name ?? h.country);
    if (h.state) setState(matchState(c, h.state) ?? h.state);
  };
  const chooseCountry = (name: string) => { setCountry(name); setState(""); }; // the states belong to the country, so a new country starts with none chosen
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

  const effMode = where === "directories" ? "city" : mode; // directories are searched by city
  const big = bulk && where === "maps" && count > 30; // a large search: started here, run and saved on the server
  const dirReady = !!dir?.configured && dir.up && picked.length > 0;
  const linkList = links.split(/[\s,]+/).filter(Boolean);
  const linkReady = !!dir?.configured && dir.up && linkList.length > 0;
  const togglePick = (id: string) => setPicked((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));

  const startBig = async () => {
    const pin = effMode === "map";
    if (pin && (!lat.trim() || !lon.trim() || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon)))) return toast("Place the pin on the map first.", "error");
    if (!pin && !country.trim()) return toast("Choose a country (and a state, if you want one).", "error");
    setStarting(true);
    const body = pin ? { query, count, lat: Number(lat), lon: Number(lon), radiusKm: radius, withWebsites: withSites } : { query, count, country, state, withWebsites: withSites };
    const r = await fetch("/api/lead-finder/bulk", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((x) => x.json()).catch(() => null) as { ok?: boolean; configured?: boolean; error?: string; cities?: number; etaMinutes?: number; note?: string } | null;
    setStarting(false);
    void refreshInfo();
    if (r?.configured === false) return toast("The Maps scraper isn't connected.", "error");
    if (!r?.ok) return toast(String(r?.error ?? "Could not start the search."), "error");
    toast(`Started: ${r.cities} cities, ${durationText(r.etaMinutes ?? 0)}. It keeps running if you close this page.${r.note ? " " + r.note : ""}`, "success");
    window.dispatchEvent(new Event(BULK_CHANGED));
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (where === "link") {
      if (!linkList.length) return toast("Paste at least one link.", "error");
      return void search.run({ query: "", count, urls: linkList, followWebsites: followSites, followLinks });
    }
    if (where === "directories") {
      if (!city.trim()) return toast("Enter the city to search in.", "error");
      return void search.run({ query, count, city, state, country, sources: picked, followWebsites: followSites });
    }
    if (big) return void startBig();
    if (effMode === "map") {
      if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon)) || !lat || !lon) return toast("Enter the latitude and longitude of the area.", "error");
      return void search.run({ query, count, lat: Number(lat), lon: Number(lon), radiusKm: radius });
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
        {where !== "link" ? <div>
          <span style={{ ...label, marginBottom: "0.5rem" }}>Quick Select Category:</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
            {QUICK.map((q) => <button key={q} type="button" style={chip(query.toLowerCase() === q.toLowerCase())} onClick={() => setQuery(q)}>{q}</button>)}
          </div>
        </div> : null}

        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <span style={{ ...label, marginBottom: 0 }}>Search in</span>
            <div role="tablist" aria-label="Where to look" style={{ display: "flex", gap: 4, padding: 4, border: "1px solid var(--border)", borderRadius: "var(--radius-md)" }}>
              {([["maps", "Google Maps"], ["directories", "Business directories"], ["link", "Paste a link"]] as const).map(([k, t]) => (
                <button key={k} type="button" role="tab" aria-selected={where === k} onClick={() => { setWhere(k); if (k !== "maps" && count > 30) setCount(20); }} style={{ ...chip(where === k), borderRadius: "var(--radius-sm)", padding: "0.35rem 0.9rem" }}>{t}</button>
              ))}
            </div>
          </div>
          {where === "link" ? (
            <div style={{ display: "grid", gap: "0.5rem", marginTop: "0.75rem" }}>
              {!dir ? <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", margin: 0 }}>Checking the directory reader…</p>
                : !dir.configured ? <p role="status" style={{ fontSize: "0.78rem", color: "var(--red-400)", margin: 0 }}>The directory reader is not set up. Your admin sets DIRECTORY_ENGINE_URL and installs it (directory-scraper/README.md).</p>
                : !dir.up ? <p role="status" style={{ fontSize: "0.78rem", color: "var(--red-400)", margin: 0 }}>The directory reader is not running. Your admin starts it with: npm run directories:start</p>
                : null}
              <label style={{ ...label, marginBottom: 0 }} htmlFor="ls-links">Directory or website links *</label>
              <textarea id="ls-links" className="input" rows={4} value={links} onChange={(e) => setLinks(e.target.value)} maxLength={4000} spellCheck={false}
                placeholder={"https://www.sulekha.com/plumbers/mumbai\nhttps://www.example-business.com"} style={{ resize: "vertical", fontFamily: "inherit" }} />
              <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", margin: 0 }}>One link per line, up to 5. Use a business&apos;s own website, a profile page, or a directory page that lists businesses. Cluvex reads the name, email, phone and WhatsApp number printed on the page.</p>
              <label style={{ fontSize: "0.75rem", color: "var(--text-secondary)", display: "flex", gap: "0.4rem", alignItems: "center" }}><input type="checkbox" checked={followLinks} onChange={(e) => setFollowLinks(e.target.checked)} /> On a directory page, also open the businesses it lists</label>
              <label style={{ fontSize: "0.75rem", color: "var(--text-secondary)", display: "flex", gap: "0.4rem", alignItems: "center" }}><input type="checkbox" checked={followSites} onChange={(e) => setFollowSites(e.target.checked)} /> Also read each business&apos;s own website for an email and WhatsApp number</label>
              <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", margin: 0 }}>Pages are read slowly, one at a time, and only where the site&apos;s robots.txt allows. A site that refuses automated reading, or builds its list in the browser, comes back empty with the reason shown below. Public web addresses only. Credits are used for the search either way.</p>
            </div>
          ) : null}
          {where === "directories" ? (
            <div style={{ display: "grid", gap: "0.5rem", marginTop: "0.75rem" }}>
              {!dir ? <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", margin: 0 }}>Checking the directory reader…</p>
                : !dir.configured ? <p role="status" style={{ fontSize: "0.78rem", color: "var(--red-400)", margin: 0 }}>The directory reader is not set up. Your admin sets DIRECTORY_ENGINE_URL and installs it (directory-scraper/README.md).</p>
                : !dir.up ? <p role="status" style={{ fontSize: "0.78rem", color: "var(--red-400)", margin: 0 }}>The directory reader is not running. Your admin starts it with: npm run directories:start</p>
                : (
                  <>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                      {dir.sources.map((s) => <button key={s.id} type="button" style={chip(picked.includes(s.id))} aria-pressed={picked.includes(s.id)} title={s.region} onClick={() => togglePick(s.id)}>{s.label}</button>)}
                    </div>
                    <label style={{ fontSize: "0.75rem", color: "var(--text-secondary)", display: "flex", gap: "0.4rem", alignItems: "center" }}><input type="checkbox" checked={followSites} onChange={(e) => setFollowSites(e.target.checked)} /> Also read each business&apos;s own website for an email</label>
                    <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", margin: 0 }}>Each directory is read slowly, page by page, and only where its robots.txt allows. A directory that refuses automated reading comes back empty with the reason shown below. Credits are used for the search either way.</p>
                  </>
                )}
            </div>
          ) : null}
        </div>

        {where !== "link" ? <><div>
          <label style={label} htmlFor="ls-cat">Business Category *</label>
          <input id="ls-cat" className="input" placeholder="e.g. Dentists, Restaurants, Gyms" value={query} onChange={(e) => setQuery(e.target.value)} maxLength={80} required />
        </div>

        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem", gap: "0.5rem", flexWrap: "wrap" }}>
            <span style={{ ...label, marginBottom: 0 }}>Where to search *</span>
            <div role="tablist" aria-label="Search area" style={{ display: "flex", gap: 4, padding: 4, border: "1px solid var(--border)", borderRadius: "var(--radius-md)" }}>
              {([["city", "By City"], ["map", "Pin on Map"]] as const).map(([k, t]) => (
                <button key={k} type="button" role="tab" aria-selected={effMode === k} disabled={where === "directories" && k === "map"} onClick={() => setMode(k)}
                  style={{ ...chip(mode === k), borderRadius: "var(--radius-sm)", padding: "0.35rem 0.9rem" }}>{t}</button>
              ))}
            </div>
          </div>
          {effMode === "city" ? (
            <div style={{ display: "grid", gap: "0.75rem", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
              <div><label style={{ ...label, fontSize: "0.72rem" }} htmlFor="ls-city">City *</label><input id="ls-city" className="input" list="ls-city-list" autoComplete="off" placeholder="e.g. Pune, Mumbai, Delhi" value={city}
                onChange={(e) => { const v = e.target.value; setCity(v); const exact = hits.find((x) => `${x.city}, ${x.state}`.toLowerCase() === v.toLowerCase()); if (exact) pick(exact); }} onBlur={settle} maxLength={60} required={!big} />
                <datalist id="ls-city-list">{hits.map((h) => <option key={`${h.city}|${h.state}|${h.country}`} value={`${h.city}, ${h.state}`.replace(/, $/, "")} label={h.country} />)}</datalist></div>
              <div><label style={{ ...label, fontSize: "0.72rem" }} htmlFor="ls-state">State</label><StateSelect id="ls-state" country={country} value={state} onChange={setState} /></div>
              <div><label style={{ ...label, fontSize: "0.72rem" }} htmlFor="ls-country">Country</label><CountrySelect id="ls-country" value={country} onChange={chooseCountry} /></div>
            </div>
          ) : (
            <div style={{ display: "grid", gap: "0.75rem", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", alignItems: "end" }}>
              <div style={{ gridColumn: "1 / -1", display: "grid", gap: "0.6rem" }}>
                <MapPicker lat={lat.trim() === "" ? null : Number(lat)} lon={lon.trim() === "" ? null : Number(lon)} radiusKm={radius} onPick={(la, lo) => { setLat(la.toFixed(5)); setLon(lo.toFixed(5)); }} />
                <div>
                  <span style={{ ...label, fontSize: "0.72rem" }}>Radius around the pin</span>
                  <div role="radiogroup" aria-label="Search radius" style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                    {RADIUS_KM.map((km) => <button key={km} type="button" role="radio" aria-checked={radius === km} style={chip(radius === km)} onClick={() => setRadius(km)}>{km} km</button>)}
                  </div>
                </div>
                <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", margin: 0 }}>Click the map or drag the pin to set the centre. Cluvex searches several spots inside the circle and keeps only the businesses within {radius} km of the pin. A bigger radius takes longer.</p>
              </div>
              <div><label style={{ ...label, fontSize: "0.72rem" }} htmlFor="ls-lat">Latitude</label><input id="ls-lat" className="input" inputMode="decimal" placeholder="18.5204" value={lat} onChange={(e) => setLat(e.target.value)} /></div>
              <div><label style={{ ...label, fontSize: "0.72rem" }} htmlFor="ls-lon">Longitude</label><input id="ls-lon" className="input" inputMode="decimal" placeholder="73.8567" value={lon} onChange={(e) => setLon(e.target.value)} /></div>
              <button type="button" className="btn-secondary" style={{ fontSize: "0.8rem", height: "2.5rem" }} onClick={locate}>Use my location</button>
              <p style={{ gridColumn: "1 / -1", fontSize: "0.72rem", color: "var(--text-muted)", margin: 0 }}>You can also type the coordinates. Tip: in Google Maps, right-click a spot and click the numbers to copy them.</p>
            </div>
          )}
        </div>

        </> : null}

        <div>
          <span style={label}>How many leads? <span style={{ fontWeight: 400, color: "var(--text-muted)" }}>({price} credit{price === 1 ? "" : "s"} each)</span></span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
            {COUNTS.map((n) => <button key={n} type="button" style={{ ...chip(count === n), minWidth: 48, padding: "0.6rem 0.9rem" }} aria-pressed={count === n} onClick={() => setCount(n)}>{n}</button>)}
          </div>
          {bulk && where === "maps" ? (
            <div style={{ marginTop: "0.6rem", display: "grid", gap: "0.4rem" }}>
              <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Large searches run in the background, city by city:</span>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                {BULK_COUNTS.map((n) => <button key={n} type="button" style={{ ...chip(count === n), minWidth: 56, padding: "0.6rem 0.9rem" }} aria-pressed={count === n} onClick={() => setCount(n)}>{n.toLocaleString()}</button>)}
              </div>
            </div>
          ) : null}
          {big ? (
            <div style={{ marginTop: "0.6rem", display: "grid", gap: "0.4rem" }}>
              <p role="note" style={{ fontSize: "0.75rem", color: "var(--text-secondary)", margin: 0 }}>
                This searches the biggest {effMode === "map" ? `cities within ${radius} km of the pin` : state ? `cities of ${state}` : "cities of the country"} one by one (about {Math.min(600, Math.ceil(count / LEADS_PER_CITY))}), {durationText(estimateMinutes(Math.min(600, Math.ceil(count / LEADS_PER_CITY)), withSites))}. It keeps running if you close this page, and the leads appear under Large searches below. A category in a small area may give fewer than {count.toLocaleString()} leads.
              </p>
              <label style={{ fontSize: "0.75rem", color: "var(--text-secondary)", display: "flex", gap: "0.4rem", alignItems: "center" }}><input type="checkbox" checked={withSites} onChange={(e) => setWithSites(e.target.checked)} /> Also read each business&apos;s website for an email and WhatsApp number (about four times slower)</label>
            </div>
          ) : null}
          {info?.credits != null ? <p style={{ fontSize: "0.72rem", color: short ? "var(--red-400)" : "var(--text-muted)", margin: "0.5rem 0 0" }}>{info.credits} credits left · {big ? `${cost.toLocaleString()} credits are held while it runs, and only the credits for leads found are kept` : `this search costs ${cost}`}</p> : null}
        </div>

        <button className="btn-primary" type="submit" disabled={busy || starting || short || (where === "maps" ? notConfigured : where === "link" ? !linkReady : !dirReady)} style={{ fontSize: "0.9rem", height: "2.8rem", width: "100%" }}>
          {busy ? `Searching… ${progress}%` : starting ? "Starting…" : big ? `🗂 Start a large search for up to ${count.toLocaleString()} Businesses` : where === "link" ? `🔗 Read up to ${count} Businesses from ${linkList.length || "your"} link${linkList.length === 1 ? "" : "s"}` : where === "directories" ? `🔍 Find ${count} Businesses in ${picked.length || "no"} director${picked.length === 1 ? "y" : "ies"}` : `🔍 Find ${count} Businesses`}
        </button>
        {reports.length ? (
          <div role="status" style={{ display: "grid", gap: "0.3rem", fontSize: "0.75rem" }}>
            {reports.map((r, i) => (
              <div key={`${r.id}:${i}`} style={{ display: "grid", gap: 2 }}>
                <span><b>{r.label}</b> · {STATUS_LABEL[r.status] ?? r.status}{r.found ? ` · ${r.found} found` : ""}</span>
                {r.message ? <span style={{ color: "var(--text-muted)" }}>{r.message}</span> : null}
              </div>
            ))}
          </div>
        ) : null}
      </form>
    </>
  );
}
