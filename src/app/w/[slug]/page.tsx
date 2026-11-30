"use client";

// Public Evergreen Webinar page — /w/[slug].
// Each visitor gets a personal session: (optional) registration → countdown → the video
// plays "live" from the start in real time → ended screen (with optional re-watch block).
// Session state lives in the visitor's browser so refreshing resumes at the right moment.

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { WebinarRoom, themeVars, type UserChatMessage } from "@/components/webinars/room";
import { visitorGet, visitorId, visitorIdReady, visitorSet } from "@/lib/visitor/client";
import { broadcastElapsed, formatBlock, formatCountdown, formatSlot, newId, sessionStartAt, themeById, type PublicWebinar } from "@/lib/webinars/shared";

interface Session {
  sessionId: string;
  startAt: number;
  name?: string;
  email?: string;
  phone?: string;
  finishedAt?: number;
}

const sessionKey = (slug: string) => `cluvex:webinar-session:${slug}`;

// The visitor's personal session is kept on the server (keyed by an anonymous cookie), not in the browser,
// so refreshing resumes at the right moment. An old localStorage session is migrated up when first read.
async function loadSession(slug: string): Promise<Session | null> {
  try {
    const raw = await visitorGet(`webinar-session:${slug}`, sessionKey(slug));
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch { return null; }
}
function saveSession(slug: string, s: Session | null) {
  void visitorSet(`webinar-session:${slug}`, s ? JSON.stringify(s) : null);
}

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; webinar: PublicWebinar };

