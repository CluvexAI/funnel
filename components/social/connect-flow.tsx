"use client";

// Social Media app: the connect flow shared by the owner's "Connect socials" dialog and the client's invite page.
//   - Facebook, Google Business Profile, YouTube, TikTok, Pinterest, Threads: the platform's OWN sign-in opens in a popup (we never draw or collect anything from it); the popup tells this
//     page only a grant id and the labels to pick from, then the person picks the Pages / locations / channels / boards to connect.
//   - Instagram asks first how: with a Facebook Page, or directly with Instagram.
//   - Bluesky has a form (handle and App Password).
// A platform whose app credentials are not set on this server shows as not set up (admins see which settings are missing).

import { useCallback, useEffect, useRef, useState } from "react";
import { PLATFORMS, type PlatformKey } from "@/lib/social/shared";
import { PlatformDot, card, input, label, muted } from "./ui";

export interface PlatformRow {
  key: PlatformKey; label: string; configured: boolean; method: "popup" | "form"; start: string | null; startDirect?: string | null;
  variants?: { facebook: boolean; direct: boolean }; publish: boolean; comments: boolean; insights: boolean; missing?: string[]; redirect?: string;
  /** Admins only: the developer-app keys this platform needs, and whether they are set. */
  keys?: { idLabel: string; secretLabel: string; portal: string; help: string; idSet: boolean; secretSet: boolean; idHint: string; pinned: boolean };
}
interface Option { kind: string; id: string; label: string; sub?: string }
export type Outcome = { ok: true; names: string[] } | { ok: false; error: string };

type View = { t: "grid" } | { t: "setup"; key: PlatformKey } | { t: "instagram" } | { t: "bluesky" } | { t: "waiting"; label: string } | { t: "pick"; grantId: string; options: Option[]; who: string; note?: string };

const BTN: React.CSSProperties = { display: "flex", alignItems: "center", gap: 10, justifyContent: "flex-start", padding: "10px 12px", textAlign: "left" };

