"use client";

// Reports: what the campaigns did, at a glance. Three views like Snov.io's (Email, LinkedIn, General), a date range, filters by campaign and account,
// a time series by hour, day, week or month, Share (copies a text summary) and Export CSV. The numbers are counted on the server from what Outreach
// recorded: see "How we calculate statistics".

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Series } from "@/lib/outreach/reports";
import { hint, post, row, type Snap } from "./api";
import { ExportDialog } from "./export-dialog";

const DAY = 86_400_000;
type Tab = "email" | "linkedin" | "general";
type Bucket = "hour" | "day" | "week" | "month";

interface Group { recipients: number; replies: number; rate: number }
interface Data {
  range: { from: number; to: number };
  campaigns: { id: string; name: string }[]; senders: { id: string; label: string }[]; liAccounts: { id: string; name: string }[];
  email: { sent: number; first: number; followUps: number; delivered: number; bounced: number; contacted: number; opens: number; clicks: number; replies: number; openRate: number; clickRate: number; replyRate: number; unsubscribed: number; unsubscribedRate: number; deals: { count: number; value: number } };
  linkedin: { contacted: number; requests: number; accepted: number; acceptedRate: number; failed: number; replies: { total: number; totalRate: number; connection: number; message: number; inmail: number }; messages: number; messageRecipients: number; inmail: number; activity: { liked: number; viewed: number; followed: number; endorsed: number } };
  general: { contacted: number; replied: number; totalReplyRate: number; channels: Record<"both" | "email" | "linkedin", { recipients: number; share: number }>; replyBy: Record<"both" | "email" | "linkedin", Group>; interest: { interested: number; maybe: number; notInterested: number; rated: number; interestedRate: number; maybeRate: number; notInterestedRate: number }; campaigns: { id: string; name: string; status: string; channels: string; contacted: number; replies: number; replyRate: number; interested: number }[] };
  series: Series;
}

const PRESETS: [string, string][] = [["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"], ["month", "This month"], ["custom", "Custom range"]];
const fmtDay = (t: number, year = false) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) });
const num = (n: number) => n.toLocaleString();
const csvCell = (v: string | number): string => { const s = String(v); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };

function Donut({ size = 84, parts, children }: { size?: number; parts: { value: number; color: string }[]; children?: React.ReactNode }) {
  const r = (size - 14) / 2, c = 2 * Math.PI * r;
  const total = parts.reduce((n, p) => n + p.value, 0);
  let offset = 0;
  return (
    <span style={{ position: "relative", width: size, height: size, display: "inline-block", flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--bg-hover, rgba(127,127,127,.18))" strokeWidth={12} />
        {total > 0 ? parts.map((p, i) => { const len = (p.value / total) * c; const el = <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p.color} strokeWidth={12} strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform={`rotate(-90 ${size / 2} ${size / 2})`} />; offset += len; return el; }) : null}
      </svg>
      <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: size > 100 ? "1.5rem" : "1.1rem", fontWeight: 800 }}>{children}</span>
    </span>
  );
}

