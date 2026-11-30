"use client";

import { useEffect, useState } from "react";
import { IcpWizard } from "./icp-wizard";
import { hint, lab, post, row, type Act, type Snap } from "./api";
import { LiAccountDialog } from "./li-account-dialog";

type Account = Snap["liAccounts"][number];
const dialog: React.CSSProperties = { position: "fixed", inset: 0, zIndex: 90, background: "rgba(15,23,42,.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 };
const sheet: React.CSSProperties = { background: "var(--bg-panel)", borderRadius: 14, width: "min(560px, 100%)", maxHeight: "90vh", overflowY: "auto", padding: 18, boxShadow: "0 20px 50px rgba(0,0,0,.35)" };
const DEFAULT_NOTE = "Hi {{first_name|there}}, I work with {{title|people in your field}} on [your service]. Would be good to connect.";

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button className="btn btn-secondary" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); } catch { window.prompt("Copy this:", text); } }}>{done ? "Copied ✓" : label}</button>
  );
}

/** Where the extension's two settings come from: the address of this site, and a capture token made here. */
export function ExtensionSetup({ snap, act }: { snap: Snap; act: Act }) {
  const [origin, setOrigin] = useState("");
  const [token, setToken] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => { setOrigin(window.location.origin); }, []);
  const host = origin.replace(/^https?:\/\//, "").replace(/:\d+$/, "");
  const local = host === "localhost" || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
  const box: React.CSSProperties = { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", margin: "6px 0" };
  const code: React.CSSProperties = { fontFamily: "monospace", background: "var(--bg-hover, rgba(127,127,127,.14))", borderRadius: 6, padding: "6px 10px", wordBreak: "break-all" };
  return (
    <ol style={{ paddingLeft: 20, margin: "6px 0", fontSize: "0.88rem", lineHeight: 1.55 }}>
      <li>
        <strong>Get the extension.</strong>
        <div style={box}><a className="btn btn-secondary" href="/api/outreach/extension" download style={{ textDecoration: "none" }}>⬇ Download extension</a></div>
        <div style={hint}>Unzip it. In Chrome open <code>chrome://extensions</code>, turn on <strong>Developer mode</strong>, press <strong>Load unpacked</strong> and choose the unzipped <code>cluvex-prospect-finder</code> folder. Then click the extension's icon (the puzzle piece, then pin it) to open its popup.</div>
      </li>
      <li>
        <strong>Your Cluvex address</strong> goes in the first box of the popup. It is the web address you use to open Cluvex, with nothing after it:
        <div style={box}><span style={code}>{origin || "…"}</span><CopyButton text={origin} /></div>
        {local ? <div style={{ ...hint, color: "#EAB308" }}>This is a local address, so it only works in a browser on the computer that runs Cluvex. If you use Cluvex on a real domain, open Outreach there and copy that address instead.</div> : null}
      </li>
      <li>
        <strong>Your capture token</strong> goes in the second box. It is a password for the extension alone: it can save prospects to this Outreach and nothing else. Make one here:
        <div style={box}>
          <button className="btn btn-primary" onClick={async () => { setErr(""); const r = await act({ action: "captureToken" }); if (r.ok) setToken(String(r.data.token)); else setErr(r.error); }}>{snap.capture.hasToken || token ? "Make a new token" : "Make a capture token"}</button>
          {token ? <><span style={code}>{token}</span><CopyButton text={token} /></> : null}
        </div>
        <div style={hint}>{token ? "Copy it now: it is shown only once. " : snap.capture.hasToken ? "A token already exists, but for safety it can't be shown again. Make a new one if you lost it; that stops the old one working. " : ""}You can revoke it any time under Prospects, My lists, LinkedIn capture.</div>
        {err ? <div role="alert" style={{ ...hint, color: "#EF4444" }}>{err}</div> : null}
      </li>
      <li>
        <strong>Paste both into the popup</strong> and press <strong>Save settings</strong>. Chrome asks to let the extension reach your Cluvex address: choose <strong>Allow</strong>. The extension is then ready to save prospects and to link your account.
      </li>
    </ol>
  );
}

/** Connect an account: sign in to LinkedIn yourself, enter the code in the extension, and this dialog turns green when it has been confirmed. */
function ConnectDialog({ account, act, snap, onClose }: { account: Account; act: Act; snap: Snap; onClose: () => void }) {
  const [code, setCode] = useState("");
  const [expires, setExpires] = useState(0);
  const [connected, setConnected] = useState(account.connected);
  const [err, setErr] = useState("");

  async function newCode() {
    const r = await act({ action: "liPairStart", id: account.id });
    if (r.ok) { setCode(String(r.data.code)); setExpires(Number(r.data.expiresAt)); setErr(""); } else setErr(r.error);
  }
  useEffect(() => { if (!account.connected) void newCode(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (connected) return;
    // Ask quietly (no page refresh) every few seconds; refresh the page once, when the extension has linked the account.
    const t = setInterval(async () => { const r = await post({ action: "liPairStatus", id: account.id }); if (r.ok && r.data.connected) { setConnected(true); void act({ action: "liPairStatus", id: account.id }); } }, 3000);
    return () => clearInterval(t);
  }, [connected, account.id, act]);

  const mins = expires ? Math.max(0, Math.round((expires - Date.now()) / 60000)) : 0;
  return (
    <div style={dialog} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="Connect LinkedIn account" style={sheet}>
        <strong>Connect {account.name}</strong>
        {connected ? (
          <div style={{ margin: "14px 0" }}>
            <p style={{ color: "#16A34A", fontWeight: 700 }}>✓ Connected</p>
            <p style={hint}>The extension confirmed it is signed in to this LinkedIn profile. You can now create connection-request campaigns for this account.</p>
          </div>
        ) : (
          <>
            <p style={hint}>You sign in to LinkedIn yourself, on linkedin.com. Cluvex never sees or stores your LinkedIn password. The browser extension just confirms which profile you are signed in as.</p>
            <ol style={{ paddingLeft: 18, fontSize: "0.88rem", lineHeight: 1.6 }}>
              <li><strong>Set up the extension</strong> (skip if you already have):<ExtensionSetup snap={snap} act={act} /></li>
              <li><a href="https://www.linkedin.com/login" target="_blank" rel="noopener noreferrer">Sign in to LinkedIn</a> in this browser, then open <a href={account.url} target="_blank" rel="noopener noreferrer">this account's profile</a>.</li>
              <li>In the extension popup, enter this code and press <strong>Link this LinkedIn account</strong>:
                <div style={{ fontFamily: "monospace", fontSize: "1.5rem", letterSpacing: ".15em", margin: "6px 0" }}>{code || "…"}</div>
                <span style={hint}>{expires ? `Valid for about ${mins} minute${mins === 1 ? "" : "s"}.` : ""}</span>
              </li>
            </ol>
            <p style={hint} role="status">Waiting for the extension… this window turns green when it is linked.</p>
            <button className="btn btn-ghost" onClick={newCode}>Get a new code</button>
          </>
        )}
        {err ? <p role="alert" style={{ ...hint, color: "#EF4444" }}>{err}</p> : null}
        <div style={{ ...row, justifyContent: "flex-end", marginTop: 10 }}><button className="btn btn-primary" onClick={onClose}>{connected ? "Done" : "Close"}</button></div>
      </div>
    </div>
  );
}

/** Connection requests to the ideal customer profile: a saved LinkedIn search is the audience, the accounts send, the extension does the work. */
function ConnectionDialog({ snap, act, onClose }: { snap: Snap; act: Act; onClose: (note?: string) => void }) {
  const icps = snap.icps;
  const [icpId, setIcpId] = useState(icps[0]?.id ?? "");
  const [defining, setDefining] = useState(false);
  const icp = icps.find((x) => x.id === icpId);
  const searches = snap.searches.filter((s) => s.id === icp?.searchId);
  const usable = snap.liAccounts.filter((a) => a.connected && !a.paused);
  const [picked, setPicked] = useState<string[]>(usable.slice(0, 1).map((a) => a.id));
  const [note, setNote] = useState(DEFAULT_NOTE);
  const [perDay, setPerDay] = useState(15);
  const [ack, setAck] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (icps.length) void act({ action: "liSearchCounts" }).then((r) => { if (r.ok) setCounts(r.data.counts as Record<string, number>); }); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function go() {
    setBusy(true); setErr("");
    const r = await act({ action: "connectCampaign", icpId, accountIds: picked, note, perDay });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    onClose(`Launched. ${r.data.enrolled} people from your ideal customer profile entered the campaign${Number(r.data.todos) ? `, and ${r.data.todos} connection request${Number(r.data.todos) === 1 ? " is" : "s are"} ready` : ". Requests are created during the campaign's working window"}. To send them, open the extension and press "Send connection requests…".`);
  }

  return (
    <div style={dialog} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="Automate connection requests" style={sheet}>
        <strong>Automate connection requests</strong>
        <p style={hint}>Pick the people you want to reach, and a short note. The extension sends the requests in your own signed-in LinkedIn, one at a time, within the daily number.</p>
        <div style={{ display: "grid", gap: 10 }}>
          <label style={lab}>Ideal customer profile (ICP)
            <select className="input" aria-label="Ideal customer profile" value={icpId} onChange={(e) => { const next = icps.find((x) => x.id === e.target.value); setIcpId(e.target.value); if (next?.note && (!note.trim() || note === DEFAULT_NOTE || icps.some((x) => x.note === note))) setNote(next.note); }} style={{ display: "block", width: "100%", marginTop: 4 }}>
              {!icps.length ? <option value="">No ideal customer profile yet</option> : null}
              {icps.map((x) => <option key={x.id} value={x.id}>{x.name} ({counts[x.searchId] ?? "…"} match now)</option>)}
            </select>
          </label>
          {!icps.length ? (
            <div className="card" role="status" style={{ padding: 12 }}>
              <strong>Define your ideal customer first</strong>
              <p style={hint}>Before the AI Employee sends connection requests, it needs to know who you want to reach: your company, your product and your ideal customer. It takes three short steps.</p>
              <button className="btn btn-primary" onClick={() => setDefining(true)}>Add your company</button>
            </div>
          ) : <button className="btn btn-ghost" style={{ justifySelf: "start", padding: 0, color: "var(--accent)" }} onClick={() => setDefining(true)}>+ Add another ideal customer</button>}
          <div>
            <div style={lab}>Send from</div>
            {snap.liAccounts.map((a) => (
              <label key={a.id} style={{ display: "block", opacity: a.connected && !a.paused ? 1 : 0.55 }}>
                <input type="checkbox" disabled={!a.connected || a.paused} checked={picked.includes(a.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, a.id] : picked.filter((x) => x !== a.id))} /> {a.name} <span style={hint}>{a.paused ? "paused" : a.connected ? "connected" : "not connected yet"}</span>
              </label>
            ))}
            {!usable.length ? <p style={hint}>Connect an account first (Connect account).</p> : null}
          </div>
          <label style={lab}>Note with each request ({note.length}/280)
            <textarea className="input" rows={4} value={note} onChange={(e) => setNote(e.target.value)} style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 4 }} />
          </label>
          <label style={lab}>Requests per account per day (at most 20)
            <input className="input" type="number" min={1} max={20} value={perDay} onChange={(e) => setPerDay(Math.min(20, Math.max(1, Number(e.target.value) || 1)))} style={{ width: 90, display: "block", marginTop: 4 }} />
          </label>
          <label style={{ fontSize: "0.82rem" }}><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> I understand that LinkedIn restricts automated activity and may limit or close an account that uses it. I am choosing to run this on my own account.</label>
          <p style={hint}>People arrive with the reason for contact set under LinkedIn capture. Anyone without one is skipped.</p>
        </div>
        {err ? <p role="alert" style={{ ...hint, color: "#EF4444" }}>{err}</p> : null}
        {defining ? <IcpWizard act={act} onClose={(saved) => { setDefining(false); if (saved?.length) { setIcpId(saved[0].id); if (saved[0].note) setNote(saved[0].note); } }} /> : null}
        <div style={{ ...row, justifyContent: "flex-end", marginTop: 12 }}>
          <button className="btn btn-ghost" onClick={() => onClose()}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !ack || !icpId || !picked.length || !note.trim()} onClick={go}>Create and launch</button>
        </div>
      </div>
    </div>
  );
}

