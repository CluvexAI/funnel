"use client";

import { useEffect, useState } from "react";
import { PLATFORM_LABEL, PLATFORMS, type Platform } from "@/lib/tracking/types";
import { auditUrl, buildAdUrl } from "@/lib/tracking/url-builder";
import { act, DataTable, fmtTime, Metric, PageHead, td, tdStrong, useApi } from "./ui";
import { confirmDialog } from "@/components/ui/dialogs";

interface Dest { id: string; platform: Platform; name: string; enabled: boolean; pixelId: string; hasToken: boolean; hasToken2: boolean; extra: Record<string, string>; testCode: string; eventName: string; wonEventName: string; consentRule: "always" | "consent"; loadPixel?: boolean }
interface Overview {
  destinations: Dest[]; leads: number;
  quality: { total: number; clickId: number; browserId: number; email: number; phone: number; campaign: number };
  health: { sent: number; failed: number; pending: number; skipped: number; failureRate: number; oldestPendingMinutes: number; byPlatform: { platform: Platform; sent: number; failed: number; pending: number }[] };
  attribution: { source: string; leads: number; won: number; value: number }[];
  recent: { id: string; at: number; name: string; page: string; source: string; consented: boolean; hasClickId: boolean; hasBrowserId: boolean; hasEmail: boolean; deliveries: { destinationId: string; platform: Platform; status: string; attempts: number; error?: string }[] }[];
}

const HELP: Record<Platform, { id: string; token: string; token2?: string; extra?: string }> = {
  meta: { id: "Pixel / dataset ID", token: "Conversions API access token (Events Manager > Settings)" },
  tiktok: { id: "Pixel code (TikTok Events Manager)", token: "Events API access token" },
  google: { id: "Conversion action, e.g. customers/1234567890/conversionActions/987", token: "OAuth access token", token2: "Developer token", extra: "Customer ID (digits)" },
  pinterest: { id: "Ad account ID", token: "Conversion access token" },
  snapchat: { id: "Pixel ID", token: "Conversions API token" },
};
const field: React.CSSProperties = { display: "grid", gap: "0.25rem", fontSize: "0.75rem", color: "var(--text-muted)" };
const tone = (s: string) => (s === "sent" ? "badge-success" : s === "failed" ? "badge-danger" : s === "pending" ? "badge-warning" : "badge-neutral");

