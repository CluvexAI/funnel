// Lead Finder: "pin on the map + radius". The Maps engine searches around one point and ignores a radius, so a radius search runs the same
// search at a few points inside the circle, then keeps only the businesses whose own coordinates fall inside it. Pure functions, no network.

export const RADIUS_KM = [50, 100, 200, 500, 1000] as const;
export type RadiusKm = (typeof RADIUS_KM)[number];

export interface GeoPoint { lat: number; lon: number }
export interface SearchPoint extends GeoPoint { zoom: number }

/** Only the five radii the form offers; anything else (a hand-edited request) is treated as "no radius". */
export function cleanRadius(v: unknown): RadiusKm | null {
  const n = Number(v);
  return RADIUS_KM.includes(n as RadiusKm) ? (n as RadiusKm) : null;
}

export function validPoint(p: { lat: unknown; lon: unknown }): p is GeoPoint {
  const lat = Number(p.lat), lon = Number(p.lon);
  return p.lat !== "" && p.lon !== "" && p.lat != null && p.lon != null && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

const EARTH_KM = 6371.0088;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in kilometres (haversine). */
export function distanceKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The point `km` away from `from` in direction `bearingDeg` (0 = north, 90 = east). */
export function destination(from: GeoPoint, bearingDeg: number, km: number): GeoPoint {
  const d = km / EARTH_KM, br = rad(bearingDeg), lat1 = rad(from.lat), lon1 = rad(from.lon);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(br));
  const lon2 = lon1 + Math.atan2(Math.sin(br) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: Number((lat2 * 180 / Math.PI).toFixed(5)), lon: Number((((lon2 * 180 / Math.PI) + 540) % 360 - 180).toFixed(5)) };
}

/** Map zoom for one search point: each point should cover roughly the share of the circle it is responsible for. */
export function zoomFor(radiusKm: number): number {
  if (radiusKm <= 50) return 12;
  if (radiusKm <= 100) return 11;
  if (radiusKm <= 200) return 10;
  if (radiusKm <= 500) return 9;
  return 8;
}

/** Where to search: the pin, plus a ring of points around it. Each point is one browser search on the engine, so a small request gets fewer points. */
export function searchPoints(center: GeoPoint, radiusKm: number, count: number): SearchPoint[] {
  const zoom = zoomFor(radiusKm);
  const ring = count <= 10 ? 4 : 8;
  const pts: SearchPoint[] = [{ ...center, zoom }];
  for (let i = 0; i < ring; i++) pts.push({ ...destination(center, (360 / ring) * i, radiusKm * 0.6), zoom });
  return pts;
}

/** A radius search is one id the page polls: `geo:<radius>:<lat>:<lon>:<jobId>,<jobId>,…`. */
export interface RadiusId { radiusKm: RadiusKm; center: GeoPoint; jobs: string[] }

export function radiusId(r: RadiusId): string {
  return `geo:${r.radiusKm}:${r.center.lat}:${r.center.lon}:${r.jobs.join(",")}`;
}

export function parseRadiusId(id: string): RadiusId | null {
  const m = /^geo:(\d{2,4}):(-?\d{1,2}(?:\.\d+)?):(-?\d{1,3}(?:\.\d+)?):([0-9a-f-]{36}(?:,[0-9a-f-]{36}){0,11})$/.exec(id);
  if (!m) return null;
  const radiusKm = cleanRadius(m[1]);
  const center = { lat: Number(m[2]), lon: Number(m[3]) };
  return radiusKm && validPoint(center) ? { radiusKm, center, jobs: m[4].split(",") } : null;
}
