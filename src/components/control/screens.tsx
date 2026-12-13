"use client";

import { useState } from "react";
import { DataTable, PageHead, StatusBadge, act, askNumber, askReason, fmtDate, fmtTime, td, tdStrong, useApi } from "./ui";
import { confirmDialog, promptDialog } from "@/components/ui/dialogs";

const Owner = ({ owner, held }: { owner: string; held: "paused" | "blocked" | null }) => (
  <span>{owner} {held ? <StatusBadge value={held} /> : null}</span>
);
const btn = { fontSize: "0.72rem", padding: "0.25rem 0.6rem" } as const;

// ─── Client portals ─────────────────────────────────────────────────────────

interface PortalRow {
  id: string; name: string; slug: string; status: string; createdAt: number; ws: string; owner: string; held: "paused" | "blocked" | null;
  billing: { state: "paid" | "due" | "frozen" | "cancelled"; creditsAmount: number; termEnd: number; graceEndsAt: number | null } | null;
}

export function PortalsScreen() {
  const [reseller, setReseller] = useState("");
  const { data, error, reload } = useApi<{ portals: PortalRow[] }>(`/api/control/portals${reseller ? `?reseller=${encodeURIComponent(reseller)}` : ""}`);
  const accounts = useApi<{ accounts: { resellerId: string; name: string }[] }>("/api/control/accounts");
  const go = async (id: string, action: string, body: object = {}) => {
    const reason = await askReason(`${action} this portal`, false);
    if (reason !== null && (await act("/api/control/portals", { id, action, reason, ...body }, "Done."))) reload();
  };
  // Payment: a portal blocks itself when its grace days or paid year run out unpaid. Unblock it / give it more days / block it / mark a year paid.
  const days = async (p: PortalRow, unblock: boolean) => {
    const d = await askNumber(unblock ? "Unblock" : "Give more days", unblock ? "Give this blocked portal how many days? It works again at once." : "Give this portal how many more days from now?", 7);
    if (d && d > 0) await go(p.id, unblock ? "unblock" : "extend", { days: d });
  };
  return (
    <>
      <PageHead title="Client Portals" subtitle="Every portal from every reseller. A portal blocks itself when its 30 grace days or paid year run out unpaid: unblock it, give it more days, block it or mark it paid here. Or pause, resume or archive it." />
      <select className="input" value={reseller} onChange={(e) => setReseller(e.target.value)} style={{ maxWidth: 280, marginBottom: "1rem" }} aria-label="Filter by reseller">
        <option value="">All resellers</option><option value="company">Company</option>
        {accounts.data?.accounts.map((a) => <option key={a.resellerId} value={a.resellerId}>{a.name}</option>)}
      </select>
      {error ? <div className="card" role="alert">{error}</div> : null}
      <DataTable head={["Portal", "Owner", "Status", "Payment", "Created", ""]} empty={data && data.portals.length === 0 ? "No portals." : undefined}>
        {data?.portals.map((p) => (
          <tr key={p.id}>
            <td style={tdStrong}>{p.name}<div style={{ fontWeight: 400, fontSize: "0.72rem", color: "var(--text-muted)" }}>/{p.slug}</div></td>
            <td style={td}><Owner owner={p.owner} held={p.held} /></td>
            <td style={td}><StatusBadge value={p.status} /></td>
            <td style={td}>
              {p.billing ? (
                <>
                  <StatusBadge value={p.billing.state === "frozen" ? "blocked" : p.billing.state === "due" ? "due" : "paid"} />
                  <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
                    {p.billing.state === "frozen" ? "unpaid, blocked automatically" : p.billing.state === "due" ? `pay by ${fmtDate(p.billing.graceEndsAt)}` : `paid to ${fmtDate(p.billing.termEnd)}`}
                  </div>
                </>
              ) : "—"}
            </td>
            <td style={td}>{fmtDate(p.createdAt)}</td>
            <td style={{ ...td, whiteSpace: "nowrap" }}>
              <a className="btn-ghost" style={btn} href={`/shop/${p.slug}`} target="_blank" rel="noreferrer">Open</a>{" "}
              {p.billing?.state === "frozen" ? <button className="btn-primary" style={btn} onClick={() => void days(p, true)}>Unblock</button> : null}{" "}
              {p.billing && p.billing.state !== "paid" ? <button className="btn-secondary" style={btn} onClick={() => void days(p, false)}>Give more days</button> : null}{" "}
              {p.billing && p.billing.state !== "paid" ? <button className="btn-secondary" style={btn} onClick={() => void go(p.id, "mark-paid")}>Mark paid</button> : null}{" "}
              {p.billing && p.billing.state !== "frozen" ? <button className="btn-ghost" style={{ ...btn, color: "var(--red-400)" }} onClick={() => void go(p.id, "block")}>Block</button> : null}{" "}
              {p.status === "paused" ? <button className="btn-secondary" style={btn} onClick={() => go(p.id, "resume")}>Resume</button> : <button className="btn-secondary" style={btn} onClick={() => go(p.id, "pause")}>Pause</button>}{" "}
              {p.status === "archived" ? <button className="btn-secondary" style={btn} onClick={() => go(p.id, "restore")}>Restore</button> : <button className="btn-ghost" style={btn} onClick={() => go(p.id, "archive")}>Archive</button>}
            </td>
          </tr>
        ))}
      </DataTable>
    </>
  );
}