function DestinationForm({ initial, onDone }: { initial: Dest | null; onDone: () => void }) {
  const [platform, setPlatform] = useState<Platform>(initial?.platform ?? "meta");
  const [f, setF] = useState({ name: initial?.name ?? "", pixelId: initial?.pixelId ?? "", token: "", token2: "", customerId: initial?.extra.customerId ?? "", loginCustomerId: initial?.extra.loginCustomerId ?? "", testCode: initial?.testCode ?? "", eventName: initial?.eventName ?? "", wonEventName: initial?.wonEventName ?? "", consentRule: initial?.consentRule ?? "always", loadPixel: initial?.loadPixel ?? false, enabled: initial?.enabled ?? true });
  const [busy, setBusy] = useState(false);
  const h = HELP[platform];
  const set = (k: keyof typeof f, v: string | boolean) => setF({ ...f, [k]: v });
  const save = async () => {
    setBusy(true);
    const ok = await act("/api/control/tracking", { action: "save-destination", destination: { id: initial?.id, platform, name: f.name, pixelId: f.pixelId, token: f.token, token2: f.token2, extra: { customerId: f.customerId, loginCustomerId: f.loginCustomerId }, testCode: f.testCode, eventName: f.eventName, wonEventName: f.wonEventName, consentRule: f.consentRule, loadPixel: f.loadPixel, enabled: f.enabled } }, "Destination saved.");
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <div className="card" style={{ display: "grid", gap: "0.75rem", marginBottom: "1rem" }}>
      <h3 style={{ margin: 0 }}>{initial ? "Edit destination" : "Add destination"}</h3>
      <div style={{ display: "grid", gap: "0.75rem", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))" }}>
        <label style={field}>Platform
          <select className="input" value={platform} disabled={!!initial} onChange={(e) => setPlatform(e.target.value as Platform)}>{PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}</select>
        </label>
        <label style={field}>Name<input className="input" value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Main Meta pixel" /></label>
        <label style={field}>{h.id}<input className="input" value={f.pixelId} onChange={(e) => set("pixelId", e.target.value)} /></label>
        <label style={field}>{h.token}{initial?.hasToken ? " (saved: leave blank to keep)" : ""}<input className="input" type="password" autoComplete="off" value={f.token} onChange={(e) => set("token", e.target.value)} /></label>
        {h.token2 ? <label style={field}>{h.token2}{initial?.hasToken2 ? " (saved: leave blank to keep)" : ""}<input className="input" type="password" autoComplete="off" value={f.token2} onChange={(e) => set("token2", e.target.value)} /></label> : null}
        {h.extra ? <label style={field}>{h.extra}<input className="input" value={f.customerId} onChange={(e) => set("customerId", e.target.value)} /></label> : null}
        {platform === "google" ? <label style={field}>Manager (login) customer ID, if used<input className="input" value={f.loginCustomerId} onChange={(e) => set("loginCustomerId", e.target.value)} /></label> : null}
        {platform === "meta" || platform === "tiktok" ? <label style={field}>Test event code (for the Test button)<input className="input" value={f.testCode} onChange={(e) => set("testCode", e.target.value)} placeholder="TEST12345" /></label> : null}
        <label style={field}>Event name for a new lead<input className="input" value={f.eventName} onChange={(e) => set("eventName", e.target.value)} placeholder="platform default" /></label>
        <label style={field}>Event name when a lead is Won<input className="input" value={f.wonEventName} onChange={(e) => set("wonEventName", e.target.value)} placeholder="platform default" /></label>
        <label style={field}>Send for
          <select className="input" value={f.consentRule} onChange={(e) => set("consentRule", e.target.value)}><option value="always">Every lead</option><option value="consent">Only leads who ticked consent</option></select>
        </label>
      </div>
      {platform === "meta" ? <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.8125rem" }}><input type="checkbox" checked={f.loadPixel} onChange={(e) => set("loadPixel", e.target.checked)} /> Also load this pixel in the browser on funnel pages (Meta needs it to detect the pixel and track PageView; skipped on pages where the owner already pasted a Meta pixel)</label> : null}
      <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.8125rem" }}><input type="checkbox" checked={f.enabled} onChange={(e) => set("enabled", e.target.checked)} /> Send events to this destination</label>
      <div style={{ display: "flex", gap: "0.5rem" }}>
        <button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save destination"}</button>
        <button className="btn-secondary" onClick={onDone}>Cancel</button>
      </div>
    </div>
  );
}

function UrlTools() {
  const [landing, setLanding] = useState("");
  const [live, setLive] = useState("");
  const [slug, setSlug] = useState("");
  const built = landing.trim() ? PLATFORMS.map((p) => ({ p, r: buildAdUrl(landing, p) })) : [];
  const audit = live.trim() ? auditUrl(live) : null;
  const copy = (t: string) => void navigator.clipboard?.writeText(t);
  // The page address is only known in the browser: read it after mount so the first render matches the server.
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const embed = `<script src="${origin}/t/embed.js" data-form="${slug.trim() || "your-slug"}" async></script>`;
  const box: React.CSSProperties = { fontFamily: "monospace", fontSize: "0.72rem", wordBreak: "break-all", background: "var(--bg-panel)", padding: "0.4rem 0.5rem", borderRadius: 6 };
  return (
    <>
      <h3 style={{ margin: "1.5rem 0 0.5rem" }}>Ad URL builder</h3>
      <div className="card" style={{ display: "grid", gap: "0.6rem" }}>
        <label style={field}>Landing page URL<input className="input" value={landing} onChange={(e) => setLanding(e.target.value)} placeholder="https://yourdomain.com/f/offer" /></label>
        {built.map(({ p, r }) => (
          <div key={p} style={{ display: "grid", gap: "0.2rem" }}>
            <strong style={{ fontSize: "0.75rem" }}>{PLATFORM_LABEL[p]}</strong>
            {r.ok ? <div style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start" }}><div style={{ ...box, flex: 1 }}>{r.url}</div><button className="btn-secondary" style={{ fontSize: "0.75rem" }} onClick={() => copy(r.url)}>Copy</button></div> : <span style={{ color: "var(--danger, #ef4444)", fontSize: "0.75rem" }}>{r.error}</span>}
          </div>
        ))}
        <p style={{ margin: 0, fontSize: "0.72rem", color: "var(--text-muted)" }}>Paste the part after the ? into the platform's URL-parameters field (Google: tracking template / final URL suffix). TikTok, Pinterest and Snapchat macro names should be checked in each platform's help once, then use the check below.</p>
        <label style={field}>Check a live ad link (open the ad, copy the landing page URL from the address bar)<input className="input" value={live} onChange={(e) => setLive(e.target.value)} placeholder="https://yourdomain.com/f/offer?utm_source=…" /></label>
        {audit ? <div role="status" style={{ fontSize: "0.8rem" }}>{audit.error ? audit.error : audit.ok ? `All tracking parameters arrived${audit.clickId ? ` (click id: ${audit.clickId})` : " (no ad click id yet: auto-tagging may be off)"}.` : `Missing: ${audit.missing.join(", ") || "none"}.${audit.unresolved.length ? ` Not replaced by the platform: ${audit.unresolved.join(", ")}.` : ""}`}</div> : null}
      </div>
      <h3 style={{ margin: "1.5rem 0 0.5rem" }}>Embed a form on another website</h3>
      <div className="card" style={{ display: "grid", gap: "0.6rem" }}>
        <label style={field}>Funnel slug<input className="input" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="your-slug" /></label>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start" }}><div style={{ ...box, flex: 1 }}>{embed}</div><button className="btn-secondary" style={{ fontSize: "0.75rem" }} onClick={() => copy(embed)}>Copy</button></div>
        <p style={{ margin: 0, fontSize: "0.72rem", color: "var(--text-muted)" }}>The page passes its URL, UTMs, click ids and pixel cookies into the form, and pushes <code>cluvex_lead</code> to its dataLayer (and fires its own pixels with the same event id) when a lead is saved. To restrict which sites may frame funnel pages, set <code>EMBED_ALLOWED_ORIGINS</code> on the server.</p>
      </div>
    </>
  );
}

export function TrackingScreen() {
  const { data, error, reload } = useApi<Overview>("/api/control/tracking");
  const [editing, setEditing] = useState<Dest | "new" | null>(null);
  const run = async (body: object, ok: string) => { if (await act("/api/control/tracking", body, ok)) reload(); };
  const nameOf = (id: string) => data?.destinations.find((d) => d.id === id)?.name ?? "removed";
  return (
    <>
      <PageHead title="Lead tracking" subtitle="Every lead is stored on the server first, then sent to Meta, TikTok, Google Ads, Pinterest and Snapchat with the same event id the browser pixel uses. Reports here are visible to admins only.">
        <button className="btn-primary" onClick={() => setEditing("new")}>+ Add destination</button>
        <button className="btn-secondary" onClick={reload}>Refresh</button>
      </PageHead>
      {error ? <div className="card" role="alert">{error}</div> : null}
      {editing ? <DestinationForm initial={editing === "new" ? null : editing} onDone={() => { setEditing(null); reload(); }} /> : null}

      {data ? (
        <>
          <div style={{ display: "grid", gap: "0.75rem", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", marginBottom: "1rem" }}>
            <Metric label="Leads tracked" value={data.leads} />
            <Metric label="Sent to platforms" value={data.health.sent} />
            <Metric label="Failed" value={data.health.failed} tone={data.health.failed ? "var(--danger, #ef4444)" : undefined} hint={`${data.health.failureRate}% failure rate`} />
            <Metric label="Retrying" value={data.health.pending} hint={data.health.pending ? `oldest ${data.health.oldestPendingMinutes} min` : undefined} />
            <Metric label="Skipped" value={data.health.skipped} hint="no consent / no click id" />
          </div>

          <h3 style={{ margin: "1rem 0 0.5rem" }}>Destinations</h3>
          <DataTable head={["Name", "Platform", "Pixel / account", "Token", "Events", "Consent", "Status", ""]} empty={data.destinations.length === 0 ? "No destination yet. Add one to start sending server-side events." : undefined}>
            {data.destinations.map((d) => (
              <tr key={d.id}>
                <td style={tdStrong}>{d.name}</td><td style={td}>{PLATFORM_LABEL[d.platform]}</td><td style={td}>{d.pixelId}</td>
                <td style={td}>{d.hasToken ? "saved" : "missing"}</td><td style={td}>{d.eventName} / {d.wonEventName}</td>
                <td style={td}>{d.consentRule === "consent" ? "consent only" : "every lead"}</td>
                <td style={td}><span className={`badge ${d.enabled ? "badge-success" : "badge-neutral"}`}>{d.enabled ? "on" : "off"}</span></td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>
                  <button className="btn-secondary" style={{ fontSize: "0.75rem" }} onClick={() => void run({ action: "test-destination", id: d.id }, "Test event accepted.")}>Test</button>{" "}
                  <button className="btn-secondary" style={{ fontSize: "0.75rem" }} onClick={() => setEditing(d)}>Edit</button>{" "}
                  <button className="btn-secondary" style={{ fontSize: "0.75rem" }} onClick={async () => { if ((await confirmDialog(`Remove ${d.name}?`))) void run({ action: "delete-destination", id: d.id }, "Destination removed."); }}>Remove</button>
                </td>
              </tr>
            ))}
          </DataTable>

          <h3 style={{ margin: "1.5rem 0 0.5rem" }}>Match quality</h3>
          <div style={{ display: "grid", gap: "0.75rem", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
            <Metric label="Have an ad click id" value={`${data.quality.clickId}%`} hint="fbclid / gclid / ttclid / epik / ScCid" />
            <Metric label="Have browser ids" value={`${data.quality.browserId}%`} hint="_fbp / _fbc / _ttp" />
            <Metric label="Have email" value={`${data.quality.email}%`} />
            <Metric label="Have phone" value={`${data.quality.phone}%`} />
            <Metric label="Have campaign" value={`${data.quality.campaign}%`} hint="utm_campaign / cx_cid" />
          </div>
          <DataTable head={["Platform", "Sent", "Failed", "Retrying"]}>
            {data.health.byPlatform.map((p) => <tr key={p.platform}><td style={tdStrong}>{PLATFORM_LABEL[p.platform]}</td><td style={td}>{p.sent}</td><td style={td}>{p.failed}</td><td style={td}>{p.pending}</td></tr>)}
          </DataTable>

          <h3 style={{ margin: "1.5rem 0 0.5rem" }}>Which ad is working</h3>
          <DataTable head={["Source · campaign · ad · keyword", "Leads", "Won", "Won value"]} empty={data.attribution.length === 0 ? "No leads tracked yet." : undefined}>
            {data.attribution.map((a) => <tr key={a.source}><td style={tdStrong}>{a.source}</td><td style={td}>{a.leads}</td><td style={td}>{a.won}</td><td style={td}>{a.value ? a.value.toLocaleString("en-IN") : "—"}</td></tr>)}
          </DataTable>

          <h3 style={{ margin: "1.5rem 0 0.5rem" }}>Live event log</h3>
          <DataTable head={["When", "Event", "Source", "Page", "Signals", "Delivery", ""]} empty={data.recent.length === 0 ? "No events yet." : undefined}>
            {data.recent.map((e) => (
              <tr key={e.id}>
                <td style={td}>{fmtTime(e.at)}</td><td style={tdStrong} title={e.id}>{e.name}</td><td style={td}>{e.source}</td><td style={td}>{e.page || "—"}</td>
                <td style={td}>{[e.hasClickId && "click id", e.hasBrowserId && "browser id", e.hasEmail && "email"].filter(Boolean).join(", ") || "none"}</td>
                <td style={td}>
                  {e.deliveries.length === 0 ? "—" : e.deliveries.map((d) => <span key={d.destinationId} className={`badge ${tone(d.status)}`} style={{ marginRight: 4 }} title={d.error ?? `${nameOf(d.destinationId)} · ${d.attempts} attempt(s)`}>{PLATFORM_LABEL[d.platform].split(" ")[0]} {d.status}</span>)}
                </td>
                <td style={td}><button className="btn-secondary" style={{ fontSize: "0.75rem" }} onClick={() => void run({ action: "resend", eventId: e.id }, "Resent.")}>Resend</button></td>
              </tr>
            ))}
          </DataTable>
        </>
      ) : null}
      <UrlTools />
    </>
  );
}
