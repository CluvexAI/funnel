"use client";

// AI Meeting > Demos: scripted live demos the AI gives by running an app in its own browser, plus the Live-tab demo controls and a hook for Schedule.
import { useCallback, useEffect, useState } from "react";
import { confirmDialog } from "@/components/ui/dialogs";
import { DEMO_ACTIONS, DEMO_BROWSERS, MAX_DEMO_STEPS, MAX_LOGIN_FIELD, type DemoAction, type DemoBrowserKind, type DemoPublic, type DemoStep, type Meeting } from "@/lib/ai-meeting/types";

const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 12, padding: "1.1rem 1.2rem", minWidth: 0 };
const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.8rem", lineHeight: 1.5 };
const lab: React.CSSProperties = { display: "block", fontSize: "0.72rem", fontWeight: 600, color: "var(--text-secondary)", margin: "0.6rem 0 0.25rem" };

type Res = { ok: boolean; error?: string } & Record<string, unknown>;
async function call(path: string, method = "GET", body?: object): Promise<Res> {
  const r = await fetch(`/api/ai-meeting/${path}`, { method, cache: "no-store", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  return (await r?.json().catch(() => null)) ?? { ok: false, error: "Could not reach the server. Try again." };
}

export function useDemos(): { demos: DemoPublic[]; reload: () => Promise<void> } {
  const [demos, setDemos] = useState<DemoPublic[]>([]);
  const reload = useCallback(async () => { const r = await call("demos"); if (r.ok) setDemos(r.demos as DemoPublic[]); }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { demos, reload };
}

const blankStep = (): DemoStep => ({ id: "", action: "say", say: "" });
type Draft = { id?: string; title: string; startUrl: string; steps: DemoStep[]; username: string; password: string; hasPassword: boolean; clearLogin: boolean; browser: DemoBrowserKind | "auto" };
type OmbState = { configured: boolean; reachable: boolean; message: string; sessions?: number; max?: number };

export function DemosTab({ say }: { say: (s: string) => void }) {
  const { demos, reload } = useDemos();
  const [edit, setEdit] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [omb, setOmb] = useState<OmbState | null>(null);
  const editing = edit !== null;
  useEffect(() => { // only while the editor is open: the status call may reach out to OpenMausBot
    if (!editing) return;
    let off = false;
    void call("status").then((r) => { if (!off && r.openMausBot) setOmb(r.openMausBot as OmbState); });
    return () => { off = true; };
  }, [editing]);
  const [probe, setProbe] = useState<{ busy: boolean; msg?: string; ok?: boolean; shot?: string | null; note?: string | null }>({ busy: false });
  const tryOpen = async () => {
    if (!edit) return;
    setProbe({ busy: true });
    const r = await call("demos/check", "POST", { startUrl: edit.startUrl, browser: edit.browser });
    if (!r.ok) { setProbe({ busy: false, ok: false, msg: r.error ?? "It did not open." }); return; }
    const c = r.check as { title: string; url: string; shot: string | null; note: string | null };
    setProbe({ busy: false, ok: true, msg: `Opened: ${c.title || c.url}`, shot: c.shot, note: c.note });
  };

  const save = async () => {
    if (!edit) return;
    setBusy(true); setErr("");
    const { username, password, hasPassword, clearLogin, ...rest } = edit;
    void hasPassword;
    const r = await call("demos", "POST", { ...rest, login: { username, password, clear: clearLogin } });
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? "Could not save."); return; }
    await reload(); setEdit(null); say("Demo saved. To show it: choose it under Schedule (Live demo of an app), or open a Presenter meeting on the Live tab and add it there.");
  };
  const remove = async (d: DemoPublic) => {
    if (!(await confirmDialog(`Delete the demo "${d.title}"?`))) return;
    const r = await call(`demos/${d.id}`, "DELETE");
    if (r.ok) { await reload(); say("Demo deleted."); } else say(r.error ?? "Could not delete.");
  };
  const setStep = (i: number, p: Partial<DemoStep>) => setEdit((e) => (e ? { ...e, steps: e.steps.map((s, j) => (j === i ? { ...s, ...p } : s)) } : e));
  const move = (i: number, d: number) => setEdit((e) => { if (!e) return e; const j = i + d; if (j < 0 || j >= e.steps.length) return e; const s = e.steps.slice(); [s[i], s[j]] = [s[j], s[i]]; return { ...e, steps: s }; });

  if (edit) {
    return (
      <div style={{ ...card, display: "grid", gap: 4 }}>
        <label style={lab} htmlFor="demo-title">Demo name</label>
        <input id="demo-title" className="input" value={edit.title} maxLength={120} onChange={(e) => setEdit({ ...edit, title: e.target.value })} placeholder="Product walkthrough" />
        <label style={lab} htmlFor="demo-url">Start page (https, public)</label>
        <input id="demo-url" className="input" value={edit.startUrl} onChange={(e) => setEdit({ ...edit, startUrl: e.target.value })} placeholder="https://demo.example.com" />
        <label style={lab} htmlFor="demo-browser">Browser the AI uses</label>
        <select id="demo-browser" className="input" value={edit.browser} onChange={(e) => { setEdit({ ...edit, browser: e.target.value as DemoBrowserKind | "auto" }); setProbe({ busy: false }); }} style={{ maxWidth: 260 }}>
          <option value="auto">Automatic (OpenMausBot when it is running)</option>
          {DEMO_BROWSERS.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
        </select>
        {edit.browser !== "playwright" ? <div role="status" style={{ ...muted, color: omb && !omb.reachable ? "var(--red-400, #f87171)" : undefined }}>{omb ? `${omb.message}${omb.reachable && omb.max ? ` (${omb.sessions ?? 0} of ${omb.max} in use)` : ""}` : "Checking OpenMausBot…"}</div> : <div style={muted}>Runs on this server&apos;s own Chromium.</div>}
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 6 }}>
          <button type="button" className="btn-secondary" disabled={probe.busy} onClick={() => void tryOpen()}>{probe.busy ? "Opening…" : "Try opening it"}</button>
          <span style={muted}>Opens the page in the AI&apos;s browser and shows what it sees, or why it would not open.</span>
        </div>
        {probe.msg ? <div role={probe.ok ? "status" : "alert"} style={{ fontSize: "0.82rem", marginTop: 6, color: probe.ok ? undefined : "var(--red-400, #f87171)" }}>{probe.msg}</div> : null}
        {probe.note ? <div role="status" style={{ ...muted, marginTop: 4 }}>{probe.note}</div> : null}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {probe.shot ? <img alt="What the AI's browser sees on the start page" src={`data:image/jpeg;base64,${probe.shot}`} style={{ marginTop: 8, maxWidth: 420, width: "100%", borderRadius: 8, border: "1px solid var(--border)" }} /> : null}
        <div style={muted}>Use a demo account with nothing to lose. What the AI types in a step is shown to everyone watching.</div>
        <div style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "0.8rem", marginTop: 10 }}>
          <b style={{ fontSize: "0.85rem" }}>Sign-in for this app (optional)</b>
          <div style={muted}>Save a demo account and the AI signs in by itself when the start page asks for it, or at a &quot;Log in&quot; step. If the app signs it out in the middle, it signs in again and carries on. If it meets a human check or a verification code it stops honestly instead of guessing.</div>
          <label style={lab} htmlFor="demo-user">Username or email</label>
          <input id="demo-user" className="input" value={edit.username} maxLength={MAX_LOGIN_FIELD} autoComplete="off" onChange={(e) => setEdit({ ...edit, username: e.target.value, clearLogin: false })} placeholder="demo@example.com" />
          <label style={lab} htmlFor="demo-pass">Password</label>
          <input id="demo-pass" className="input" type="password" value={edit.password} maxLength={MAX_LOGIN_FIELD} autoComplete="new-password" onChange={(e) => setEdit({ ...edit, password: e.target.value, clearLogin: false })} placeholder={edit.hasPassword ? "A password is saved. Leave empty to keep it." : "Password of the demo account"} />
          <div style={muted}>The password is saved encrypted on the server, and is never shown again, said aloud, or sent to the AI. The username may be visible on screen while it signs in. Do not use a real person&apos;s account, and avoid accounts with two-step sign-in.</div>
          {edit.hasPassword ? <label style={{ display: "flex", gap: "0.5rem", fontSize: "0.8rem", marginTop: 8 }}><input type="checkbox" checked={edit.clearLogin} onChange={(e) => setEdit({ ...edit, clearLogin: e.target.checked, ...(e.target.checked ? { username: "", password: "" } : {}) })} />Remove the saved sign-in</label> : null}
        </div>
        {edit.steps.map((s, i) => {
          const hint = DEMO_ACTIONS.find((a) => a.key === s.action)?.hint;
          return (
            <div key={i} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "0.8rem", marginTop: 10 }}>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <b style={{ fontSize: "0.85rem", flex: 1 }}>Step {i + 1}</b>
                <button type="button" className="btn-secondary" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
                <button type="button" className="btn-secondary" disabled={i === edit.steps.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
                <button type="button" className="btn-secondary" onClick={() => setEdit({ ...edit, steps: edit.steps.filter((_, j) => j !== i) })}>Remove</button>
              </div>
              <label style={lab}>What happens</label>
              <select className="input" value={s.action} onChange={(e) => setStep(i, { action: e.target.value as DemoAction })} style={{ maxWidth: 260 }}>
                {DEMO_ACTIONS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
              </select>
              {hint ? <div style={muted}>{hint}</div> : null}
              {s.action === "login" && !edit.username.trim() ? <div role="alert" style={{ color: "var(--red-400, #f87171)", fontSize: "0.78rem", marginTop: 4 }}>Fill in the Sign-in section above first.</div> : null}
              {["click", "type", "wait"].includes(s.action) ? (<><label style={lab}>Target</label><input className="input" value={s.target ?? ""} maxLength={200} onChange={(e) => setStep(i, { target: e.target.value })} /></>) : null}
              {["goto", "type", "press", "scroll", "wait"].includes(s.action) ? (<><label style={lab}>Value</label><input className="input" value={s.value ?? ""} maxLength={300} onChange={(e) => setStep(i, { value: e.target.value })} /></>) : null}
              <label style={lab}>What the AI says during this step</label>
              <textarea className="input" rows={2} value={s.say ?? ""} maxLength={600} onChange={(e) => setStep(i, { say: e.target.value })} />
            </div>
          );
        })}
        {edit.steps.length < MAX_DEMO_STEPS ? <button type="button" className="btn-secondary" style={{ justifySelf: "start", marginTop: 10 }} onClick={() => setEdit({ ...edit, steps: [...edit.steps, blankStep()] })}>Add step</button> : null}
        {err ? <div role="alert" style={{ color: "var(--red-400, #f87171)", fontSize: "0.82rem", marginTop: 8 }}>{err}</div> : null}
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button type="button" className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save demo"}</button>
          <button type="button" className="btn-secondary" onClick={() => { setEdit(null); setErr(""); }}>Cancel</button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ ...card, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <b>Live demos the AI gives of an app</b>
          <div style={muted}>Write the demo once: a start page and steps. Pick it when you schedule a Presenter meeting, then press Start live demo in the Live tab. The AI runs the app in its own browser, shares it and says each step&apos;s words, and answers questions in between.</div>
        </div>
        <button type="button" className="btn-primary" onClick={() => setEdit({ title: "", startUrl: "https://", steps: [blankStep()], username: "", password: "", hasPassword: false, clearLogin: false, browser: "auto" })}>New demo</button>
      </div>
      {demos.length === 0 ? <div style={{ ...card, ...muted }}>No demos yet.</div> : demos.map((d) => (
        <div key={d.id} style={{ ...card, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 200 }}><b>{d.title}</b><div style={muted}>{d.steps.length} step{d.steps.length === 1 ? "" : "s"} · {d.startUrl}{d.login ? " · signs in" : ""}{d.browser === "openmausbot" ? " · OpenMausBot browser" : d.browser === "playwright" ? " · Built-in browser" : ""}</div></div>
          <button type="button" className="btn-secondary" onClick={() => setEdit({ id: d.id, title: d.title, startUrl: d.startUrl, steps: d.steps, username: d.login?.username ?? "", password: "", hasPassword: Boolean(d.login?.hasPassword), clearLogin: false, browser: d.browser ?? "auto" })}>Edit</button>
          <button type="button" className="btn-secondary" onClick={() => remove(d)}>Delete</button>
        </div>
      ))}
    </div>
  );
}

