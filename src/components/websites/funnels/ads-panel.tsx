"use client";

// The funnel's "Ads tracking" tab: Pixel and Google tag IDs, which events to report, the consent banner and the settings to paste into the ads.

import { useCallback, useEffect, useState } from "react";
import { AD_URL_SETTINGS, type AdEvent, type Conversion } from "@/lib/websites/funnels/ads";
import type { AdsView } from "@/lib/websites/funnels/ads-save";
import type { ServerView } from "@/lib/websites/funnels/server-ads";

type View = AdsView & { server: ServerView };
type Meta = { token: string; testCode: string };
type Google = { key: string; customerId: string; loginCustomerId: string; leadAction: string; wonAction: string };

const label: React.CSSProperties = { display: "grid", gap: 4, fontSize: "0.78rem", fontWeight: 600, color: "var(--text-label)" };
const hint: React.CSSProperties = { margin: 0, fontSize: "0.76rem", color: "var(--text-muted)" };
const heading: React.CSSProperties = { margin: 0, fontSize: "0.95rem" };

const EVENTS: { key: AdEvent; title: string; meta: string; conversion?: Conversion }[] = [
  { key: "view", title: "Opens a step", meta: "ViewContent" },
  { key: "lead", title: "Sends a form", meta: "Lead", conversion: "lead" },
  { key: "demo", title: "Watches half the video, and 90%", meta: "DemoWatched50, DemoWatched90", conversion: "demo" },
  { key: "offer", title: "Presses the button under the video", meta: "OfferClick", conversion: "offer" },
];

function Copy({ title, text }: { title: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked: the text is selectable */ }
  };
  return (
    <div style={label}>
      {title}
      <div style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
        <code style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere", userSelect: "all", fontWeight: 400, fontSize: "0.74rem", padding: "0.4rem 0.55rem", borderRadius: 8, background: "var(--bg-elevated)", border: "1px solid var(--border)" }}>{text}</code>
        <button type="button" className="btn btn-secondary" aria-label={`Copy ${title}`} onClick={() => void copy()}>{copied ? "Copied" : "Copy"}</button>
      </div>
    </div>
  );
}

