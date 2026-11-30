"use client";

// Short Video Reels > the result: what you see after "Process video". A bar with the reel's title and its actions, the reel playing beside a panel of tabs (Actions, Transcript, Scores), then every clip
// made from the video as a grid of covers, and the source video. Approve, Regenerate, Download, another cover and Schedule & Post all work on the selected reel; nothing is posted without approval.

import Link from "next/link";
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { PLATFORM_LABEL, clockOf, type ReelPlatform } from "@/lib/short-reels/shared";
import { api, type Counts, type PublicProject, type PublicReel } from "./api";
import { SocialConnectModal, type ConnectedAccount } from "./social-connect-modal";
import { card, err, field, lab, muted, pill, STATUS, timeAgo } from "./ui";

const SCORE_LABEL: Record<string, string> = { hook: "Hook", goal: "Goal match", audience: "Audience", standalone: "Standalone", payoff: "Payoff", share: "Shareability" };
type Tab = "actions" | "transcript" | "scores";

const row: CSSProperties = { display: "flex", alignItems: "center", gap: 12, width: "100%", padding: "11px 14px", borderRadius: 12, border: "1px solid var(--border)", background: "var(--bg-panel)", color: "var(--text-primary)", fontSize: "0.86rem", fontWeight: 600, cursor: "pointer", textAlign: "left", textDecoration: "none", boxSizing: "border-box" };
const icon: CSSProperties = { width: 22, textAlign: "center", color: "var(--text-secondary)", fontSize: "1rem", flex: "none" };
const iconButton: CSSProperties = { width: 34, height: 34, borderRadius: 99, border: "1px solid var(--border)", background: "var(--bg-panel)", color: "var(--text-secondary)", cursor: "pointer", fontSize: "0.95rem", display: "grid", placeItems: "center" };

function Row({ id, mark, children, onClick, disabled, title, href }: { id?: string; mark: string; children: ReactNode; onClick?: () => void; disabled?: boolean; title?: string; href?: string }) {
  const style = { ...row, ...(disabled ? { opacity: 0.55, cursor: "not-allowed" } : null) };
  if (href) return <Link href={href} style={style}><span style={icon} aria-hidden>{mark}</span>{children}</Link>;
  return <button type="button" id={id} style={style} disabled={disabled} title={title} onClick={onClick}><span style={icon} aria-hidden>{mark}</span>{children}</button>;
}

