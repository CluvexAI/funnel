"use client";

// A map with one draggable pin and a circle of the chosen radius, for the Lead Finder "Pin on Map" tab. Click the map or drag the pin to move it.
// Tiles are OpenStreetMap (no key needed). Leaflet touches `window` when it loads, so it is imported after mount: the server render and the first
// client render are both just the empty frame.

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";

const DEFAULT_CENTER: [number, number] = [20.5937, 78.9629]; // India, until a pin is placed
const PIN_SVG = `<svg width="30" height="38" viewBox="0 0 30 38" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M15 1C7.8 1 2 6.7 2 13.8 2 23 15 37 15 37s13-14 13-23.2C28 6.7 22.2 1 15 1z" fill="#e11d48" stroke="#fff" stroke-width="2"/><circle cx="15" cy="14" r="5" fill="#fff"/></svg>`;

interface Live { L: typeof Leaflet; map: Leaflet.Map; marker: Leaflet.Marker; circle: Leaflet.Circle }

export function MapPicker({ lat, lon, radiusKm, onPick, height = 340 }: { lat: number | null; lon: number | null; radiusKm: number; onPick: (lat: number, lon: number) => void; height?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef<Live | null>(null);
  const pick = useRef(onPick);
  const fitted = useRef<{ radius: number; placed: boolean }>({ radius: 0, placed: false });
  const [ready, setReady] = useState(false);
  useEffect(() => { pick.current = onPick; }, [onPick]);

  useEffect(() => { // build the map once
    let gone = false;
    let built: Live | null = null;
    void import("leaflet").then((L) => {
      if (gone || !host.current) return;
      const accent = getComputedStyle(host.current).getPropertyValue("--accent").trim() || "#6366f1";
      const map = L.map(host.current, { center: DEFAULT_CENTER, zoom: 4, worldCopyJump: true, attributionControl: true });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors' }).addTo(map);
      const icon = L.divIcon({ className: "", html: PIN_SVG, iconSize: [30, 38], iconAnchor: [15, 37] });
      const marker = L.marker(DEFAULT_CENTER, { draggable: true, icon, keyboard: true, title: "Search centre: drag to move" });
      const circle = L.circle(DEFAULT_CENTER, { radius: 1000, color: accent, weight: 2, fillColor: accent, fillOpacity: 0.12, interactive: false });
      marker.on("dragend", () => { const p = marker.getLatLng(); pick.current(p.lat, p.lng); });
      map.on("click", (e: Leaflet.LeafletMouseEvent) => pick.current(e.latlng.lat, e.latlng.lng));
      built = { L, map, marker, circle };
      live.current = built;
      setReady(true);
    });
    return () => {
      gone = true;
      built?.map.remove();
      live.current = null;
      fitted.current = { radius: 0, placed: false };
      setReady(false);
    };
  }, []);

  useEffect(() => { // follow the pin and the radius
    const m = live.current;
    if (!ready || !m) return;
    const has = lat !== null && lon !== null && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    if (!has) { m.marker.remove(); m.circle.remove(); fitted.current.placed = false; return; }
    const at: [number, number] = [lat, lon];
    if (!m.map.hasLayer(m.marker)) m.marker.addTo(m.map);
    if (!m.map.hasLayer(m.circle)) m.circle.addTo(m.map);
    m.marker.setLatLng(at);
    m.circle.setLatLng(at);
    m.circle.setRadius(radiusKm * 1000);
    if (!fitted.current.placed || fitted.current.radius !== radiusKm) m.map.fitBounds(m.circle.getBounds(), { padding: [20, 20], animate: true }); // show the whole circle
    else if (!m.map.getBounds().contains(at)) m.map.panTo(at);
    fitted.current = { radius: radiusKm, placed: true };
  }, [ready, lat, lon, radiusKm]);

  return (
    <div style={{ position: "relative", isolation: "isolate", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", overflow: "hidden", background: "var(--bg-panel)" }}>
      <div ref={host} role="application" aria-label="Map: click to place the search pin, or drag the pin" style={{ height, width: "100%" }} />
      {!ready ? <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", fontSize: "0.8rem", color: "var(--text-muted)", pointerEvents: "none" }}>Loading map…</div> : null}
    </div>
  );
}
