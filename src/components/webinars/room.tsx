"use client";

// Evergreen Webinar room — the themed "live" experience. Used by the public /w/[slug]
// page (elapsed driven by the visitor's personal session clock) and by the editor's
// "Live preview" tab (elapsed driven by the scrub slider). It is purely presentational:
// the caller owns time, so the room never has to know whether it is a preview.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  activeOffer,
  formatDuration,
  parseYouTubeId,
  themeById,
  viewersAt,
  visibleScripted,
  type PublicWebinar,
  type WebinarTheme,
} from "@/lib/webinars/shared";

export interface UserChatMessage {
  id: string;
  atSec: number;
  name: string;
  text: string;
  /** false = another visitor's message (default: the viewer's own). */
  mine?: boolean;
}

export interface RoomProps {
  webinar: PublicWebinar;
  /** Seconds into the session. */
  elapsed: number;
  /** Where the embedded video starts (reloads the player when `videoKey` changes). */
  videoStart: number;
  videoKey: string;
  /** The host paused the broadcast: the video is held and an overlay explains why. */
  paused?: boolean;
  /** Visitor's own chat messages (kept by the caller). */
  userMessages?: UserChatMessage[];
  viewerName?: string;
  onSend?: (text: string) => void;
  onOfferView?: () => void;
  onOfferClick?: () => void;
  /** Show the seek slider under the room (editor preview only). */
  scrub?: { value: number; max: number; onChange: (v: number) => void; onCommit: (v: number) => void };
  /** Compact: stack the layout regardless of viewport (used in narrow editor previews). */
  className?: string;
}

const NAME_COLORS = ["#f472b6", "#60a5fa", "#34d399", "#fbbf24", "#a78bfa", "#fb7185", "#2dd4bf", "#fb923c"];
const colorFor = (name: string) => {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return NAME_COLORS[h % NAME_COLORS.length];
};
const initial = (name: string) => (name.trim()[0] ?? "?").toUpperCase();

export function themeVars(t: WebinarTheme): React.CSSProperties {
  return {
    "--w-bg": t.bg, "--w-panel": t.panel, "--w-panel2": t.panel2, "--w-border": t.border,
    "--w-text": t.text, "--w-muted": t.muted, "--w-accent": t.accent, "--w-accent-text": t.accentText,
    "--w-tint": t.tint, "--w-grad": t.gradient,
  } as React.CSSProperties;
}