export function ResultsView({ project, reels, counts, selected, onSelect, onBack, onDelete, onApproveAll, running, busy: batchBusy, onChange }: {
  project: PublicProject; reels: PublicReel[]; counts: Counts | null; selected: string | null; onSelect: (id: string) => void; onBack: () => void; onDelete: () => void; onApproveAll: () => void; running: boolean; busy: boolean; onChange: () => Promise<void>;
}) {
  const reel = reels.find((r) => r.id === selected) ?? reels[0] ?? null;
  const [tab, setTab] = useState<Tab>("actions");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<{ start: number; end: number; text: string }[]>([]);
  const [brands, setBrands] = useState<{ id: string; name: string; timezone: string }[]>([]);
  const [brandId, setBrandId] = useState("");
  const [when, setWhen] = useState("");
  const [tz, setTz] = useState("");
  const [platforms, setPlatforms] = useState<ReelPlatform[]>(project.platforms);
  const [now, setNow] = useState(0);
  const [accounts, setAccounts] = useState<ConnectedAccount[]>([]);
  const [connectModal, setConnectModal] = useState<{ open: boolean; platform?: "youtube" | "instagram" | null }>({ open: false });

  const loadAccounts = useCallback(async (b: string) => {
    if (!b) return;
    const r = await api.accounts(b);
    if (r.ok) setAccounts(r.data.accounts as ConnectedAccount[]);
  }, []);

  useEffect(() => { void api.transcript(project.id).then((r) => { if (r.ok && r.data.transcript) setLines(r.data.transcript.segments); }); }, [project.id]);
  useEffect(() => { void api.brands().then((r) => { if (r.ok) { setBrands(r.data.brands); setBrandId((b) => b || r.data.brands[0]?.id || ""); } }); }, []);
  useEffect(() => { if (brandId) void loadAccounts(brandId); }, [brandId, loadAccounts]);
  useEffect(() => {
    setNow(Date.now());
    try { setTz(Intl.DateTimeFormat().resolvedOptions().timeZone); } catch { setTz(""); }
    const d = new Date(Date.now() + 24 * 3600_000); d.setMinutes(0, 0, 0);
    const p = (n: number) => String(n).padStart(2, "0");
    setWhen(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:00`);
  }, []);
  useEffect(() => { setError(""); setNote(""); }, [reel?.id]);

  if (!reel) return null;
  const st = STATUS[reel.status] ?? STATUS.queued;
  const ready = reel.status === "review" || reel.status === "approved" || reel.status === "scheduled";
  const approved = reel.status === "approved";
  const said = lines.filter((l) => l.end > reel.start && l.start < reel.end);
  const tall = project.format !== "16:9" && project.format !== "1:1";

  const act = async (key: string, fn: () => Promise<{ ok: boolean; error?: string }>, ok?: string) => {
    setBusy(key); setError(""); setNote("");
    const r = await fn();
    setBusy("");
    if (!r.ok) { setError(r.error ?? "Something went wrong."); return; }
    if (ok) setNote(ok);
    await onChange();
  };
  const download = async () => {
    const r = await api.download(reel.id);
    if (!r.ok) { setError(r.error); return; }
    const a = document.createElement("a");
    a.href = r.data.url; a.download = r.data.fileName; document.body.appendChild(a); a.click(); a.remove();
  };
  const schedule = () => act("schedule", async () => {
    const r = await api.schedule(reel.id, { brandId, platforms, publishAt: new Date(when).getTime(), timezone: tz });
    if (r.ok) setNote([r.data.result.postId ? "Scheduled as a post in Social Media." : "Nothing was scheduled.", ...r.data.result.skipped].join(" "));
    return r.ok ? { ok: true } : r;
  });
  const canDownload = approved || reel.status === "scheduled";

  return (
    <div style={{ display: "grid", gap: "1.2rem" }} aria-label="Results">
      {/* The bar: back, the reel's title, and its quick actions */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, paddingBottom: 12, borderBottom: "1px solid var(--border)" }}>
        <button type="button" onClick={onBack} aria-label="Back to a new project" style={{ ...iconButton, border: "none", background: "transparent", fontSize: "1.2rem" }}>←</button>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontWeight: 800, fontSize: "1.02rem", overflowWrap: "anywhere" }}>{reel.title}</div>
          <div style={{ ...muted, fontSize: "0.74rem" }}>Created by you{now ? `, ${timeAgo(reel.createdAt ?? project.createdAt, now)}` : ""} <span style={pill(st.color)}>{reel.status === "review" && reel.loopCount ? `Pass ${reel.loopCount}` : st.label}</span></div>
        </div>
        <button type="button" style={iconButton} aria-label="Delete this project" title="Delete the project, with all its reels" disabled={running} onClick={onDelete}>🗑</button>
        <button type="button" style={{ ...iconButton, opacity: canDownload ? 1 : 0.5 }} aria-label="Download this reel" title={canDownload ? "Download the reel" : "Approve the reel first"} disabled={!canDownload} onClick={() => void download()}>⬇</button>
      </div>

      <div style={{ display: "flex", gap: "1.4rem", flexWrap: "wrap", justifyContent: "center", alignItems: "flex-start" }}>
        {/* The reel */}
        <div style={{ width: tall ? 300 : "min(100%, 520px)", flex: "none", maxWidth: "100%" }}>
          {reel.videoUrl && ready ? (
            <video key={reel.videoUrl} src={reel.videoUrl} poster={reel.thumbUrl ?? undefined} controls playsInline preload="metadata" aria-label="Reel preview" style={{ width: "100%", aspectRatio: project.format === "16:9" ? "16 / 9" : project.format === "1:1" ? "1 / 1" : "9 / 16", background: "#000", borderRadius: 18, display: "block", boxShadow: "0 8px 30px rgba(0,0,0,.25)" }} />
          ) : (
            <div style={{ ...muted, aspectRatio: tall ? "9 / 16" : "16 / 9", display: "grid", placeItems: "center", textAlign: "center", padding: "1rem", border: "1px dashed var(--border)", borderRadius: 18 }}>{reel.status === "failed" ? "This reel could not be made." : "Making this reel…"}</div>
          )}
        </div>

        {/* The panel: Actions, Transcript, Scores */}
        <section style={{ ...card, flex: "1 1 320px", maxWidth: 520, minWidth: 0, padding: 0, overflow: "hidden" }} aria-label="Review">
          <div role="tablist" aria-label="Reel panel" style={{ display: "flex", borderBottom: "1px solid var(--border)" }}>
            {([["actions", "Actions"], ["transcript", "Transcript"], ["scores", "Scores"]] as const).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} style={{ flex: 1, padding: "11px 8px", border: "none", borderBottom: `2px solid ${tab === k ? "var(--accent)" : "transparent"}`, background: "transparent", color: tab === k ? "var(--accent)" : "var(--text-secondary)", fontWeight: 700, fontSize: "0.82rem", cursor: "pointer" }}>{label}</button>
            ))}
          </div>
          <div style={{ padding: "0.9rem", display: "grid", gap: 10 }}>
            {tab === "actions" ? (
              <>
                <Row id="approve-btn" mark="✓" disabled={!!busy || reel.status !== "review"} onClick={() => void act("approve", () => api.approve(reel.id), "Approved.")}>{approved || reel.status === "scheduled" ? "Approved" : busy === "approve" ? "Approving…" : "Approve"}</Row>
                <Row id="regenerate-btn" mark="↻" disabled={!!busy || reel.status === "scheduled"} onClick={() => void act("regen", () => api.regenerate(reel.id), "Made again from another moment.")}>{busy === "regen" ? "Regenerating…" : "Regenerate"}</Row>
                <Row id="download-btn" mark="⬇" disabled={!canDownload} title={canDownload ? "" : "Approve the reel first"} onClick={() => void download()}>Download</Row>
                {reel.thumbUrl ? <Row mark="▣" disabled={!!busy} onClick={() => void act("thumb", () => api.regenerateThumb(reel.id), "Another cover made.")}>{busy === "thumb" ? "Working…" : `Another cover (now: ${reel.copy.thumbTitle || "no title"})`}</Row> : null}

                <div style={{ fontWeight: 800, fontSize: "0.9rem", margin: "6px 0 0", paddingTop: 10, borderTop: "1px solid var(--border)" }}>Continue creating</div>
                <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "0.7rem 0.8rem", display: "grid", gap: 10 }}>
                  <b style={{ fontSize: "0.86rem" }}>Schedule &amp; Post</b>
                  {!approved ? <p style={{ ...muted, margin: 0 }}>{reel.status === "scheduled" ? "This reel is scheduled as a post in Social Media." : "Approve the reel to schedule it."}</p> : (
                    <>
                      <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
                        <div><label htmlFor="sr-brand" style={lab}>Brand</label><select id="sr-brand" style={field} value={brandId} onChange={(e) => setBrandId(e.target.value)}>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
                        <div><label htmlFor="sr-when" style={lab}>Publish date and time{tz ? ` (${tz})` : ""}</label><input id="sr-when" type="datetime-local" style={field} value={when} onChange={(e) => setWhen(e.target.value)} /></div>
                      </div>

                      {/* Social accounts connect & status bar */}
                      {(() => {
                        const yt = accounts.find((a) => a.platform === "youtube");
                        const ig = accounts.find((a) => a.platform === "instagram");
                        return (
                          <div style={{ display: "grid", gap: 6, background: "rgba(0,0,0,0.18)", borderRadius: 10, padding: "8px 10px", border: "1px solid var(--border)" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                              <span style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--text-secondary)" }}>Sharing Accounts</span>
                              <button type="button" className="btn-secondary" style={{ padding: "2px 8px", fontSize: "0.72rem" }} onClick={() => setConnectModal({ open: true })}>
                                ⚙ Manage Accounts
                              </button>
                            </div>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.8rem" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <span>📸 Instagram:</span>
                                {ig ? <span style={{ color: "#22C55E", fontWeight: 600 }}>✓ {ig.handle ? `@${ig.handle}` : ig.name}</span> : <span style={{ color: "var(--text-muted)" }}>Not connected</span>}
                              </div>
                              {!ig ? (
                                <button type="button" className="btn-secondary" style={{ padding: "2px 8px", fontSize: "0.72rem", color: "#E4405F", borderColor: "#E4405F" }} onClick={() => setConnectModal({ open: true, platform: "instagram" })}>
                                  Login Instagram
                                </button>
                              ) : null}
                            </div>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.8rem" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <span>🔴 YouTube:</span>
                                {yt ? <span style={{ color: "#22C55E", fontWeight: 600 }}>✓ {yt.name}</span> : <span style={{ color: "var(--text-muted)" }}>Not connected</span>}
                              </div>
                              {!yt ? (
                                <button type="button" className="btn-secondary" style={{ padding: "2px 8px", fontSize: "0.72rem", color: "#EF4444", borderColor: "#EF4444" }} onClick={() => setConnectModal({ open: true, platform: "youtube" })}>
                                  Login YouTube
                                </button>
                              ) : null}
                            </div>
                          </div>
                        );
                      })()}

                      <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
                        {project.platforms.map((p) => { const on = platforms.includes(p); return <label key={p} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: "0.84rem" }}><input type="checkbox" checked={on} onChange={() => setPlatforms(on ? platforms.filter((x) => x !== p) : [...platforms, p])} /> {PLATFORM_LABEL[p]}</label>; })}
                      </div>
                      <p style={{ ...muted, fontSize: "0.72rem", margin: 0 }}>Instagram Reels and YouTube Shorts will be shared directly to your connected accounts at the scheduled time.</p>
                      <div><button type="button" id="schedule-btn" className="btn-primary" disabled={!!busy || !brandId || !when || !platforms.length} onClick={() => void schedule()}>{busy === "schedule" ? "Scheduling…" : "Schedule & Post"}</button></div>
                    </>
                  )}
                </div>
                <Row mark="＋" onClick={onBack}>New project</Row>
                <Row mark="▦" href="/tool-library">More apps</Row>
              </>
            ) : null}

            {tab === "transcript" ? (
              <>
                {reel.topText ? <div><span style={lab}>Top text</span><div style={{ fontWeight: 800, fontSize: "0.9rem" }} id="meta-toptext">{reel.topText}</div></div> : null}
                <div>
                  <span style={lab}>What is said ({clockOf(reel.start)} to {clockOf(reel.end)})</span>
                  <div id="transcript-highlight" style={{ ...muted, maxHeight: 320, overflowY: "auto", border: "1px solid var(--border)", borderRadius: 10, padding: "8px 10px" }}>{said.length ? said.map((l) => <div key={l.start} style={{ marginBottom: 4 }}><span style={{ color: "var(--accent)", fontWeight: 700, marginRight: 6 }}>{clockOf(l.start)}</span>{l.text}</div>) : "The transcript is not available for this reel."}</div>
                </div>
              </>
            ) : null}

            {tab === "scores" ? (
              <>
                <div style={{ display: "flex", gap: 14, flexWrap: "wrap", ...muted }}>
                  <span>Goal match <b style={{ color: "var(--text-primary)" }}>{reel.goalMatch}%</b></span>
                  {reel.virality !== null ? <span>Predicted score <b style={{ color: "var(--text-primary)" }}>{reel.virality}</b></span> : null}
                  {reel.tam ? <span>Audience reach (judged, not measured) <b style={{ color: "var(--text-primary)" }}>{reel.tam}</b></span> : null}
                  <span>{reel.loopCount} pass{reel.loopCount === 1 ? "" : "es"}</span>
                </div>
                {reel.scores ? (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))", gap: 4 }}>
                    {Object.entries(reel.scores).map(([k, v]) => <div key={k} style={{ ...muted, fontSize: "0.78rem" }}>{SCORE_LABEL[k] ?? k}: <b style={{ color: "var(--text-primary)" }}>{v as number}</b></div>)}
                    <div style={{ ...muted, fontSize: "0.7rem", gridColumn: "1 / -1" }}>{reel.momentEngine === "rules" ? "Scored by the built-in rules from simple signals, not by an AI model." : "Scored by Claude; the total uses the plan's weights."}</div>
                  </div>
                ) : null}
                {reel.needsHumanReview ? <p style={{ margin: 0, fontSize: "0.8rem", color: "#EAB308" }}>The agent reached its loop limit with something still not right. This is its best attempt: please watch it before approving.</p> : null}
                {reel.issues.length ? <ul style={{ ...muted, margin: 0, paddingLeft: 18 }}>{reel.issues.map((i) => <li key={i}>{i}</li>)}</ul> : null}
                <details>
                  <summary style={{ cursor: "pointer", fontSize: "0.82rem", fontWeight: 700 }}>Verify loops ({reel.loops.length})</summary>
                  {reel.loops.map((l) => <div key={l.loopNo} style={{ ...muted, fontSize: "0.76rem", marginTop: 4 }}>Pass {l.loopNo}: {l.passed ? "passed" : "not yet"} · {l.goalMatch}% goal match{l.issues.length ? ` · ${l.issues.map((i) => i.type).join(", ")}` : ""}</div>)}
                </details>
              </>
            ) : null}

            {error ? <p role="alert" style={err}>{error}</p> : null}
            {note ? <p role="status" style={{ ...muted, margin: 0 }}>{note}</p> : null}
          </div>
        </section>
      </div>

      {/* Every clip made from the video */}
      <section aria-label="Generated reels" style={{ display: "grid", gap: 12 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h3 style={{ margin: 0, fontSize: "1.05rem", overflowWrap: "anywhere" }}>All clips from {project.sourceName} <span style={{ ...muted, fontWeight: 400 }}>({reels.length})</span></h3>
          {counts && counts.review > 0 ? <button type="button" className="btn-secondary" style={{ padding: "4px 14px", fontSize: "0.78rem" }} disabled={batchBusy} onClick={onApproveAll}>Approve all ({counts.review})</button> : null}
        </div>
        <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))" }}>
          {reels.map((r) => {
            const on = r.id === reel.id;
            const s = STATUS[r.status] ?? STATUS.queued;
            const done = r.status === "review" || r.status === "approved" || r.status === "scheduled";
            return (
              <button key={r.id} type="button" onClick={() => onSelect(r.id)} aria-pressed={on} aria-label={`Clip ${r.index + 1}: ${r.title}`} style={{ all: "unset", cursor: "pointer", display: "grid", gap: 8, boxSizing: "border-box" }}>
                <span style={{ position: "relative", display: "block", aspectRatio: "16 / 10", borderRadius: 14, overflow: "hidden", background: "#111", outline: on ? "2px solid var(--accent)" : "1px solid var(--border)", outlineOffset: on ? 2 : 0 }}>
                  {r.thumbUrl ? (
                    <>
                      {/* The cover is shown whole, in the middle, over a blurred copy of itself */}
                      <span aria-hidden style={{ position: "absolute", inset: -12, backgroundImage: `url(${r.thumbUrl})`, backgroundSize: "cover", backgroundPosition: "center", filter: "blur(14px)", opacity: 0.9 }} />
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={r.thumbUrl} alt="" style={{ position: "relative", width: "100%", height: "100%", objectFit: "contain", display: "block" }} />
                    </>
                  ) : <span style={{ ...muted, position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#aaa", fontSize: "0.8rem" }}>{r.status === "failed" ? "Failed" : "Making…"}</span>}
                  {!done || r.status === "approved" ? <span style={{ position: "absolute", top: 8, left: 8, ...pill(r.status === "approved" ? "#22C55E" : s.color), background: "rgba(0,0,0,.65)" }}>{r.status === "approved" ? "Approved ✓" : s.label}</span> : null}
                </span>
                <span style={{ display: "grid", gap: 1, padding: "0 2px" }}>
                  <span style={{ fontSize: "0.82rem", fontWeight: 600, color: on ? "var(--accent)" : "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.title}</span>
                  <span style={{ ...muted, fontSize: "0.72rem" }}>{now ? timeAgo(r.createdAt ?? project.createdAt, now) : ""} · {Math.round(r.length)}s{done ? ` · ${r.goalMatch}% match` : ""}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* The video they were cut from */}
      {project.sourceUrl ? (
        <section aria-label="App outputs" style={{ display: "grid", gap: 12 }}>
          <h3 style={{ margin: 0, fontSize: "1.05rem" }}>All App outputs</h3>
          <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))" }}>
            <div style={{ display: "grid", gap: 8 }}>
              <video src={`${project.sourceUrl}#t=1`} preload="metadata" controls playsInline aria-label="Source video" style={{ width: "100%", aspectRatio: "16 / 10", objectFit: "cover", borderRadius: 14, background: "#000" }} />
              <span style={{ display: "grid", gap: 1, padding: "0 2px" }}>
                <span style={{ fontSize: "0.82rem", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{project.sourceName}</span>
                <span style={{ ...muted, fontSize: "0.72rem" }}>{now ? timeAgo(project.createdAt, now) : ""} · AI Clipping</span>
              </span>
            </div>
          </div>
        </section>
      ) : null}

      {connectModal.open ? (
        <SocialConnectModal
          brandId={brandId}
          brands={brands}
          initialPlatform={connectModal.platform}
          onClose={() => setConnectModal({ open: false })}
          onChanged={() => loadAccounts(brandId)}
        />
      ) : null}
    </div>
  );
}
