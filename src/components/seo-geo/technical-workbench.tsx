"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { LlmsReport } from "@/lib/seo-geo/llmstxt";
import { POLICY_LABEL, type BotVerdict, type DiffLine, type Policy, type Trap } from "@/lib/seo-geo/technical/robots";

type Status = "allowed" | "partial" | "blocked";
interface Built { text: string; replaced: string[]; notes: string[]; diff: DiffLine[]; before: Record<string, Status>; after: Record<string, Status>; traps: Trap[] }
interface Inspect { robots: { text: string; found: boolean; status: number | null; traps: Trap[]; bots: Record<string, Status> }; llms: { text: string; found: boolean; report: LlmsReport }; fullFound: boolean }
interface BotTest { baseline: number | null; rows: { bot: string; status: number | null; verdict: BotVerdict }[] }

const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: 4 };
const full: React.CSSProperties = { width: "100%", boxSizing: "border-box" };
const mono: React.CSSProperties = { fontFamily: "ui-monospace, Consolas, monospace", fontSize: "0.78rem" };
const COLOUR: Record<Status, string> = { allowed: "#16A34A", partial: "#EAB308", blocked: "#EF4444" };
const VERDICT: Record<BotVerdict, [string, string]> = { reaches: ["Reaches the page", "#16A34A"], "possibly-blocked": ["Possibly blocked", "#EF4444"], error: ["Could not tell", "var(--text-muted)"] };

