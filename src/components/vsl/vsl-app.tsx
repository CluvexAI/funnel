"use client";

// Apps > Video Sales Letter. Two tabs: the video sales letters (pick a ready audit, read the script the AI wrote) and "My services" (the catalogue the script may
// sell from). Colours come from the app's CSS variables. Nothing from the browser (storage, window) is read on the first render.

import { useCallback, useEffect, useState } from "react";
import type { Offer } from "@/lib/vsl/offers";
import type { VslProject } from "@/lib/vsl/store";

type Tab = "letters" | "services";
interface Row { id: string; auditId: string; businessName: string; status: VslProject["status"]; error: string | null; createdAt: number; segments: number; seconds: number; videoStatus: "rendering" | "done" | "failed" | null }
interface Presenter { id: string; name: string; ready: boolean; why: string }
interface Money { credits: number | null; perMinute: number }
interface AuditRow { id: string; name: string; city: string; score: number; createdAt: number }
interface Tag { key: string; label: string }
type Reply = { ok: boolean; error?: string } & Record<string, unknown>;

const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 12, padding: "1.1rem 1.2rem", minWidth: 0 };
const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.8rem", lineHeight: 1.5 };
const lab: React.CSSProperties = { display: "block", fontSize: "0.72rem", fontWeight: 600, color: "var(--text-secondary)", margin: "0.7rem 0 0.25rem" };
const h3: React.CSSProperties = { margin: 0, fontSize: "0.95rem", fontWeight: 700 };

