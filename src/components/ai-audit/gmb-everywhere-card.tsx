// AI Audit: connect GMB Everywhere so audits also report what is wrong with the Google profile. The connection is made by the browser on the server:
// the person types their GMB Everywhere email and password here once, the server types them into GMB Everywhere's sign-in page in that browser, and keeps nothing.
// Nothing opens in the person's own browser, and nothing secret is ever sent back to the page.

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/pipeline/ui";

interface Tool { name: string; description: string; readOnly: boolean; required: string[] }
interface Job { phase: "opening" | "signing-in" | "approving" | "needs-you" | "finishing" | "connected" | "failed"; message: string; needs?: "captcha" | "code" }
interface Browser { configured: boolean; reachable: boolean; message: string }
interface Status { connected: boolean; /** false for a reseller: the agency's admin connects it, they only see the state. */ canConnect?: boolean; appSignedIn?: boolean; connectedAt: number | null; tools: Tool[]; toolsAt: number | null; job: Job | null; browser?: Browser; problem?: string }

const EMPTY: Status = { connected: false, connectedAt: null, tools: [], toolsAt: null, job: null };
const working = (j: Job | null): boolean => !!j && j.phase !== "connected" && j.phase !== "failed";

export function GmbEverywhereCard() {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const told = useRef("");

  const load = useCallback(async (o: { tools?: boolean; poll?: boolean } = {}) => {
    const q = [o.tools ? "tools=1" : "", o.poll ? "poll=1" : ""].filter(Boolean).join("&");
    // A first visit can take a while (the server compiles the page); never leave the card on "Checking…" without saying what happened.
    const r = await fetch(`/api/ai-audit/gmb-everywhere${q ? `?${q}` : ""}`, { cache: "no-store", signal: AbortSignal.timeout(120_000) }).catch(() => null);
    const j = r && r.ok ? ((await r.json().catch(() => null)) as Status | null) : null;
    if (j) { setS((x) => ({ ...j, browser: j.browser ?? x?.browser })); if (j.problem) { setErr(j.problem); toast(j.problem, "error"); } }
    else { setS((x) => x ?? EMPTY); setErr(r && r.status === 401 ? "Sign in again, then reopen this page." : "Could not check the GMB Everywhere connection."); }
    return j;
  }, []);
  useEffect(() => { void load(); }, [load]);

  // While the browser is signing in, look at its progress every two seconds; say how it ended once.
  const active = working(s?.job ?? null);
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => { void load({ poll: true }); }, 2000);
    return () => window.clearInterval(t);
  }, [active, load]);
  useEffect(() => {
    const j = s?.job;
    if (!j || working(j) || told.current === `${j.phase}:${j.message}`) return;
    told.current = `${j.phase}:${j.message}`;
    if (j.phase === "connected") { toast(`${j.message} New audits will include its findings.`, "success"); setForm(false); setErr(""); }
    else setErr(j.message);
  }, [s?.job]);

  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr("");
    const r = await fetch("/api/ai-audit/gmb-everywhere", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: email, password }), signal: AbortSignal.timeout(120_000) }).catch(() => null);
    setPassword("");
    const j = r ? ((await r.json().catch(() => null)) as { job?: Job; error?: string } | null) : null;
    if (j?.job) { told.current = ""; setS((x) => ({ ...(x ?? EMPTY), job: j.job! })); }
    else setErr(j?.error ?? (r ? `The server answered ${r.status}.` : "The server did not answer in time."));
    setBusy(false);
  };
  const disconnect = async () => {
    setBusy(true);
    const r = await fetch("/api/ai-audit/gmb-everywhere", { method: "DELETE" }).catch(() => null);
    const j = r?.ok ? ((await r.json().catch(() => null)) as Status | null) : null;
    if (j) { setS((x) => ({ ...j, browser: x?.browser })); setErr(""); toast("GMB Everywhere was disconnected.", "success"); }
    setBusy(false);
  };
  const refresh = async () => { setBusy(true); await load({ tools: true }); setBusy(false); };
  const browserDown = s?.browser && (!s.browser.configured || !s.browser.reachable);
  // The agency's admin connects GMB Everywhere once, for everybody; a reseller only sees whether it is connected.
  const can = s?.canConnect !== false;

  return (
    <div className="card animate-fade-up" style={{ marginBottom: "1rem", display: "grid", gap: "0.5rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
        <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>GMB Everywhere</h3>
        <span className={s?.connected ? "badge badge-success" : "badge"} style={{ fontSize: "0.7rem" }}>{s == null ? "Checking…" : s.connected ? "Connected" : "Not connected"}</span>
        <span style={{ flex: 1 }} />
        {!can ? null : s?.connected ? (
          <>
            <button type="button" className="btn-ghost" style={{ fontSize: "0.75rem" }} disabled={busy} onClick={() => void refresh()}>Refresh tools</button>
            <button type="button" className="btn-ghost" style={{ fontSize: "0.75rem" }} disabled={busy} onClick={() => void disconnect()}>Disconnect</button>
          </>
        ) : !form && !active ? (
          <button type="button" className="btn-primary" style={{ fontSize: "0.78rem" }} onClick={() => { setForm(true); setErr(""); }}>Connect GMB Everywhere</button>
        ) : null}
      </div>
      <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-secondary)" }}>
        {!can
          ? s?.connected
            ? "Your agency has connected GMB Everywhere for everyone, so there is nothing to sign in to. Each new audit asks it to look at the business's Google profile, and its findings appear in the report under Google Business Profile."
            : "Your agency has not connected GMB Everywhere yet. Your admin connects it once here, and then every audit includes its findings, with nothing for you to sign in to."
          : s?.connected
          ? `Each new audit asks GMB Everywhere to look at the business's Google profile. Its findings appear in the report under Google Business Profile, marked “GMB Everywhere”.${s.connectedAt ? ` Connected ${new Date(s.connectedAt).toLocaleDateString()}.` : ""} It is saved for good (encrypted) and used for every reseller's audits too, so nobody else has to sign in.`
          : "The browser on the server signs in to GMB Everywhere for you; nothing opens in your own browser, and you can watch and steer it in the live browser panel below. Audits then add GMB Everywhere's findings about the Google profile to the report."}
      </p>

      {can && !s?.connected && form && !active ? (
        <form onSubmit={(e) => void connect(e)} style={{ display: "grid", gap: "0.5rem", maxWidth: 420 }}>
          <input className="input" type="email" name="gmbe-email" autoComplete="off" placeholder="GMB Everywhere email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={300} />
          <input className="input" type="password" name="gmbe-secret" autoComplete="new-password" placeholder="GMB Everywhere password" value={password} onChange={(e) => setPassword(e.target.value)} required maxLength={300} />
          <p style={{ margin: 0, fontSize: "0.74rem", color: "var(--text-secondary)" }}>Sent once to the browser to sign in. It is not saved or logged, and only the sign-in token GMB Everywhere gives back is kept (encrypted).</p>
          {browserDown ? <p role="alert" style={{ margin: 0, fontSize: "0.76rem", color: "var(--red-400, #f87171)" }}>{s?.browser?.message}</p> : null}
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button type="submit" className="btn-primary" style={{ fontSize: "0.78rem" }} disabled={busy || !email || !password}>{busy ? "Starting…" : "Sign in with the built-in browser"}</button>
            <button type="button" className="btn-ghost" style={{ fontSize: "0.75rem" }} onClick={() => { setForm(false); setPassword(""); }}>Cancel</button>
          </div>
        </form>
      ) : null}

      {active ? <p role="status" style={{ margin: 0, fontSize: "0.8rem" }}>⏳ {s?.job?.message}</p> : null}
      {err ? (
        <p role="alert" style={{ margin: 0, fontSize: "0.78rem", color: "var(--red-400, #f87171)" }}>
          {err} <button type="button" className="btn-ghost" style={{ fontSize: "0.72rem" }} onClick={() => { setErr(""); if (!s?.connected) setForm(true); void load(); }}>{s?.connected ? "Retry" : "Try again"}</button>
        </p>
      ) : null}
      {can && s?.connected && s.tools.length > 0 ? (
        <details>
          <summary style={{ cursor: "pointer", fontSize: "0.78rem", color: "var(--text-secondary)" }}>{s.tools.length} GMB Everywhere tool{s.tools.length === 1 ? "" : "s"} found</summary>
          <ul style={{ margin: "0.4rem 0 0", paddingLeft: "1.1rem", fontSize: "0.76rem", color: "var(--text-secondary)" }}>
            {s.tools.map((t) => <li key={t.name}><b style={{ color: "var(--text-primary)" }}>{t.name}</b>{t.description ? ` — ${t.description.slice(0, 140)}` : ""}</li>)}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
