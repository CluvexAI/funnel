"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BuyCreditsButtons } from "@/components/credits/buy-credits";
import { CREDITS_CHANGED_EVENT, useCredits } from "@/components/credits/use-credits";
import { DASHBOARD_COLOURS } from "@/lib/dashboard-colour";
import { DEFAULT_ACCENT } from "@/lib/theme/schemes";
import { CLIENT_SCHEMES, clientSchemeById } from "@/lib/theme/client-picker";
import { confirmDialog, promptDialog } from "@/components/ui/dialogs";

// ─── Types (the public shapes the API returns) ──────────────────────────────

type Status = "trial" | "paid" | "renewal_soon" | "frozen" | "paused" | "archived" | "blocked";
interface Client {
  id: string; publicId: string; clientName: string; businessName: string; loginEmail: string; phone: string; city: string; category: string;
  pricePerYear: number | null; accent: string; internal?: string; poweredBy?: boolean; notes: string; tools: string[]; state: string; trialEndsAt: number; termEnd: number | null; accessExpiresAt: number | null;
  createdAt: number; status: Status; daysLeft: number; received: number; signedIn: boolean;
}
interface Overview { total: number; live: number; trial: number; renewalSoon: number; frozen: number; paused: number; paid: number; credits: number; yearCredits: number; trialDays: number; cities: string[]; categories: string[] }
interface Brand { slug: string; name: string; logoUrl: string; accent: string; tagline: string; bullets: string[]; whatsapp: string; phone: string; email: string; website: string; address?: string }
interface Tool { key: string; name: string; tagline: string; category: string; accent: string; status: string; locked: boolean }
interface Catalogue { categories: { key: string; name: string; blurb: string }[]; tools: Tool[]; businessCategories: string[] }

const STATUS_CHIPS: { key: string; label: string }[] = [
  { key: "all", label: "All" }, { key: "live", label: "Live" }, { key: "trial", label: "Free trial" }, { key: "paid", label: "Paid" },
  { key: "renewal_soon", label: "Renewal soon" }, { key: "frozen", label: "Frozen" }, { key: "blocked", label: "Blocked" }, { key: "paused", label: "Paused" },
];
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const day = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const ymd = (t: number) => new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

async function api<T = Record<string, unknown>>(url: string, method = "GET", body?: unknown): Promise<{ ok: boolean; error?: string; data: T }> {
  try {
    const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    const j = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
    return { ok: res.ok && j.ok !== false, error: j.error, data: j };
  } catch { return { ok: false, error: "Could not reach the server.", data: {} as T }; }
}