async function api(path: string, method = "GET", body?: object): Promise<Reply> {
  const r = await fetch(`/api/vsl${path}`, { method, cache: "no-store", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  const j = (await r?.json().catch(() => null)) as Reply | null;
  return j ?? { ok: false, error: "Could not reach the server. Try again." };
}
const mins = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const STATUS: Record<VslProject["status"], { label: string; color: string }> = {
  drafting: { label: "Writing the script…", color: "#FBBF24" }, scripted: { label: "Script ready", color: "#34D399" }, failed: { label: "Failed", color: "var(--red-400, #f87171)" },
};
function Chip({ color, children }: { color: string; children: React.ReactNode }) {
  return <span style={{ border: `1px solid ${color}`, color, borderRadius: 999, padding: "0.1rem 0.6rem", fontSize: "0.72rem", fontWeight: 600, whiteSpace: "nowrap" }}>{children}</span>;
}

export function VslApp() {
  const [tab, setTab] = useState<Tab>("letters");
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    <div style={{ display: "grid", gap: "1rem", maxWidth: 1000 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: "1.3rem" }}>Video Sales Letter</h1>
        <p style={muted}>Turn an AI Audit into a long video. It shows the real problems from the audit on screen, explains how your service fixes each one and what the owner gets.</p>
      </div>
      <div style={{ display: "flex", gap: "0.4rem" }}>
        {([["letters", "Video sales letters"], ["services", "My services"]] as const).map(([k, l]) => (
          <button key={k} type="button" className={tab === k ? "btn-primary" : "btn-secondary"} onClick={() => setTab(k)} style={{ padding: "0.4rem 0.9rem" }}>{l}</button>
        ))}
      </div>
      {mounted ? (tab === "letters" ? <Letters goServices={() => setTab("services")} /> : <Services />) : null}
    </div>
  );
}

// ── Video sales letters ─────────────────────────────────────────────────────

function Letters({ goServices }: { goServices: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [audits, setAudits] = useState<AuditRow[]>([]);
  const [pick, setPick] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [auto, setAuto] = useState(false);

  const load = useCallback(async () => {
    const j = await api("");
    if (j.ok) { setRows(j.projects as Row[]); setAudits(j.audits as AuditRow[]); setAuto((j.settings as { autoScript?: boolean } | undefined)?.autoScript === true); } else setMsg(j.error ?? "");
  }, []);
  useEffect(() => { void load(); }, [load]);
  // The audit page sends people here with ?open=<id>: open that video sales letter straight away.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("open");
    if (id) setOpen(id);
  }, []);
  async function toggleAuto(on: boolean) {
    setAuto(on);
    const j = await api("/settings", "POST", { autoScript: on });
    if (!j.ok) { setAuto(!on); setMsg(j.error ?? "Could not save."); }
  }
  useEffect(() => {
    if (!rows.some((r) => r.status === "drafting" || r.videoStatus === "rendering")) return;
    const t = setInterval(() => void load(), 2500);
    return () => clearInterval(t);
  }, [rows, load]);

  async function create() {
    if (!pick) return;
    setBusy(true); setMsg("");
    const j = await api("", "POST", { auditId: pick });
    setBusy(false);
    if (!j.ok) { setMsg(j.error ?? "Could not start."); return; }
    setPick(""); await load();
    setOpen((j.project as { id: string }).id);
  }

  if (open) return <Detail id={open} back={() => { setOpen(null); void load(); }} goServices={goServices} />;
  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <div style={card}>
        <h3 style={h3}>Make a video sales letter</h3>
        <p style={muted}>Choose an audit that is ready. The AI reads its problems and your services and writes the script. Nothing is charged for the script.</p>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.6rem" }}>
          <select className="input" value={pick} onChange={(e) => setPick(e.target.value)} style={{ minWidth: 260 }} aria-label="Audit">
            <option value="">{audits.length ? "Choose an audit…" : "No ready audits yet. Run an AI Audit first."}</option>
            {audits.map((a) => <option key={a.id} value={a.id}>{a.name}{a.city ? `, ${a.city}` : ""} · score {a.score}</option>)}
          </select>
          <button type="button" className="btn-primary" disabled={!pick || busy} onClick={create}>{busy ? "Starting…" : "Write the script"}</button>
        </div>
        <label style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start", fontSize: "0.82rem", marginTop: "0.8rem" }}>
          <input type="checkbox" checked={auto} onChange={(e) => void toggleAuto(e.target.checked)} />
          <span>Write the script automatically when an audit finishes (needs at least one service in My services). The video is still made by you, because it uses credits.</span>
        </label>
        {msg ? <p role="alert" style={{ ...muted, color: "var(--red-400, #f87171)" }}>{msg}</p> : null}
      </div>
      <div style={card}>
        <h3 style={h3}>Your video sales letters</h3>
        {rows.length === 0 ? <p style={muted}>None yet.</p> : (
          <div style={{ display: "grid", gap: "0.5rem", marginTop: "0.6rem" }}>
            {rows.map((r) => (
              <button key={r.id} type="button" onClick={() => setOpen(r.id)} className="btn-ghost" style={{ display: "flex", justifyContent: "space-between", gap: "0.6rem", alignItems: "center", textAlign: "left", border: "1px solid var(--border)", borderRadius: 10, padding: "0.6rem 0.8rem" }}>
                <span><b>{r.businessName}</b><br /><span style={muted}>{r.status === "scripted" ? `${r.segments} problems · about ${mins(r.seconds)} of video` : r.error ?? ""} · {new Date(r.createdAt).toLocaleDateString("en-IN")}</span></span>
                <span style={{ display: "flex", gap: "0.3rem" }}>{r.videoStatus ? <Chip color={r.videoStatus === "done" ? "#34D399" : r.videoStatus === "failed" ? "var(--red-400, #f87171)" : "#FBBF24"}>{r.videoStatus === "done" ? "Video ready" : r.videoStatus === "failed" ? "Video failed" : "Making video…"}</Chip> : null}<Chip color={STATUS[r.status].color}>{STATUS[r.status].label}</Chip></span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Detail({ id, back, goServices }: { id: string; back: () => void; goServices: () => void }) {
  const [p, setP] = useState<VslProject | null>(null);
  const [err, setErr] = useState("");
  const [presenters, setPresenters] = useState<Presenter[]>([]);
  const [money, setMoney] = useState<Money>({ credits: null, perMinute: 0 });
  const [who, setWho] = useState("");
  const [msg, setMsg] = useState("");
  const [sendTo, setSendTo] = useState({ email: "", phone: "", consent: false });
  const [sendMsg, setSendMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [making, setMaking] = useState(false);
  const reloadPresenters = useCallback(async () => {
    const j = await api("");
    if (j.ok) { setPresenters(j.presenters as Presenter[]); setMoney({ credits: j.credits as number | null, perMinute: Number(j.perMinute) || 0 }); }
    return j.ok ? (j.presenters as Presenter[]) : [];
  }, []);
  async function makePresenter() {
    setMsg(""); setMaking(true);
    const j = await api("/presenter", "POST", {});
    setMaking(false);
    if (!j.ok) { setMsg(j.error ?? "Could not make the presenter."); return; }
    const list = await reloadPresenters();
    const id = (j.presenter as { id: string }).id;
    if (list.some((x) => x.id === id && x.ready)) setWho(id);
  }
  const load = useCallback(async () => {
    const j = await api(`/${id}`);
    if (j.ok) {
      setP(j.project as VslProject);
      const c = (j.contact ?? {}) as { email?: string; phone?: string };
      setSendTo((cur) => ({ ...cur, email: cur.email || c.email || "", phone: cur.phone || c.phone || "" }));
    } else setErr(j.error ?? "Not found.");
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    void api("").then((j) => { if (j.ok) { setPresenters(j.presenters as Presenter[]); setMoney({ credits: j.credits as number | null, perMinute: Number(j.perMinute) || 0 }); } });
  }, []);
  const working = p?.status === "drafting" || p?.video?.status === "rendering";
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [working, load]);
  async function send() {
    setSendMsg(null);
    setSending(true);
    const j = await api(`/${id}`, "POST", { action: "send", email: sendTo.email, phone: sendTo.phone, consent: sendTo.consent });
    setSending(false);
    if (!j.ok) { setSendMsg({ ok: false, text: j.error ?? "Could not send." }); return; }
    setSendMsg({ ok: true, text: `Sent${j.sentEmail ? " by email" : ""}${j.sentEmail && j.sentWhatsapp ? " and" : ""}${j.sentWhatsapp ? " on WhatsApp" : ""}.` });
    await load();
  }
  async function makeVideo() {
    setMsg("");
    const j = await api(`/${id}`, "POST", { action: "video", personaId: who });
    if (!j.ok) { setMsg(j.error ?? "Could not start the video."); return; }
    await load();
  }

  if (err) return <div style={card}><p role="alert" style={muted}>{err}</p><button type="button" className="btn-secondary" onClick={back}>Back</button></div>;
  if (!p) return <div style={card}><p style={muted}>Loading…</p></div>;
  const s = p.script;
  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <div style={{ ...card, display: "flex", justifyContent: "space-between", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
        <div><button type="button" className="btn-ghost" onClick={back}>← All</button> <b>{p.businessName}</b> <Chip color={STATUS[p.status].color}>{STATUS[p.status].label}</Chip></div>
        <div style={{ display: "flex", gap: "0.4rem" }}>
          <button type="button" className="btn-secondary" disabled={p.status === "drafting" || p.video?.status === "rendering"} onClick={async () => { await api(`/${id}`, "POST", { action: "rewrite" }); await load(); }}>Write again</button>
          <button type="button" className="btn-danger" onClick={async () => { if (window.confirm("Delete this video sales letter?")) { await api(`/${id}`, "DELETE"); back(); } }}>Delete</button>
        </div>
      </div>
      {p.error ? <p role="alert" style={{ ...muted, color: "var(--red-400, #f87171)" }}>{p.error}</p> : null}
      <div style={card}>
        <h3 style={h3}>Who it is for</h3>
        <p style={muted}>{p.icp.buyer} · {p.icp.description}</p>
        <ul style={{ margin: "0.4rem 0 0", paddingLeft: "1.1rem", fontSize: "0.85rem" }}>{p.icp.painPoints.map((x) => <li key={x.issueId}>{x.text}</li>)}</ul>
        <p style={muted}>Goal: {p.icp.goal}{p.icp.moneyAtStake ? ` The audit estimates ${p.icp.moneyAtStake.text}.` : ""}</p>
      </div>
      {s ? (
        <div style={card}>
          <h3 style={h3}>The video</h3>
          {p.video?.status === "done" && p.video.url ? (
            <>
              <video src={p.video.url} controls style={{ width: "100%", maxWidth: 720, borderRadius: 10, background: "#000", marginTop: "0.5rem" }} />
              <p style={muted}>{mins(p.video.durationSec ?? 0)} long · presented by {p.video.presenterName}{p.video.srtUrl ? <> · <a href={p.video.srtUrl} download>Captions (.srt)</a></> : null} · <a href={p.video.url} download>Download</a></p>
            </>
          ) : null}
          {p.video?.status === "rendering" ? (
            <div style={{ marginTop: "0.5rem" }}>
              <div style={{ height: 8, borderRadius: 4, background: "var(--bg-hover, rgba(127,127,127,.2))", overflow: "hidden" }}><div style={{ width: `${p.video.percent}%`, height: "100%", background: "var(--accent, #6366F1)", transition: "width .4s" }} /></div>
              <p style={muted}>{p.video.stage}… {p.video.percent}%. You can leave this page; the video keeps being made.</p>
            </div>
          ) : null}
          {p.video?.status === "failed" ? <p role="alert" style={{ ...muted, color: "var(--red-400, #f87171)" }}>{p.video.error}</p> : null}
          {p.video?.status !== "rendering" && p.status === "scripted" && s.segments.length ? (
            <>
              <p style={muted}>The presenter says the script over the real audit report, then over your service card. Costs about {Math.max(1, Math.ceil((s.totalSeconds + 3) / 60)) * money.perMinute} Build Credits ({money.perMinute} a minute){money.credits != null ? `; you have ${money.credits}` : ""}. If it fails, they are given back.</p>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
                <select className="input" value={who} onChange={(e) => setWho(e.target.value)} style={{ minWidth: 240 }} aria-label="Presenter">
                  <option value="">{presenters.length ? "Choose the presenter…" : "No AI Meeting personas yet"}</option>
                  {presenters.map((x) => <option key={x.id} value={x.id} disabled={!x.ready}>{x.name}{x.ready ? "" : ` (${x.why})`}</option>)}
                </select>
                {!presenters.some((x) => x.ready) ? <button type="button" className="btn-secondary" disabled={making} onClick={makePresenter}>{making ? "Making…" : "Create the best presenter for me"}</button> : null}
                <button type="button" className="btn-primary" disabled={!who} onClick={makeVideo}>{p.video?.status === "done" ? "Make the video again" : "Make the video"}</button>
              </div>
              {msg ? <p role="alert" style={{ ...muted, color: "var(--red-400, #f87171)" }}>{msg}</p> : null}
            </>
          ) : null}
        </div>
      ) : null}
      {p.video?.status === "done" && p.video.url ? (
        <div style={card}>
          <h3 style={h3}>Send it</h3>
          <p style={muted}>Sends the video link and the audit report link. The email and the message say the presenter is an AI and carry a link to stop.</p>
          <div style={{ display: "grid", gap: "0.5rem", maxWidth: 460 }}>
            <input className="input" type="email" placeholder="Owner's email" aria-label="Owner's email" value={sendTo.email} onChange={(e) => setSendTo({ ...sendTo, email: e.target.value })} />
            <input className="input" type="tel" placeholder="WhatsApp number with country code, e.g. +91 98765 43210" aria-label="WhatsApp number" value={sendTo.phone} onChange={(e) => setSendTo({ ...sendTo, phone: e.target.value })} />
            <label style={{ display: "flex", gap: "0.5rem", alignItems: "flex-start", fontSize: "0.85rem" }}>
              <input type="checkbox" checked={sendTo.consent} onChange={(e) => setSendTo({ ...sendTo, consent: e.target.checked })} />
              <span>This person has agreed to be contacted about their audit.</span>
            </label>
            <div><button type="button" className="btn-primary" disabled={sending || !sendTo.consent || (!sendTo.email && !sendTo.phone)} onClick={send}>{sending ? "Sending…" : p.delivery?.sentAt ? "Send again" : "Send now"}</button></div>
            {sendMsg ? <p role={sendMsg.ok ? "status" : "alert"} style={{ ...muted, color: sendMsg.ok ? "#34D399" : "var(--red-400, #f87171)" }}>{sendMsg.text}</p> : null}
          </div>
          {p.delivery ? (
            <p style={muted}>
              {p.delivery.sentAt ? `Last sent ${new Date(p.delivery.sentAt).toLocaleString()}` : "Last try failed"}
              {p.delivery.email ? ` · email ${p.delivery.emailOk ? "sent" : `failed${p.delivery.emailError ? ` (${p.delivery.emailError})` : ""}`}` : ""}
              {p.delivery.phone ? ` · WhatsApp ${p.delivery.whatsappOk ? "sent" : `failed${p.delivery.whatsappError ? ` (${p.delivery.whatsappError})` : ""}`}` : ""}
              {p.delivery.reminderAt ? " · reminder sent" : p.delivery.sentAt && !p.delivery.optedOutAt && p.delivery.email ? " · one reminder goes out after 3 days if it is not opened" : ""}
              {p.delivery.optedOutAt ? " · this person asked not to get more messages" : ""}
            </p>
          ) : null}
          {p.watch && p.watch.views ? (
            <p style={muted}>Opened {p.watch.views}× · played {p.watch.plays}× · reached 50%: {p.watch.reached50} · 75%: {p.watch.reached75} · finished: {p.watch.finished} · clicked the button: {p.watch.ctaClicks}</p>
          ) : p.delivery?.sentAt ? <p style={muted}>Not opened yet.</p> : null}
        </div>
      ) : null}
      {s ? (
        <>
          {s.note ? <div style={{ ...card, borderColor: "#FBBF24" }}><p style={{ ...muted, margin: 0 }}>{s.note} {!s.offerId ? <button type="button" className="btn-ghost" onClick={goServices}>Add your services</button> : null}</p></div> : null}
          <div style={card}>
            <h3 style={h3}>The script · about {mins(s.totalSeconds)} · written by {s.planner === "claude" ? "the AI" : "the built-in writer"}</h3>
            <p style={{ fontSize: "0.85rem" }}><b>Opening.</b> {s.intro}</p>
            <p style={{ fontSize: "0.85rem" }}><b>Overview.</b> {s.overview}</p>
            {s.segments.map((g, i) => (
              <div key={g.id} style={{ borderTop: "1px solid var(--border)", paddingTop: "0.6rem", marginTop: "0.6rem" }}>
                <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}><b>{i + 1}. {g.title}</b><Chip color={g.severity === "critical" ? "var(--red-400, #f87171)" : "#FBBF24"}>{g.severity}</Chip><span style={muted}>{g.seconds}s · shows #{g.anchor}</span></div>
                <p style={{ fontSize: "0.85rem", margin: "0.3rem 0" }}><b>The problem.</b> {g.problem}</p>
                <p style={{ fontSize: "0.85rem", margin: "0.3rem 0" }}><b>Why it hurts.</b> {g.impact}</p>
                <p style={{ fontSize: "0.85rem", margin: "0.3rem 0" }}><b>How it is fixed.</b> {g.solution}</p>
                {g.benefits ? <p style={{ fontSize: "0.85rem", margin: "0.3rem 0" }}><b>What you get.</b> {g.benefits}</p> : null}
              </div>
            ))}
            <p style={{ fontSize: "0.85rem", borderTop: "1px solid var(--border)", paddingTop: "0.6rem" }}><b>Closing.</b> {s.closing}</p>
          </div>
        </>
      ) : p.status === "drafting" ? <div style={card}><p style={muted}>The AI is reading the audit and writing the script. This takes a few seconds.</p></div> : null}
    </div>
  );
}

// ── My services ─────────────────────────────────────────────────────────────

interface Draft { id: string; name: string; promise: string; solves: string[]; howItWorks: string; benefits: string; price: string; bookingUrl: string }
const EMPTY: Draft = { id: "", name: "", promise: "", solves: [], howItWorks: "", benefits: "", price: "", bookingUrl: "" };

function Services() {
  const [offers, setOffers] = useState<Offer[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [d, setD] = useState<Draft | null>(null);
  const [msg, setMsg] = useState("");
  const [uncovered, setUncovered] = useState<Tag[]>([]);
  const [starter, setStarter] = useState({ bookingUrl: "", price: "" });
  const [note, setNote] = useState("");
  const load = useCallback(async () => { const j = await api("/offers"); if (j.ok) { setOffers(j.offers as Offer[]); setTags(j.tags as Tag[]); setUncovered((j.uncovered as Tag[]) ?? []); } }, []);
  async function addStarter() {
    setNote(""); setMsg("");
    const j = await api("/offers", "POST", { starter: true, bookingUrl: starter.bookingUrl, price: starter.price });
    if (!j.ok) { setMsg(j.error ?? "Could not add them."); return; }
    const n = (j.added as string[]).length;
    setNote(n ? `Added ${n} service${n === 1 ? "" : "s"}. Edit the wording, price and booking page to match what you really sell.` : "All the recommended services are already in your list.");
    await load();
  }
  useEffect(() => { void load(); }, [load]);

  const edit = (o: Offer) => setD({ id: o.id, name: o.name, promise: o.promise, solves: o.solves, howItWorks: o.howItWorks, benefits: o.benefits.map((b) => b.text).join("\n"), price: o.price, bookingUrl: o.bookingUrl });
  async function save() {
    if (!d) return;
    setMsg("");
    // Benefits keep their ids when the text of a line is unchanged, so scripts that picked them stay valid.
    const old = offers.find((o) => o.id === d.id)?.benefits ?? [];
    const benefits = d.benefits.split("\n").map((t) => t.trim()).filter(Boolean).map((text) => ({ id: old.find((b) => b.text === text)?.id, text }));
    const j = await api("/offers", "POST", { ...d, id: d.id || undefined, benefits });
    if (!j.ok) { setMsg(j.error ?? "Could not save."); return; }
    setD(null); await load();
  }

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <div style={card}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.6rem", alignItems: "center" }}>
          <div><h3 style={h3}>My services</h3><p style={muted}>The video can only say your service fixes a problem, or gives a benefit, when it is written here. It repeats your words.</p></div>
          {!d ? <button type="button" className="btn-primary" onClick={() => setD({ ...EMPTY })}>Add a service</button> : null}
        </div>
        {offers.length === 0 && !d ? <p style={muted}>No services yet. Without one, the video explains the problems but cannot say how you fix them.</p> : null}
        {!d && uncovered.length ? (
          <div style={{ border: "1px dashed var(--border)", borderRadius: 10, padding: "0.7rem 0.8rem", marginTop: "0.6rem" }}>
            <b style={{ fontSize: "0.85rem" }}>Problems an audit can find that none of your services covers yet</b>
            <p style={muted}>{uncovered.map((t) => t.label).join(" · ")}</p>
            <p style={muted}>Add the recommended services: one for each of these, including the missing parts of a Google Business Profile. They state what is delivered and promise no result or price. You can edit every word.</p>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
              <input className="input" placeholder="Your booking page (https), optional" aria-label="Booking page" value={starter.bookingUrl} onChange={(e) => setStarter({ ...starter, bookingUrl: e.target.value })} style={{ minWidth: 260 }} />
              <input className="input" placeholder="Price, as you want it said, optional" aria-label="Price" value={starter.price} maxLength={60} onChange={(e) => setStarter({ ...starter, price: e.target.value })} style={{ minWidth: 220 }} />
              <button type="button" className="btn-primary" onClick={addStarter}>Add the recommended services</button>
            </div>
          </div>
        ) : null}
        {note ? <p role="status" style={{ ...muted, color: "#34D399" }}>{note}</p> : null}
        {msg && !d ? <p role="alert" style={{ ...muted, color: "var(--red-400, #f87171)" }}>{msg}</p> : null}
        <div style={{ display: "grid", gap: "0.5rem", marginTop: "0.6rem" }}>
          {offers.map((o) => (
            <div key={o.id} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "0.6rem 0.8rem", display: "flex", justifyContent: "space-between", gap: "0.6rem", alignItems: "center" }}>
              <span><b>{o.name}</b><br /><span style={muted}>Solves: {o.solves.map((k) => tags.find((t) => t.key === k)?.label ?? k).join(", ")} · {o.benefits.length} benefits</span></span>
              <span style={{ display: "flex", gap: "0.4rem" }}>
                <button type="button" className="btn-secondary" onClick={() => edit(o)}>Edit</button>
                <button type="button" className="btn-danger" onClick={async () => { if (window.confirm(`Delete ${o.name}?`)) { await api("/offers", "DELETE", { id: o.id }); await load(); } }}>Delete</button>
              </span>
            </div>
          ))}
        </div>
      </div>
      {d ? (
        <div style={card}>
          <h3 style={h3}>{d.id ? "Edit service" : "New service"}</h3>
          <label style={lab} htmlFor="vsl-name">Name</label>
          <input id="vsl-name" className="input" value={d.name} maxLength={80} onChange={(e) => setD({ ...d, name: e.target.value })} style={{ width: "100%" }} />
          <label style={lab} htmlFor="vsl-promise">What it is, in one line</label>
          <input id="vsl-promise" className="input" value={d.promise} maxLength={200} onChange={(e) => setD({ ...d, promise: e.target.value })} style={{ width: "100%" }} />
          <span style={lab}>Problems it solves</span>
          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
            {tags.map((t) => (
              <label key={t.key} style={{ fontSize: "0.8rem", display: "flex", gap: "0.3rem", alignItems: "center" }}>
                <input type="checkbox" checked={d.solves.includes(t.key)} onChange={(e) => setD({ ...d, solves: e.target.checked ? [...d.solves, t.key] : d.solves.filter((x) => x !== t.key) })} />{t.label}
              </label>
            ))}
          </div>
          <label style={lab} htmlFor="vsl-how">How it fixes them (one to three sentences)</label>
          <textarea id="vsl-how" className="input" rows={3} value={d.howItWorks} maxLength={600} onChange={(e) => setD({ ...d, howItWorks: e.target.value })} style={{ width: "100%" }} />
          <label style={lab} htmlFor="vsl-ben">What they get when they subscribe (one per line, real outcomes and deliverables only)</label>
          <textarea id="vsl-ben" className="input" rows={4} value={d.benefits} onChange={(e) => setD({ ...d, benefits: e.target.value })} style={{ width: "100%" }} />
          <label style={lab} htmlFor="vsl-price">Price, said exactly as written (optional)</label>
          <input id="vsl-price" className="input" value={d.price} maxLength={60} onChange={(e) => setD({ ...d, price: e.target.value })} style={{ width: "100%" }} />
          <label style={lab} htmlFor="vsl-url">Page where they subscribe or book (https)</label>
          <input id="vsl-url" className="input" value={d.bookingUrl} onChange={(e) => setD({ ...d, bookingUrl: e.target.value })} style={{ width: "100%" }} />
          {msg ? <p role="alert" style={{ ...muted, color: "var(--red-400, #f87171)" }}>{msg}</p> : null}
          <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.8rem" }}>
            <button type="button" className="btn-primary" onClick={save}>Save</button>
            <button type="button" className="btn-secondary" onClick={() => { setD(null); setMsg(""); }}>Cancel</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