function Field({ title, value, onChange, placeholder, secret }: { title: string; value: string; onChange: (v: string) => void; placeholder?: string; secret?: boolean }) {
  return (
    <label style={label}>{title}
      <input className="input" type={secret ? "password" : "text"} autoComplete="off" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function AdsPanel({ funnelId }: { funnelId: string }) {
  const url = `/api/websites/funnels/${encodeURIComponent(funnelId)}/ads`;
  const [v, setV] = useState<View | null | undefined>(undefined);
  const [meta, setMeta] = useState<Meta>({ token: "", testCode: "" });
  const [google, setGoogle] = useState<Google>({ key: "", customerId: "", loginCustomerId: "", leadAction: "", wonAction: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ bad: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(url, { cache: "no-store" });
      const next = res.ok ? ((await res.json()) as View) : null;
      setV(next);
      if (!next) return;
      // Saved secrets never come back, so their boxes start empty.
      setMeta({ token: "", testCode: next.server.meta.testCode });
      const g = next.server.google;
      setGoogle({ key: "", customerId: g.customerId, loginCustomerId: g.loginCustomerId, leadAction: g.leadAction, wonAction: g.wonAction });
    } catch { setV(null); }
  }, [url]);
  useEffect(() => { void load(); }, [load]);

  if (v === undefined) return <p style={hint}>Loading…</p>;
  if (v === null) return <div className="card"><p style={{ margin: 0 }}>Ad tracking couldn&apos;t be loaded. Reload the page to try again.</p></div>;

  const set = (next: Partial<View>) => { setV({ ...v, ...next }); setMessage(null); };
  const send = async (body: unknown, done: (note?: string) => string) => {
    setBusy(true); setMessage(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = (await res.json().catch(() => ({}))) as { error?: string; note?: string };
      await load();
      setMessage(res.ok ? { bad: false, text: done(j.note) } : { bad: true, text: j.error ?? "Could not save." });
    } catch { setMessage({ bad: true, text: "Could not reach the server." }); }
    setBusy(false);
  };
  const save = () => send({ ...v, server: { meta, google } }, () => (v.published ? "Saved. It's live." : "Saved. It goes live when you publish the funnel."));
  const test = (platform: "meta" | "google") => send({ test: platform }, (note) => note ?? "The test was accepted.");
  const remove = (platform: "meta" | "google") => send({ ...v, server: { [platform]: { remove: true } } }, () => "Disconnected.");
  const actions = (platform: "meta" | "google") => (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void test(platform)}>Send a test</button>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void remove(platform)}>Disconnect</button>
    </div>
  );

  return (
    <form style={{ display: "grid", gap: "1rem", maxWidth: 760 }} onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="card" style={{ display: "grid", gap: 10 }}>
        <h2 style={heading}>Your ad accounts</h2>
        <label style={label}>Facebook (Meta) Pixel ID
          <input className="input" inputMode="numeric" placeholder="123456789012345" value={v.pixelId} onChange={(e) => set({ pixelId: e.target.value.replace(/\D/g, "") })} />
        </label>
        {v.handPixel ? <p style={hint}>This website already has a Pixel in its Tracking Code, so leave this empty.</p> : null}
        <label style={label}>Google Ads tag ID
          <input className="input" placeholder="AW-123456789" value={v.googleTagId} onChange={(e) => set({ googleTagId: e.target.value })} />
        </label>
      </div>

      <div className="card" style={{ display: "grid", gap: 10 }}>
        <h2 style={heading}>What to report</h2>
        <p style={hint}>Every step counts as a page view. For Google, paste the conversion label (the part after the slash) of each action you want counted.</p>
        {EVENTS.map((e) => (
          <div key={e.key} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <label style={{ flex: "1 1 260px", display: "flex", gap: 8, alignItems: "flex-start", fontSize: "0.85rem" }}>
              <input type="checkbox" checked={v.events[e.key]} onChange={(x) => set({ events: { ...v.events, [e.key]: x.target.checked } })} />
              <span>{e.title}<span style={{ display: "block", ...hint }}>Meta: {e.meta}</span></span>
            </label>
            {e.conversion ? (
              <input className="input" style={{ flex: "1 1 200px" }} aria-label={`Google conversion label: ${e.title}`} placeholder="Google conversion label" disabled={!v.events[e.key]} value={v.labels[e.conversion]} onChange={(x) => set({ labels: { ...v.labels, [e.conversion!]: x.target.value } })} />
            ) : null}
          </div>
        ))}
      </div>

      <div className="card" style={{ display: "grid", gap: 8 }}>
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: "0.85rem" }}>
          <input type="checkbox" checked={v.consent} onChange={(e) => set({ consent: e.target.checked })} />
          <span>Ask visitors before tracking them<span style={{ display: "block", ...hint }}>The Pixel, the Google tag and this website&apos;s custom tracking code wait until the visitor accepts. Your server sends nothing about them to Meta or Google either. It doesn&apos;t cover the video viewing record.</span></span>
        </label>
      </div>

      <div className="card" style={{ display: "grid", gap: 10 }}>
        <h2 style={heading}>Send from your server too (recommended)</h2>
        <p style={hint}>Ad blockers and iPhones stop some of what the browser sends. Your server repeats it, and each action is still counted once.</p>

        <h3 style={{ margin: 0, fontSize: "0.85rem" }}>Meta Conversions API{v.server.meta.saved ? " · connected" : ""}</h3>
        <Field secret title="Access token" placeholder={v.server.meta.saved ? "Saved. Paste a new one to replace it." : "From Events Manager, under Conversions API"} value={meta.token} onChange={(token) => setMeta({ ...meta, token })} />
        <Field title="Test event code (only while testing)" placeholder="TEST12345" value={meta.testCode} onChange={(testCode) => setMeta({ ...meta, testCode })} />
        <p style={hint}>Remove the test code when you finish testing, or Meta keeps treating your events as tests.</p>
        {v.server.meta.saved ? actions("meta") : null}

        <h3 style={{ margin: "0.5rem 0 0", fontSize: "0.85rem" }}>Google Ads conversions{v.server.google.saved ? " · connected" : ""}</h3>
        <p style={hint}>Uses a Google Cloud service account with the Data Manager API turned on. Add its email as a user of your Google Ads account.{v.server.google.email ? ` Saved account: ${v.server.google.email}` : ""}</p>
        <label style={label}>Service account key (JSON)
          <textarea className="input" rows={3} autoComplete="off" spellCheck={false} placeholder={v.server.google.saved ? "Saved. Paste a new key to replace it." : "Paste the whole key file"} value={google.key} onChange={(e) => setGoogle({ ...google, key: e.target.value })} />
        </label>
        <Field title="Google Ads customer ID" placeholder="123-456-7890" value={google.customerId} onChange={(customerId) => setGoogle({ ...google, customerId })} />
        <Field title="Manager account ID (only if you sign in through one)" value={google.loginCustomerId} onChange={(loginCustomerId) => setGoogle({ ...google, loginCustomerId })} />
        <Field title="Conversion action ID for a form" placeholder="The ctId number in the action's page address" value={google.leadAction} onChange={(leadAction) => setGoogle({ ...google, leadAction })} />
        <Field title="Conversion action ID for a won deal (optional)" value={google.wonAction} onChange={(wonAction) => setGoogle({ ...google, wonAction })} />
        {v.server.google.saved ? actions("google") : null}
      </div>

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        {message ? <span role={message.bad ? "alert" : "status"} style={{ fontSize: "0.8rem", color: message.bad ? "var(--danger, #EF4444)" : "var(--emerald-400, #34D399)" }}>{message.text}</span> : null}
      </div>

      {v.server.log.length ? (
        <div className="card" style={{ display: "grid", gap: 6, overflowX: "auto" }}>
          <h2 style={heading}>Sent by your server</h2>
          <table style={{ borderCollapse: "collapse", fontSize: "0.76rem", textAlign: "left" }}>
            <thead><tr>{["When", "To", "Event", "Result"].map((h) => <th key={h} style={{ padding: "4px 10px 4px 0", color: "var(--text-muted)" }}>{h}</th>)}</tr></thead>
            <tbody>
              {v.server.log.map((row, i) => (
                <tr key={i} style={{ borderTop: "1px solid var(--border)", verticalAlign: "top" }}>
                  <td style={{ padding: "4px 10px 4px 0", whiteSpace: "nowrap" }}>{new Date(row.at).toLocaleString()}</td>
                  <td style={{ padding: "4px 10px 4px 0" }}>{row.platform}</td>
                  <td style={{ padding: "4px 10px 4px 0" }}>{row.event}</td>
                  <td style={{ padding: "4px 0", overflowWrap: "anywhere" }}>{row.status}{row.note ? `: ${row.note}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="card" style={{ display: "grid", gap: 10 }}>
        <h2 style={heading}>Paste into your ads</h2>
        <p style={hint}>These put the source, campaign and ad on each lead in your CRM.</p>
        {v.link ? <Copy title="Ad destination link" text={`${window.location.origin}/go/${v.link}`} /> : <p style={hint}>Publish the funnel to get the link your ads should open.</p>}
        <Copy title="Meta Ads: URL parameters" text={AD_URL_SETTINGS.meta} />
        <Copy title="Google Ads: Final URL suffix (keep auto-tagging on)" text={AD_URL_SETTINGS.google} />
      </div>
    </form>
  );
}