export function WebinarRoom(props: RoomProps) {
  const { webinar, elapsed, videoStart, videoKey, paused = false, userMessages = [], viewerName, onSend, onOfferView, onOfferClick, scrub } = props;
  const theme = themeById(webinar.theme);
  const videoId = parseYouTubeId(webinar.youtubeUrl);

  const [draft, setDraft] = useState("");
  const [muted, setMuted] = useState(true);
  const [liked, setLiked] = useState(false);
  const [floaters, setFloaters] = useState<{ id: number; emoji: string; left: number }[]>([]);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const videoWrapRef = useRef<HTMLDivElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const floatId = useRef(0);

  // Player src is frozen per `videoKey` so ticking `elapsed` never reloads the iframe.
  const src = useMemo(() => {
    if (!videoId) return null;
    const q = new URLSearchParams({
      autoplay: paused ? "0" : "1", mute: "1", controls: "0", disablekb: "1", modestbranding: "1", rel: "0",
      iv_load_policy: "3", fs: "0", playsinline: "1", enablejsapi: "1", start: String(Math.max(0, Math.floor(videoStart))),
    });
    return `https://www.youtube-nocookie.com/embed/${videoId}?${q.toString()}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId, videoKey]);

  const command = (func: string, args: unknown[] = []) => {
    iframeRef.current?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args }), "*");
  };
  const unmute = () => { command("unMute"); command("setVolume", [100]); command("playVideo"); setMuted(false); };
  const toggleMute = () => { if (muted) unmute(); else { command("mute"); setMuted(true); } };
  const fullscreen = () => { void videoWrapRef.current?.requestFullscreen?.().catch(() => undefined); };

  // A reloaded player (resume / new start) comes back muted — keep the button honest.
  useEffect(() => { setMuted(true); }, [videoKey]);

  const scripted = visibleScripted(webinar.scriptedChat, elapsed);
  const messages = [
    ...scripted.map((m) => ({ id: m.id, atSec: m.atSec, name: m.name, text: m.text, mine: false })),
    ...userMessages.filter((m) => m.atSec <= elapsed + 1).map((m) => ({ ...m, mine: m.mine ?? true })),
  ].sort((a, b) => a.atSec - b.atSec);
  useEffect(() => { chatEndRef.current?.scrollIntoView({ block: "end" }); }, [messages.length]);

  const online = viewersAt(webinar.baseViewers, elapsed);
  const others = Math.max(0, online - 9);
  const likes = Math.floor(online * 0.14 + elapsed / 6) + (liked ? 1 : 0);
  const offer = activeOffer(webinar.offer, elapsed);

  const offerShown = Boolean(offer);
  useEffect(() => { if (offerShown) onOfferView?.(); }, [offerShown]); // eslint-disable-line react-hooks/exhaustive-deps

  const react = (emoji: string) => {
    const id = ++floatId.current;
    setFloaters((f) => [...f.slice(-12), { id, emoji, left: 10 + Math.random() * 70 }]);
    window.setTimeout(() => setFloaters((f) => f.filter((x) => x.id !== id)), 2200);
  };

  const send = () => {
    const text = draft.trim();
    if (!text || !onSend) return;
    onSend(text);
    setDraft("");
  };

  const presenter = webinar.presenterName.trim() || "Host";

  return (
    <div className={`wr-root ${props.className ?? ""}`} style={themeVars(theme)} data-theme={theme.id}>
      <style>{ROOM_CSS}</style>
      <div className="wr-head">
        <span className="wr-live"><i className="wr-dot" /> LIVE</span>
        <strong className="wr-title">{webinar.title || "Untitled webinar"}</strong>
        <span className="wr-viewers" title="Watching now">
          <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="8" cy="7" r="3" /><path d="M2.5 17c.6-3 2.9-4.5 5.5-4.5s4.9 1.5 5.5 4.5M14 4.5a3 3 0 0 1 0 5.5M17.5 17c-.2-1.9-1-3.2-2.3-4" strokeLinecap="round" /></svg>
          {online.toLocaleString()}
        </span>
      </div>

      <div className="wr-grid">
        <div className="wr-main">
          <div className="wr-video" ref={videoWrapRef}>
            {src ? (
              <iframe key={videoKey} ref={iframeRef} src={src} title={webinar.title} allow="autoplay; encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" />
            ) : (
              <div className="wr-video-empty">Paste a YouTube link to see the video</div>
            )}
            {/* Click-shield: hides YouTube chrome interactions so the stream feels live and unbranded. */}
            <div className="wr-shield" />
            <span className="wr-badge"><span className="wr-live sm"><i className="wr-dot" /> LIVE</span><b>{formatDuration(elapsed)}</b></span>
            <div className="wr-controls">
              <button type="button" aria-label={muted ? "Unmute" : "Mute"} onClick={toggleMute} className="wr-icon-btn">
                {muted ? (
                  <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M3 8v4h3l4 3V5L6 8H3Z" /><path d="m13 8 4 4m0-4-4 4" strokeLinecap="round" /></svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M3 8v4h3l4 3V5L6 8H3Z" /><path d="M13 7.5a3.5 3.5 0 0 1 0 5M15.5 5.5a6.5 6.5 0 0 1 0 9" strokeLinecap="round" /></svg>
                )}
              </button>
              {muted && src && <button type="button" className="wr-unmute" onClick={unmute}>Tap to unmute</button>}
              <span style={{ flex: 1 }} />
              <button type="button" aria-label="Fullscreen" onClick={fullscreen} className="wr-icon-btn">
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M3 7V3h4M17 7V3h-4M3 13v4h4M17 13v4h-4" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
            </div>
            <div className="wr-floaters" aria-hidden="true">
              {floaters.map((f) => <span key={f.id} style={{ left: `${f.left}%` }}>{f.emoji}</span>)}
            </div>
            {paused ? <div className="wr-paused" role="status"><b>Webinar paused</b><span>The host paused the session. It resumes here automatically — keep this page open.</span></div> : null}
          </div>

          {offer && (
            <div className="wr-offer" role="region" aria-label="Special offer">
              <div>
                <div className="wr-offer-tag">Limited-time offer</div>
                <strong>{offer.headline}</strong>
                {offer.description && <p>{offer.description}</p>}
              </div>
              {offer.buttonUrl ? (
                <a className="wr-cta" href={offer.buttonUrl} target="_blank" rel="noopener noreferrer" onClick={onOfferClick}>{offer.buttonLabel || "Claim offer"}</a>
              ) : (
                <button className="wr-cta" type="button" onClick={onOfferClick}>{offer.buttonLabel || "Claim offer"}</button>
              )}
            </div>
          )}

          <div className="wr-watching">
            <span className="wr-avatars">
              {["P", "S", "R", "K", "A", "S", "A", "K", "D"].map((c, i) => (
                <i key={i} style={{ background: NAME_COLORS[i % NAME_COLORS.length], marginLeft: i ? -8 : 0, zIndex: 20 - i }}>{c}</i>
              ))}
            </span>
            <span><b>{others.toLocaleString()}+</b> others watching now</span>
          </div>

          <div className="wr-presenter">
            <span className="wr-pavatar">{initial(presenter)}</span>
            <div className="wr-pinfo">
              <strong>{presenter}</strong>
              {webinar.presenterTitle && <small>{webinar.presenterTitle}</small>}
            </div>
            <div className="wr-reacts">
              <button type="button" className={`wr-like${liked ? " on" : ""}`} onClick={() => { setLiked((v) => !v); if (!liked) react("❤️"); }} aria-pressed={liked}>
                <svg width="13" height="13" viewBox="0 0 20 20" fill={liked ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8"><path d="M10 17s-6.5-3.9-6.5-8.6A3.6 3.6 0 0 1 10 6.3a3.6 3.6 0 0 1 6.5 2.1C16.5 13.1 10 17 10 17Z" strokeLinejoin="round" /></svg>
                {likes.toLocaleString()}
              </button>
              {["❤️", "👍", "🔥", "👏"].map((e) => <button key={e} type="button" className="wr-emoji" onClick={() => react(e)} aria-label={`React ${e}`}>{e}</button>)}
            </div>
          </div>
        </div>

        <aside className="wr-chat" aria-label="Live chat">
          <div className="wr-chat-head">
            <span><svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="10" cy="10" r="2" /><path d="M5.5 5.5a6.4 6.4 0 0 0 0 9M14.5 5.5a6.4 6.4 0 0 1 0 9M3 3a10 10 0 0 0 0 14M17 3a10 10 0 0 1 0 14" strokeLinecap="round" /></svg> Live Chat</span>
            <small>{online.toLocaleString()} online</small>
          </div>
          <div className="wr-chat-body">
            {messages.length === 0 ? (
              <div className="wr-chat-empty">
                <svg width="22" height="22" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="10" cy="10" r="2" /><path d="M5.5 5.5a6.4 6.4 0 0 0 0 9M14.5 5.5a6.4 6.4 0 0 1 0 9M3 3a10 10 0 0 0 0 14M17 3a10 10 0 0 1 0 14" strokeLinecap="round" /></svg>
                No messages yet — say hello 👋
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={`wr-msg${m.mine ? " mine" : ""}`}>
                  <i style={{ background: m.mine ? "var(--w-accent)" : colorFor(m.name), color: m.mine ? "var(--w-accent-text)" : "#fff" }}>{initial(m.name)}</i>
                  <div><b style={{ color: m.mine ? "var(--w-accent)" : colorFor(m.name) }}>{m.name}</b><span>{m.text}</span></div>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>
          <form className="wr-chat-form" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Say something…" maxLength={300} aria-label="Chat message" />
            <button type="submit" aria-label="Send" disabled={!draft.trim()}>
              <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m17 3-7.5 14-1.8-5.7L2 9.5 17 3ZM8 11.5 17 3" strokeLinejoin="round" strokeLinecap="round" /></svg>
            </button>
          </form>
          {viewerName ? <div className="wr-as">Chatting as {viewerName}</div> : null}
        </aside>
      </div>

      {scrub && (
        <div className="wr-scrub">
          <span>{formatDuration(scrub.value)}</span>
          <input
            type="range" min={0} max={Math.max(1, scrub.max)} step={1} value={Math.min(scrub.value, Math.max(1, scrub.max))}
            onChange={(e) => scrub.onChange(Number(e.target.value))}
            onPointerUp={(e) => scrub.onCommit(Number((e.target as HTMLInputElement).value))}
            onKeyUp={(e) => scrub.onCommit(Number((e.target as HTMLInputElement).value))}
            aria-label="Preview position"
          />
          <span>{formatDuration(Math.max(1, scrub.max))}</span>
        </div>
      )}
    </div>
  );
}

const ROOM_CSS = `
.wr-root{background:var(--w-bg);color:var(--w-text);width:100%;--r:14px}
.wr-root *{box-sizing:border-box}
.wr-head{display:flex;align-items:center;gap:10px;padding:12px 20px;border-bottom:1px solid var(--w-border);background:var(--w-panel)}
.wr-title{font-size:15px;font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}
.wr-live{display:inline-flex;align-items:center;gap:5px;background:#ef4444;color:#fff;font-size:10px;font-weight:800;letter-spacing:.06em;padding:3px 9px;border-radius:999px}
.wr-live.sm{font-size:9px;padding:2px 7px}
.wr-dot{width:6px;height:6px;border-radius:50%;background:#fff;animation:wrpulse 1.4s ease-in-out infinite}
@keyframes wrpulse{50%{opacity:.35}}
.wr-viewers{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:700;background:var(--w-panel2);border:1px solid var(--w-border);padding:5px 12px;border-radius:999px}
.wr-grid{display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:16px;padding:16px 20px;align-items:start}
.wr-main{min-width:0}
.wr-video{position:relative;aspect-ratio:16/9;background:#000;border-radius:var(--r);overflow:hidden;border:1px solid var(--w-border)}
.wr-video iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
.wr-paused{position:absolute;inset:0;z-index:3;display:flex;flex-direction:column;gap:6px;align-items:center;justify-content:center;text-align:center;padding:16px;background:rgba(8,10,18,.82);color:#fff;font-size:13px}
.wr-paused b{font-size:17px}
.wr-paused span{opacity:.8;max-width:320px}
.wr-video-empty{position:absolute;inset:0;display:grid;place-items:center;color:#9ca3af;font-size:12px;text-align:center;padding:12px}
.wr-shield{position:absolute;inset:0;z-index:2}
.wr-badge{position:absolute;top:10px;left:10px;z-index:3;display:flex;align-items:center;gap:8px;font-size:11px;color:#fff;font-family:ui-monospace,monospace}
.wr-controls{position:absolute;left:0;right:0;bottom:0;z-index:3;display:flex;align-items:center;gap:8px;padding:8px 10px;background:linear-gradient(transparent,rgba(0,0,0,.6))}
.wr-icon-btn{background:none;border:0;color:#fff;cursor:pointer;display:grid;place-items:center;padding:4px;border-radius:6px}
.wr-icon-btn:hover{background:rgba(255,255,255,.15)}
.wr-unmute{background:var(--w-accent);color:var(--w-accent-text);border:0;border-radius:6px;font-size:11px;font-weight:700;padding:4px 9px;cursor:pointer}
.wr-floaters{position:absolute;inset:0;z-index:4;pointer-events:none;overflow:hidden}
.wr-floaters span{position:absolute;bottom:34px;font-size:26px;animation:wrfloat 2.2s ease-out forwards}
@keyframes wrfloat{to{transform:translateY(-170px) scale(1.3);opacity:0}}
.wr-offer{display:flex;gap:14px;align-items:center;justify-content:space-between;margin-top:12px;padding:14px 16px;border-radius:var(--r);background:var(--w-tint);border:1px solid var(--w-accent);animation:wrslide .35s ease-out}
@keyframes wrslide{from{transform:translateY(10px);opacity:0}}
.wr-offer p{margin:2px 0 0;font-size:12.5px;color:var(--w-muted)}
.wr-offer strong{font-size:15px}
.wr-offer-tag{font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--w-accent);margin-bottom:2px}
.wr-cta{flex-shrink:0;background:var(--w-accent);color:var(--w-accent-text);border:0;border-radius:10px;padding:10px 18px;font-weight:800;font-size:13px;cursor:pointer;text-decoration:none;white-space:nowrap}
.wr-watching{display:flex;align-items:center;gap:10px;margin-top:12px;font-size:12.5px;color:var(--w-muted)}
.wr-watching b{color:var(--w-text)}
.wr-avatars{display:inline-flex}
.wr-avatars i{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-style:normal;font-size:10px;font-weight:700;color:#fff;border:2px solid var(--w-bg)}
.wr-presenter{display:flex;align-items:center;gap:10px;margin-top:12px;flex-wrap:wrap}
.wr-pavatar{width:34px;height:34px;border-radius:50%;background:var(--w-accent);color:var(--w-accent-text);display:grid;place-items:center;font-weight:800}
.wr-pinfo{display:flex;flex-direction:column;line-height:1.25;min-width:0;flex:1}
.wr-pinfo small{color:var(--w-muted);font-size:11.5px}
.wr-reacts{display:flex;align-items:center;gap:6px}
.wr-like{display:inline-flex;align-items:center;gap:5px;background:transparent;border:1px solid #ef444477;color:#ef4444;border-radius:999px;padding:4px 10px;font-size:12px;font-weight:700;cursor:pointer}
.wr-like.on{background:#ef44441f}
.wr-emoji{width:30px;height:30px;border-radius:50%;border:1px solid var(--w-border);background:var(--w-panel2);cursor:pointer;font-size:14px}
.wr-emoji:hover{transform:scale(1.12)}
.wr-chat{display:flex;flex-direction:column;background:var(--w-panel);border:1px solid var(--w-border);border-radius:var(--r);height:clamp(380px,56vw,560px);min-height:0;overflow:hidden}
.wr-chat-head{display:flex;justify-content:space-between;align-items:center;padding:11px 14px;border-bottom:1px solid var(--w-border);font-size:12.5px;font-weight:700;color:var(--w-accent)}
.wr-chat-head span{display:inline-flex;gap:6px;align-items:center}
.wr-chat-head small{color:var(--w-muted);font-weight:500}
.wr-chat-body{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:10px}
.wr-chat-empty{margin:auto;text-align:center;color:var(--w-muted);font-size:12.5px;display:flex;flex-direction:column;gap:8px;align-items:center}
.wr-msg{display:flex;gap:8px;font-size:13px;line-height:1.4;animation:wrslide .25s ease-out}
.wr-msg i{flex-shrink:0;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-style:normal;font-size:11px;font-weight:700}
.wr-msg b{margin-right:6px;font-size:12px}
.wr-msg span{color:var(--w-text);word-break:break-word}
.wr-chat-form{display:flex;gap:8px;padding:10px;border-top:1px solid var(--w-border)}
.wr-chat-form input{flex:1;min-width:0;background:var(--w-panel2);color:var(--w-text);border:1px solid var(--w-border);border-radius:8px;padding:8px 10px;font-size:13px;outline:none}
.wr-chat-form input:focus{border-color:var(--w-accent)}
.wr-chat-form button{width:36px;border:0;border-radius:8px;background:var(--w-accent);color:var(--w-accent-text);cursor:pointer;display:grid;place-items:center}
.wr-chat-form button:disabled{opacity:.5;cursor:default}
.wr-as{font-size:10.5px;color:var(--w-muted);padding:0 12px 8px;margin-top:-4px}
.wr-scrub{display:flex;align-items:center;gap:12px;padding:10px 20px 16px;border-top:1px solid var(--w-border);font-size:11px;font-family:ui-monospace,monospace;color:var(--w-muted)}
.wr-scrub input{flex:1;accent-color:var(--w-accent)}
@media (max-width:900px){.wr-grid{grid-template-columns:minmax(0,1fr);padding:12px}.wr-head{padding:10px 12px}.wr-chat{height:380px}.wr-offer{flex-direction:column;align-items:flex-start}}
`;