function PublicWebinarContent() {
  const params = useParams();
  const search = useSearchParams();
  const slug = typeof params?.slug === "string" ? params.slug : "";
  const preview = search.get("preview") === "1";

  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [session, setSession] = useState<Session | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // Server clock − this device's clock: every visitor measures the broadcast on the SERVER's time.
  const [offset, setOffset] = useState(0);
  const [messages, setMessages] = useState<UserChatMessage[]>([]);
  const [peers, setPeers] = useState<UserChatMessage[]>([]);
  const [form, setForm] = useState({ name: "", email: "", phone: "" });
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const completedRef = useRef(false);
  const joinedRef = useRef(false);

  const track = useCallback((type: string, extra: Record<string, unknown> = {}) => {
    if (preview) return;
    void fetch(`/api/w/${encodeURIComponent(slug)}/event`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ type, sessionId: session?.sessionId ?? visitorId(), name: session?.name, ...extra }),
      keepalive: true,
    }).catch(() => undefined);
  }, [slug, session, preview]);

  // Load config + restore/create session.
  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    (async () => {
      try {
        const t0 = Date.now();
        const res = await fetch(`/api/w/${encodeURIComponent(slug)}${preview ? "?preview=1" : ""}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled) return;
        if (typeof data.serverNow === "number") setOffset(data.serverNow - (t0 + Date.now()) / 2);
        if (!res.ok || !data.ok) { setLoad({ state: "error", message: data.code === "not_live" ? "This webinar isn't live yet. Please check back soon." : "We couldn't find this webinar." }); return; }
        const w: PublicWebinar = data.webinar;
        setLoad({ state: "ready", webinar: w });
        let s = preview ? null : await loadSession(slug); // also identifies this browser (visitorId below)
        if (!w.requireRegistration && !s) {
          s = { sessionId: newId("s"), startAt: sessionStartAt(w, Date.now()) };
          saveSession(slug, s);
        }
        if (preview) s = { sessionId: "preview", startAt: Date.now() + w.startsInMin * 60_000, name: "Preview" };
        setSession(s);
      } catch {
        if (!cancelled) setLoad({ state: "error", message: "Something went wrong loading this webinar." });
      }
    })();
    return () => { cancelled = true; };
  }, [slug, preview]);

  // One-second clock.
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const w = load.state === "ready" ? load.webinar : null;
  // Countdown mode = one shared broadcast clock (Go live → starts after "Starts in", pause freezes it
  // for everyone). Fixed-time mode and the editor preview keep their own per-visitor timing.
  const synced = !preview && w !== null && w.scheduleMode !== "fixed";
  const bc = synced ? w?.broadcast ?? null : null;
  const syncNow = now + offset;
  const bcElapsed = bc ? broadcastElapsed(bc, syncNow) : -1; // seconds; < 0 = counting down
  const paused = Boolean(bc?.pausedAt);
  const elapsed = session && w ? Math.max(0, synced ? bcElapsed : (now - session.startAt) / 1000) : 0;
  const beforeStart = session ? (synced ? bcElapsed < 0 : now < session.startAt) : false;
  const countdownSec = synced ? (bc ? (bc.startAt - (bc.pausedAt ?? syncNow)) / 1000 : 0) : session ? (session.startAt - now) / 1000 : 0;
  const ended = Boolean(w && session && w.videoLengthSec > 0 && elapsed >= w.videoLengthSec);

  // Stay in step with the host: pick up Pause / Resume / End / a new Go live within a few seconds.
  useEffect(() => {
    if (!slug || preview || load.state === "loading") return;
    let cancelled = false;
    const poll = async () => {
      try {
        const t0 = Date.now();
        const res = await fetch(`/api/w/${encodeURIComponent(slug)}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !data.ok) { setLoad({ state: "error", message: "This webinar isn't live right now. Please check back soon." }); return; }
        if (typeof data.serverNow === "number") setOffset(data.serverNow - (t0 + Date.now()) / 2);
        const next: PublicWebinar = data.webinar;
        setLoad({ state: "ready", webinar: next });
        setSession((cur) => {
          if (cur || next.requireRegistration) return cur;
          const created: Session = { sessionId: newId("s"), startAt: sessionStartAt(next, Date.now()) };
          saveSession(slug, created);
          return created;
        });
      } catch { /* offline blip — keep the last known state */ }
    };
    const t = window.setInterval(poll, 3000);
    return () => { cancelled = true; window.clearInterval(t); };
  }, [slug, preview, load.state]);

  // Analytics: page view once per session, join when the room opens, complete at the end.
  const viewedRef = useRef(false);
  const ready = load.state === "ready";
  useEffect(() => {
    if (!ready || viewedRef.current) return;
    viewedRef.current = true;
    // Wait until the server has identified this browser so unique visitors are counted by a stable id.
    if (!preview) void visitorIdReady().then((vid) => fetch(`/api/w/${encodeURIComponent(slug)}/event`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "view", sessionId: vid }), keepalive: true,
    })).catch(() => undefined);
  }, [ready, slug, preview]);
  useEffect(() => { if (session && w && !beforeStart && !ended && !joinedRef.current) { joinedRef.current = true; track("join"); } }, [session, w, beforeStart, ended, track]);
  useEffect(() => {
    if (!session || !w || !ended || completedRef.current) return;
    completedRef.current = true;
    track("complete");
    if (!preview && !session.finishedAt) { const next = { ...session, finishedAt: Date.now() }; setSession(next); saveSession(slug, next); }
  }, [ended, session, w, track, slug, preview]);

  const register = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!w) return;
    setBusy(true); setFormError("");
    const sessionId = newId("s");
    try {
      const res = await fetch(`/api/w/${encodeURIComponent(slug)}/register`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: form.name, email: form.email, phone: form.phone, sessionId }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) { setFormError(data.error ?? "Couldn't register. Please try again."); return; }
      const s: Session = { sessionId, startAt: sessionStartAt(w, Date.now()), name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim() };
      saveSession(slug, s);
      setSession(s);
    } catch { setFormError("Network error. Please try again."); }
    finally { setBusy(false); }
  };

  // Other visitors' messages: poll while the room is open so everyone's chat shows up live.
  const roomOpen = Boolean(session && w && !beforeStart && !ended);
  const elapsedRef = useRef(0);
  elapsedRef.current = elapsed;
  useEffect(() => {
    if (!roomOpen || preview || !session) return;
    let cancelled = false;
    let since = Date.now() - 90_000; // show what was said just before they arrived
    const tick = async () => {
      try {
        const res = await fetch(`/api/w/${encodeURIComponent(slug)}/chat?since=${since}&sid=${encodeURIComponent(session.sessionId)}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled || !data.ok) return;
        since = Math.max(since, data.now ?? since);
        const fresh = (data.messages as { id: string; name?: string; text: string }[]).map((m): UserChatMessage => ({ id: m.id, atSec: elapsedRef.current, name: m.name?.trim() || "Guest", text: m.text, mine: false }));
        if (fresh.length) setPeers((cur) => [...cur, ...fresh.filter((f) => !cur.some((c) => c.id === f.id))].slice(-100));
      } catch { /* try again next tick */ }
    };
    void tick();
    const t = window.setInterval(tick, 3000);
    return () => { cancelled = true; window.clearInterval(t); };
  }, [roomOpen, preview, slug, session]);

  const send = (text: string) => {
    const name = session?.name?.trim() || "You";
    setMessages((m) => [...m, { id: newId("u"), atSec: elapsed, name, text }]);
    track("chat", { text });
  };

  const watchAgain = () => {
    if (!w) return;
    const s: Session = { sessionId: newId("s"), startAt: sessionStartAt(w, Date.now()), name: session?.name, email: session?.email };
    saveSession(slug, s);
    completedRef.current = false; joinedRef.current = false;
    setMessages([]);
    setSession(s);
  };

  if (load.state === "loading") return <Shell><p style={{ color: "#9ca3af" }}>Loading…</p></Shell>;
  if (load.state === "error") return <Shell><h1 style={{ fontSize: 20, margin: 0 }}>Webinar unavailable</h1><p style={{ color: "#9ca3af" }}>{load.message}</p></Shell>;

  const webinar = load.webinar;
  const theme = themeById(webinar.theme);
  // 1) Registration gate
  if (!session) {
    return (
      <Stage theme={theme}>
        <span style={{ display: "inline-block", background: "var(--w-accent)", color: "var(--w-accent-text)", fontSize: 10, fontWeight: 800, letterSpacing: ".08em", padding: "3px 10px", borderRadius: 99 }}>FREE LIVE WEBINAR</span>
        <h1 style={{ fontSize: 24, margin: "14px 0 6px", lineHeight: 1.2 }}>{webinar.title}</h1>
        {webinar.presenterName && <p style={{ color: "var(--w-muted)", margin: "0 0 18px", fontSize: 14 }}>with {webinar.presenterName}{webinar.presenterTitle ? `, ${webinar.presenterTitle}` : ""}</p>}
        <form onSubmit={register} style={{ display: "grid", gap: 10, textAlign: "left" }}>
          <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your name" aria-label="Your name" style={inputStyle} />
          <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Your email" aria-label="Your email" style={inputStyle} />
          {webinar.collectPhone ? (
            <input required type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Your phone number" aria-label="Your phone number" style={inputStyle} />
          ) : null}
          {formError && <div role="alert" style={{ color: "#ef4444", fontSize: 13 }}>{formError}</div>}
          <button disabled={busy} type="submit" style={{ background: "var(--w-accent)", color: "var(--w-accent-text)", border: 0, borderRadius: 10, padding: "12px 16px", fontWeight: 800, fontSize: 14, cursor: "pointer", opacity: busy ? 0.7 : 1 }}>{busy ? "Registering…" : "Save my seat"}</button>
        </form>
      </Stage>
    );
  }

  // 2) Countdown
  if (beforeStart) {
    return (
      <Stage theme={theme}>
        <span style={{ fontSize: 12, color: "var(--w-muted)", fontWeight: 700, letterSpacing: ".06em" }}>{paused ? "PAUSED — WILL RESUME SOON" : "STARTING SOON"}</span>
        <h1 style={{ fontSize: 22, margin: "8px 0 18px" }}>{webinar.title}</h1>
        <div style={{ fontSize: 56, fontWeight: 800, fontVariantNumeric: "tabular-nums", color: "var(--w-accent)", lineHeight: 1 }}>{formatCountdown(countdownSec)}</div>
        {webinar.scheduleMode === "fixed" ? (
          <p style={{ color: "var(--w-text)", fontSize: 14, marginTop: 14, fontWeight: 600 }}>Live session: {formatSlot(session.startAt)}</p>
        ) : null}
        <p style={{ color: "var(--w-muted)", fontSize: 13.5, marginTop: 16 }}>{session.name ? `${session.name}, your` : "Your"} seat is reserved. Keep this page open — the webinar starts automatically.</p>
      </Stage>
    );
  }

  // 3) Ended — with the optional re-watch block
  if (ended) {
    const blockMs = webinar.rewatchBlockMin * 60_000;
    const remaining = blockMs > 0 && session.finishedAt ? session.finishedAt + blockMs - now : 0;
    return (
      <Stage theme={theme}>
        <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>Thanks for watching!</h1>
        {synced ? (
          <p style={{ color: "var(--w-muted)", margin: 0, fontSize: 14 }}>The session has ended.</p>
        ) : remaining > 0 ? (
          <p style={{ color: "var(--w-muted)", margin: 0, fontSize: 14 }}>The session has ended. You can watch again in {formatBlock(Math.ceil(remaining / 60_000))}.</p>
        ) : (
          <>
            <p style={{ color: "var(--w-muted)", margin: "0 0 18px", fontSize: 14 }}>The session has ended. Want to see it again?</p>
            <button onClick={watchAgain} style={{ background: "var(--w-accent)", color: "var(--w-accent-text)", border: 0, borderRadius: 10, padding: "11px 20px", fontWeight: 800, cursor: "pointer" }}>Watch again</button>
          </>
        )}
      </Stage>
    );
  }

  // 5) Live room
  return (
    <div style={{ minHeight: "100vh", background: theme.bg }}>
      {preview && <div style={{ background: "#f59e0b", color: "#000", textAlign: "center", fontSize: 12, fontWeight: 700, padding: 6 }}>Preview mode — views are not tracked</div>}
      <WebinarRoom
        webinar={webinar}
        elapsed={elapsed}
        videoStart={elapsed}
        videoKey={synced && bc ? `${bc.startAt}:${bc.pausedMs}:${paused ? 1 : 0}` : `${session.sessionId}:${session.startAt}`}
        paused={paused}
        userMessages={[...peers, ...messages]}
        viewerName={session.name}
        onSend={send}
        onOfferView={() => track("offer_view")}
        onOfferClick={() => track("offer_click")}
      />
    </div>
  );
}

const inputStyle: React.CSSProperties = { width: "100%", background: "var(--w-panel2)", color: "var(--w-text)", border: "1px solid var(--w-border)", borderRadius: 10, padding: "11px 12px", fontSize: 14, outline: "none" };

function Shell({ children }: { children: React.ReactNode }) {
  return <div style={{ minHeight: "100vh", background: "#0a0a0f", color: "#fff", display: "grid", placeItems: "center", textAlign: "center", padding: 24 }}><div>{children}</div></div>;
}

function Stage({ theme, children }: { theme: ReturnType<typeof themeById>; children: React.ReactNode }) {
  return (
    <div style={{ ...themeVars(theme), minHeight: "100vh", background: "var(--w-grad)", color: "var(--w-text)", display: "grid", placeItems: "center", padding: 20 }}>
      <div style={{ background: "var(--w-panel)", border: "1px solid var(--w-border)", borderRadius: 18, padding: "32px 28px", maxWidth: 440, width: "100%", textAlign: "center", boxShadow: "0 20px 60px rgba(0,0,0,.25)" }}>{children}</div>
    </div>
  );
}

// useSearchParams() must sit under a Suspense boundary for static builds.
export default function PublicWebinarPage() {
  return (
    <Suspense fallback={<Shell><p style={{ color: "#9ca3af" }}>Loading…</p></Shell>}>
      <PublicWebinarContent />
    </Suspense>
  );
}