const Dot = ({ color }: { color: string }) => <span aria-hidden style={{ display: "inline-block", width: 9, height: 9, borderRadius: 9, background: color, marginRight: 6 }} />;
const Card = ({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) => <div className="card" style={{ padding: 16, borderRadius: 16, ...style }}>{children}</div>;
const Icon = ({ children, color = "var(--accent)" }: { children: React.ReactNode; color?: string }) => <span aria-hidden style={{ width: 38, height: 38, borderRadius: 10, background: "var(--bg-hover, rgba(127,127,127,.12))", color, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{children}</span>;
const pctText = (p: number, n: number, unit = "recipients") => `${p}% (${num(n)}${unit ? ` ${unit}` : ""})`;

function LineChart({ labels, bucket, series }: { labels: number[]; bucket: Bucket; series: { name: string; color: string; values: number[] }[] }) {
  const W = 820, H = 230, L = 36, B = 26, T = 10, R = 10;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const nice = max <= 5 ? max : Math.ceil(max / 5) * 5;
  const x = (i: number) => L + (labels.length <= 1 ? (W - L - R) / 2 : (i / (labels.length - 1)) * (W - L - R));
  const y = (v: number) => T + (1 - v / nice) * (H - T - B);
  const label = (t: number) => bucket === "hour" ? new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : bucket === "month" ? new Date(t).toLocaleDateString(undefined, { month: "short", year: "2-digit" }) : fmtDay(t);
  const step = Math.max(1, Math.ceil(labels.length / 8));
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Report over time" style={{ maxHeight: 280 }}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => <g key={f}><line x1={L} x2={W - R} y1={y(nice * f)} y2={y(nice * f)} stroke="var(--border)" strokeDasharray="3 4" /><text x={L - 6} y={y(nice * f) + 4} textAnchor="end" fontSize="10" fill="var(--text-muted)">{Math.round(nice * f)}</text></g>)}
        {labels.map((t, i) => i % step === 0 ? <text key={t} x={x(i)} y={H - 8} textAnchor="middle" fontSize="10" fill="var(--text-muted)">{label(t)}</text> : null)}
        {series.map((s) => (
          <g key={s.name}>
            <polyline fill="none" stroke={s.color} strokeWidth={2.2} strokeLinejoin="round" points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
            {labels.length <= 60 ? s.values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={2.8} fill={s.color}><title>{`${s.name}: ${v} (${label(labels[i])})`}</title></circle>) : null}
          </g>
        ))}
      </svg>
      <div style={{ ...row, justifyContent: "center", gap: 18, fontSize: "0.8rem" }}>{series.map((s) => <span key={s.name}><Dot color={s.color} />{s.name} ({num(s.values.reduce((a, b) => a + b, 0))})</span>)}</div>
    </div>
  );
}

export function Reports({ snap, onBack }: { snap: Snap; onBack: () => void }) {
  const [tab, setTab] = useState<Tab>("email");
  const [campaignId, setCampaignId] = useState("");
  const [senderId, setSenderId] = useState("");
  const [liAccountId, setLiAccountId] = useState("");
  const [preset, setPreset] = useState("30");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [bucket, setBucket] = useState<Bucket>("day");
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [how, setHow] = useState(false);
  const [msg, setMsg] = useState("");
  const [exporting, setExporting] = useState(false);

  const range = useMemo(() => {
    const now = Date.now();
    const sod = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const local = (v: string) => { const [y, m, d] = v.split("-").map(Number); return new Date(y, m - 1, d).getTime(); }; // the date as typed, at local midnight
    if (preset === "custom" && customFrom && customTo) return { from: local(customFrom), to: local(customTo) + DAY - 1 };
    if (preset === "month") { const d = new Date(now); d.setDate(1); return { from: sod(d.getTime()), to: now }; }
    const days = Number(preset) || 30;
    return { from: sod(now - (days - 1) * DAY), to: now };
  }, [preset, customFrom, customTo]);
  const longRange = range.to - range.from > 3 * DAY;
  const effBucket: Bucket = bucket === "hour" && longRange ? "day" : bucket;

  const load = useCallback(async () => {
    const r = await post({ action: "report", campaignId, senderId: tab === "email" ? senderId : "", liAccountId: tab === "linkedin" ? liAccountId : "", from: range.from, to: range.to, bucket: effBucket, tzMin: -new Date().getTimezoneOffset() });
    if (r.ok) { setData(r.data as unknown as Data); setErr(""); } else setErr(r.error);
  }, [campaignId, senderId, liAccountId, range.from, range.to, effBucket, tab]);
  useEffect(() => { void load(); }, [load]);

  const label = `${fmtDay(range.from)} - ${fmtDay(range.to, true)}`;
  const d = data;

  // What each view's chart shows
  const chart = !d ? [] : tab === "email"
    ? [{ name: "Emails sent", color: "#7C3AED", values: d.series.email.sent }, { name: "Opens", color: "#22C55E", values: d.series.email.opens }, { name: "Clicks", color: "#38BDF8", values: d.series.email.clicks }, { name: "Replies", color: "#F59E0B", values: d.series.email.replies }]
    : tab === "linkedin"
      ? [{ name: "Connection requests", color: "#7C3AED", values: d.series.linkedin.requests }, { name: "Accepted", color: "#22C55E", values: d.series.linkedin.accepted }, { name: "Messages", color: "#38BDF8", values: d.series.linkedin.messages }, { name: "Replies", color: "#F59E0B", values: d.series.linkedin.replies }]
      : [{ name: "People contacted", color: "#7C3AED", values: d.series.general.contacted }, { name: "Replies", color: "#F59E0B", values: d.series.general.replies }];

  const summary = (): [string, string | number][] => {
    if (!d) return [];
    if (tab === "email") { const e = d.email; return [["Emails sent", e.sent], ["First emails", e.first], ["Follow-ups", e.followUps], ["Delivered", e.delivered], ["Bounced", e.bounced], ["People contacted", e.contacted], ["Open rate %", e.openRate], ["Click rate %", e.clickRate], ["Reply rate %", e.replyRate], ["Unsubscribed", e.unsubscribed], ["Deals", e.deals.count], ["Deal value", e.deals.value]]; }
    if (tab === "linkedin") { const l = d.linkedin; return [["People contacted", l.contacted], ["Connection requests", l.requests], ["Accepted requests", l.accepted], ["Accepted %", l.acceptedRate], ["Failed requests", l.failed], ["Total reply rate %", l.replies.totalRate], ["Connection request replies", l.replies.connection], ["Message replies", l.replies.message], ["Messages sent", l.messages], ["Posts liked", l.activity.liked], ["Profiles viewed", l.activity.viewed], ["Followed", l.activity.followed], ["Endorsements", l.activity.endorsed]]; }
    const g = d.general; return [["People contacted", g.contacted], ["Replied", g.replied], ["Total reply rate %", g.totalReplyRate], ["Email + LinkedIn", g.channels.both.recipients], ["Email only", g.channels.email.recipients], ["LinkedIn only", g.channels.linkedin.recipients], ["Interested", g.interest.interested], ["Maybe", g.interest.maybe], ["Not interested", g.interest.notInterested]];
  };
  const exportCsv = () => {
    if (!d) return;
    const lines = [["Report", tab, label].map(csvCell).join(","), "", "Metric,Value", ...summary().map(([k, v]) => [k, v].map(csvCell).join(",")), "", ["Date", ...chart.map((s) => s.name)].map(csvCell).join(","), ...d.series.labels.map((t, i) => [new Date(t).toISOString().slice(0, effBucket === "hour" ? 16 : 10), ...chart.map((s) => s.values[i])].map(csvCell).join(","))];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `outreach-report-${tab}.csv`; a.click(); URL.revokeObjectURL(url);
  };
  const share = async () => {
    const text = `Outreach report (${tab}), ${label}${campaignId ? `, ${d?.campaigns.find((c) => c.id === campaignId)?.name ?? ""}` : ", all campaigns"}\n${summary().map(([k, v]) => `${k}: ${v}`).join("\n")}`;
    try { await navigator.clipboard.writeText(text); setMsg("Summary copied. Paste it in a message or document."); } catch { setMsg("Could not copy. Use Export CSV instead."); }
  };

  const tabBtn = (k: Tab, text: string, icon: string) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} style={{ border: 0, borderBottom: tab === k ? "2px solid var(--accent)" : "2px solid transparent", background: "none", padding: "12px 18px", cursor: "pointer", fontWeight: 600, color: tab === k ? "var(--accent)" : "var(--text-muted)" }}>{icon} {text}</button>;
  const fun = (labelText: string, value: string, bar: number) => (
    <div style={{ flex: 1, minWidth: 90, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
      <div style={{ ...hint, margin: 0, borderLeft: "2px solid var(--border)", paddingLeft: 8 }}>{labelText}</div>
      <div style={{ fontSize: "1.6rem", fontWeight: 800, paddingLeft: 8, margin: "2px 0 6px" }}>{value}</div>
      <div style={{ height: 120, display: "flex", alignItems: "flex-end", borderLeft: "2px solid var(--border)", paddingLeft: 8 }}><div style={{ width: "100%", height: Math.max(6, Math.round(Math.min(100, bar) * 1.2)), borderRadius: 6, background: "rgba(124,58,237,.35)" }} /></div>
    </div>
  );

  return (
    <div>
      <div style={{ ...row, justifyContent: "space-between", marginBottom: 4 }}>
        <span style={row}><button className="btn btn-ghost" onClick={onBack}>← Campaigns</button><h2 style={{ margin: 0, fontSize: "1.4rem", fontWeight: 500 }}>Reports</h2></span>
        <button className="btn btn-ghost" aria-expanded={how} onClick={() => setHow(!how)} style={{ color: "var(--accent)" }}>📖 How we calculate statistics</button>
      </div>
      {how ? (
        <Card style={{ marginBottom: 12, fontSize: "0.84rem" }}>
          <strong>How we calculate statistics</strong>
          <ul style={{ margin: "6px 0 0", paddingLeft: 18, lineHeight: 1.6 }}>
            <li>Everything is counted from what Outreach recorded in the date range you choose. Nothing is estimated.</li>
            <li>Rates count people, not messages: the open rate is the share of the people contacted who opened at least once. Opens and clicks are counted only when tracking is on for the campaign.</li>
            <li><b>Delivered</b> is emails sent minus the ones that bounced. A bounce is recorded when the mail server refuses the address for good.</li>
            <li><b>Replies</b> are the ones recorded in Outreach (marked as replied). Cluvex does not read your inbox, so it cannot tell an auto-reply from a real one: auto-replies are not shown.</li>
            <li><b>Accepted requests</b> are people recorded as connected (already connected, or the campaign saw the connection). <b>InMail</b> is not sent by Cluvex, so it stays at 0.</li>
            <li><b>Export prospect list</b> has one row for each recipient (a prospect in a campaign) reached in the report you are looking at. &quot;Replied via LinkedIn&quot; means they replied and were reached only on LinkedIn; &quot;Connection request replies&quot; and &quot;Message replies&quot; mean they replied after a request only, or after a message.</li>
            <li><b>Reply interest</b> comes from each person&apos;s campaign result: interested (hot), maybe (warm), not interested (cold).</li>
            <li><b>Potential value</b> adds up the deals created in the range for the campaigns shown, except lost ones. Deals have no currency, so it is a plain number.</li>
          </ul>
        </Card>
      ) : null}

      <div style={{ ...row, justifyContent: "space-between", borderBottom: "1px solid var(--border)", marginBottom: 12 }}>
        <div role="tablist" style={{ display: "flex" }}>{tabBtn("email", "Email", "✉")}{tabBtn("linkedin", "LinkedIn", "👥")}{tabBtn("general", "General", "▦")}</div>
        <span style={row}>
          <button className="btn btn-secondary" onClick={share}>⇪ Share</button>
          <button className="btn btn-secondary" disabled={!d} onClick={() => setExporting(true)}>⬇ Export CSV</button>
        </span>
      </div>

      <div style={{ ...row, marginBottom: 14 }}>
        <select className="input" aria-label="Campaigns" value={campaignId} onChange={(e) => setCampaignId(e.target.value)}><option value="">All campaigns</option>{(d?.campaigns ?? snap.campaigns.map((c) => ({ id: c.id, name: c.name }))).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        {tab === "email" ? <select className="input" aria-label="Email accounts" value={senderId} onChange={(e) => setSenderId(e.target.value)}><option value="">All email accounts</option>{snap.senders.map((s) => <option key={s.id} value={s.id}>{s.label || s.fromEmail}</option>)}</select> : null}
        {tab === "linkedin" ? <select className="input" aria-label="LinkedIn accounts" value={liAccountId} onChange={(e) => setLiAccountId(e.target.value)}><option value="">All LinkedIn accounts</option>{snap.liAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select> : null}
        <select className="input" aria-label="Date range" value={preset} onChange={(e) => setPreset(e.target.value)}>{PRESETS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        <span style={{ ...hint, margin: 0, fontWeight: 600 }}>{label}</span>
        {preset === "custom" ? (
          <>
            <input className="input" type="date" aria-label="From" value={customFrom} max={customTo || undefined} onChange={(e) => setCustomFrom(e.target.value)} />
            <input className="input" type="date" aria-label="To" value={customTo} min={customFrom || undefined} onChange={(e) => setCustomTo(e.target.value)} />
          </>
        ) : null}
      </div>
      {err ? <p role="alert" style={{ ...hint, color: "#EF4444" }}>{err}</p> : null}
      {msg ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>{msg}</p> : null}
      {!d ? <p style={hint}>Loading…</p> : null}

      {d && tab === "email" ? (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(250px, 1fr) minmax(360px, 2.4fr) minmax(220px, 1fr)", gap: 14, alignItems: "stretch", marginBottom: 14 }}>
          <div style={{ display: "grid", gap: 14 }}>
            <Card>
              <div style={{ ...row, flexWrap: "nowrap" }}><Donut parts={[{ value: d.email.first, color: "#7C3AED" }, { value: d.email.followUps, color: "#38BDF8" }]}>✉</Donut><div><div style={hint}>Emails sent</div><div style={{ fontSize: "1.6rem", fontWeight: 800 }}>{num(d.email.sent)}</div></div></div>
              <div style={{ display: "flex", gap: 14, marginTop: 10, fontSize: "0.8rem" }}>
                <div><div><Dot color="#7C3AED" /><b>First emails:</b></div><div>{pctText(d.email.sent ? Math.round((d.email.first / d.email.sent) * 100) : 0, d.email.first, "").replace(/ \(/, " (")}</div></div>
                <div><div><Dot color="#38BDF8" /><b>Follow-ups:</b></div><div>{pctText(d.email.sent ? Math.round((d.email.followUps / d.email.sent) * 100) : 0, d.email.followUps, "")}</div></div>
              </div>
            </Card>
            <Card>
              <div style={{ ...row, flexWrap: "nowrap" }}><Donut parts={[{ value: d.email.delivered, color: "#7C3AED" }, { value: d.email.bounced, color: "#EF4444" }]}>✓</Donut><div><div style={{ fontWeight: 700 }}>Deliverability</div></div></div>
              <div style={{ display: "flex", gap: 14, marginTop: 10, fontSize: "0.8rem" }}>
                <div><div><Dot color="#7C3AED" /><b>Delivered:</b></div><div>{pctText(d.email.sent ? Math.round((d.email.delivered / d.email.sent) * 100) : 0, d.email.delivered, "")}</div></div>
                <div><div><Dot color="#EF4444" /><b>Bounced:</b></div><div>{pctText(d.email.sent ? Math.round((d.email.bounced / d.email.sent) * 100) : 0, d.email.bounced, "")}</div></div>
              </div>
            </Card>
          </div>
          <Card style={{ background: "linear-gradient(135deg, rgba(56,189,248,.14), rgba(34,197,94,.12))" }}>
            <strong style={{ fontSize: "1.05rem" }}>Engagement funnel</strong>
            <div style={hint}>Track your campaign performance through key engagement stages.</div>
            <div style={{ display: "flex", gap: 6, marginTop: 14 }}>
              {fun("Contacted", num(d.email.contacted), d.email.contacted ? 100 : 0)}
              {fun("Open rate", `${d.email.openRate}%`, d.email.openRate)}
              {fun("Click rate", `${d.email.clickRate}%`, d.email.clickRate)}
              {fun("Reply rate", `${d.email.replyRate}%`, d.email.replyRate)}
            </div>
            <div style={{ ...hint, marginTop: 8 }}>{num(d.email.opens)} opened · {num(d.email.clicks)} clicked · {num(d.email.replies)} replied, of {num(d.email.contacted)} people contacted.</div>
          </Card>
          <div style={{ display: "grid", gap: 14, gridTemplateRows: "auto 1fr" }}>
            <Card style={{ background: "linear-gradient(135deg, rgba(250,204,21,.16), rgba(251,146,60,.14))" }}>
              <strong style={{ fontSize: "1.05rem" }}>Potential value</strong>
              <div style={hint}>Total value of campaign deals.</div>
              <div style={{ fontSize: "1.8rem", fontWeight: 800, margin: "10px 0 2px" }}>{num(d.email.deals.value)}</div>
              <div style={hint}>{d.email.deals.count} Deal{d.email.deals.count === 1 ? "" : "s"} <span title="Deals created in this range for these campaigns, except lost ones. Deals have no currency." style={{ cursor: "help" }}>ⓘ</span></div>
            </Card>
            <Card style={{ display: "grid", gap: 14, alignContent: "center" }}>
              <div style={{ ...row, flexWrap: "nowrap" }}><Icon color="#EF4444">✕</Icon><div><div style={{ fontSize: "0.8rem", fontWeight: 600 }}>Unsubscribed</div><div style={{ fontSize: "1.3rem", fontWeight: 800 }}>{d.email.unsubscribedRate}% <span style={{ ...hint, display: "inline" }}>({num(d.email.unsubscribed)} recipients)</span></div></div></div>
              <div style={{ ...row, flexWrap: "nowrap" }} title="Cluvex does not read your inbox, so it cannot tell auto-replies apart."><Icon color="#EF4444">A</Icon><div><div style={{ fontSize: "0.8rem", fontWeight: 600 }}>Auto-replied</div><div style={{ fontSize: "1.3rem", fontWeight: 800 }}>–<span style={{ ...hint, display: "inline", marginLeft: 6 }}>not tracked</span></div></div></div>
            </Card>
          </div>
        </div>
      ) : null}

      {d && tab === "linkedin" ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 14, marginBottom: 14 }}>
          <div style={{ display: "grid", gap: 0 }}>
            <Card style={{ background: "linear-gradient(135deg, rgba(56,189,248,.16), rgba(99,102,241,.10))", textAlign: "center", borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}>Contacted: <b>{num(d.linkedin.contacted)}</b></Card>
            <Card style={{ background: "rgba(56,189,248,.07)", borderTopLeftRadius: 0, borderTopRightRadius: 0, display: "grid", gap: 10 }}>
              <div style={{ ...row, flexWrap: "nowrap" }}><Icon>↩</Icon><div><div style={{ fontSize: "0.8rem" }}>Total reply rate</div><div style={{ fontSize: "1.4rem", fontWeight: 800 }}>{d.linkedin.replies.totalRate}% <span style={{ ...hint, display: "inline" }}>{d.linkedin.replies.total} recipients</span></div></div></div>
              {([["Connection request replies", d.linkedin.replies.connection], ["Message replies", d.linkedin.replies.message], ["InMail replies", d.linkedin.replies.inmail]] as const).map(([t, n]) => <div key={t} style={{ fontSize: "0.82rem" }}><b>{t}:</b><div>{d.linkedin.contacted ? Math.round((n / d.linkedin.contacted) * 1000) / 10 : 0}% <span style={hint}>{n} recipients</span></div></div>)}
            </Card>
          </div>
          <div style={{ display: "grid", gap: 0 }}>
            <Card style={{ background: "linear-gradient(135deg, rgba(250,204,21,.16), rgba(251,146,60,.12))", textAlign: "center", borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}>Connection requests: <b>{num(d.linkedin.requests)}</b></Card>
            <Card style={{ background: "rgba(251,146,60,.07)", borderTopLeftRadius: 0, borderTopRightRadius: 0, display: "grid", gap: 10 }}>
              <div style={{ ...row, flexWrap: "nowrap" }}><Icon color="#F59E0B">✓</Icon><div><div style={{ fontSize: "0.8rem" }}>Accepted requests</div><div style={{ fontSize: "1.4rem", fontWeight: 800 }}>{d.linkedin.acceptedRate}%</div></div></div>
              <div style={{ height: 10, borderRadius: 6, background: "var(--bg-hover, rgba(127,127,127,.15))", overflow: "hidden" }}><div style={{ width: `${Math.min(100, d.linkedin.acceptedRate)}%`, height: "100%", background: "#22C55E" }} /></div>
              <div style={{ fontSize: "0.8rem" }}><Dot color="#22C55E" />{num(d.linkedin.accepted)} recipients accepted</div>
              <div style={{ ...row, flexWrap: "nowrap", marginTop: 6 }}><Icon color="#EF4444">✕</Icon><div><div style={{ fontSize: "0.8rem" }}>Failed connection requests</div><div style={{ fontSize: "1.4rem", fontWeight: 800 }}>{num(d.linkedin.failed)}</div></div></div>
            </Card>
          </div>
          <Card>
            <strong style={{ fontSize: "1.05rem" }}>Messages</strong><div style={hint}>Track your communication history.</div>
            <div style={{ display: "grid", gap: 20, marginTop: 14 }}>
              <div style={{ ...row, flexWrap: "nowrap" }}><Icon>➤</Icon><div><div style={{ fontSize: "0.8rem" }}>Messages sent</div><div style={{ fontSize: "1.4rem", fontWeight: 800 }}>{num(d.linkedin.messages)}</div><div style={hint}>{num(d.linkedin.messageRecipients)} unique recipients</div></div></div>
              <div style={{ ...row, flexWrap: "nowrap", borderTop: "1px solid var(--border)", paddingTop: 16 }} title="Cluvex does not send InMail."><Icon>⤴</Icon><div><div style={{ fontSize: "0.8rem" }}>InMail messages sent</div><div style={{ fontSize: "1.4rem", fontWeight: 800 }}>{num(d.linkedin.inmail)}</div></div></div>
            </div>
          </Card>
          <Card>
            <strong style={{ fontSize: "1.05rem" }}>Your activity</strong><div style={hint}>Your likes, profile views and follows.</div>
            <div style={{ display: "grid", marginTop: 10 }}>
              {([["👍", "Posts liked", d.linkedin.activity.liked], ["👁", "Profiles viewed", d.linkedin.activity.viewed], ["⊕", "Followed", d.linkedin.activity.followed], ["☆", "Endorsements", d.linkedin.activity.endorsed]] as const).map(([ic, t, n]) => <div key={t} style={{ ...row, flexWrap: "nowrap", padding: "8px 0", borderBottom: "1px solid var(--border)" }}><Icon>{ic}</Icon><div><div style={{ fontSize: "0.8rem" }}>{t}</div><div style={{ fontSize: "1.3rem", fontWeight: 800 }}>{num(n)}</div></div></div>)}
            </div>
          </Card>
        </div>
      ) : null}

      {d && tab === "general" ? (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(240px, 1fr) minmax(360px, 2fr) minmax(240px, 1fr)", gap: 14, marginBottom: 14 }}>
            <Card>
              <div style={{ ...row, flexWrap: "nowrap" }}><Icon>👤</Icon><div><div style={hint}>Total contacted</div><div style={{ fontSize: "1.6rem", fontWeight: 800 }}>{num(d.general.contacted)}</div></div></div>
              <div style={{ display: "flex", height: 12, borderRadius: 8, overflow: "hidden", background: "var(--bg-hover, rgba(127,127,127,.15))", margin: "16px 0" }}>
                {([["both", "#7C3AED"], ["email", "#38BDF8"], ["linkedin", "#0369A1"]] as const).map(([k, color]) => <div key={k} style={{ width: `${d.general.channels[k].share}%`, background: color }} />)}
              </div>
              {([["both", "Email + LinkedIn", "#7C3AED"], ["email", "Email", "#38BDF8"], ["linkedin", "LinkedIn", "#0369A1"]] as const).map(([k, t, color]) => <div key={k} style={{ fontSize: "0.82rem", marginBottom: 10 }}><div><Dot color={color} /><b>{t}: {d.general.channels[k].share}%</b></div><div style={hint}>{num(d.general.channels[k].recipients)} recipients</div></div>)}
            </Card>
            <Card style={{ background: "linear-gradient(135deg, rgba(56,189,248,.12), rgba(124,58,237,.08))" }}>
              <strong style={{ fontSize: "1.05rem" }}>Reply rate</strong><div style={hint}>Best channels by reply rate:</div>
              <div style={{ ...row, flexWrap: "nowrap", gap: 20, marginTop: 8 }}>
                <div style={{ display: "grid", gap: 8, flex: 1 }}>
                  {([["both", "Email + LinkedIn", "▦"], ["email", "Email", "✉"], ["linkedin", "LinkedIn", "👥"]] as const).map(([k, t, ic]) => <div key={k} className="card" style={{ ...row, flexWrap: "nowrap", justifyContent: "space-between", padding: "10px 12px", borderRadius: 12 }}><span style={{ ...row, flexWrap: "nowrap" }}><Icon>{ic}</Icon><span><b>{t}</b><div style={hint}>{num(d.general.replyBy[k].recipients)} recipients</div></span></span><b style={{ fontSize: "1.2rem" }}>{d.general.replyBy[k].rate}%</b></div>)}
                </div>
                <Donut size={150} parts={[{ value: d.general.replied, color: "#7C3AED" }, { value: Math.max(0, d.general.contacted - d.general.replied), color: "transparent" }]}><span style={{ textAlign: "center" }}>{d.general.totalReplyRate}%<div style={{ ...hint, margin: 0, fontWeight: 400 }}>Total reply rate</div></span></Donut>
              </div>
            </Card>
            <Card style={{ background: "linear-gradient(135deg, rgba(34,197,94,.12), rgba(250,204,21,.10))", textAlign: "center" }}>
              <strong style={{ fontSize: "1.05rem" }}>Reply interest level</strong>
              <div style={{ fontSize: "1.6rem", fontWeight: 800, margin: "4px 0" }}>{d.general.interest.interestedRate}%</div>
              <div style={{ fontSize: "3rem", lineHeight: 1 }} aria-hidden>{d.general.interest.rated === 0 ? "🙂" : d.general.interest.interestedRate >= 50 ? "😀" : d.general.interest.notInterestedRate > d.general.interest.interestedRate ? "😕" : "🙂"}</div>
              <div style={{ textAlign: "left", marginTop: 14, display: "grid", gap: 4, fontSize: "0.82rem" }}>
                <div><Dot color="#22C55E" /><b>Interested: {d.general.interest.interestedRate}%</b> ({d.general.interest.interested} recipients)</div>
                <div><Dot color="#F59E0B" /><b>Maybe: {d.general.interest.maybeRate}%</b> ({d.general.interest.maybe} recipients)</div>
                <div><Dot color="#EF4444" /><b>Not interested: {d.general.interest.notInterestedRate}%</b> ({d.general.interest.notInterested} recipients)</div>
              </div>
            </Card>
          </div>
          <Card style={{ padding: 0, marginBottom: 14, overflowX: "auto" }}>
            <div style={{ padding: "14px 16px", fontWeight: 700 }}>👥 Campaign performance</div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
              <thead><tr style={{ textAlign: "left", background: "var(--bg-hover, rgba(127,127,127,.08))" }}>{["Campaign", "Channels", "Contacted", "Replies", "Reply rate", "Interested"].map((h) => <th key={h} style={{ padding: "8px 16px", fontSize: "0.72rem", letterSpacing: ".05em", color: "var(--text-muted)" }}>{h.toUpperCase()}</th>)}</tr></thead>
              <tbody>
                {d.general.campaigns.map((c) => <tr key={c.id} style={{ borderTop: "1px solid var(--border)" }}><td style={{ padding: "8px 16px", fontWeight: 600 }}>{c.name}<div style={hint}>{c.status}</div></td><td>{c.channels || "—"}</td><td>{num(c.contacted)}</td><td>{num(c.replies)}</td><td>{c.replyRate}%</td><td>{num(c.interested)}</td></tr>)}
                {!d.general.campaigns.length ? <tr><td colSpan={6} style={{ padding: 18, textAlign: "center", color: "var(--text-muted)" }}>No campaigns yet.</td></tr> : null}
              </tbody>
            </table>
          </Card>
        </>
      ) : null}

      {exporting ? <ExportDialog scope={{ tab, campaignId, senderId: tab === "email" ? senderId : "", liAccountId: tab === "linkedin" ? liAccountId : "", from: range.from, to: range.to }} onSummary={exportCsv} onClose={() => setExporting(false)} /> : null}

      {d ? (
        <Card>
          <div role="group" aria-label="Group by" style={{ display: "inline-flex", border: "1px solid var(--border)", borderRadius: 10, overflow: "hidden", marginBottom: 10 }}>
            {(["hour", "day", "week", "month"] as const).map((b) => {
              const off = b === "hour" && longRange;
              return <button key={b} disabled={off} title={off ? "Hourly is shown for ranges of up to 3 days" : undefined} aria-pressed={effBucket === b} onClick={() => setBucket(b)} style={{ border: 0, borderRight: "1px solid var(--border)", padding: "6px 14px", background: effBucket === b ? "rgba(124,58,237,.12)" : "none", color: off ? "var(--text-muted)" : "inherit", fontWeight: effBucket === b ? 700 : 400, cursor: off ? "not-allowed" : "pointer", opacity: off ? 0.5 : 1 }}>{b === "hour" ? "Hourly" : b === "day" ? "Daily" : b === "week" ? "Weekly" : "Monthly"}</button>;
            })}
          </div>
          <LineChart labels={d.series.labels} bucket={effBucket} series={chart} />
        </Card>
      ) : null}
    </div>
  );
}