const field: React.CSSProperties = { width: "100%", boxSizing: "border-box" };
const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.3rem" };
const hint: React.CSSProperties = { fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.25rem" };
const pill = (on: boolean): React.CSSProperties => ({ padding: "0.3rem 0.8rem", borderRadius: 999, fontSize: "0.75rem", fontWeight: 700, cursor: "pointer", background: on ? "var(--accent-soft, transparent)" : "transparent", color: "var(--text-primary)", border: on ? "1px solid var(--accent)" : "1px solid var(--border)" });

/** `embedded`: shown as a tab of the Tool Library dashboard, which already has the page heading. */
export default function ToolLibrary({ embedded = false }: { embedded?: boolean } = {}) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [ov, setOv] = useState<Overview | null>(null);
  const [brand, setBrand] = useState<Brand | null>(null);
  const [cat, setCat] = useState<Catalogue | null>(null);
  const [origin, setOrigin] = useState("");
  const [q, setQ] = useState(""); const [fTool, setFTool] = useState(""); const [fCat, setFCat] = useState(""); const [fCity, setFCity] = useState(""); const [fStatus, setFStatus] = useState("all");
  const [editing, setEditing] = useState<Client | "new" | null>(null);
  const [brandOpen, setBrandOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const { info } = useCredits();

  useEffect(() => { setOrigin(window.location.origin); }, []);

  const load = useCallback(async () => {
    const o = await api<{ enabled?: boolean; overview?: Overview; brand?: Brand }>("/api/white-label/overview");
    if (!o.ok) { setEnabled(false); return; }
    if (!o.data.enabled) { setEnabled(false); return; }
    setEnabled(true); setOv(o.data.overview ?? null); setBrand(o.data.brand ?? null);
    const [c, t] = await Promise.all([api<{ clients?: Client[] }>("/api/white-label/clients"), api<Catalogue>("/api/white-label/tools")]);
    if (c.ok) setClients(c.data.clients ?? []);
    if (t.ok) setCat(t.data);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const flash = (m: string) => { setMsg(m); window.setTimeout(() => setMsg(""), 5000); };
  const loginUrl = brand ? `${origin}/login/${brand.slug}` : "";

  const shown = useMemo(() => clients.filter((c) => {
    const s = q.trim().toLowerCase();
    if (s && ![c.businessName, c.clientName, c.loginEmail, c.phone].some((x) => x.toLowerCase().includes(s))) return false;
    if (fTool && !c.tools.includes(fTool)) return false;
    if (fCat && c.category !== fCat) return false;
    if (fCity && c.city !== fCity) return false;
    if (fStatus === "live") return ["paid", "trial", "renewal_soon"].includes(c.status);
    if (fStatus !== "all") return c.status === fStatus;
    return c.status !== "archived";
  }), [clients, q, fTool, fCat, fCity, fStatus]);
  const count = (k: string) => clients.filter((c) => (k === "all" ? c.status !== "archived" : k === "live" ? ["paid", "trial", "renewal_soon"].includes(c.status) : c.status === k)).length;

  const act = async (c: Client, action: string, body?: unknown, ok?: string) => {
    const r = await api(`/api/white-label/clients/${c.id}/${action}`, "POST", body ?? {});
    flash(r.ok ? ok ?? "Done." : r.error ?? "Something went wrong.");
    if (r.ok) { await load(); if (action === "pay") window.dispatchEvent(new Event(CREDITS_CHANGED_EVENT)); }
    return r.ok;
  };
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); flash("Link copied."); } catch { flash(text); } };
  const share = async (text: string) => { if (navigator.share) { try { await navigator.share({ text }); return; } catch { /* cancelled */ } } await copy(text); };

  if (enabled === null) return <p style={{ color: "var(--text-muted)" }}>Loading…</p>;
  if (!enabled) return (
    <div className="card" style={{ maxWidth: 520 }}>
      <h2 className="page-title" style={{ fontSize: "1.3rem" }}>My Clients is locked</h2>
      <p style={{ color: "var(--text-muted)" }}>Give your clients their own branded login with only the tools you pick. It comes with the ₹59K plan. Ask support to switch it on for your account.</p>
      <a className="btn btn-primary" href="/support">Contact support</a>
    </div>
  );

  return (
    <>
      <div className="page-header" style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4 }}>
            <span className="badge badge-neutral" style={{ fontSize: "0.6rem", letterSpacing: "0.06em" }}>₹59K PARTNER</span>
            {embedded ? null : <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>Tool Library</span>}
          </div>
          {embedded ? null : <h1 className="page-title">My Clients</h1>}
          <p className="page-subtitle">Give each client their own login under your brand, with only the tools you choose.</p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn btn-secondary" onClick={() => setBrandOpen(true)}>My brand</button>
          <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>Add client</button>
        </div>
      </div>

      {msg ? <p role="status" style={{ background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, padding: "0.5rem 0.8rem", fontSize: "0.82rem" }}>{msg}</p> : null}

      <div className="card" style={{ marginBottom: "1rem", display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontSize: "0.8rem", fontWeight: 700 }}>Your clients&apos; login link</div>
          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Share with every client; they sign in with the email you added for them.</div>
          <code style={{ fontSize: "0.78rem", wordBreak: "break-all" }}>{loginUrl}</code>
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => copy(loginUrl)}>Copy link</button>
        <button type="button" className="btn btn-secondary" onClick={() => share(`Sign in to your ${brand?.name ?? ""} account: ${loginUrl}`)}>Share</button>
        <a className="btn btn-secondary" href={loginUrl} target="_blank" rel="noreferrer">Open</a>
      </div>

      {ov ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: "0.75rem", marginBottom: "1rem" }}>
          {[["Total clients", ov.total], ["Live now", ov.live], ["On free trial", ov.trial], ["Renewal soon", ov.renewalSoon], ["Frozen", ov.frozen]].map(([l, v]) => (
            <div key={String(l)} className="metric-card"><div className="metric-value">{v}</div><div className="metric-label">{l}</div></div>
          ))}
          <div className="metric-card">
            <div className="metric-value">{(info?.credits ?? ov.credits).toLocaleString("en-IN")}</div>
            <div className="metric-label">Credits balance</div>
            <div style={hint}>{ov.yearCredits.toLocaleString("en-IN")} credits per client / yr</div>
            <div style={{ marginTop: 6 }}><BuyCreditsButtons info={info} /></div>
          </div>
        </div>
      ) : null}

      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
        <input className="input" placeholder="Search business, name, email, phone" aria-label="Search clients" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 220 }} />
        <select className="input" aria-label="Any tool" value={fTool} onChange={(e) => setFTool(e.target.value)}><option value="">Any tool</option>{cat?.tools.filter((t) => t.status === "active").map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</select>
        <select className="input" aria-label="Any category" value={fCat} onChange={(e) => setFCat(e.target.value)}><option value="">Any category</option>{ov?.categories.map((c) => <option key={c}>{c}</option>)}</select>
        <select className="input" aria-label="Any city" value={fCity} onChange={(e) => setFCity(e.target.value)}><option value="">Any city</option>{ov?.cities.map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      <div role="group" aria-label="Status" style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginBottom: "1rem" }}>
        {STATUS_CHIPS.map((s) => <button key={s.key} type="button" aria-pressed={fStatus === s.key} style={pill(fStatus === s.key)} onClick={() => setFStatus(s.key)}>{s.label} {count(s.key)}</button>)}
      </div>

      {shown.length === 0 ? (
        <div className="card" style={{ textAlign: "center", color: "var(--text-muted)" }}>{clients.length === 0 ? "No clients yet. Add your first client to give them a branded login." : "No clients match these filters."}</div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(340px,1fr))", gap: "1rem" }}>
          {shown.map((c) => <ClientCard key={c.id} c={c} cat={cat} ov={ov} portal={`${loginUrl}/${c.publicId}`} onEdit={() => setEditing(c)} act={act} copy={copy} />)}
        </div>
      )}

      {editing && cat ? <ClientModal key={editing === "new" ? "new" : editing.id} client={editing === "new" ? null : editing} cat={cat} ov={ov} brandName={brand?.name ?? ""} brandInfo={brand} origin={origin} brandSlug={brand?.slug ?? ""} onClose={() => setEditing(null)} onSaved={async (m) => { setEditing(null); flash(m); await load(); }} /> : null}
      {brandOpen && brand ? <BrandModal brand={brand} onClose={() => setBrandOpen(false)} onSaved={async (b) => { setBrand(b); setBrandOpen(false); flash("Brand saved."); await load(); }} /> : null}
    </>
  );
}

