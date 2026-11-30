"use client";

// Evergreen Webinar editor — left: settings (link, video & presenter, theme, schedule,
// scripted chat, timed offer); right: Live preview / Live chat / Registrations / Analytics.
// Every change autosaves (debounced PATCH) and the preview re-renders instantly.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  COMMON_TIMEZONES,
  REWATCH_PRESETS,
  THEMES,
  WEEKDAYS,
  formatDuration,
  formatSlot,
  newId,
  parseDuration,
  parseYouTubeId,
  scheduledSlots,
  slugify,
  starterChat,
  toPublic,
  type Attendee,
  type ScriptedMessage,
  type Webinar,
  type WebinarEvent,
  type WebinarStats,
  type WebinarTheme,
} from "@/lib/webinars/shared";
import { WebinarRoom, type UserChatMessage } from "./room";

type Tab = "preview" | "chat" | "registrations" | "analytics";
type SaveState = "saved" | "saving" | "error";

export function WebinarEditor({ id }: { id: string }) {
  const [w, setW] = useState<Webinar | null>(null);
  const [loadError, setLoadError] = useState("");
  const [save, setSave] = useState<SaveState>("saved");
  const [goLiveError, setGoLiveError] = useState("");
  const [tab, setTab] = useState<Tab>("preview");
  const [host, setHost] = useState("");
  const [copied, setCopied] = useState(false);

  const [pv, setPv] = useState(0);
  const [videoStart, setVideoStart] = useState(0);
  const [videoKey, setVideoKey] = useState("v0");
  const [pvMessages, setPvMessages] = useState<UserChatMessage[]>([]);

  const [stats, setStats] = useState<WebinarStats | null>(null);
  const [regs, setRegs] = useState<Attendee[]>([]);
  const [visitorChat, setVisitorChat] = useState<WebinarEvent[]>([]);

  const pending = useRef<Partial<Webinar>>({});
  const timer = useRef<number | null>(null);
  const inflight = useRef(0);

  useEffect(() => { setHost(window.location.host); }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/webinars/${id}`, { cache: "no-store" });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !data.ok) { setLoadError(data.error ?? "Webinar not found."); return; }
        setW(data.webinar); setStats(data.stats); setVisitorChat(data.chat ?? []);
      } catch { if (!cancelled) setLoadError("Couldn't load this webinar."); }
    })();
    return () => { cancelled = true; };
  }, [id]);

  const flush = useCallback(async () => {
    const patch = pending.current;
    pending.current = {};
    if (!Object.keys(patch).length) return;
    const ticket = ++inflight.current;
    setSave("saving");
    try {
      const res = await fetch(`/api/webinars/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? "Save failed");
      // The server may de-duplicate the slug; reflect that back.
      setW((cur) => (cur && data.webinar.slug !== cur.slug && patch.slug ? { ...cur, slug: data.webinar.slug } : cur));
      if (ticket === inflight.current) setSave("saved");
    } catch (err) {
      pending.current = { ...patch, ...pending.current };
      setSave("error");
      void err;
    }
  }, [id]);

  const update = useCallback((patch: Partial<Webinar>) => {
    setW((cur) => (cur ? { ...cur, ...patch } : cur));
    pending.current = { ...pending.current, ...patch };
    setSave("saving");
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 600);
  }, [flush]);

  // Flush on unmount so a quick navigation never drops the last edit.
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); void flush(); }, [flush]);

  const refreshInsights = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([
        fetch(`/api/webinars/${id}`, { cache: "no-store" }).then((r) => r.json()),
        fetch(`/api/webinars/${id}/registrations`, { cache: "no-store" }).then((r) => r.json()),
      ]);
      if (a.ok) { setStats(a.stats); setVisitorChat(a.chat ?? []); }
      if (b.ok) setRegs(b.registrations);
    } catch { /* keep the last values */ }
  }, [id]);
  useEffect(() => { if (tab !== "preview") void refreshInsights(); }, [tab, refreshInsights]);

  // Broadcast controls — the server keeps ONE shared clock so every visitor sees the same moment:
  //   go_live: starts the clock, the webinar begins "Starts in" minutes later · pause/resume: freezes/continues it
  //   for everyone · end: takes it offline.
  const control = async (action: "go_live" | "pause" | "resume" | "end") => {
    if (!w) return;
    setGoLiveError("");
    if (timer.current) window.clearTimeout(timer.current);
    await flush(); // push any pending edits first so the server validates the latest video URL
    try {
      const res = await fetch(`/api/webinars/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? "Couldn't change status.");
      setW((cur) => (cur ? { ...cur, status: data.webinar.status, broadcast: data.webinar.broadcast } : cur));
    } catch (err) {
      setGoLiveError(err instanceof Error ? err.message : "Couldn't change status.");
    }
  };
  const goLive = () => control("go_live");

  if (loadError) return <div className="we-state"><h2>Webinar not found</h2><p>{loadError}</p><Link href="/webinars" className="btn-primary" style={{ textDecoration: "none" }}>Back to webinars</Link></div>;
  if (!w) return <div className="we-state"><p>Loading…</p></div>;

  const copy = async () => {
    try { await navigator.clipboard.writeText(`${window.location.origin}/w/${w.slug}`); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { /* clipboard blocked */ }
  };
  const isLive = w.status === "live";
  const sharedClock = w.scheduleMode !== "fixed"; // countdown mode: one broadcast clock for everyone
  const paused = isLive && sharedClock && Boolean(w.broadcast?.pausedAt);
  const fixed = w.scheduleMode === "fixed";
  const times = w.scheduleTimes ?? [];
  const days = w.scheduleDays ?? [];
  const tz = w.scheduleTz || browserTz();
  const upcoming = fixed ? scheduledSlots({ scheduleTimes: times, scheduleDays: days, scheduleTz: tz }, Date.now()).filter((t) => t > Date.now()).slice(0, 3) : [];
  const videoLen = w.videoLengthSec;

  return (
    <div className="we-root">
      <style>{EDITOR_CSS}</style>

      <header className="we-top">
        <Link href="/webinars" className="we-back" aria-label="Back to webinars">
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 4 6 10l6 6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </Link>
        <div className="we-top-title">
          <strong>{w.title || "Untitled webinar"}</strong>
          <small>Changes save automatically · see them live on the right{save === "saving" ? " · Saving…" : save === "error" ? " · ⚠ Not saved — retrying on next edit" : ""}</small>
        </div>
        {isLive && <a href={`/w/${w.slug}`} target="_blank" rel="noopener noreferrer" className="we-view">View page ↗</a>}
        {!isLive ? (
          <button type="button" className="we-golive" onClick={() => void control("go_live")} title={`The webinar starts ${w.startsInMin} minute${w.startsInMin === 1 ? "" : "s"} after you go live — for everyone at once`}>
            <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="10" cy="10" r="2" /><path d="M5.5 5.5a6.4 6.4 0 0 0 0 9M14.5 5.5a6.4 6.4 0 0 1 0 9M3 3a10 10 0 0 0 0 14M17 3a10 10 0 0 1 0 14" strokeLinecap="round" /></svg>
            Go live
          </button>
        ) : sharedClock ? (
          <>
            <button type="button" className={`we-golive${paused ? " paused" : " on"}`} onClick={() => void control(paused ? "resume" : "pause")}>
              {paused ? "▶" : "❚❚"} {paused ? "Paused · Resume" : "Live · Pause"}
            </button>
            <button type="button" className="we-btn" onClick={() => void control("end")}>End</button>
          </>
        ) : (
          <button type="button" className="we-golive on" onClick={() => void control("end")}>Live · Stop</button>
        )}
      </header>
      {goLiveError && <div className="we-error" role="alert">{goLiveError}</div>}

      <div className="we-body">
        {/* ───────────── Settings column ───────────── */}
        <div className="we-side">
          <section className="we-card we-link">
            <div className="we-link-row">
              <span className="we-eyebrow">PUBLIC LINK</span>
              <span className="we-host">{host || "your-domain"}/w/</span>
              <SlugField value={w.slug} onCommit={(v) => update({ slug: v })} />
            </div>
            <button type="button" className="we-btn" onClick={copy}>
              <svg width="13" height="13" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="7" y="7" width="10" height="10" rx="2" /><path d="M13 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" /></svg>
              {copied ? "Copied!" : "Copy"}
            </button>
            {/* The public page only answers for LIVE webinars — say so, and give the way out. */}
            {isLive ? (
              <div className="we-linkstate on">
                <span>{paused ? "● Paused — viewers see a pause screen until you resume." : "● Live — anyone with the link can watch."}</span>
                <a href={`/w/${w.slug}`} target="_blank" rel="noopener noreferrer" className="we-btn">Open ↗</a>
              </div>
            ) : (
              <div className="we-linkstate">
                <span>● Draft — this link shows “Webinar unavailable” until you go live.</span>
                <span className="we-linkacts">
                  <button type="button" className="we-golive" onClick={goLive}>Go live now</button>
                  <a href={`/w/${w.slug}?preview=1`} target="_blank" rel="noopener noreferrer" className="we-btn">Preview ↗</a>
                </span>
              </div>
            )}
          </section>

          <Card icon="video" title="Video & presenter" sub="The video plays in a clean, unbranded player.">
            <Field label="Webinar title"><input className="we-input" value={w.title} onChange={(e) => update({ title: e.target.value })} maxLength={120} /></Field>
            <Field label="YouTube video URL" hint={w.youtubeUrl && !parseYouTubeId(w.youtubeUrl) ? undefined : "Any standard YouTube link. Branding is hidden automatically."}>
              <input className="we-input" value={w.youtubeUrl} onChange={(e) => update({ youtubeUrl: e.target.value })} placeholder="https://youtube.com/watch?v=…" inputMode="url" />
              {w.youtubeUrl && !parseYouTubeId(w.youtubeUrl) && <span className="we-hint err">That doesn't look like a YouTube link.</span>}
            </Field>
            <div className="we-two">
              <Field label="Presenter name"><input className="we-input" value={w.presenterName} onChange={(e) => update({ presenterName: e.target.value })} maxLength={80} placeholder="Your name" /></Field>
              <Field label="Presenter title"><input className="we-input" value={w.presenterTitle} onChange={(e) => update({ presenterTitle: e.target.value })} maxLength={80} placeholder="Founder & Coach" /></Field>
            </div>
          </Card>

          <Card icon="palette" title="Theme" sub="Pick from 10 distinct looks. This is exactly how your live room will appear.">
            <div className="we-themes" role="radiogroup" aria-label="Theme">
              {THEMES.map((t) => (
                <button key={t.id} type="button" role="radio" aria-checked={w.theme === t.id} className={`we-theme${w.theme === t.id ? " sel" : ""}`} onClick={() => update({ theme: t.id })}>
                  <ThemeThumb t={t} selected={w.theme === t.id} />
                  <div className="we-theme-meta">
                    <span className="we-theme-row"><b>{t.name}</b><em className={t.mode === "Light" ? "light" : ""}>{t.mode}</em></span>
                    <small>{t.blurb}</small>
                  </div>
                </button>
              ))}
            </div>
          </Card>

          <Card icon="clock" title="Schedule" sub="Choose how sessions start: a personal countdown for each visitor, or fixed times that are the same for everyone.">
            <div className="we-chips" role="group" aria-label="Schedule type">
              <button type="button" className={`we-chip${!fixed ? " sel" : ""}`} aria-pressed={!fixed} onClick={() => update({ scheduleMode: "instant" })}>
                Starts after a countdown
              </button>
              <button
                type="button"
                className={`we-chip${fixed ? " sel" : ""}`}
                aria-pressed={fixed}
                onClick={() => update({ scheduleMode: "fixed", scheduleTz: w.scheduleTz || browserTz(), scheduleTimes: (w.scheduleTimes ?? []).length ? w.scheduleTimes : ["19:00"] })}
              >
                Starts at a set time
              </button>
            </div>

            {fixed ? (
              <div className="we-box">
                <b>Session times</b>
                <small>The webinar starts at these times every scheduled day. Visitors who open the link earlier see a countdown to the next session; visitors who arrive while it's playing join in progress.</small>
                <div className="we-times">
                  {times.map((t, i) => (
                    <span key={`${t}-${i}`} className="we-time">
                      <input
                        type="time"
                        className="we-input"
                        aria-label={`Session time ${i + 1}`}
                        value={t}
                        onChange={(e) => e.target.value && update({ scheduleTimes: times.map((x, j) => (j === i ? e.target.value : x)) })}
                      />
                      <button type="button" className="we-x" aria-label={`Remove ${t}`} disabled={times.length <= 1} onClick={() => update({ scheduleTimes: times.filter((_, j) => j !== i) })}>✕</button>
                    </span>
                  ))}
                  {times.length < 12 ? (
                    <button type="button" className="we-chip" onClick={() => update({ scheduleTimes: [...times, nextFreeTime(times)] })}>+ Add time</button>
                  ) : null}
                </div>

                <small style={{ marginTop: 10 }}>Days</small>
                <div className="we-chips" role="group" aria-label="Days">
                  {WEEKDAYS.map((d, i) => {
                    const on = days.includes(i);
                    return (
                      <button key={d} type="button" className={`we-chip${on ? " sel" : ""}`} aria-pressed={on} onClick={() => update({ scheduleDays: on ? days.filter((x) => x !== i) : [...days, i].sort() })}>{d}</button>
                    );
                  })}
                </div>
                {days.length === 0 ? <span className="we-hint err">Pick at least one day.</span> : null}

                <Field label="Time zone">
                  <select className="we-input" value={tz} onChange={(e) => update({ scheduleTz: e.target.value })}>
                    {[...new Set([tz, browserTz(), ...COMMON_TIMEZONES])].map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
                  </select>
                  <span className="we-hint">Times above are in this zone. Visitors see the session in their own local time.</span>
                </Field>
                <span className="we-nextup">
                  {upcoming.length ? <>Next sessions: {upcoming.map((u) => formatSlot(u, tz)).join(" · ")}</> : "No upcoming session — add a time and at least one day."}
                </span>
              </div>
            ) : null}

            <div className="we-three">
              {!fixed ? (
                <Field label="Starts in (minutes)">
                  <NumField value={w.startsInMin} min={0} max={10080} onCommit={(v) => update({ startsInMin: v })} />
                  <span className="we-hint">After you click Go live, the webinar starts this many minutes later — at the same moment for everyone</span>
                </Field>
              ) : null}
              <Field label="Video length (mm:ss)">
                <TimeField value={videoLen} onCommit={(v) => update({ videoLengthSec: v })} />
                <span className="we-hint">{fixed ? "Lets late visitors join in progress" : "Marks when a session ends"}</span>
              </Field>
              <Field label="Base viewers">
                <NumField value={w.baseViewers} min={0} max={100000} onCommit={(v) => update({ baseViewers: v })} />
                <span className="we-hint">Live count jitters around this</span>
              </Field>
            </div>

            <label className="we-check box">
              <input type="checkbox" checked={w.requireRegistration} onChange={(e) => update({ requireRegistration: e.target.checked })} />
              <span><b>Require registration</b><small>Visitors enter name + email before the countdown. Leave off to open straight to the countdown.</small></span>
            </label>

            <label className={`we-check box${w.requireRegistration ? "" : " off"}`}>
              <input type="checkbox" checked={Boolean(w.collectPhone) && w.requireRegistration} disabled={!w.requireRegistration} onChange={(e) => update({ collectPhone: e.target.checked })} />
              <span><b>Also collect phone number</b><small>{w.requireRegistration ? "Adds a required phone field to the sign-up form. Shows up next to each attendee in Registrations and Analytics." : "Turn on Require registration first — the phone field is part of the sign-up form."}</small></span>
            </label>

            <div className="we-box">
              <b>Block re-watching after the session ends</b>
              <small>Once someone finishes the webinar, they can't start it again until this much time has passed. Set to 0 to let them replay it straight away.</small>
              <div className="we-chips">
                {REWATCH_PRESETS.map((p) => (
                  <button key={p.label} type="button" className={`we-chip${w.rewatchBlockMin === p.minutes ? " sel" : ""}`} onClick={() => update({ rewatchBlockMin: p.minutes })}>{p.label}</button>
                ))}
              </div>
              <div className="we-custom">
                <NumField value={w.rewatchBlockMin} min={0} max={525600} onCommit={(v) => update({ rewatchBlockMin: v })} />
                <span>minutes{w.rewatchBlockMin === 0 ? " (replay allowed)" : ""}</span>
              </div>
            </div>
          </Card>

          <Card icon="chat" title="Scripted chat" sub="Pre-written messages that drip in at set times to keep the chat alive.">
            {w.scriptedChat.length === 0 ? (
              <p className="we-empty">No scripted messages yet — the chat would look empty. <button type="button" className="we-link" onClick={() => update({ scriptedChat: starterChat() })}>Add a sample conversation</button> or add your own below.</p>
            ) : (
              <div className="we-msgs">
                {[...w.scriptedChat].sort((a, b) => a.atSec - b.atSec).map((m) => (
                  <ScriptedRow key={m.id} m={m}
                    onChange={(patch) => update({ scriptedChat: w.scriptedChat.map((x) => (x.id === m.id ? { ...x, ...patch } : x)) })}
                    onDelete={() => update({ scriptedChat: w.scriptedChat.filter((x) => x.id !== m.id) })} />
                ))}
              </div>
            )}
            <button type="button" className="we-add" onClick={() => {
              const last = w.scriptedChat.reduce((mx, m) => Math.max(mx, m.atSec), -15);
              const next: ScriptedMessage = { id: newId("msg"), atSec: last + 15, name: "Guest", text: "Hello from the audience 👋" };
              update({ scriptedChat: [...w.scriptedChat, next] });
            }}>
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10 4v12M4 10h12" strokeLinecap="round" /></svg> Add message
            </button>
          </Card>

          <Card icon="tag" title="Timed offer" sub="A special offer banner that pops in during the session.">
            <label className="we-check">
              <input type="checkbox" checked={w.offer.enabled} onChange={(e) => update({ offer: { ...w.offer, enabled: e.target.checked } })} />
              <b>Enable timed offer</b>
            </label>
            {w.offer.enabled && (
              <div className="we-offer">
                <div className="we-two">
                  <Field label="Appears at (mm:ss)"><TimeField value={w.offer.atSec} onCommit={(v) => update({ offer: { ...w.offer, atSec: v } })} /></Field>
                  <Field label="Stays for (mm:ss)"><TimeField value={w.offer.durationSec} onCommit={(v) => update({ offer: { ...w.offer, durationSec: v } })} /><span className="we-hint">0:00 = until the end</span></Field>
                </div>
                <Field label="Headline"><input className="we-input" value={w.offer.headline} maxLength={120} onChange={(e) => update({ offer: { ...w.offer, headline: e.target.value } })} /></Field>
                <Field label="Description"><textarea className="we-input" rows={2} value={w.offer.description} maxLength={300} onChange={(e) => update({ offer: { ...w.offer, description: e.target.value } })} /></Field>
                <div className="we-two">
                  <Field label="Button label"><input className="we-input" value={w.offer.buttonLabel} maxLength={40} onChange={(e) => update({ offer: { ...w.offer, buttonLabel: e.target.value } })} /></Field>
                  <Field label="Button link"><input className="we-input" value={w.offer.buttonUrl} inputMode="url" placeholder="https://…" onChange={(e) => update({ offer: { ...w.offer, buttonUrl: e.target.value } })} />
                    {w.offer.buttonUrl && !/^https?:\/\//i.test(w.offer.buttonUrl) && <span className="we-hint err">Must start with http:// or https://</span>}
                  </Field>
                </div>
              </div>
            )}
          </Card>

          <p className="we-foot">{fixed ? `Sessions start at ${times.join(", ") || "—"} (${tz}) on ${days.length === 7 || days.length === 0 ? "every day" : days.map((d) => WEEKDAYS[d]).join(", ")}.` : `Each visitor's session starts ${w.startsInMin} minute${w.startsInMin === 1 ? "" : "s"} after they open the link.`}</p>
        </div>

        {/* ───────────── Preview column ───────────── */}
        <div className="we-main">
          <div className="we-tabs-bar">
            <div className="we-tabs" role="tablist">
              {([
                ["preview", "Live preview", "M2 10s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6Zm8 2.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z"],
                ["chat", "Live chat", "M4 4h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H9l-4 3v-3H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z"],
                ["registrations", "Registrations", "M7 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-5 8c.5-3 2.5-4.5 5-4.5s4.5 1.5 5 4.5M14 4.5a3 3 0 0 1 0 5M17 17c-.2-1.9-1-3.2-2.3-4"],
                ["analytics", "Analytics", "M4 16V9m6 7V4m6 12v-5"],
              ] as [Tab, string, string][]).map(([key, label, d]) => (
                <button key={key} role="tab" aria-selected={tab === key} className={`we-tab${tab === key ? " sel" : ""}`} onClick={() => setTab(key)}>
                  <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>{label}
                </button>
              ))}
            </div>
            {tab === "preview" && <span className="we-tip">drag the slider to preview any moment</span>}
            {tab !== "preview" && <button className="we-btn" onClick={() => void refreshInsights()}>Refresh</button>}
          </div>

          {tab === "preview" && (
            <div className="we-stage">
              <WebinarRoom
                webinar={toPublic(w)}
                elapsed={pv}
                videoStart={videoStart}
                videoKey={videoKey}
                userMessages={pvMessages}
                viewerName="Preview"
                onSend={(text) => setPvMessages((m) => [...m, { id: newId("u"), atSec: pv, name: "You", text }])}
                scrub={{
                  value: pv, max: videoLen > 0 ? videoLen : Math.max(1, w.offer.enabled ? w.offer.atSec + w.offer.durationSec : 1),
                  onChange: setPv,
                  onCommit: (v) => { setVideoStart(v); setVideoKey(`v${Date.now()}`); },
                }}
              />
            </div>
          )}

          {tab === "chat" && (
            <div className="we-panel">
              <h3>Chat timeline</h3>
              <p className="we-muted">Scripted messages visitors will see, in order. Messages typed by real visitors are listed below.</p>
              {w.scriptedChat.length === 0 ? <p className="we-empty">No scripted messages yet.</p> : (
                <ul className="we-list">
                  {[...w.scriptedChat].sort((a, b) => a.atSec - b.atSec).map((m) => (
                    <li key={m.id}><code>{formatDuration(m.atSec)}</code><b>{m.name}</b><span>{m.text}</span></li>
                  ))}
                </ul>
              )}
              <h3 style={{ marginTop: 22 }}>Visitor messages</h3>
              {visitorChat.length === 0 ? <p className="we-empty">No visitor messages yet.</p> : (
                <ul className="we-list">
                  {visitorChat.map((e) => (
                    <li key={e.id}><code>{new Date(e.at).toLocaleString()}</code><b>{e.name || "Visitor"}</b><span>{e.text}</span></li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {tab === "registrations" && (
            <div className="we-panel">
              <div className="we-panel-head">
                <h3>Registrations <span className="we-count">{regs.length}</span></h3>
                {regs.length > 0 && <a className="we-btn" href={`/api/webinars/${id}/registrations?format=csv`}>Export CSV</a>}
              </div>
              {!w.requireRegistration && <p className="we-muted">Registration is off — turn on <b>Require registration</b> to collect names, emails and phone numbers.</p>}
              {regs.length === 0 ? <p className="we-empty">No registrations yet.</p> : (
                <table className="we-table">
                  <thead><tr><th>Name</th><th>Email</th>{w.collectPhone || regs.some((r) => r.phone) ? <th>Phone</th> : null}<th>Registered</th></tr></thead>
                  <tbody>{regs.map((r) => <tr key={r.id}><td>{r.name}</td><td>{r.email}</td>{w.collectPhone || regs.some((x) => x.phone) ? <td>{r.phone ? <a href={`tel:${r.phone}`}>{r.phone}</a> : "—"}</td> : null}<td>{new Date(r.createdAt).toLocaleString()}</td></tr>)}</tbody>
                </table>
              )}
            </div>
          )}

          {tab === "analytics" && stats && (
            <div className="we-panel">
              <div className="we-stats">
                <Stat label="Page views" value={stats.views} />
                <Stat label="Registrations" value={stats.registrations} />
                <Stat label="Joined live" value={stats.joins} sub={rate(stats.joins, stats.views, "of views")} />
                <Stat label="Completed" value={stats.completions} sub={rate(stats.completions, stats.joins, "of joined")} />
                <Stat label="Offer views" value={stats.offerViews} />
                <Stat label="Offer clicks" value={stats.offerClicks} sub={rate(stats.offerClicks, stats.offerViews, "click-through")} />
                <Stat label="Chat messages" value={stats.chatMessages} />
              </div>
              {regs.length > 0 && (
                <div style={{ marginTop: 18 }}>
                  <h3 style={{ margin: "0 0 8px", fontSize: 14 }}>Attendees <span className="we-count">{regs.length}</span></h3>
                  <table className="we-table">
                    <thead><tr><th>Name</th><th>Email</th>{w.collectPhone || regs.some((r) => r.phone) ? <th>Phone</th> : null}<th>Status</th></tr></thead>
                    <tbody>{regs.map((r) => (
                      <tr key={r.id}>
                        <td>{r.name}</td><td>{r.email}</td>
                        {w.collectPhone || regs.some((x) => x.phone) ? <td>{r.phone ? <a href={`tel:${r.phone}`}>{r.phone}</a> : "—"}</td> : null}
                        <td>{r.completed ? "Completed" : r.joined ? "Joined" : "Registered"}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
              {!isLive && <p className="we-muted" style={{ marginTop: 16 }}>Go live to start collecting visitors.</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Pieces ──────────────────────────────────────────────────────────────────

const rate = (a: number, b: number, suffix: string) => (b > 0 ? `${Math.round((a / b) * 100)}% ${suffix}` : undefined);

function Stat({ label, value, sub }: { label: string; value: number; sub?: string }) {
  return <div className="we-stat"><b>{value.toLocaleString()}</b><span>{label}</span>{sub && <em>{sub}</em>}</div>;
}

const ICONS: Record<string, string> = {
  video: "M3 6h9a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm11 2.5 5-2.5v8l-5-2.5",
  palette: "M10 2a8 8 0 1 0 0 16c1.1 0 1.6-.8 1.3-1.6-.4-1 .2-2.1 1.4-2.1H14a4 4 0 0 0 4-4c0-4.4-3.6-8.3-8-8.3Z",
  clock: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm0 3.5V10l2.5 1.5",
  chat: "M4 4h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H9l-4 3v-3H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z",
  tag: "M3 3h7l7 7-7 7-7-7V3Zm4 3.5h.01",
};

function Card({ icon, title, sub, children }: { icon: string; title: string; sub: string; children: React.ReactNode }) {
  return (
    <section className="we-card">
      <div className="we-card-head">
        <span className="we-ico"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[icon]} /></svg></span>
        <div><h2>{title}</h2><p>{sub}</p></div>
      </div>
      <div className="we-card-body">{children}</div>
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="we-field"><span>{label}</span>{children}{hint && <span className="we-hint">{hint}</span>}</label>;
}

/** Integer input that tolerates an empty/in-progress value and only commits valid numbers. */
function browserTz(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
}

/** A sensible new session time that isn't already in the list (19:00, then every 2 h onward). */
function nextFreeTime(taken: string[]): string {
  for (let h = 19; h < 19 + 24; h += 2) {
    const t = `${String(h % 24).padStart(2, "0")}:00`;
    if (!taken.includes(t)) return t;
  }
  return "12:30";
}

function NumField({ value, min, max, onCommit }: { value: number; min: number; max: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setDraft(String(value)); }, [value, focused]);
  return (
    <input className="we-input" type="number" inputMode="numeric" min={min} max={max} value={draft}
      onFocus={() => setFocused(true)}
      onChange={(e) => { setDraft(e.target.value); const n = Number(e.target.value); if (e.target.value !== "" && Number.isFinite(n)) onCommit(Math.min(max, Math.max(min, Math.round(n)))); }}
      onBlur={() => { setFocused(false); const n = Number(draft); if (draft === "" || !Number.isFinite(n)) setDraft(String(value)); }} />
  );
}

/** Slug input: lets you type hyphens freely, commits a clean slug, normalises on blur. */
function SlugField({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setDraft(value); }, [value, focused]);
  return (
    <input className="we-input sm" value={draft} aria-label="Public link slug" spellCheck={false}
      onFocus={() => setFocused(true)}
      onChange={(e) => { const d = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"); setDraft(d); const c = slugify(d); if (c) onCommit(c); }}
      onBlur={() => { setFocused(false); setDraft(slugify(draft) || value); }} />
  );
}

/** mm:ss input — commits on blur/Enter; invalid text reverts to the last good value. */
function TimeField({ value, onCommit }: { value: number; onCommit: (sec: number) => void }) {
  const [draft, setDraft] = useState(formatDuration(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setDraft(formatDuration(value)); }, [value, focused]);
  const commit = () => {
    setFocused(false);
    const sec = parseDuration(draft);
    if (sec === null) setDraft(formatDuration(value));
    else { onCommit(sec); setDraft(formatDuration(sec)); }
  };
  return (
    <input className="we-input" value={draft} inputMode="numeric" placeholder="0:00" onFocus={() => setFocused(true)}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
  );
}

function ScriptedRow({ m, onChange, onDelete }: { m: ScriptedMessage; onChange: (p: Partial<ScriptedMessage>) => void; onDelete: () => void }) {
  return (
    <div className="we-msg-row">
      <div className="we-msg-top">
        <div className="we-msg-time"><TimeField value={m.atSec} onCommit={(v) => onChange({ atSec: v })} /></div>
        <input className="we-input" value={m.name} maxLength={40} aria-label="Sender name" onChange={(e) => onChange({ name: e.target.value })} />
        <button type="button" className="we-x" onClick={onDelete} aria-label="Delete message">
          <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 5l10 10M15 5 5 15" strokeLinecap="round" /></svg>
        </button>
      </div>
      <input className="we-input" value={m.text} maxLength={300} aria-label="Message" onChange={(e) => onChange({ text: e.target.value })} />
    </div>
  );
}

function ThemeThumb({ t, selected }: { t: WebinarTheme; selected: boolean }) {
  return (
    <div className="we-thumb" style={{ background: t.gradient, borderColor: t.border }}>
      <div className="we-thumb-top"><i style={{ background: "#ef4444" }} /><i style={{ background: t.muted, opacity: 0.5, width: 26 }} /><i style={{ background: t.accent, width: 14, marginLeft: "auto" }} /></div>
      <div className="we-thumb-grid">
        <div>
          <div className="we-thumb-video"><i style={{ background: "#ef4444" }} /></div>
          <div className="we-thumb-claim" style={{ background: t.tint, borderColor: t.accent }}><b style={{ background: t.accent }} /></div>
        </div>
        <div className="we-thumb-chat" style={{ background: t.panel, borderColor: t.border }}>
          {[34, 26, 30, 20].map((wd, i) => <i key={i} style={{ width: `${wd + 20}%`, background: i === 0 ? t.accent : t.muted, opacity: i === 0 ? 0.9 : 0.4 }} />)}
          <u style={{ background: t.accent }} />
        </div>
      </div>
      {selected && <span className="we-check-badge"><svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="#fff" strokeWidth="3"><path d="m4 10 4 4 8-8" strokeLinecap="round" strokeLinejoin="round" /></svg></span>}
    </div>
  );
}

const EDITOR_CSS = `
.we-root{--we-bg:#0b0c1c;--we-card:#10122a;--we-card2:#161939;--we-line:rgba(120,130,255,.14);--we-acc:#4f6bff;--we-text:#f1f2ff;--we-muted:#8f94c4;background:var(--we-bg);color:var(--we-text);margin:-2rem;min-height:calc(100vh - 56px);font-size:13px}
.we-root *{box-sizing:border-box}
.we-state{padding:60px 20px;text-align:center;color:var(--text-secondary);display:grid;gap:12px;justify-items:center}
.we-top{display:flex;align-items:center;gap:12px;padding:14px 18px;border-bottom:1px solid var(--we-line);position:sticky;top:56px;z-index:20;background:var(--we-bg)}
.we-back{width:34px;height:34px;display:grid;place-items:center;border:1px solid var(--we-line);border-radius:9px;color:var(--we-text);background:var(--we-card)}
.we-top-title{flex:1;min-width:0;display:flex;flex-direction:column}
.we-top-title strong{font-size:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.we-top-title small{color:var(--we-muted);font-size:11px}
.we-view{color:var(--we-muted);font-size:12px;text-decoration:none}.we-view:hover{color:var(--we-text)}
.we-golive{display:inline-flex;align-items:center;gap:7px;background:#2f5bff;color:#fff;border:0;border-radius:10px;padding:10px 18px;font-weight:700;font-size:13px;cursor:pointer}
.we-golive:hover{filter:brightness(1.1)}
.we-golive.on{background:#16a34a}
.we-golive.paused{background:#d97706}
.we-error{background:#7f1d1d55;border-bottom:1px solid #ef444466;color:#fca5a5;padding:8px 18px;font-size:12.5px}
.we-body{display:grid;grid-template-columns:340px minmax(0,1fr);align-items:start}
.we-side{padding:14px;display:grid;gap:14px;border-right:1px solid var(--we-line);min-width:0}
.we-main{min-width:0}
.we-card{background:var(--we-card);border:1px solid var(--we-line);border-radius:14px;padding:16px}
.we-card-head{display:flex;gap:11px;align-items:flex-start;margin-bottom:14px}
.we-card-head h2{margin:0;font-size:13.5px;font-weight:700}
.we-card-head p{margin:2px 0 0;font-size:11.5px;color:var(--we-muted);line-height:1.4}
.we-ico{flex-shrink:0;width:36px;height:36px;border-radius:10px;background:var(--we-card2);display:grid;place-items:center;color:#7d8bff}
.we-card-body{display:grid;gap:12px}
.we-link{display:flex;flex-direction:column;gap:10px;padding:14px}
.we-link-row{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.we-linkstate{display:flex;flex-direction:column;gap:8px;font-size:12px;color:#d97706;background:rgba(217,119,6,.08);border:1px solid rgba(217,119,6,.3);border-radius:8px;padding:8px 10px}
.we-linkstate.on{color:#16a34a;background:rgba(22,163,74,.08);border-color:rgba(22,163,74,.3)}
.we-linkacts{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.we-eyebrow{font-size:10px;font-weight:800;letter-spacing:.08em;color:#6b7bff}
.we-host{color:var(--we-muted);font-size:12px}
.we-input{width:100%;background:var(--we-card2);border:1px solid var(--we-line);color:var(--we-text);border-radius:9px;padding:9px 11px;font-size:13px;outline:none;font-family:inherit;resize:vertical}
.we-input.sm{flex:1;min-width:110px;padding:7px 10px}
.we-input:focus{border-color:var(--we-acc)}
.we-input::placeholder{color:#5c6190}
.we-btn{display:inline-flex;align-items:center;gap:6px;align-self:flex-start;background:var(--we-card2);border:1px solid var(--we-line);color:var(--we-text);border-radius:8px;padding:6px 12px;font-size:12px;font-weight:600;cursor:pointer;text-decoration:none}
.we-btn:hover{border-color:var(--we-acc)}
.we-field{display:grid;gap:6px;font-size:12px;font-weight:700;min-width:0}
.we-field>span:first-child{color:var(--we-text)}
.we-hint{font-size:10.5px;color:var(--we-muted);font-weight:400;line-height:1.35}
.we-hint.err{color:#f87171}
.we-two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.we-link{background:none;border:0;color:#6b7bff;font:inherit;font-weight:700;cursor:pointer;padding:0;text-decoration:underline}
.we-check.off{opacity:.55}
.we-three{display:grid;grid-template-columns:1fr 1.05fr 1fr;gap:10px}
.we-times{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px}
.we-time{display:inline-flex;align-items:center;gap:4px}
.we-time .we-input{width:112px}
.we-x{background:none;border:0;color:var(--we-muted,#8b93a7);cursor:pointer;font-size:13px;padding:4px}
.we-x:disabled{opacity:.3;cursor:default}
.we-nextup{display:block;margin-top:10px;font-size:12px;color:#6b7bff;font-weight:600}
.we-themes{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.we-theme{background:var(--we-card);border:1px solid var(--we-line);border-radius:12px;padding:0;text-align:left;cursor:pointer;color:inherit;overflow:hidden;font-family:inherit}
.we-theme.sel{border-color:#5b7bff;box-shadow:0 0 0 2px #5b7bff55}
.we-theme:hover{border-color:#5b7bff88}
.we-theme-meta{padding:9px 10px 11px;display:grid;gap:3px}
.we-theme-row{display:flex;align-items:center;justify-content:space-between;gap:6px}
.we-theme-row b{font-size:13px}
.we-theme-row em{font-style:normal;font-size:9.5px;color:var(--we-muted);background:var(--we-card2);padding:2px 7px;border-radius:6px}
.we-theme-row em.light{color:#facc15}
.we-theme small{color:var(--we-muted);font-size:10.5px;line-height:1.3}
.we-thumb{position:relative;aspect-ratio:1.2;border-bottom:1px solid;padding:8px;display:flex;flex-direction:column;gap:6px}
.we-thumb-top{display:flex;gap:4px;align-items:center}
.we-thumb-top i{display:block;height:5px;width:18px;border-radius:3px}
.we-thumb-grid{flex:1;display:grid;grid-template-columns:1.5fr 1fr;gap:6px;min-height:0}
.we-thumb-grid>div:first-child{display:flex;flex-direction:column;gap:5px;min-height:0}
.we-thumb-video{flex:1.4;background:#000;border-radius:5px;padding:4px}
.we-thumb-video i{display:block;width:16px;height:5px;border-radius:3px}
.we-thumb-claim{flex:1;border:1px solid;border-radius:5px;padding:5px;display:flex;align-items:flex-end}
.we-thumb-claim b{display:block;width:22px;height:8px;border-radius:3px}
.we-thumb-chat{border:1px solid;border-radius:5px;padding:5px;display:flex;flex-direction:column;gap:4px}
.we-thumb-chat i{display:block;height:4px;border-radius:2px}
.we-thumb-chat u{margin-top:auto;display:block;width:8px;height:8px;border-radius:50%;align-self:flex-end}
.we-check-badge{position:absolute;top:7px;right:7px;width:20px;height:20px;border-radius:50%;background:#3b6bff;display:grid;place-items:center}
.we-check{display:flex;gap:9px;align-items:flex-start;font-size:12.5px;cursor:pointer}
.we-check input{margin-top:2px;accent-color:var(--we-acc);width:15px;height:15px}
.we-check span{display:grid;gap:3px}
.we-check small,.we-box small{color:var(--we-muted);font-size:11px;font-weight:400;line-height:1.4}
.we-box{border:1px solid var(--we-line);border-radius:11px;padding:12px;display:grid;gap:8px;background:var(--we-card)}
.we-box>b{font-size:12.5px}
.we-chips{display:flex;flex-wrap:wrap;gap:7px}
.we-chip{background:var(--we-card2);border:1px solid var(--we-line);color:var(--we-text);border-radius:8px;padding:6px 11px;font-size:12px;font-weight:600;cursor:pointer;font-family:inherit}
.we-chip.sel{background:#3b6bff;border-color:#3b6bff;color:#fff}
.we-custom{display:flex;align-items:center;gap:9px;color:var(--we-muted);font-size:11.5px}
.we-custom .we-input{width:84px}
.we-empty{margin:0;text-align:center;color:var(--we-muted);font-size:12px;padding:10px 0}
.we-msgs{display:grid;gap:10px}
.we-msg-row{display:grid;gap:6px;background:var(--we-card2);border:1px solid var(--we-line);border-radius:10px;padding:9px}
.we-msg-top{display:grid;grid-template-columns:70px 1fr 28px;gap:6px;align-items:center}
.we-x{width:28px;height:28px;border-radius:7px;border:1px solid var(--we-line);background:transparent;color:var(--we-muted);cursor:pointer;display:grid;place-items:center}
.we-x:hover{color:#f87171;border-color:#f8717188}
.we-add{display:flex;align-items:center;justify-content:center;gap:7px;width:100%;background:#13183f;border:1px solid #3b4bb0;color:#7d9bff;border-radius:10px;padding:11px;font-weight:700;font-size:13px;cursor:pointer;font-family:inherit}
.we-add:hover{background:#18204e}
.we-offer{display:grid;gap:12px;padding-top:4px}
.we-foot{text-align:center;color:var(--we-muted);font-size:11px;margin:4px 0 10px}
.we-tabs-bar{display:flex;align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid var(--we-line);flex-wrap:wrap;position:sticky;top:120px;z-index:10;background:var(--we-bg)}
.we-tabs{display:flex;gap:4px;background:var(--we-card);border:1px solid var(--we-line);border-radius:10px;padding:3px;flex-wrap:wrap}
.we-tab{display:inline-flex;align-items:center;gap:6px;background:transparent;border:0;color:var(--we-muted);border-radius:8px;padding:7px 12px;font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit}
.we-tab.sel{background:#232a63;color:#9db2ff}
.we-tip{margin-left:auto;font-size:11px;color:var(--we-muted)}
.we-stage{min-width:0}
.we-panel{padding:18px;max-width:900px}
.we-panel h3{margin:0 0 6px;font-size:14px}
.we-panel-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px}
.we-count{background:var(--we-card2);border-radius:99px;padding:1px 9px;font-size:12px;margin-left:6px}
.we-muted{color:var(--we-muted);font-size:12px;margin:0 0 12px}
.we-list{list-style:none;margin:0;padding:0;display:grid;gap:7px}
.we-list li{display:grid;grid-template-columns:auto auto 1fr;gap:10px;align-items:baseline;background:var(--we-card);border:1px solid var(--we-line);border-radius:9px;padding:8px 11px;font-size:12.5px}
.we-list code{color:#7d9bff;font-size:11.5px}.we-list span{color:#cfd2f3;word-break:break-word}
.we-table{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:8px}
.we-table th{text-align:left;color:var(--we-muted);font-weight:600;padding:8px 10px;border-bottom:1px solid var(--we-line)}
.we-table td{padding:9px 10px;border-bottom:1px solid var(--we-line);word-break:break-all}
.we-stats{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px}
.we-stat{background:var(--we-card);border:1px solid var(--we-line);border-radius:12px;padding:16px;display:grid;gap:3px}
.we-stat b{font-size:26px}.we-stat span{color:var(--we-muted);font-size:12px}.we-stat em{font-style:normal;color:#7d9bff;font-size:11px}
@media (max-width:1000px){.we-body{grid-template-columns:1fr}.we-side{border-right:0;border-bottom:1px solid var(--we-line)}.we-tabs-bar{position:static}.we-main{order:-1}}
`;