const COLS: [keyof Account["stats"], string][] = [["profileViews", "Profile views"], ["likes", "Likes"], ["follows", "Follows"], ["connectionRequests", "Connection requests"], ["messages", "Messages"], ["endorsements", "Endorsements"]];

export function LiAccounts({ snap, act }: { snap: Snap; act: Act }) {
  const [add, setAdd] = useState(false);
  const [connecting, setConnecting] = useState<string>("");
  const [auto, setAuto] = useState(false);
  const [msg, setMsg] = useState("");
  const target = snap.liAccounts.find((a) => a.id === connecting);
  const unconnected = snap.liAccounts.filter((a) => !a.connected);
  const btn: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 6 };

  return (
    <div>
      <h2 style={{ fontSize: "1.2rem", margin: "0 0 4px" }}>LinkedIn Accounts</h2>
      <p style={{ ...hint, fontSize: "0.85rem" }}>Add your LinkedIn account to build multichannel campaigns. Connection requests are sent by the extension in your own signed-in browser, one at a time, within daily numbers. Nothing is done from our servers and no password is shared.</p>
      <div style={{ ...row, margin: "12px 0" }}>
        <button className="btn btn-primary" style={btn} onClick={() => setAdd(true)}>+ Add LinkedIn account</button>
        <button className="btn btn-secondary" style={btn} disabled={!snap.liAccounts.length} onClick={() => setConnecting((unconnected[0] ?? snap.liAccounts[0]).id)}>Connect account</button>
        <a className="btn btn-secondary" style={{ ...btn, textDecoration: "none" }} href="/api/outreach/extension" download>⬇ Download extension</a>
        <button className="btn btn-secondary" style={btn} disabled={!snap.liAccounts.some((a) => a.connected)} onClick={() => setAuto(true)}>Automate connection requests</button>
      </div>
      {msg ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>{msg}</p> : null}

      <details className="card" open={!snap.capture.hasToken} style={{ marginBottom: 12 }}>
        <summary style={{ cursor: "pointer", fontWeight: 700 }}>Set up the extension: where to get the address and the token</summary>
        <ExtensionSetup snap={snap} act={act} />
      </details>

      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border)", fontSize: "0.7rem", letterSpacing: ".04em", textTransform: "uppercase" }}>
              <th style={{ padding: 12 }}>Account</th><th>Status</th>{COLS.map(([k, label]) => <th key={k}>{label}</th>)}<th>Open to-dos</th><th />
            </tr>
          </thead>
          <tbody>
            {snap.liAccounts.map((a) => (
              <tr key={a.id} style={{ borderBottom: "1px solid var(--border)" }}>
                <td style={{ padding: 12 }}><a href={a.url} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 600 }}>{a.name}</a><div style={hint}>{a.url.replace("https://www.linkedin.com/in/", "/in/")}</div></td>
                <td>
                  {a.paused ? <span title={a.pauseReason} style={{ color: "#EAB308", fontWeight: 600 }}>Paused</span> : a.connected ? <span style={{ color: "#16A34A", fontWeight: 600 }}>● Connected</span> : <button className="btn btn-secondary" onClick={() => setConnecting(a.id)}>Connect</button>}
                  {a.pauseReason ? <div style={{ ...hint, maxWidth: 240 }}>{a.pauseReason}</div> : null}
                </td>
                {COLS.map(([k]) => <td key={k}>{a.stats[k]}</td>)}
                <td>{a.open}</td>
                <td style={{ whiteSpace: "nowrap", paddingRight: 8 }}>
                  <button className="btn btn-ghost" onClick={() => act({ action: "saveLiAccount", id: a.id, account: { paused: !a.paused } })}>{a.paused ? "Resume" : "Pause"}</button>
                  <button className="btn btn-ghost" style={{ color: "#EF4444" }} onClick={() => confirm(`Remove ${a.name}?`) && act({ action: "deleteLiAccount", id: a.id }).then((r) => !r.ok && setMsg(r.error))}>Remove</button>
                </td>
              </tr>
            ))}
            {!snap.liAccounts.length ? (
              <tr><td colSpan={COLS.length + 4} style={{ textAlign: "center", padding: "36px 12px" }}>
                <div style={{ color: "var(--text-muted)", marginBottom: 8 }}><svg width="56" height="64" viewBox="0 0 56 64" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M10 6h26l10 10v42H10z" /><path d="M36 6v10h10M18 30h20M18 38h20M18 46h12" /></svg></div>
                <div style={{ fontWeight: 700, fontSize: "1.05rem" }}>You don't have any LinkedIn accounts</div>
                <p style={hint}>Add your LinkedIn account to build multichannel campaigns.</p>
                <button className="btn btn-secondary" onClick={() => setAdd(true)}>+ Add LinkedIn account</button>
              </td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <p style={hint}>Social Selling Index, InMails and the shared inbox are not shown: they need LinkedIn's own data, which this does not collect.</p>

      {add ? <LiAccountDialog act={act} onClose={(id) => { setAdd(false); if (id) setConnecting(id); }} /> : null}
      {target ? <ConnectDialog key={target.id} account={target} act={act} snap={snap} onClose={() => setConnecting("")} /> : null}
      {auto ? <ConnectionDialog snap={snap} act={act} onClose={(note) => { setAuto(false); if (note) setMsg(note); }} /> : null}
    </div>
  );
}