// ─── Card ───────────────────────────────────────────────────────────────────

function ClientCard({ c, cat, ov, portal, onEdit, act, copy }: { c: Client; cat: Catalogue | null; ov: Overview | null; portal: string; onEdit: () => void; act: (c: Client, a: string, b?: unknown, ok?: string) => Promise<boolean>; copy: (t: string) => Promise<void> }) {
  const tools = c.tools.map((k) => cat?.tools.find((t) => t.key === k)).filter((t): t is Tool => !!t);
  const badge = c.status === "trial" ? `Free trial · ${Math.max(c.daysLeft, 0)} days left · then ${(ov?.yearCredits ?? 1500).toLocaleString("en-IN")} credits`
    : c.status === "paid" ? `Paid · renews ${c.termEnd ? day(c.termEnd) : ""}` : c.status === "renewal_soon" ? `Renewal soon · ${Math.max(c.daysLeft, 0)} days` : c.status === "frozen" ? "Frozen: not paid" : c.status === "blocked" ? "Blocked by the platform" : c.status === "paused" ? "Paused" : "Archived";
  const on = c.status !== "paused" && c.status !== "archived" && c.status !== "blocked";
  const [pay, setPay] = useState(false);
  const [rec, setRec] = useState({ amount: "", method: "", note: "" });
  const [mail, setMail] = useState<string | null>(null);

  return (
    <div className="card" style={{ display: "grid", gap: "0.6rem", alignContent: "start" }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <span aria-hidden style={{ width: 38, height: 38, borderRadius: 10, display: "grid", placeItems: "center", fontWeight: 800, background: "var(--accent-soft, var(--bg-elevated))", color: "var(--accent)" }}>{c.businessName.slice(0, 2).toUpperCase()}</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.businessName}</div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{c.clientName}</div>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.72rem", cursor: "pointer" }} title={on ? "Switch this account off" : "Switch this account on"}>
          <input type="checkbox" checked={on} disabled={c.status === "blocked"} onChange={() => act(c, on ? "pause" : "resume", {}, on ? "Account paused." : "Account switched on.")} /> {on ? "On" : "Off"}
        </label>
        <details style={{ position: "relative" }}>
          <summary style={{ cursor: "pointer", listStyle: "none", padding: "0 6px" }} aria-label="More actions">⋯</summary>
          <div style={{ position: "absolute", right: 0, zIndex: 5, background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, padding: 4, display: "grid", minWidth: 170 }}>
            <button type="button" className="btn btn-ghost" onClick={() => copy(portal)}>Copy login link</button>
            <button type="button" className="btn btn-ghost" onClick={() => act(c, "resend-welcome", {}, "Welcome message sent.")}>Resend welcome</button>
            <button type="button" className="btn btn-ghost" onClick={async () => { if ((await confirmDialog("Archive this client? They can no longer sign in. Their data is kept."))) void act(c, "archive", {}, "Client archived."); }}>Archive</button>
            <button type="button" className="btn btn-ghost" onClick={async () => { if ((await promptDialog(`Type the business name to delete it:\n${c.businessName}`)) === c.businessName) void act(c, "delete", {}, "Client deleted."); }}>Delete</button>
          </div>
        </details>
      </div>

      <span className="badge badge-neutral" style={{ fontSize: "0.68rem", justifySelf: "start", color: c.status === "frozen" ? "var(--danger, #EF4444)" : undefined }}>{badge}</span>

      <div style={{ fontSize: "0.78rem", display: "grid", gap: 2 }}>
        <div>
          {mail === null ? <>{c.loginEmail} <button type="button" aria-label="Change login email" className="btn btn-ghost" style={{ padding: "0 4px" }} onClick={() => setMail(c.loginEmail)}>✎</button></> : (
            <span style={{ display: "flex", gap: 4 }}>
              <input className="input" value={mail} onChange={(e) => setMail(e.target.value)} aria-label="New login email" style={{ flex: 1 }} />
              <button type="button" className="btn btn-primary" onClick={async () => { if ((await confirmDialog("This moves their login to the new email. Their work is kept.")) && await act(c, "email", { email: mail }, "Login email changed.")) setMail(null); }}>Save</button>
              <button type="button" className="btn btn-secondary" onClick={() => setMail(null)}>Cancel</button>
            </span>
          )}
        </div>
        <div style={{ color: "var(--text-muted)" }}>{c.phone}</div>
        <div style={{ color: "var(--text-muted)" }}>{c.city} · {c.category}</div>
        <div style={{ color: "var(--text-muted)" }}>{c.signedIn ? "Has signed in" : "Has not signed in yet"}</div>
      </div>

      <div style={{ display: "flex", gap: "1.5rem", fontSize: "0.72rem" }}>
        <div><div style={{ color: "var(--text-muted)", letterSpacing: "0.05em" }}>CREATED</div>{day(c.createdAt)}</div>
        <div><div style={{ color: "var(--text-muted)", letterSpacing: "0.05em" }}>EXPIRES</div>{c.accessExpiresAt ? day(c.accessExpiresAt) : "No end date"}</div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }} title={tools.map((t) => t.name).join(", ")}>
        {tools.slice(0, 4).map((t) => <span key={t.key} style={{ fontSize: "0.68rem", padding: "2px 8px", borderRadius: 999, background: `color-mix(in srgb, ${t.accent} 16%, transparent)`, color: t.accent }}>{t.name}</span>)}
        {tools.length > 4 ? <span style={{ fontSize: "0.68rem", color: "var(--text-muted)" }} title={tools.slice(4).map((t) => t.name).join(", ")}>+{tools.length - 4} more</span> : null}
        {tools.length === 0 ? <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>No tools yet</span> : null}
      </div>

      <div style={{ fontSize: "0.75rem", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span>YOU CHARGE {c.pricePerYear != null ? `${inr(c.pricePerYear)}/YR` : "—"} · Received {inr(c.received)}</span>
        <details>
          <summary style={{ cursor: "pointer", color: "var(--accent)" }}>record payment</summary>
          <div style={{ display: "grid", gap: 4, marginTop: 6 }}>
            <input className="input" inputMode="decimal" placeholder="Amount received (₹)" aria-label="Amount received" value={rec.amount} onChange={(e) => setRec({ ...rec, amount: e.target.value })} />
            <input className="input" placeholder="Method (UPI, cash…)" aria-label="Payment method" value={rec.method} onChange={(e) => setRec({ ...rec, method: e.target.value })} />
            <button type="button" className="btn btn-secondary" onClick={async () => { if (await act(c, "payments", rec, "Payment noted.")) setRec({ amount: "", method: "", note: "" }); }}>Save payment</button>
            <span style={hint}>For your own books. No money moves on the platform.</span>
          </div>
        </details>
      </div>

      <div style={{ fontSize: "0.72rem", display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ color: "var(--text-muted)" }}>Client portal link</span>
        <button type="button" className="btn btn-ghost" onClick={() => copy(portal)}>Copy</button>
        <a href={portal} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>Open</a>
      </div>

      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn btn-secondary" onClick={onEdit}>Edit</button>
        {pay ? (
          <button type="button" className="btn btn-primary" onClick={async () => { await act(c, "pay", {}, `Paid. ${c.businessName} is live for a year.`); setPay(false); }}>Confirm: {(ov?.yearCredits ?? 1500).toLocaleString("en-IN")} credits</button>
        ) : (
          <button type="button" className="btn btn-primary" disabled={c.status === "paused" || c.status === "archived"} onClick={() => setPay(true)}>Pay now</button>
        )}
        {pay ? <button type="button" className="btn btn-secondary" onClick={() => setPay(false)}>Cancel</button> : null}
      </div>
    </div>
  );
}