async function call<T>(body: unknown): Promise<{ ok: boolean; error?: string; data: T }> {
  try {
    const r = await fetch("/api/seo-geo/technical", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    return { ok: r.ok, error: j.error, data: j };
  } catch { return { ok: false, error: "Could not reach the server.", data: {} as T }; }
}
const download = (name: string, text: string) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

/** robots.txt builder (keeps your rules, shows the change), llms.txt wizard and the AI bot access test, for one website. */
export function TechnicalWorkbench() {
  const params = useSearchParams();
  const [mounted, setMounted] = useState(false);
  const [host, setHost] = useState((params.get("host") ?? "").trim().toLowerCase().replace(/^www\./, ""));
  const [ins, setIns] = useState<Inspect | null>(null);
  const [existing, setExisting] = useState("");
  const [policy, setPolicy] = useState<Policy>("search-only");
  const [sitemap, setSitemap] = useState("");
  const [built, setBuilt] = useState<Built | null>(null);
  const [llms, setLlms] = useState("");
  const [llmsRep, setLlmsRep] = useState<LlmsReport | null>(null);
  const [bots, setBots] = useState<BotTest | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => setMounted(true), []);
  const flash = (t: string) => { setMsg(t); window.setTimeout(() => setMsg(""), 3000); };
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); flash("Copied."); } catch { setErr("Copy is blocked in this browser: select the text and copy it."); } };

  const inspect = async () => {
    setErr(""); setBusy("inspect");
    const r = await call<Inspect>({ action: "inspect", host });
    setBusy("");
    if (!r.ok) { setErr(r.error ?? "Could not read the files."); return; }
    setIns(r.data); setExisting(r.data.robots.text); setLlms(r.data.llms.text); setLlmsRep(r.data.llms.found ? r.data.llms.report : null); setBuilt(null);
    if (!sitemap) setSitemap(`https://${host}/sitemap.xml`);
  };
  const build = async () => {
    setErr(""); setBusy("build");
    const r = await call<Built>({ action: "build", existing, policy, sitemap });
    setBusy("");
    if (!r.ok) { setErr(r.error ?? "Could not build the file."); return; }
    setBuilt(r.data);
  };
  const draftLlms = async () => {
    setErr(""); setBusy("draft");
    const r = await call<{ text: string; report: LlmsReport }>({ action: "llms-draft", host });
    setBusy("");
    if (!r.ok) { setErr(r.error ?? "Could not draft the file."); return; }
    setLlms(r.data.text); setLlmsRep(r.data.report);
  };
  const checkLlms = async () => {
    setErr(""); setBusy("llms");
    const r = await call<{ report: LlmsReport }>({ action: "llms", text: llms, full: ins?.fullFound === true });
    setBusy("");
    if (!r.ok) { setErr(r.error ?? "Could not check the file."); return; }
    setLlmsRep(r.data.report);
  };
  const testBots = async () => {
    setErr(""); setBusy("bots"); setBots(null);
    const r = await call<BotTest>({ action: "bots", host });
    setBusy("");
    if (!r.ok) { setErr(r.error ?? "Could not run the test."); return; }
    setBots(r.data);
  };

  if (!mounted) return null;
  const hostOk = /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host);

  return (
    <div style={{ maxWidth: 900 }}>
      <div className="page-header">
        <Link href={host ? `/seo-geo/guide?host=${encodeURIComponent(host)}` : "/seo-geo"} style={{ display: "inline-flex", fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none", marginBottom: 8 }}>← Back to the guide</Link>
        <h1 className="page-title">Technical workbench</h1>
        <p className="page-subtitle">Build a robots.txt that keeps your own rules, write an llms.txt, and test whether AI bots can reach the site. This app cannot upload the files for you: copy or download them and put them in the site&apos;s root folder (Website Builder sites serve them already).</p>
      </div>
      {msg ? <p role="status" style={{ fontSize: "0.84rem" }}>{msg}</p> : null}
      {err ? <p role="alert" style={{ fontSize: "0.84rem", color: "var(--danger, #EF4444)" }}>{err}</p> : null}

      <div className="card" style={{ display: "grid", gap: 10, marginBottom: "1rem" }}>
        <div><label style={lab} htmlFor="tw-host">Website</label><input id="tw-host" className="input" style={full} value={host} onChange={(e) => setHost(e.target.value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""))} placeholder="example.com" /></div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-primary" disabled={!hostOk || busy === "inspect"} onClick={() => void inspect()}>{busy === "inspect" ? "Reading…" : "Read the current files (2 credits)"}</button>
          <button type="button" className="btn btn-secondary" disabled={!hostOk || busy === "bots"} onClick={() => void testBots()}>{busy === "bots" ? "Testing…" : "Test AI bot access (2 credits)"}</button>
        </div>
      </div>

      {bots ? (
        <div className="card" style={{ marginBottom: "1rem", display: "grid", gap: 8 }}>
          <strong>AI bot access</strong>
          <p style={{ margin: 0, fontSize: "0.78rem", color: "var(--text-muted)" }}>An ordinary browser request got {bots.baseline ?? "no answer"}. Each bot below was asked the way it asks. This test comes from our server, so a firewall that checks the sender&apos;s address will refuse it even if the real bot gets in: treat a refusal as a hint to check your firewall, not as proof.</p>
          {bots.rows.map((b) => <div key={b.bot} style={{ display: "flex", gap: 10, fontSize: "0.84rem" }}><strong style={{ width: 140 }}>{b.bot}</strong><span style={{ color: VERDICT[b.verdict][1] }}>{VERDICT[b.verdict][0]}</span><span style={{ color: "var(--text-muted)" }}>{b.status ?? "–"}</span></div>)}
        </div>
      ) : null}

      <div className="card" style={{ display: "grid", gap: 10, marginBottom: "1rem" }}>
        <strong>robots.txt</strong>
        {ins && !ins.robots.found ? <p style={{ margin: 0, fontSize: "0.82rem" }}>No robots.txt was found. The new file starts from nothing.</p> : null}
        {ins?.robots.traps.length ? <ul style={{ margin: 0, paddingLeft: "1.2rem", fontSize: "0.8rem", color: "#B45309" }}>{ins.robots.traps.map((t) => <li key={t.text}>{t.text}</li>)}</ul> : null}
        <div><label style={lab} htmlFor="tw-existing">Current file (paste it here if you did not read it above)</label><textarea id="tw-existing" className="input" style={{ ...full, ...mono }} rows={7} value={existing} maxLength={60000} onChange={(e) => { setExisting(e.target.value); setBuilt(null); }} /></div>
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
          <div><label style={lab} htmlFor="tw-policy">Policy for AI crawlers</label><select id="tw-policy" className="input" style={full} value={policy} onChange={(e) => { setPolicy(e.target.value as Policy); setBuilt(null); }}>{(Object.keys(POLICY_LABEL) as Policy[]).map((p) => <option key={p} value={p}>{POLICY_LABEL[p]}</option>)}</select></div>
          <div><label style={lab} htmlFor="tw-sm">Sitemap address (added only if the file has none)</label><input id="tw-sm" className="input" style={full} value={sitemap} onChange={(e) => { setSitemap(e.target.value); setBuilt(null); }} placeholder="https://example.com/sitemap.xml" /></div>
        </div>
        <div><button type="button" className="btn btn-primary" disabled={busy === "build"} onClick={() => void build()}>Build the new file</button></div>
        {built ? (
          <div style={{ display: "grid", gap: 10 }}>
            {built.notes.length ? <ul style={{ margin: 0, paddingLeft: "1.2rem", fontSize: "0.78rem", color: "var(--text-secondary)" }}>{built.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
            <div><strong style={{ fontSize: "0.84rem" }}>What changes</strong>
              <pre style={{ ...mono, margin: "4px 0 0", padding: 8, border: "1px solid var(--border)", borderRadius: 8, overflowX: "auto", maxHeight: 280 }}>{built.diff.map((d, i) => <div key={i} style={{ background: d.kind === "add" ? "#16A34A22" : d.kind === "del" ? "#EF444422" : undefined }}>{d.kind === "add" ? "+ " : d.kind === "del" ? "- " : "  "}{d.text}</div>)}</pre></div>
            <div><strong style={{ fontSize: "0.84rem" }}>Each AI crawler, before and after</strong>
              <div style={{ display: "grid", gap: 2, marginTop: 4, fontSize: "0.8rem" }}>{Object.keys(built.after).map((b) => <div key={b} style={{ display: "flex", gap: 10 }}><span style={{ width: 150 }}>{b}</span><span style={{ width: 70, color: COLOUR[built.before[b]] }}>{built.before[b]}</span><span aria-hidden>→</span><span style={{ color: COLOUR[built.after[b]] }}>{built.after[b]}</span></div>)}</div>
              <p style={{ margin: "4px 0 0", fontSize: "0.72rem", color: "var(--text-muted)" }}>Read with the same rules the scan uses, so a re-scan will show the same.</p></div>
            {built.traps.length ? <ul style={{ margin: 0, paddingLeft: "1.2rem", fontSize: "0.8rem", color: "#B45309" }}>{built.traps.map((t) => <li key={t.text}>{t.text}</li>)}</ul> : null}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button type="button" className="btn btn-secondary" onClick={() => void copy(built.text)}>Copy</button><button type="button" className="btn btn-secondary" onClick={() => download("robots.txt", built.text)}>Download robots.txt</button></div>
          </div>
        ) : null}
      </div>

      <div className="card" style={{ display: "grid", gap: 10, marginBottom: "1rem" }}>
        <strong>llms.txt</strong>
        <p style={{ margin: 0, fontSize: "0.78rem", color: "var(--text-muted)" }}>A short plain summary of the site for AI tools. It is a proposed convention and no engine has promised to read it, so treat it as cheap housekeeping, not a ranking lever.</p>
        <div><button type="button" className="btn btn-secondary" disabled={!hostOk || busy === "draft"} onClick={() => void draftLlms()}>Draft from my latest scan</button></div>
        <div><label style={lab} htmlFor="tw-llms">File</label><textarea id="tw-llms" className="input" style={{ ...full, ...mono }} rows={9} value={llms} maxLength={60000} onChange={(e) => { setLlms(e.target.value); setLlmsRep(null); }} /></div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-primary" disabled={!llms.trim() || busy === "llms"} onClick={() => void checkLlms()}>Check the file</button>
          <button type="button" className="btn btn-secondary" disabled={!llms.trim()} onClick={() => void copy(llms)}>Copy</button>
          <button type="button" className="btn btn-secondary" disabled={!llms.trim()} onClick={() => download("llms.txt", llms)}>Download llms.txt</button>
        </div>
        {llmsRep ? <div style={{ fontSize: "0.82rem" }}><strong>Score {llmsRep.score}</strong> · {llmsRep.linkCount} links in {llmsRep.sectionCount} sections{llmsRep.issues.length ? <ul style={{ margin: "4px 0 0", paddingLeft: "1.2rem" }}>{llmsRep.issues.map((i) => <li key={i}>{i}</li>)}</ul> : <p style={{ margin: "4px 0 0" }}>The format is valid.</p>}</div> : null}
      </div>
    </div>
  );
}