/** The Live tab card for a meeting with a live demo: start, pause, resume, stop. */
export function DemoControls({ meeting, act, active, restart }: { meeting: Meeting; act: (b: object) => Promise<boolean>; active: boolean; restart?: () => void }) {
  const { demos } = useDemos();
  const [busy, setBusy] = useState(false);
  const demo = demos.find((d) => d.id === meeting.demoId);
  const st = meeting.demo?.state ?? "idle";
  const run = async (b: object) => { setBusy(true); try { await act(b); } finally { setBusy(false); } };
  const running = st === "running" || st === "paused";
  return (
    <div style={card}>
      <h3 style={{ margin: 0, fontSize: "0.88rem" }}>Live demo</h3>
      <div style={{ ...muted, marginTop: 6 }}>
        {demo ? `${demo.title}: ${running ? `step ${Math.min((meeting.demo?.step ?? 0) + 1, demo.steps.length)} of ${demo.steps.length}${st === "paused" ? " (paused)" : ""}` : st === "done" ? "finished" : st === "failed" ? "stopped" : "not started yet"}` : "Loading the demo…"}
      </div>
      {demo ? (
        <div style={{ marginTop: 8 }}>
          <label style={{ ...muted, display: "block", marginBottom: 4 }} htmlFor="live-demo-browser">Browser the demo runs in</label>
          <select id="live-demo-browser" className="input" style={{ width: "100%" }} value={meeting.demoBrowser ?? ""} disabled={busy || running} onChange={(e) => void run({ action: "demo-browser", browser: e.target.value })}>
            <option value="">{demo.browser ? `Saved with the demo (${demo.browser === "openmausbot" ? "OpenMausBot" : "built-in"})` : "Automatic (OpenMausBot when it is running)"}</option>
            <option value="openmausbot">OpenMausBot browser</option>
            <option value="playwright">Built-in browser</option>
          </select>
          {running ? <div style={{ ...muted, marginTop: 4 }}>Stop the demo to change the browser.</div> : null}
        </div>
      ) : null}
      {meeting.demo?.info && !meeting.demo?.error ? <div role="status" style={{ ...muted, marginTop: 6 }}>{meeting.demo.info}</div> : null}
      {restart && !running ? <div style={{ ...muted, marginTop: 6 }}>The meeting is over, so the AI joins it again first and then runs the demo from the start.</div> : null}
      {meeting.demo?.error ? <div role="alert" style={{ color: "var(--red-400, #f87171)", fontSize: "0.8rem", marginTop: 6 }}>{meeting.demo.error}</div> : null}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
        {!running && restart ? <button type="button" className="btn-primary" disabled={busy || !demo} onClick={restart}>Run the demo again</button> : !running ? <button type="button" className="btn-primary" disabled={busy || !active || meeting.state === "joining" || !demo} onClick={() => run({ action: "demo-start" })}>{st === "done" || st === "failed" ? "Run the demo again" : "Start live demo"}</button> : (
          <>
            {st === "paused" ? <button type="button" className="btn-primary" disabled={busy} onClick={() => run({ action: "demo-resume" })}>Resume</button> : <button type="button" className="btn-secondary" disabled={busy} onClick={() => run({ action: "demo-pause" })}>Pause</button>}
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => run({ action: "demo-stop" })}>Stop demo</button>
          </>
        )}
      </div>
      <div style={{ ...muted, marginTop: 8 }}>Pressing Start is your approval for the AI to share the demo screen.</div>
    </div>
  );
}