// ─── Add / Edit ─────────────────────────────────────────────────────────────

function Modal({ title, subtitle, onClose, footer, children }: { title: string; subtitle?: string; onClose: () => void; footer: React.ReactNode; children: React.ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={title} style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(0,0,0,0.6)", display: "grid", placeItems: "center", padding: "1rem" }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {/* One scroll region: the header and footer stay put, only the body scrolls. */}
      <div style={{ width: "min(640px,100%)", maxHeight: "92vh", display: "flex", flexDirection: "column", background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 14, overflow: "hidden" }}>
        <div style={{ padding: "1rem 1.25rem", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", gap: 8 }}>
          <div><h2 style={{ margin: 0, fontSize: "1.05rem" }}>{title}</h2>{subtitle ? <p style={{ margin: "2px 0 0", fontSize: "0.75rem", color: "var(--text-muted)" }}>{subtitle}</p> : null}</div>
          <button type="button" aria-label="Close" className="btn btn-ghost" onClick={onClose}>✕</button>
        </div>
        <div style={{ padding: "1rem 1.25rem", overflowY: "auto", flex: 1, minHeight: 0, display: "grid", gap: "0.9rem", alignContent: "start" }}>{children}</div>
        <div style={{ padding: "0.8rem 1.25rem", borderTop: "1px solid var(--border)", display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap" }}>{footer}</div>
      </div>
    </div>
  );
}

function ClientModal({ client, cat, ov, brandName, brandInfo, origin, brandSlug, onClose, onSaved }: { client: Client | null; cat: Catalogue; ov: Overview | null; brandName: string; brandInfo: Brand | null; origin: string; brandSlug: string; onClose: () => void; onSaved: (m: string) => Promise<void> }) {
  // A client that has never paid is on its free trial: its end date can be sooner than the 30 days, never later.
  const onTrial = client ? !client.termEnd : true;
  const trialLast = ymd(client ? client.trialEndsAt : Date.now() + (ov?.trialDays ?? 30) * 86_400_000);
  const [f, setF] = useState({
    clientName: client?.clientName ?? "", businessName: client?.businessName ?? "", loginEmail: client?.loginEmail ?? "", phone: client?.phone ?? "", city: client?.city ?? "",
    category: client?.category ?? "", pricePerYear: client?.pricePerYear != null ? String(client.pricePerYear) : "", accent: client?.accent ?? "", internal: client?.internal ?? "", poweredBy: client ? client.poweredBy !== false : true,
    expiry: client ? (client.accessExpiresAt ? ymd(client.accessExpiresAt) : "") : "", notes: client?.notes ?? "", tools: client?.tools ?? ([] as string[]),
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // The client's setup link: .../login/<your name>/<this>. It follows the business name until it is edited by hand.
  const slugOf = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
  const [linkName, setLinkName] = useState(client?.publicId ?? "");
  const [linkTouched, setLinkTouched] = useState(!!client);
  const shownLink = linkTouched ? linkName : slugOf(f.businessName);
  // The first part of the link is the reseller's own login name (shared by every client); it can be changed here too and is saved with the client.
  const [loginName, setLoginName] = useState(brandSlug);
  const cleanName = (v: string) => v.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 30);
  const loginBase = `${origin}/login/${loginName}`;
  // The "Powered by" details are the provider's own (My brand). They can be filled in or corrected right here and are saved with the client.
  const brandNow = { name: brandInfo?.name ?? "", address: brandInfo?.address ?? "", phone: brandInfo?.phone ?? "", whatsapp: brandInfo?.whatsapp ?? "", email: brandInfo?.email ?? "", website: brandInfo?.website ?? "" };
  const [pb, setPb] = useState(brandNow);
  const setP = (k: keyof typeof brandNow, v: string) => setPb((x) => ({ ...x, [k]: v }));
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const copyLink = async () => { const url = `${loginBase}/${shownLink}`; try { await navigator.clipboard.writeText(url); setErr(""); } catch { (await promptDialog("Copy this link", url)); } };
  const toggle = (k: string) => set("tools", f.tools.includes(k) ? f.tools.filter((x) => x !== k) : [...f.tools, k]);
  const group = (key: string) => cat.tools.filter((t) => t.category === key && t.status === "active" && !t.locked);

  const save = async () => {
    setBusy(true); setErr("");
    if (loginName !== brandSlug) {
      const b = await api("/api/white-label/brand", "PUT", { slug: loginName });
      if (!b.ok) { setBusy(false); setErr(b.error ?? "Could not change the login link name."); return; }
    }
    if (f.poweredBy) {
      const changed = (Object.keys(brandNow) as (keyof typeof brandNow)[]).filter((k) => pb[k].trim() !== brandNow[k].trim());
      if (changed.length) {
        if (pb.name.trim().length < 2) { setBusy(false); setErr("Enter your name or brand name for “Powered by”."); return; }
        if (pb.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(pb.email.trim())) { setBusy(false); setErr("Enter a valid email address for “Powered by”."); return; }
        if (pb.website.trim() && !/^https:\/\//i.test(pb.website.trim())) { setBusy(false); setErr("The website must start with https://"); return; }
        const r0 = await api("/api/white-label/brand", "PUT", Object.fromEntries(changed.map((k) => [k, pb[k].trim()])));
        if (!r0.ok) { setBusy(false); setErr(r0.error ?? "Could not save your “Powered by” details."); return; }
      }
    }
    const body = {
      clientName: f.clientName, businessName: f.businessName, phone: f.phone, city: f.city, category: f.category, pricePerYear: f.pricePerYear === "" ? null : Number(f.pricePerYear),
      accent: f.accent, internal: f.internal, poweredBy: f.poweredBy, notes: f.notes, tools: f.tools, linkName: shownLink.trim() || undefined, accessExpiresAt: f.expiry ? new Date(`${f.expiry}T23:59:59`).getTime() : null,
    };
    let r;
    if (!client) r = await api("/api/white-label/clients", "POST", { ...body, loginEmail: f.loginEmail });
    else {
      r = await api(`/api/white-label/clients/${client.id}`, "PATCH", body);
      if (r.ok && f.loginEmail.trim().toLowerCase() !== client.loginEmail) {
        if ((await confirmDialog("Changing the login email moves their login to the new email. Their work is kept."))) r = await api(`/api/white-label/clients/${client.id}/email`, "POST", { email: f.loginEmail });
      }
    }
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? "Could not save."); return; }
    await onSaved(client ? "Client saved." : "Client created. A welcome message with the login link is on its way.");
  };

  return (
    <Modal title={client ? "Edit client" : "Add client"} subtitle="They log in from your website with this email and see only the tools you pick." onClose={onClose}
      footer={<>
        <span style={{ marginRight: "auto", fontSize: "0.72rem", color: "var(--warning, #EAB308)" }}>Free for {ov?.trialDays ?? 30} days. After that, pay {(ov?.yearCredits ?? 1500).toLocaleString("en-IN")} credits per year to keep the account live.</span>
        {err ? <span role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.78rem", flexBasis: "100%" }}>{err}</span> : null}
        <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : client ? "Save changes" : "Create client account"}</button>
      </>}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
        <div><label style={lab} htmlFor="wl-cn">Client name</label><input id="wl-cn" className="input" style={field} value={f.clientName} onChange={(e) => set("clientName", e.target.value)} /></div>
        <div><label style={lab} htmlFor="wl-bn">Business name</label><input id="wl-bn" className="input" style={field} value={f.businessName} onChange={(e) => set("businessName", e.target.value)} /></div>
      </div>
      <div><label style={lab} htmlFor="wl-em">Login email</label><input id="wl-em" type="email" className="input" style={field} value={f.loginEmail} onChange={(e) => set("loginEmail", e.target.value)} />{client ? <p style={hint}>Changing it moves their login to the new email. Their work is kept.</p> : null}</div>
      <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "0.85rem 1rem", background: "var(--bg-elevated)" }}>
        <div style={{ fontWeight: 700, fontSize: "0.85rem" }}>🔗 Client setup link</div>
        <p style={{ ...hint, marginTop: 4 }}>Share this with the client. They sign in here with the email you added for them. You can change both parts of the link.</p>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginTop: 8 }}>
          <code style={{ fontSize: "0.74rem", color: "var(--text-muted)", wordBreak: "break-all" }}>{origin}/login/</code>
          <input aria-label="Your login link name" className="input" style={{ flex: 1, minWidth: 120 }} maxLength={30} value={loginName} placeholder="your-name"
            onChange={(e) => setLoginName(cleanName(e.target.value))} />
          <code style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>/</code>
          <input aria-label="Client link name" className="input" style={{ flex: 1, minWidth: 120 }} maxLength={30} value={linkTouched ? linkName : slugOf(f.businessName)} placeholder="client-name"
            onChange={(e) => { setLinkTouched(true); setLinkName(cleanName(e.target.value)); }} />
          <button type="button" className="btn btn-secondary" onClick={copyLink}>Copy</button>
        </div>
        {loginName !== brandSlug ? <p style={{ ...hint, color: "var(--warning, #EAB308)" }}>The first part is your own login name, shared by all your clients. Changing it changes every client&apos;s link, and the old links stop working.</p> : null}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
        <div><label style={lab} htmlFor="wl-ph">Phone</label><input id="wl-ph" inputMode="tel" className="input" style={field} value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+91 98310 12129" /></div>
        <div><label style={lab} htmlFor="wl-ci">City</label><input id="wl-ci" className="input" style={field} value={f.city} onChange={(e) => set("city", e.target.value)} list="wl-cities" /><datalist id="wl-cities">{ov?.cities.map((c) => <option key={c} value={c} />)}</datalist></div>
      </div>
      <div><label style={lab} htmlFor="wl-ca">Business category</label>
        <select id="wl-ca" className="input" style={field} value={f.category} onChange={(e) => set("category", e.target.value)}><option value="">Select a category</option>{cat.businessCategories.map((c) => <option key={c}>{c}</option>)}</select></div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
        <div><label style={lab} htmlFor="wl-pr">Your price per year (₹)</label><input id="wl-pr" inputMode="decimal" className="input" style={field} value={f.pricePerYear} onChange={(e) => set("pricePerYear", e.target.value.replace(/[^\d.]/g, ""))} placeholder="e.g. 19999" /><p style={hint}>What you charge this client. Collect it yourself.</p></div>
        <div><label style={lab} htmlFor="wl-ex">Account expiry date</label>
          <div style={{ display: "flex", gap: 6 }}><input id="wl-ex" type="date" className="input" style={{ flex: 1 }} min={ymd(Date.now() + 86_400_000)} max={onTrial ? trialLast : undefined} value={f.expiry} onChange={(e) => set("expiry", e.target.value)} /><button type="button" className="btn btn-secondary" onClick={() => set("expiry", "")}>Clear</button></div>
          <p style={hint}>{onTrial ? `A free trial lasts ${ov?.trialDays ?? 30} days (until ${day(new Date(trialLast).getTime())}) and can't be made longer. Pick an earlier day to end it sooner, or leave it empty. To keep the client longer, pay for the year.` : "Access stops after this day. Leave empty for no end date."}</p></div>
      </div>

      <div>
        <span style={lab}>Dashboard colour</span>
        <div role="group" aria-label="Dashboard colour" style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" aria-pressed={f.accent === ""} style={pill(f.accent === "")} onClick={() => set("accent", "")}>{brandName ? `${brandName} colour` : "My brand colour"}</button>
          {DASHBOARD_COLOURS.map((c) => <button key={c.key} type="button" title={c.label} aria-label={c.label} aria-pressed={f.accent === c.hex} onClick={() => set("accent", c.hex)} style={{ width: 28, height: 28, borderRadius: "50%", background: c.hex, border: "none", cursor: "pointer", outline: f.accent === c.hex ? "3px solid var(--text-primary)" : "none", outlineOffset: 2 }} />)}
        </div>
      </div>

      <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "0.85rem 1rem", background: "var(--bg-elevated)" }}>
        <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer" }}>
          <input type="checkbox" checked={f.poweredBy} onChange={(e) => set("poweredBy", e.target.checked)} style={{ marginTop: 3 }} />
          <span>
            <span style={{ fontWeight: 700, fontSize: "0.85rem" }}>Show &ldquo;Powered by&rdquo; on the client&apos;s dashboard</span>
            <span style={{ display: "block", ...hint }}>Your name, address, phone, email and website appear on their dashboard, so they know who to contact for more assistance.</span>
          </span>
        </label>
        {f.poweredBy ? (
          <div style={{ marginTop: 10 }} aria-label="What the client will see">
            <p style={{ ...hint, marginTop: 0 }}>This is what the client will see. Fill in or change anything here; it is saved to <strong>My brand</strong> when you save the client.</p>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
              <div style={{ gridColumn: "1 / -1" }}><label style={lab} htmlFor="pb-n">Name</label><input id="pb-n" className="input" style={field} maxLength={60} value={pb.name} onChange={(e) => setP("name", e.target.value)} placeholder="Your name or brand" /></div>
              <div style={{ gridColumn: "1 / -1" }}><label style={lab} htmlFor="pb-a">Address</label><textarea id="pb-a" className="input" style={{ ...field, minHeight: 56 }} maxLength={200} value={pb.address} onChange={(e) => setP("address", e.target.value)} placeholder="Street, city, state, PIN" /></div>
              <div><label style={lab} htmlFor="pb-p">Phone</label><input id="pb-p" className="input" style={field} inputMode="tel" value={pb.phone} onChange={(e) => setP("phone", e.target.value)} placeholder="+91 98310 12129" /></div>
              <div><label style={lab} htmlFor="pb-w">WhatsApp</label><input id="pb-w" className="input" style={field} inputMode="tel" value={pb.whatsapp} onChange={(e) => setP("whatsapp", e.target.value)} placeholder="+91 98310 12129" /></div>
              <div><label style={lab} htmlFor="pb-e">Email</label><input id="pb-e" className="input" style={field} type="email" value={pb.email} onChange={(e) => setP("email", e.target.value)} placeholder="you@business.com" /></div>
              <div><label style={lab} htmlFor="pb-u">Website</label><input id="pb-u" className="input" style={field} value={pb.website} onChange={(e) => setP("website", e.target.value)} placeholder="https://" /></div>
            </div>
            {!pb.address.trim() && !pb.phone.trim() && !pb.email.trim() ? <p style={{ ...hint, color: "var(--warning, #EAB308)" }}>Add at least a phone number or an email so clients can reach you.</p> : null}
          </div>
        ) : null}
      </div>

      <div>
        <span style={lab}>Dashboard internal colour</span>
        <p style={{ ...hint, marginTop: 0 }}>The colours inside the client&apos;s dashboard: the page, the cards, the menu and the text. It changes when they next open or refresh their dashboard.</p>
        <div role="radiogroup" aria-label="Dashboard internal colour" style={{ display: "grid", gap: 10, maxHeight: 360, overflowY: "auto", paddingRight: 4 }}>
          {[
            { label: "", list: [{ id: "", name: "Platform default", base: "#0A0A0F", panel: "#111114", elevated: "#18181E", border: "#26262E", text: "#F4F4F8", text2: "#A1A1AA", mode: "dark" as const }] },
            { label: `Dark (${CLIENT_SCHEMES.filter((s) => s.mode === "dark").length})`, list: CLIENT_SCHEMES.filter((s) => s.mode === "dark") },
            { label: `Light (${CLIENT_SCHEMES.filter((s) => s.mode === "light").length})`, list: CLIENT_SCHEMES.filter((s) => s.mode === "light") },
          ].map((g) => (
            <div key={g.label || "default"}>
              {g.label ? <div style={{ fontSize: "0.7rem", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--text-muted)", margin: "2px 0 6px" }}>{g.label}</div> : null}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(112px,1fr))", gap: 8 }}>
                {g.list.map((s) => {
                  const on = f.internal === s.id;
                  const dot = f.accent || DEFAULT_ACCENT;
                  return (
                    <button key={s.id || "default"} type="button" role="radio" aria-checked={on} aria-label={s.name} onClick={() => set("internal", s.id)}
                      style={{ textAlign: "left", padding: 6, borderRadius: 10, cursor: "pointer", background: "var(--bg-elevated)", border: on ? "2px solid var(--accent)" : "1px solid var(--border)", color: "var(--text-primary)" }}>
                      <span aria-hidden style={{ display: "grid", gridTemplateColumns: "22px 1fr", height: 44, borderRadius: 6, overflow: "hidden", border: `1px solid ${s.border}`, background: s.base }}>
                        <span style={{ background: s.panel, borderRight: `1px solid ${s.border}` }} />
                        <span style={{ padding: 5, display: "grid", gap: 3, alignContent: "start" }}>
                          <span style={{ height: 6, width: "60%", borderRadius: 3, background: s.text }} />
                          <span style={{ height: 14, borderRadius: 3, background: s.panel, border: `1px solid ${s.border}`, display: "flex", alignItems: "center", paddingLeft: 3 }}><span style={{ width: 8, height: 8, borderRadius: "50%", background: dot }} /></span>
                        </span>
                      </span>
                      <span style={{ display: "block", marginTop: 4, fontSize: "0.7rem", fontWeight: 600 }}>{s.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        {f.internal && !clientSchemeById(f.internal) ? <p style={{ ...hint, color: "var(--warning, #EAB308)" }}>That colour is no longer available. Pick another.</p> : null}
      </div>

      <div>
        <span style={lab}>Tools this client gets</span>
        {f.tools.length === 0 ? <p style={{ ...hint, color: "var(--warning, #EAB308)" }}>No tools picked yet. The client will see an empty dashboard.</p> : null}
        {cat.categories.map((g) => {
          const list = group(g.key);
          const all = list.length > 0 && list.every((t) => f.tools.includes(t.key));
          return (
            <div key={g.key} style={{ marginBottom: "0.8rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <div><strong style={{ fontSize: "0.82rem" }}>{g.name}</strong> <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{g.blurb}</span></div>
                <button type="button" className="btn btn-ghost" disabled={list.length === 0} onClick={() => set("tools", all ? f.tools.filter((k) => !list.some((t) => t.key === k)) : [...new Set([...f.tools, ...list.map((t) => t.key)])])}>{all ? "Clear" : "Select all"}</button>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(150px,1fr))", gap: 6, marginTop: 4 }}>
                {cat.tools.filter((t) => t.category === g.key).map((t) => {
                  const on = f.tools.includes(t.key); const off = t.status !== "active" || t.locked;
                  return (
                    <button key={t.key} type="button" disabled={off} aria-pressed={on} onClick={() => toggle(t.key)} title={t.status !== "active" ? "Coming soon" : t.locked ? "Not included in your account" : t.tagline}
                      style={{ textAlign: "left", padding: "0.5rem 0.6rem", borderRadius: 10, cursor: off ? "not-allowed" : "pointer", opacity: off ? 0.5 : 1, background: on ? `color-mix(in srgb, ${t.accent} 16%, transparent)` : "transparent", border: on ? `1px solid ${t.accent}` : "1px solid var(--border)", color: "var(--text-primary)" }}>
                      <div style={{ fontSize: "0.8rem", fontWeight: 700 }}>{t.name}</div>
                      <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>{t.status !== "active" ? "Coming soon" : t.locked ? "Not in your plan" : t.tagline}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div><label style={lab} htmlFor="wl-no">Private notes</label><textarea id="wl-no" className="input" style={{ ...field, minHeight: 64 }} maxLength={1000} value={f.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Paid ₹19,999 by UPI on 12 Nov" /><p style={hint}>Only you see these notes.</p></div>
    </Modal>
  );
}

// ─── My brand ───────────────────────────────────────────────────────────────

function BrandModal({ brand, onClose, onSaved }: { brand: Brand; onClose: () => void; onSaved: (b: Brand) => Promise<void> }) {
  const [b, setB] = useState({ ...brand, bullets: [...brand.bullets, "", "", ""].slice(0, 3) });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = <K extends keyof typeof b>(k: K, v: (typeof b)[K]) => setB((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true); setErr("");
    const r = await api<{ brand?: Brand }>("/api/white-label/brand", "PUT", { ...b, bullets: b.bullets.filter(Boolean) });
    setBusy(false);
    if (!r.ok || !r.data.brand) { setErr(r.error ?? "Could not save."); return; }
    await onSaved(r.data.brand);
  };
  return (
    <Modal title="My brand" subtitle="What your clients see on their login page and dashboard." onClose={onClose}
      footer={<>{err ? <span role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.78rem", marginRight: "auto" }}>{err}</span> : null}<button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save brand"}</button></>}>
      <div><label style={lab} htmlFor="wb-n">Brand name</label><input id="wb-n" className="input" style={field} value={b.name} maxLength={60} onChange={(e) => set("name", e.target.value)} /></div>
      <div><label style={lab} htmlFor="wb-s">Login link name</label><input id="wb-s" className="input" style={field} value={b.slug} maxLength={30} onChange={(e) => set("slug", e.target.value.toLowerCase())} /><p style={hint}>Your clients&apos; link ends with /login/{b.slug}</p></div>
      <div><label style={lab} htmlFor="wb-l">Logo link (https)</label><input id="wb-l" className="input" style={field} value={b.logoUrl} onChange={(e) => set("logoUrl", e.target.value)} placeholder="https://…" /></div>
      <div><label style={lab} htmlFor="wb-t">Welcome line</label><input id="wb-t" className="input" style={field} value={b.tagline} maxLength={140} onChange={(e) => set("tagline", e.target.value)} /></div>
      <div><span style={lab}>Three short benefits</span>{b.bullets.map((v, i) => <input key={i} className="input" aria-label={`Benefit ${i + 1}`} style={{ ...field, marginBottom: 6 }} value={v} maxLength={80} onChange={(e) => set("bullets", b.bullets.map((x, j) => (j === i ? e.target.value : x)))} />)}</div>
      <div>
        <span style={lab}>Dashboard colour for your clients</span>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
          <button type="button" aria-pressed={b.accent === ""} style={pill(b.accent === "")} onClick={() => set("accent", "")}>Default</button>
          {DASHBOARD_COLOURS.map((c) => <button key={c.key} type="button" title={c.label} aria-label={c.label} aria-pressed={b.accent === c.hex} onClick={() => set("accent", c.hex)} style={{ width: 28, height: 28, borderRadius: "50%", background: c.hex, border: "none", cursor: "pointer", outline: b.accent === c.hex ? "3px solid var(--text-primary)" : "none", outlineOffset: 2 }} />)}
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
        <div><label style={lab} htmlFor="wb-w">WhatsApp number</label><input id="wb-w" className="input" style={field} inputMode="tel" value={b.whatsapp} onChange={(e) => set("whatsapp", e.target.value)} /></div>
        <div><label style={lab} htmlFor="wb-p">Phone</label><input id="wb-p" className="input" style={field} inputMode="tel" value={b.phone} onChange={(e) => set("phone", e.target.value)} /></div>
        <div><label style={lab} htmlFor="wb-e">Email</label><input id="wb-e" className="input" style={field} type="email" value={b.email} onChange={(e) => set("email", e.target.value)} /></div>
        <div><label style={lab} htmlFor="wb-u">Website (https)</label><input id="wb-u" className="input" style={field} value={b.website} onChange={(e) => set("website", e.target.value)} placeholder="https://" /></div>
      </div>
      <div><label style={lab} htmlFor="wb-a">Address</label><textarea id="wb-a" className="input" style={{ ...field, minHeight: 64 }} maxLength={200} value={b.address ?? ""} onChange={(e) => set("address", e.target.value)} placeholder="Street, city, state, PIN" /><p style={hint}>Shown to clients in &ldquo;Powered by&rdquo; on their dashboard.</p></div>
    </Modal>
  );
}