// ─── Link in Bio domains ────────────────────────────────────────────────────

interface DomainRow { ws: string; pageId: string; page: string; slug: string; hostname: string; published: boolean; method: string; status: string; ssl: string; state: string; suspended: boolean; lastCheckedAt: number | null; failedChecks: number; owner: string; cap: number }

interface DnsStatus { configured: boolean; source: "server" | "admin" | "none"; accountLast4: string; savedAt: number | null; savedBy: string }

/** "Change name servers" (main domains) needs a DNS provider. Server settings win; otherwise an admin saves the Cloudflare token here. */
function DnsProviderCard() {
  const { data, reload } = useApi<{ status: DnsStatus }>("/api/control/dns-provider");
  const [token, setToken] = useState("");
  const [accountId, setAccountId] = useState("");
  const [busy, setBusy] = useState(false);
  const s = data?.status;
  const save = async () => {
    setBusy(true);
    const ok = await act("/api/control/dns-provider", { action: "save", token, accountId }, "Saved. Main-domain connection is on.");
    setBusy(false);
    if (ok) { setToken(""); setAccountId(""); reload(); }
  };
  const clear = async () => {
    if (!(await confirmDialog("Remove the saved DNS provider? Main-domain connection turns off (domains already connected keep working until they are re-checked)."))) return;
    if (await act("/api/control/dns-provider", { action: "clear" }, "Removed.")) reload();
  };
  return (
    <div className="card" style={{ marginBottom: "1rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <strong>Main domains (name servers)</strong>
        {s ? <StatusBadge value={s.configured ? "active" : "paused"} /> : null}
        <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
          {!s ? "" : s.source === "server" ? `On, from the server settings (account …${s.accountLast4}).` : s.source === "admin" ? `On, saved here by ${s.savedBy || "an admin"}${s.savedAt ? ` on ${fmtDate(s.savedAt)}` : ""} (account …${s.accountLast4}).` : "Off. Resellers can only connect subdomains with DNS records."}
        </span>
      </div>
      {s?.source === "server" ? null : (
        <>
          <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", margin: "0.6rem 0" }}>
            Lets a reseller connect a main domain like brand.com by changing its name servers. It uses Cloudflare: create an API token with <strong>Zone → Zone → Edit</strong> and <strong>Zone → DNS → Edit</strong>, then paste it and your account id. The token is checked with Cloudflare, kept encrypted, and never shown again.
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
            <label style={{ flex: "1 1 260px", fontSize: "0.74rem" }}>Cloudflare API token<input className="input" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} style={{ width: "100%", boxSizing: "border-box", marginTop: 4 }} /></label>
            <label style={{ flex: "1 1 260px", fontSize: "0.74rem" }}>Cloudflare account id<input className="input" autoComplete="off" value={accountId} onChange={(e) => setAccountId(e.target.value)} placeholder="32 letters and numbers" style={{ width: "100%", boxSizing: "border-box", marginTop: 4 }} /></label>
            <button className="btn-primary" style={btn} disabled={busy || !token.trim() || !accountId.trim()} onClick={save}>{busy ? "Checking…" : s?.configured ? "Replace" : "Save and turn on"}</button>
            {s?.source === "admin" ? <button className="btn-ghost" style={btn} onClick={clear}>Remove</button> : null}
          </div>
        </>
      )}
    </div>
  );
}

export function DomainsScreen() {
  const { data, error, reload } = useApi<{ domains: DomainRow[] }>("/api/control/domains");
  const go = async (d: DomainRow, action: string) => {
    const reason = await askReason(`${action} ${d.hostname}`, false);
    if (reason !== null && (await act("/api/control/domains", { ws: d.ws, pageId: d.pageId, action, reason }, "Done."))) reload();
  };
  const cap = async (d: DomainRow) => {
    const v = (await promptDialog(`How many domains may ${d.owner} connect?`, String(d.cap || 3)));
    if (v !== null && (await act("/api/control/domains", { ws: d.ws, action: "cap", cap: Number(v) }, "Limit saved."))) reload();
  };
  return (
    <>
      <PageHead title="Domains" subtitle="Every custom domain connected to a Link in Bio page or a website. Re-check DNS, mark HTTPS active, pause or remove one." />
      <DnsProviderCard />
      {error ? <div className="card" role="alert">{error}</div> : null}
      <DataTable head={["Domain", "Owner", "DNS", "HTTPS", "Last check", ""]} empty={data && data.domains.length === 0 ? "No domains connected yet." : undefined}>
        {data?.domains.map((d) => (
          <tr key={d.pageId}>
            <td style={tdStrong}>{d.hostname}<div style={{ fontWeight: 400, fontSize: "0.72rem", color: "var(--text-muted)" }}>{d.page} · /bio/{d.slug} · {d.published ? "published" : "draft"} · {d.method === "nameservers" ? "name servers" : "DNS records"}</div></td>
            <td style={td}>{d.owner}</td>
            <td style={td}><StatusBadge value={d.suspended ? "paused" : d.status} />{d.failedChecks ? <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{d.failedChecks} missed</div> : null}</td>
            <td style={td}><StatusBadge value={d.ssl} /></td>
            <td style={td}>{d.lastCheckedAt ? fmtDate(d.lastCheckedAt) : "Never"}</td>
            <td style={{ ...td, whiteSpace: "nowrap" }}>
              <button className="btn-secondary" style={btn} onClick={() => go(d, "recheck")}>Re-check</button>{" "}
              {d.status !== "pending" && d.ssl !== "active" ? <><button className="btn-secondary" style={btn} onClick={() => go(d, "ssl-active")}>Mark HTTPS active</button>{" "}</> : null}
              {d.suspended ? <button className="btn-secondary" style={btn} onClick={() => go(d, "resume")}>Resume</button> : <button className="btn-secondary" style={btn} onClick={() => go(d, "suspend")}>Pause</button>}{" "}
              <button className="btn-ghost" style={btn} onClick={() => cap(d)}>Limit</button>{" "}
              <button className="btn-ghost" style={btn} onClick={() => go(d, "remove")}>Remove</button>
            </td>
          </tr>
        ))}
      </DataTable>
    </>
  );
}

// ─── Courses ────────────────────────────────────────────────────────────────

interface AcademyRow { id: string; name: string; slug: string; status: string; courseCount: number; enrollmentCount: number; studentCount: number; ws: string; owner: string; held: "paused" | "blocked" | null }

export function CoursesScreen() {
  const { data, error, reload } = useApi<{ academies: AcademyRow[] }>("/api/control/courses");
  const go = async (a: AcademyRow, action: "unpublish" | "publish") => {
    const reason = await askReason(`${action} "${a.name}"`, false);
    if (reason !== null && (await act("/api/control/courses", { id: a.id, ws: a.ws, action, reason }, "Done."))) reload();
  };
  return (
    <>
      <PageHead title="Courses" subtitle="Every academy with its owner and student count. Counts only; student details stay private." />
      {error ? <div className="card" role="alert">{error}</div> : null}
      <DataTable head={["Academy", "Owner", "Status", "Courses", "Students", ""]} empty={data && data.academies.length === 0 ? "No academies yet." : undefined}>
        {data?.academies.map((a) => (
          <tr key={a.id}>
            <td style={tdStrong}>{a.name}<div style={{ fontWeight: 400, fontSize: "0.72rem", color: "var(--text-muted)" }}>/c/{a.slug}</div></td>
            <td style={td}><Owner owner={a.owner} held={a.held} /></td>
            <td style={td}><StatusBadge value={a.status} /></td>
            <td style={td}>{a.courseCount}</td><td style={td}>{a.studentCount}</td>
            <td style={td}>{a.status === "live" ? <button className="btn-secondary" style={btn} onClick={() => go(a, "unpublish")}>Unpublish</button> : <button className="btn-secondary" style={btn} onClick={() => go(a, "publish")}>Publish</button>}</td>
          </tr>
        ))}
      </DataTable>
    </>
  );
}

// ─── Webinars ───────────────────────────────────────────────────────────────

interface WebinarRow { id: string; title: string; slug: string; status: string; registrations: number; views: number; ws: string; owner: string; held: "paused" | "blocked" | null }

export function WebinarsScreen() {
  const { data, error, reload } = useApi<{ webinars: WebinarRow[] }>("/api/control/webinars");
  const go = async (w: WebinarRow, action: "pause" | "resume") => {
    const reason = await askReason(`${action} "${w.title}"`, false);
    if (reason !== null && (await act("/api/control/webinars", { id: w.id, ws: w.ws, action, reason }, "Done."))) reload();
  };
  return (
    <>
      <PageHead title="Webinars" subtitle="Every evergreen webinar with its owner and registrations." />
      {error ? <div className="card" role="alert">{error}</div> : null}
      <DataTable head={["Webinar", "Owner", "Status", "Views", "Registrations", ""]} empty={data && data.webinars.length === 0 ? "No webinars yet." : undefined}>
        {data?.webinars.map((w) => (
          <tr key={w.id}>
            <td style={tdStrong}>{w.title || "Untitled"}<div style={{ fontWeight: 400, fontSize: "0.72rem", color: "var(--text-muted)" }}>/w/{w.slug}</div></td>
            <td style={td}><Owner owner={w.owner} held={w.held} /></td>
            <td style={td}><StatusBadge value={w.status} /></td>
            <td style={td}>{w.views}</td><td style={td}>{w.registrations}</td>
            <td style={td}>{w.status === "live" ? <button className="btn-secondary" style={btn} onClick={() => go(w, "pause")}>Pause</button> : <button className="btn-secondary" style={btn} onClick={() => go(w, "resume")}>Resume</button>}</td>
          </tr>
        ))}
      </DataTable>
    </>
  );
}

// ─── Apps and tools ─────────────────────────────────────────────────────────

interface ToolOwner { ws: string; owner: string; held: "paused" | "blocked" | null; leadMagnetPages: number; builderPages: number; bioPages: number; calendars: number; bookings: number; audits: number; payLinks: number; pipelines: number; leads: number }
interface BioPage { id: string; name: string; slug: string; published: boolean }

export function ToolsScreen() {
  const { data, error } = useApi<{ owners: ToolOwner[] }>("/api/control/tools");
  const [bioOf, setBioOf] = useState<ToolOwner | null>(null);
  const bio = useApi<{ pages: BioPage[] }>(bioOf ? `/api/control/tools?bio=${encodeURIComponent(bioOf.ws || "company")}` : null);
  const go = async (p: BioPage, action: "unpublish" | "remove") => {
    const reason = await askReason(`${action} "${p.name}"`, false);
    if (reason !== null && bioOf && (await act("/api/control/tools", { ws: bioOf.ws, id: p.id, action, reason }, "Done."))) bio.reload();
  };
  return (
    <>
      <PageHead title="Apps and tools" subtitle="Records per owner for lead magnets, link in bio, booking, AI audits, pay links and the pipeline. Counts only." />
      {error ? <div className="card" role="alert">{error}</div> : null}
      <DataTable head={["Owner", "Lead magnets", "Builder pages", "Link in bio", "Calendars", "Bookings", "AI audits", "Pay links", "Leads", ""]}>
        {data?.owners.map((o) => (
          <tr key={o.ws || "company"}>
            <td style={tdStrong}><Owner owner={o.owner} held={o.held} /></td>
            <td style={td}>{o.leadMagnetPages}</td><td style={td}>{o.builderPages}</td><td style={td}>{o.bioPages}</td><td style={td}>{o.calendars}</td>
            <td style={td}>{o.bookings}</td><td style={td}>{o.audits}</td><td style={td}>{o.payLinks}</td><td style={td}>{o.leads}</td>
            <td style={td}>{o.bioPages ? <button className="btn-secondary" style={btn} onClick={() => setBioOf(o)}>Bio pages</button> : null}</td>
          </tr>
        ))}
      </DataTable>
      {bioOf ? (
        <div className="card" style={{ marginTop: "1rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><b>Link in bio pages of {bioOf.owner}</b><button className="btn-ghost" onClick={() => setBioOf(null)}>Close</button></div>
          {bio.data?.pages.map((p) => (
            <div key={p.id} style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", padding: "0.5rem 0", borderBottom: "1px solid var(--border)", fontSize: "0.82rem" }}>
              <span>{p.name} <span style={{ color: "var(--text-muted)" }}>/bio/{p.slug}</span> {p.published ? <StatusBadge value="live" /> : <StatusBadge value="draft" />}</span>
              <span>{p.published ? <button className="btn-secondary" style={btn} onClick={() => go(p, "unpublish")}>Unpublish</button> : null}{" "}<button className="btn-ghost" style={{ ...btn, color: "var(--red-400)" }} onClick={() => go(p, "remove")}>Remove</button></span>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}

// ─── Credits ────────────────────────────────────────────────────────────────

interface CreditsData {
  accounts: { resellerId: string; name: string; email: string; credits: number; preset: string }[];
  company: number;
  prices: { action: string; label: string; credits: number; since: number; isDefault: boolean }[];
  ledger: { id: string; ws: string; at: number; type: string; amount: number; balanceAfter: number; reason: string }[];
  payee: { upiId: string; name: string; bank: string };
  requests: { orderId: string; ws: string; credits: number; amountMinor: number; status: string; reference?: string; note?: string; createdAt: number }[];
}

/** Where resellers send UPI / bank payments for credits, and the payments they say they have made. */
function TopupDesk({ data, names, reload }: { data: CreditsData; names: Map<string, string>; reload: () => void }) {
  const [form, setForm] = useState<CreditsData["payee"] | null>(null);
  const payee = form ?? data.payee;
  const pending = data.requests.filter((r) => r.status === "pending_review");
  const decide = async (orderId: string, approve: boolean) => {
    const reason = approve ? "" : await askReason("Why is this payment being declined? (the reseller sees this)", false);
    if (!approve && reason === null) return;
    if (await act("/api/control/credits", { action: approve ? "approve-topup" : "reject-topup", orderId, reason }, approve ? "Credits added." : "Declined.")) reload();
  };
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1rem", marginBottom: "1rem" }}>
      <div className="card"><h2 style={{ fontSize: "0.95rem", fontWeight: 700, marginBottom: "0.6rem" }}>Payment details for buying credits</h2>
        <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginTop: 0 }}>Resellers see these (with a QR code) when they press Buy Credits.</p>
        <label style={{ display: "block", fontSize: "0.78rem", marginBottom: "0.5rem" }}>UPI ID<input className="input" placeholder="name@bank" value={payee.upiId} onChange={(e) => setForm({ ...payee, upiId: e.target.value })} /></label>
        <label style={{ display: "block", fontSize: "0.78rem", marginBottom: "0.5rem" }}>Name on the account<input className="input" value={payee.name} onChange={(e) => setForm({ ...payee, name: e.target.value })} /></label>
        <label style={{ display: "block", fontSize: "0.78rem", marginBottom: "0.5rem" }}>Bank details (optional)<textarea className="input" rows={3} placeholder="Account name, account number, IFSC" value={payee.bank} onChange={(e) => setForm({ ...payee, bank: e.target.value })} /></label>
        <button className="btn-primary" style={{ fontSize: "0.8rem" }} disabled={!form} onClick={async () => { if (await act("/api/control/credits", { action: "set-payee", ...payee }, "Payment details saved.")) { setForm(null); reload(); } }}>Save</button>
      </div>
      <div className="card"><h2 style={{ fontSize: "0.95rem", fontWeight: 700, marginBottom: "0.6rem" }}>Top-up requests {pending.length ? <span className="badge badge-warning">{pending.length} waiting</span> : null}</h2>
        {data.requests.length === 0 ? <p style={{ fontSize: "0.82rem", color: "var(--text-muted)", margin: 0 }}>No one has paid by UPI or bank transfer yet.</p> : null}
        {data.requests.slice(0, 12).map((r) => (
          <div key={r.orderId} style={{ borderTop: "1px solid var(--border)", padding: "0.5rem 0", fontSize: "0.82rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}><b>{names.get(r.ws) ?? r.ws}</b><span>{r.credits.toLocaleString("en-IN")} credits · ₹{(r.amountMinor / 100).toLocaleString("en-IN")}</span></div>
            <div style={{ color: "var(--text-muted)", fontSize: "0.72rem" }}>Ref {r.reference} · {fmtTime(r.createdAt)} · {r.status === "pending_review" ? "waiting" : r.status}{r.note ? ` · ${r.note}` : ""}</div>
            {r.status === "pending_review" ? (
              <div style={{ display: "flex", gap: "0.4rem", marginTop: "0.35rem" }}>
                <button className="btn-primary" style={btn} onClick={() => void decide(r.orderId, true)}>Approve and add credits</button>
                <button className="btn-secondary" style={btn} onClick={() => void decide(r.orderId, false)}>Decline</button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

export function CreditsScreen() {
  const { data, error, reload } = useApi<CreditsData>("/api/control/credits");
  const names = new Map(data?.accounts.map((a) => [a.resellerId, a.name]));
  const setPrice = async (action: string, current: number) => {
    const v = await askNumber("Change price", "New price in credits", current);
    if (v === null) return;
    const reason = await askReason(`Change the price of "${action}" to ${v}`, false);
    if (reason !== null && (await act("/api/control/credits", { action: "set-price", price: action, credits: v, reason }, "Price updated."))) reload();
  };
  return (
    <>
      <PageHead title="Credits" subtitle="Balance per reseller, the full ledger and the price of each costly action. Grant or remove credits from an account's own panel." />
      {error ? <div className="card" role="alert">{error}</div> : null}
      {data ? <TopupDesk data={data} names={names} reload={reload} /> : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "1rem", marginBottom: "1rem" }}>
        <div className="card"><h2 style={{ fontSize: "0.95rem", fontWeight: 700, marginBottom: "0.6rem" }}>Balances</h2>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "0.35rem 0", fontSize: "0.85rem" }}><span>Company (platform pool)</span><b>{data?.company ?? "…"}</b></div>
          {data?.accounts.map((a) => <div key={a.resellerId} style={{ display: "flex", justifyContent: "space-between", padding: "0.35rem 0", fontSize: "0.85rem", borderTop: "1px solid var(--border)" }}><span>{a.name}</span><b>{a.credits}</b></div>)}
        </div>
        <div className="card"><h2 style={{ fontSize: "0.95rem", fontWeight: 700, marginBottom: "0.6rem" }}>Price list</h2>
          {data?.prices.map((p) => (
            <div key={p.action} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0.35rem 0", fontSize: "0.85rem", borderTop: "1px solid var(--border)" }}>
              <span>{p.label}{p.isDefault ? <span style={{ color: "var(--text-muted)", fontSize: "0.7rem" }}> (default)</span> : null}</span>
              <span><b>{p.credits}</b> <button className="btn-ghost" style={btn} onClick={() => setPrice(p.action, p.credits)}>Edit</button></span>
            </div>
          ))}
        </div>
      </div>
      <h2 style={{ fontSize: "0.95rem", fontWeight: 700, margin: "1rem 0 0.5rem" }}>Ledger</h2>
      <DataTable head={["When", "Reseller", "Type", "Amount", "Balance after", "Reason"]} empty={data && data.ledger.length === 0 ? "No credit entries yet." : undefined}>
        {data?.ledger.map((e) => (
          <tr key={e.id}><td style={td}>{fmtTime(e.at)}</td><td style={td}>{names.get(e.ws) ?? e.ws}</td><td style={td}>{e.type}</td>
            <td style={{ ...td, color: e.amount < 0 ? "var(--red-400)" : "var(--green-400)", fontWeight: 600 }}>{e.amount > 0 ? "+" : ""}{e.amount}</td><td style={td}>{e.balanceAfter}</td><td style={td}>{e.reason}</td></tr>
        ))}
      </DataTable>
    </>
  );
}

// ─── Plans and limits ───────────────────────────────────────────────────────

interface Preset { tools: Record<string, boolean>; quotas: { tool: string; limit: number; period: "day" | "month" | "total" }[]; startingCredits: number; mayTopUp: boolean }
interface PlansData { presets: { trial: Preset; active: Preset }; tools: { key: string; label: string }[] }

export function PlansScreen() {
  const { data, error, reload } = useApi<PlansData>("/api/control/plans");
  const [draft, setDraft] = useState<{ trial?: Preset; active?: Preset }>({});
  const save = async (name: "trial" | "active") => {
    const p = draft[name];
    if (!p) return;
    const reason = await askReason(`Save the ${name} plan. It applies to accounts without their own override.`, false);
    if (reason !== null && (await act("/api/control/plans", { preset: name, ...p, reason }, "Plan saved."))) { setDraft((d) => ({ ...d, [name]: undefined })); reload(); }
  };
  return (
    <>
      <PageHead title="Plans and limits" subtitle="The Trial and Active presets: which tools are on, the limits and the starting credits. A reseller can still have their own override." />
      {error ? <div className="card" role="alert">{error}</div> : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "1rem" }}>
        {data ? (["trial", "active"] as const).map((name) => {
          const p = draft[name] ?? data.presets[name];
          const set = (n: Preset) => setDraft((d) => ({ ...d, [name]: n }));
          return (
            <div className="card" key={name}>
              <h2 style={{ fontSize: "1rem", fontWeight: 700, textTransform: "capitalize" }}>{name} plan</h2>
              <label style={{ display: "block", fontSize: "0.8rem", margin: "0.75rem 0" }}>Starting credits{" "}
                <input className="input" type="number" min={0} value={p.startingCredits} onChange={(e) => set({ ...p, startingCredits: Number(e.target.value) })} style={{ width: 110, display: "inline-block" }} /></label>
              <b style={{ fontSize: "0.82rem" }}>Tools</b>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: "0.35rem", margin: "0.4rem 0 0.9rem" }}>
                {data.tools.map((t) => <label key={t.key} style={{ display: "flex", gap: "0.45rem", fontSize: "0.78rem", color: "var(--text-secondary)" }}><input type="checkbox" checked={p.tools[t.key] !== false} onChange={(e) => set({ ...p, tools: { ...p.tools, [t.key]: e.target.checked } })} />{t.label}</label>)}
              </div>
              <b style={{ fontSize: "0.82rem" }}>Limits</b>
              {p.quotas.map((r, i) => (
                <div key={i} style={{ display: "flex", gap: "0.4rem", margin: "0.35rem 0" }}>
                  <select className="input" value={r.tool} onChange={(e) => set({ ...p, quotas: p.quotas.map((x, j) => (j === i ? { ...x, tool: e.target.value } : x)) })} style={{ flex: 2 }}>{data.tools.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select>
                  <input className="input" type="number" min={0} value={r.limit} onChange={(e) => set({ ...p, quotas: p.quotas.map((x, j) => (j === i ? { ...x, limit: Number(e.target.value) } : x)) })} style={{ width: 80 }} aria-label="Limit" />
                  <select className="input" value={r.period} onChange={(e) => set({ ...p, quotas: p.quotas.map((x, j) => (j === i ? { ...x, period: e.target.value as "day" } : x)) })} style={{ width: 100 }}><option value="day">per day</option><option value="month">per month</option><option value="total">in total</option></select>
                  <button className="btn-ghost" onClick={() => set({ ...p, quotas: p.quotas.filter((_, j) => j !== i) })} aria-label="Remove limit">✕</button>
                </div>
              ))}
              <button className="btn-secondary" style={{ ...btn, marginTop: "0.4rem" }} onClick={() => set({ ...p, quotas: [...p.quotas, { tool: "ai-audit", limit: 10, period: "day" }] })}>+ Add limit</button>
              {draft[name] ? <div style={{ marginTop: "1rem" }}><button className="btn-primary" style={{ fontSize: "0.8rem" }} onClick={() => save(name)}>Save {name} plan</button></div> : null}
            </div>
          );
        }) : null}
      </div>
    </>
  );
}

// ─── Audit log ──────────────────────────────────────────────────────────────

interface AuditRow { id: string; at: number; actorEmail: string; action: string; targetType: string; targetId: string; reason: string }

export function AuditScreen() {
  const [q, setQ] = useState("");
  const [submitted, setSubmitted] = useState("");
  const { data, error } = useApi<{ entries: AuditRow[] }>(`/api/control/audit?limit=500${submitted ? `&q=${encodeURIComponent(submitted)}` : ""}`);
  return (
    <>
      <PageHead title="Audit log" subtitle="Every admin action, plus blocks and quota refusals.">
        <a className="btn-secondary" style={{ fontSize: "0.8rem" }} href={`/api/control/audit?format=csv&limit=5000${submitted ? `&q=${encodeURIComponent(submitted)}` : ""}`}>Export CSV</a>
      </PageHead>
      <form onSubmit={(e) => { e.preventDefault(); setSubmitted(q); }} style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
        <input className="input" placeholder="Search action, account, admin or reason…" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 380 }} aria-label="Search the audit log" />
        <button className="btn-secondary" style={{ fontSize: "0.8rem" }}>Search</button>
      </form>
      {error ? <div className="card" role="alert">{error}</div> : null}
      <DataTable head={["When", "Who", "Action", "Target", "Reason"]} empty={data && data.entries.length === 0 ? "Nothing logged yet." : undefined}>
        {data?.entries.map((e) => (
          <tr key={e.id}><td style={td}>{fmtTime(e.at)}</td><td style={td}>{e.actorEmail}</td><td style={tdStrong}>{e.action}</td><td style={td}>{e.targetType} {e.targetId}</td><td style={td}>{e.reason}</td></tr>
        ))}
      </DataTable>
    </>
  );
}