export function ConnectPanel({ platforms, confirm, bluesky, onConnected, saveKeys, onKeysSaved }: {
  platforms: PlatformRow[] | null;
  confirm: (grantId: string, picks: { kind: string; id: string }[]) => Promise<Outcome>;
  bluesky: (handle: string, appPassword: string) => Promise<Outcome>;
  onConnected: (names: string[]) => void;
  /** Admins only: save the developer-app keys of a platform. */
  saveKeys?: (platform: PlatformKey, id: string, secret: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  onKeysSaved?: () => void;
}) {
  const [view, setView] = useState<View>({ t: "grid" });
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [handle, setHandle] = useState("");
  const [pw, setPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [keyId, setKeyId] = useState("");
  const [keySecret, setKeySecret] = useState("");
  const [keyNote, setKeyNote] = useState("");
  const popup = useRef<Window | null>(null);
  const watch = useRef<ReturnType<typeof setInterval> | null>(null);
  const isAdmin = !!platforms?.some((p) => p.missing !== undefined);
  const row = (k: PlatformKey) => platforms?.find((p) => p.key === k);

  // The popup's answer. Only this page's own origin is listened to; the message carries a grant id and labels, never a token.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const d = e.data as { type?: string; social?: boolean; grantId?: string; options?: Option[]; reason?: string; note?: string; fbUser?: { name?: string }; googleUser?: { email?: string }; igUser?: { username?: string } } | null;
      if (!d || typeof d.type !== "string") return;
      if (/-auth-success$/.test(d.type) && d.social && d.grantId && Array.isArray(d.options)) {
        if (watch.current) clearInterval(watch.current);
        setError("");
        setPicked(d.options.length === 1 ? [`${d.options[0].kind}:${d.options[0].id}`] : []);
        setView({ t: "pick", grantId: d.grantId, options: d.options, who: d.fbUser?.name ?? d.googleUser?.email ?? (d.igUser?.username ? `@${d.igUser.username}` : ""), note: d.note });
      } else if (/-auth-error$/.test(d.type)) {
        if (watch.current) clearInterval(watch.current);
        setView({ t: "grid" });
        setError(d.reason || "The sign-in did not finish. Try again.");
      }
    };
    window.addEventListener("message", onMessage);
    return () => { window.removeEventListener("message", onMessage); if (watch.current) clearInterval(watch.current); };
  }, []);

  const openPopup = useCallback((url: string, name: string) => {
    setError("");
    const w = 560, h = 720;
    const p = window.open(url, "social-connect", `width=${w},height=${h},left=${Math.round(window.screenX + (window.outerWidth - w) / 2)},top=${Math.round(window.screenY + (window.outerHeight - h) / 2)}`);
    if (!p) { setError("Your browser blocked the sign-in window. Allow pop-ups for this site and try again."); return; }
    popup.current = p;
    setView({ t: "waiting", label: name });
    if (watch.current) clearInterval(watch.current);
    // The window was closed without finishing: back to the list, with a word about it.
    watch.current = setInterval(() => {
      if (popup.current?.closed) { if (watch.current) clearInterval(watch.current); setView((v) => (v.t === "waiting" ? { t: "grid" } : v)); }
    }, 600);
  }, []);

  const choose = (p: PlatformRow) => {
    setError("");
    if (!p.configured) { if (p.keys && saveKeys) { setKeyId(""); setKeySecret(""); setKeyNote(""); setView({ t: "setup", key: p.key }); } return; }
    if (p.key === "instagram") { setView({ t: "instagram" }); return; }
    if (p.key === "bluesky") { setView({ t: "bluesky" }); return; }
    if (p.start) openPopup(p.start, p.label);
  };

  const submitPick = async () => {
    if (view.t !== "pick") return;
    setBusy(true); setError("");
    const r = await confirm(view.grantId, picked.map((k) => { const [kind, ...id] = k.split(":"); return { kind, id: id.join(":") }; }));
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setView({ t: "grid" });
    onConnected(r.names);
  };

  const submitBluesky = async () => {
    setBusy(true); setError("");
    const r = await bluesky(handle, pw);
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setHandle(""); setPw(""); setView({ t: "grid" });
    onConnected(r.names);
  };

  if (!platforms) return <p style={muted}>Loading…</p>;

  // ── Instagram: how to connect
  if (view.t === "instagram") {
    const ig = row("instagram")!;
    const card2 = (title: string, text: string, ok: boolean, start: string | null | undefined, badge: boolean) => (
      <div style={{ ...card, padding: "1.1rem", textAlign: "center", display: "grid", gap: 10, justifyItems: "center", alignContent: "space-between" }}>
        <b style={{ fontSize: "0.95rem" }}>{title}</b>
        <span style={{ position: "relative", display: "inline-block" }}><PlatformDot platform="instagram" size={64} />{badge ? <span style={{ position: "absolute", right: -4, bottom: -2, background: "#1877F2", color: "#fff", borderRadius: "50%", width: 22, height: 22, display: "grid", placeItems: "center", fontSize: "0.7rem", fontWeight: 700 }}>f</span> : null}</span>
        <span style={{ ...muted, fontSize: "0.8rem" }}>{text}</span>
        <button type="button" className="btn-primary" disabled={ok ? !start : !(ig.keys && saveKeys)} onClick={() => { if (ok) { if (start) openPopup(start, "Instagram"); } else { setKeyId(""); setKeySecret(""); setKeyNote(""); setView({ t: "setup", key: "instagram" }); } }}>{ok ? "Select" : ig.keys && saveKeys ? "Set up" : "Not set up"}</button>
      </div>
    );
    return (
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
          <button type="button" className="btn-secondary" aria-label="Back" onClick={() => setView({ t: "grid" })} style={{ padding: "2px 10px" }}>←</button>
          <b>Choose how to connect Instagram</b>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
          {card2("Instagram with Facebook", "Best for accounts linked to a Facebook Page. Sign in using Facebook to complete setup easily.", !!ig.variants?.facebook, ig.start, true)}
          {card2("Direct Instagram Integration", "Best for accounts not linked to a Facebook Page. Sign in using Instagram to complete setup easily.", !!ig.variants?.direct, ig.startDirect, false)}
        </div>
        <p style={{ ...muted, fontSize: "0.78rem", marginTop: 12 }}>Note (applies to both): Meta API only supports business and creator Instagram accounts.</p>
        {isAdmin && ig.missing?.length ? <p style={{ ...muted, fontSize: "0.76rem" }}>Admin: {ig.missing.join(" ")}</p> : null}
      </div>
    );
  }

  // ── Bluesky: handle and App Password
  if (view.t === "bluesky") {
    return (
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
          <PlatformDot platform="bluesky" size={30} />
          <div><b>Connect to Bluesky</b><div style={{ ...muted, fontSize: "0.8rem" }}>Connect and start publishing directly from Social Planner.</div></div>
        </div>
        <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
          <div>
            <label htmlFor="bsky-handle" style={label}>Username <span style={{ color: "#EF4444" }}>*</span></label>
            <input id="bsky-handle" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="e.g., yourname.bsky.social" autoComplete="off" style={input} />
            <div style={{ ...muted, fontSize: "0.76rem" }}>In Bluesky, open your Profile. Your username appears beneath your display name and looks like this: username.bsky.social (without the @).</div>
          </div>
          <div>
            <label htmlFor="bsky-pw" style={label}>Bluesky App Password <span style={{ color: "#EF4444" }}>*</span></label>
            <div style={{ display: "flex", gap: 6 }}>
              <input id="bsky-pw" type={showPw ? "text" : "password"} value={pw} onChange={(e) => setPw(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX" autoComplete="off" style={input} />
              <button type="button" className="btn-secondary" aria-label={showPw ? "Hide app password" : "Show app password"} onClick={() => setShowPw((v) => !v)}>{showPw ? "Hide" : "Show"}</button>
            </div>
            <ul style={{ ...muted, fontSize: "0.78rem", margin: "6px 0 0", paddingLeft: "1.1rem" }}>
              <li>Use an App Password, not your main Bluesky password.</li>
              <li>You can create one by going to Settings &gt; App Passwords.</li>
              <li>This helps keep your account safe.</li>
            </ul>
          </div>
          <a href="https://bsky.app/settings/app-passwords" target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)", fontSize: "0.86rem", textDecoration: "none" }}>Generate an app password in your Bluesky account →</a>
        </div>
        {error ? <p role="alert" style={{ color: "#EF4444", fontSize: "0.84rem" }}>{error}</p> : null}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
          <button type="button" className="btn-secondary" onClick={() => { setView({ t: "grid" }); setError(""); }}>Cancel</button>
          <button type="button" className="btn-primary" disabled={busy || !handle.trim() || !pw.trim()} onClick={() => void submitBluesky()}>{busy ? "Connecting…" : "Connect"}</button>
        </div>
      </div>
    );
  }

  // ── admin: the developer-app keys of a platform
  if (view.t === "setup") {
    const p = row(view.key);
    const k = p?.keys;
    if (!p || !k || !saveKeys) return <button type="button" className="btn-secondary" onClick={() => setView({ t: "grid" })}>Back</button>;
    const submitKeys = async () => {
      setBusy(true); setError(""); setKeyNote("");
      const r = await saveKeys(view.key, keyId, keySecret);
      setBusy(false);
      if (!r.ok) { setError(r.error); return; }
      setKeyId(""); setKeySecret(""); setKeyNote("Saved. Choose the platform again to sign in.");
      onKeysSaved?.();
      setView({ t: "grid" });
    };
    return (
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
          <button type="button" className="btn-secondary" aria-label="Back" onClick={() => { setView({ t: "grid" }); setError(""); }} style={{ padding: "2px 10px" }}>←</button>
          <PlatformDot platform={p.key} size={30} />
          <div><b>Set up {p.label}</b><div style={{ ...muted, fontSize: "0.8rem" }}>{p.label} needs your own developer app before anyone can sign in. This is a one-time step for admins.</div></div>
        </div>
        <ol style={{ ...muted, fontSize: "0.82rem", paddingLeft: "1.2rem", margin: "8px 0" }}>
          <li>Open the <a href={k.portal} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)" }}>{p.label} developer page</a> and create an app. {k.help}</li>
          {p.redirect ? <li>Redirect address to register: <code style={{ wordBreak: "break-all" }}>{p.redirect}</code> <button type="button" className="btn-secondary" style={{ padding: "1px 8px", fontSize: "0.72rem" }} onClick={() => void navigator.clipboard?.writeText(p.redirect!)}>Copy</button></li> : null}
          <li>Paste the app&apos;s keys here. The secret is kept encrypted on the server and is never shown again.</li>
        </ol>
        {k.pinned ? <p style={{ ...muted, color: "#EAB308" }}>These keys are set in the server&apos;s environment, so they cannot be changed here.</p> : (
          <div style={{ display: "grid", gap: 10 }}>
            <div><label htmlFor="pk-id" style={label}>{k.idLabel}{k.idSet ? ` (saved ${k.idHint})` : ""}</label><input id="pk-id" value={keyId} onChange={(e) => setKeyId(e.target.value)} autoComplete="off" placeholder={k.idSet ? "Leave empty to keep the saved one" : ""} style={input} /></div>
            <div><label htmlFor="pk-secret" style={label}>{k.secretLabel}{k.secretSet ? " (saved)" : ""}</label><input id="pk-secret" type="password" value={keySecret} onChange={(e) => setKeySecret(e.target.value)} autoComplete="new-password" placeholder={k.secretSet ? "Leave empty to keep the saved one" : ""} style={input} /></div>
          </div>
        )}
        {error ? <p role="alert" style={{ color: "#EF4444", fontSize: "0.84rem" }}>{error}</p> : null}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
          <button type="button" className="btn-secondary" onClick={() => { setView({ t: "grid" }); setError(""); }}>Cancel</button>
          {k.pinned ? null : <button type="button" className="btn-primary" disabled={busy || (!keyId.trim() && !keySecret.trim())} onClick={() => void submitKeys()}>{busy ? "Saving…" : "Save keys"}</button>}
        </div>
      </div>
    );
  }

  // ── waiting for the popup
  if (view.t === "waiting") {
    return (
      <div style={{ textAlign: "center", padding: "2rem 1rem" }} aria-live="polite">
        <b>Continue in the {view.label} window</b>
        <p style={muted}>Sign in there and allow access. This page will carry on by itself. If the window did not open, allow pop-ups for this site.</p>
        <button type="button" className="btn-secondary" onClick={() => { popup.current?.close(); setView({ t: "grid" }); }}>Cancel</button>
      </div>
    );
  }

  // ── pick what to connect
  if (view.t === "pick") {
    const key = (o: Option) => `${o.kind}:${o.id}`;
    return (
      <div>
        <b>Choose what to connect{view.who ? ` for ${view.who}` : ""}</b>
        {view.note ? <p style={{ ...muted, color: "#EAB308" }}>{view.note}</p> : null}
        {view.options.length === 0 ? <p style={muted}>Nothing was found to connect with this sign-in.</p> : (
          <div style={{ display: "grid", gap: 6, margin: "10px 0" }}>
            {view.options.map((o) => (
              <label key={key(o)} style={{ display: "flex", alignItems: "center", gap: 10, border: "1px solid var(--border)", borderRadius: 10, padding: "8px 12px", cursor: "pointer" }}>
                <input type="checkbox" checked={picked.includes(key(o))} onChange={() => setPicked((c) => (c.includes(key(o)) ? c.filter((x) => x !== key(o)) : [...c, key(o)]))} />
                <PlatformDot platform={(PLATFORMS.find((p) => p.key === o.kind)?.key ?? "facebook") as PlatformKey} size={26} />
                <span style={{ lineHeight: 1.3 }}><b style={{ fontSize: "0.88rem" }}>{o.label}</b>{o.sub ? <div style={{ ...muted, fontSize: "0.74rem" }}>{o.sub}</div> : null}</span>
              </label>
            ))}
          </div>
        )}
        {error ? <p role="alert" style={{ color: "#EF4444", fontSize: "0.84rem" }}>{error}</p> : null}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn-secondary" onClick={() => { setView({ t: "grid" }); setError(""); }}>Cancel</button>
          <button type="button" className="btn-primary" disabled={busy || picked.length === 0} onClick={() => void submitPick()}>{busy ? "Connecting…" : `Connect ${picked.length || ""} account${picked.length === 1 ? "" : "s"}`.replace("  ", " ")}</button>
        </div>
      </div>
    );
  }

  // ── the nine platforms
  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 8 }}>
        {platforms.map((p) => {
          const caps = [p.publish ? "Post" : "", p.comments ? "Comments" : "", p.insights ? "Analytics" : ""].filter(Boolean);
          return (
            <button key={p.key} type="button" className="btn-secondary" disabled={!p.configured && !(p.keys && saveKeys)} onClick={() => choose(p)} style={{ ...BTN, opacity: p.configured ? 1 : 0.6 }} title={p.configured ? undefined : isAdmin ? `Missing: ${(p.missing ?? []).join(", ")}` : "Not set up yet. Ask your admin."}>
              <PlatformDot platform={p.key} />
              <span style={{ display: "grid", lineHeight: 1.25 }}>
                <span style={{ fontWeight: 600, fontSize: "0.86rem" }}>{p.label}</span>
                <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{p.configured ? (caps.length ? caps.join(" · ") : "Connect only for now") : (p.keys && saveKeys ? "Set up to connect" : "Not set up yet")}</span>
              </span>
            </button>
          );
        })}
      </div>
      {error ? <p role="alert" style={{ color: "#EF4444", fontSize: "0.84rem" }}>{error}</p> : null}
      {platforms.some((p) => !p.publish) ? <p style={{ ...muted, fontSize: "0.76rem", margin: "10px 0 0" }}>{platforms.filter((p) => !p.publish).map((p) => p.label).join(" and ")} can be connected, but posting there is not available yet.</p> : null}
      {isAdmin && platforms.some((p) => !p.configured) ? (
        <details style={{ ...card, marginTop: 12, padding: "0.7rem 1rem" }}>
          <summary style={{ cursor: "pointer", fontSize: "0.86rem", fontWeight: 600 }}>Admin: set up the platforms that are not ready</summary>
          <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
            {platforms.filter((p) => !p.configured).map((p) => (
              <div key={p.key} style={{ fontSize: "0.8rem" }}>
                <b>{p.label}</b>: add <code>{(p.missing ?? []).join(", ")}</code> to the server&apos;s <code>.env.local</code> and restart.
                {p.redirect ? <div style={muted}>Redirect address to register with {p.label}: <code>{p.redirect}</code></div> : null}
              </div>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}
