// AI Audit: the browser, live. It shows what the AI Audit agent's browser is looking at (the GMB Everywhere sign-in, the Google profile being audited)
// and lets the person steer it by hand: click on the picture, type, scroll, press keys, go to another address (for example another profile link), back and reload.
// The page only receives pictures; the browser itself runs on the server.

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/pipeline/ui";

interface Agent { name: string; url: string; at: number }
interface Extension { installed: boolean; name: string; version: string }
interface State { open: boolean; url: string; title: string; loginForm: boolean; blocker: "captcha" | "code" | null; agent: Agent | null; extension?: Extension; message?: string }
interface Step { action: "goto" | "clickAt" | "typeText" | "press" | "scroll" | "back" | "reload"; value?: string }

const W = 1280, H = 720;
const SPECIAL = new Set(["Enter", "Tab", "Escape", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "PageDown", "PageUp", "Home", "End", "Backspace"]);
// Google Maps with a list of businesses: the GMB Everywhere extension shows its buttons here.
const MAPS = "https://www.google.com/maps/search/restaurants%20nearby";
const CLOSED: State = { open: false, url: "", title: "", loginForm: false, blocker: null, agent: null };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function OpenMausBotBrowser() {
  const [st, setSt] = useState<State>(CLOSED);
  const [img, setImg] = useState<string | null>(null);
  const [live, setLive] = useState({ url: "", title: "" });
  const [addr, setAddr] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const editing = useRef(false);
  const wrap = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const buf = useRef("");
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  // One look at a time: a slow answer must not be followed by more requests piling up behind it. Quicker while the browser is open, calmer while it is closed.
  const looking = useRef(false);
  const refresh = useCallback(async () => {
    if (looking.current) return;
    looking.current = true;
    try {
      const r = await fetch("/api/ai-audit/browser", { cache: "no-store", signal: AbortSignal.timeout(15_000) }).catch(() => null);
      const j = r && r.ok ? ((await r.json().catch(() => null)) as (State & { ok?: boolean }) | null) : null;
      if (j) setSt({ open: !!j.open, url: j.url ?? "", title: j.title ?? "", loginForm: !!j.loginForm, blocker: j.blocker ?? null, agent: j.agent ?? null, extension: j.extension, message: j.message });
    } finally { looking.current = false; }
  }, []);
  const isOpen = st.open;
  useEffect(() => { void refresh(); const t = window.setInterval(() => { if (!document.hidden) void refresh(); }, isOpen ? 3000 : 6000); return () => window.clearInterval(t); }, [refresh, isOpen]);

  // The live picture: ask for one newer than the last, which the server holds until there is one.
  useEffect(() => {
    if (!st.open) { setImg((p) => { if (p) URL.revokeObjectURL(p); return null; }); return; }
    let stop = false, since = 0;
    void (async () => {
      while (!stop) {
        try {
          const r = await fetch(`/api/ai-audit/browser/frame?since=${since}&wait=8000`, { cache: "no-store" });
          if (stop) return;
          if (r.status === 200) {
            const seq = Number(r.headers.get("x-frame-seq"));
            const blob = await r.blob();
            if (Number.isFinite(seq)) since = seq;
            const dec = (h: string | null) => { try { return h ? decodeURIComponent(h) : ""; } catch { return ""; } };
            setLive({ url: dec(r.headers.get("x-page-url")), title: dec(r.headers.get("x-page-title")) });
            setImg((p) => { if (p) URL.revokeObjectURL(p); return URL.createObjectURL(blob); });
          } else if (r.status === 404) { void refresh(); await sleep(3000); }
          else if (r.status !== 204) await sleep(2000);
        } catch { await sleep(2000); }
      }
    })();
    return () => { stop = true; };
  }, [st.open, refresh]);

  useEffect(() => { if (!editing.current) setAddr(live.url || st.url); }, [live.url, st.url]);

  // One thing at a time, in the order the person did them.
  const send = useCallback((step: Step) => {
    chain.current = chain.current.then(async () => {
      const r = await fetch("/api/ai-audit/browser", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "step", step }) }).catch(() => null);
      const j = r ? ((await r.json().catch(() => null)) as { error?: string } | null) : null;
      if (!r || !r.ok) setErr(j?.error ?? "The browser did not answer.");
      else setErr("");
    });
  }, []);

  const flush = useCallback(() => {
    if (flushTimer.current) { clearTimeout(flushTimer.current); flushTimer.current = null; }
    const t = buf.current; buf.current = "";
    for (let i = 0; i < t.length; i += 300) send({ action: "typeText", value: t.slice(i, i + 300) });
  }, [send]);
  const queueText = (t: string) => { buf.current += t; if (buf.current.length >= 250) flush(); else { if (flushTimer.current) clearTimeout(flushTimer.current); flushTimer.current = setTimeout(flush, 250); } };

  // A wheel turn over the picture scrolls the page, not AI Audit.
  useEffect(() => {
    const el = wrap.current;
    if (!el || !st.open) return;
    let acc = 0, t: ReturnType<typeof setTimeout> | null = null;
    const h = (e: WheelEvent) => {
      e.preventDefault();
      acc += e.deltaY;
      if (t) clearTimeout(t);
      t = setTimeout(() => { const px = Math.max(-1500, Math.min(1500, Math.round(acc))); acc = 0; if (px) send({ action: "scroll", value: String(px) }); }, 120);
    };
    el.addEventListener("wheel", h, { passive: false });
    return () => { el.removeEventListener("wheel", h); if (t) clearTimeout(t); };
  }, [st.open, send]);

  const open = async () => {
    setBusy(true); setErr(""); setNote("Starting the browser…");
    for (let i = 0; i < 6; i++) {
      const r = await fetch("/api/ai-audit/browser", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "open" }), signal: AbortSignal.timeout(120_000) }).catch(() => null);
      const j = r ? ((await r.json().catch(() => null)) as (State & { ok?: boolean; starting?: boolean; error?: string }) | null) : null;
      if (j?.ok) {
        setSt({ open: !!j.open, url: j.url ?? "", title: j.title ?? "", loginForm: !!j.loginForm, blocker: j.blocker ?? null, agent: j.agent ?? null, extension: j.extension });
        setNote("");
        if (!j.open) setErr(j.message ?? "The browser did not stay open. Press Open browser again.");
        break;
      }
      if (j?.starting) { setNote(j.error ?? "The browser is starting. The first start can take a few minutes…"); continue; }
      setErr(j?.error ?? (r ? `The server answered ${r.status}.` : "The server did not answer in time.")); setNote(""); break;
    }
    setBusy(false);
  };
  const close = async () => {
    setBusy(true);
    const r = await fetch("/api/ai-audit/browser", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "close" }) }).catch(() => null);
    if (r?.ok) { setSt(CLOSED); toast("The browser was closed.", "success"); }
    setBusy(false);
  };

  const go = (e: React.FormEvent) => {
    e.preventDefault();
    let u = addr.trim();
    if (!u) return;
    if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
    editing.current = false;
    send({ action: "goto", value: u });
  };
  const click = (e: React.MouseEvent<HTMLImageElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    flush();
    send({ action: "clickAt", value: `${Math.min(W - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * W)))},${Math.min(H - 1, Math.max(0, Math.round(((e.clientY - r.top) / r.height) * H)))}` });
    wrap.current?.focus();
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (SPECIAL.has(e.key)) { e.preventDefault(); flush(); send({ action: "press", value: e.key }); }
    else if (e.key.length === 1) { e.preventDefault(); queueText(e.key); }
  };
  const paste = (e: React.ClipboardEvent) => { const t = e.clipboardData.getData("text").replace(/[\u0000-\u001f\u007f]/g, " "); if (t) { e.preventDefault(); flush(); queueText(t); flush(); } };
  const btn: React.CSSProperties = { fontSize: "0.74rem" };
  const ext = st.extension;
  const extLine = !ext ? "" : ext.installed
    ? `${ext.name}${ext.version ? ` ${ext.version}` : ""} extension: installed in this browser. Open a business on Google Maps and its buttons (Basic, Website, AI, Rank Check, Review, Post) appear under the name.`
    : "GMB Everywhere extension: not installed yet. Run npm run omb:extension, then close and reopen this browser.";
  // A picture from the server, not a site image: next/image has nothing to optimise here.
  /* eslint-disable-next-line @next/next/no-img-element */
  const shot = img ? <img ref={picture} src={img} alt={live.title || "The browser"} onClick={click} draggable={false} style={{ width: "100%", height: "100%", objectFit: "contain", display: "block", cursor: "pointer", userSelect: "none" }} /> : null;

  return (
    <div className="card animate-fade-up" style={{ marginBottom: "1rem", display: "grid", gap: "0.5rem" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
        <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>Live browser</h3>
        <span className={st.open ? "badge badge-success" : "badge"} style={{ fontSize: "0.7rem" }}>{st.open ? "Live" : "Closed"}</span>
        <span style={{ flex: 1 }} />
        {st.open ? <button type="button" className="btn-ghost" style={btn} disabled={busy} onClick={() => void close()}>Close browser</button>
          : <button type="button" className="btn-primary" style={{ fontSize: "0.78rem" }} disabled={busy} onClick={() => void open()}>{busy ? "Opening…" : "Open browser"}</button>}
      </div>

      {!st.open ? (
        <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--text-secondary)" }}>
          Watch the browser the AI Audit agent uses (GMB Everywhere sign-in, the Google profile being audited) and take over by hand when you need to: solve a check, enter a code, or change the profile link it opened. {note}
        </p>
      ) : null}
      {extLine ? <p role="note" style={{ margin: 0, fontSize: "0.76rem", color: ext?.installed ? "var(--text-secondary)" : "var(--yellow-400, #facc15)" }}>{ext?.installed ? "✓ " : "! "}{extLine}</p> : null}
      {st.open ? (
        <>
          {st.agent ? (
            <p role="status" style={{ margin: 0, fontSize: "0.78rem", color: "var(--text-secondary)" }}>
              The AI Audit agent opened the Google profile of <b style={{ color: "var(--text-primary)" }}>{st.agent.name}</b>. To audit a different profile, go to its link below.{" "}
              <button type="button" className="btn-ghost" style={btn} onClick={() => send({ action: "goto", value: st.agent!.url })}>Open that link again</button>
            </p>
          ) : null}
          {st.blocker ? <p role="alert" style={{ margin: 0, fontSize: "0.78rem", color: "var(--yellow-400, #facc15)" }}>{st.blocker === "captcha" ? "This page asks you to prove you are human. Do it in the picture below." : "This page asks for a verification code. Type it in the picture below."}</p> : null}
          <form onSubmit={go} style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
            <button type="button" className="btn-ghost" style={btn} title="Back" aria-label="Back" onClick={() => send({ action: "back" })}>←</button>
            <button type="button" className="btn-ghost" style={btn} title="Reload" aria-label="Reload" onClick={() => send({ action: "reload" })}>↻</button>
            <button type="button" className="btn-ghost" style={btn} title="Go to Google Maps, where the GMB Everywhere buttons show" onClick={() => send({ action: "goto", value: MAPS })}>Maps</button>
            <input className="input" aria-label="Address" style={{ flex: 1, minWidth: 0 }} value={addr} placeholder="Paste a Google Maps or profile link and press Go" onFocus={() => { editing.current = true; }} onBlur={() => { editing.current = false; }} onChange={(e) => setAddr(e.target.value)} />
            <button type="submit" className="btn-primary" style={btn}>Go</button>
          </form>
          <div ref={wrap} tabIndex={0} onKeyDown={key} onPaste={paste} aria-label="Live browser. Click to click, type to type." style={{ outline: "none", position: "relative", width: "100%", aspectRatio: `${W} / ${H}`, background: "#0b0b10", border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden" }}>
            {shot ?? <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "var(--text-secondary)", fontSize: "0.85rem" }}>Waiting for the first picture…</div>}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); if (typed) { flush(); queueText(typed); flush(); setTyped(""); } }} style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
            <input className="input" aria-label="Text to type into the page" style={{ flex: 1, minWidth: 160 }} value={typed} maxLength={300} placeholder="Type here to send text to the field that is selected" onChange={(e) => setTyped(e.target.value)} />
            <button type="submit" className="btn-ghost" style={btn} disabled={!typed}>Send text</button>
            {(["Enter", "Tab", "Escape", "Backspace"] as const).map((k) => <button key={k} type="button" className="btn-ghost" style={btn} onClick={() => { flush(); send({ action: "press", value: k }); }}>{k === "Escape" ? "Esc" : k === "Backspace" ? "⌫" : k}</button>)}
            <button type="button" className="btn-ghost" style={btn} onClick={() => send({ action: "scroll", value: "-500" })}>Scroll up</button>
            <button type="button" className="btn-ghost" style={btn} onClick={() => send({ action: "scroll", value: "500" })}>Scroll down</button>
          </form>
          <p style={{ margin: 0, fontSize: "0.72rem", color: "var(--text-secondary)" }}>Click the picture to click. With the picture selected, what you type goes into the page. Passwords you type here go straight to the page and are not saved.</p>
        </>
      ) : null}
      {err ? <p role="alert" style={{ margin: 0, fontSize: "0.78rem", color: "var(--red-400, #f87171)" }}>{err}</p> : null}
      {!st.open && st.message ? <p style={{ margin: 0, fontSize: "0.76rem", color: "var(--text-secondary)" }}>{st.message}</p> : null}
    </div>
  );
}
