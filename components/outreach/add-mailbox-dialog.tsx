"use client";

// "Add email account": choose how to connect a sender mailbox, then fill in and test it.
//   Done-for-you mailboxes   Connect a domain (DNS records), then add up to 5 mailbox addresses per domain (done-for-you.tsx). Cluvex does not create the
//                            accounts at Google: they are added as not connected until the owner creates them and adds the app password.
//   Your existing account    Gmail / Workspace, Office 365 / Outlook, or any other provider, all over SMTP with a login and password.
// Step 2 is the "Email account settings" form (mailbox-settings.tsx). The password is saved on the server and never shown again. Replies are not
// read over IMAP: they are marked in the Replies tab.

import { useState } from "react";
import { hint, row, type Act } from "./api";
import { DoneForYou } from "./done-for-you";
import { MailboxSettings, PRESETS, type Kind } from "./mailbox-settings";

const overlay: React.CSSProperties = { position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", zIndex: 120, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 };
const sheet: React.CSSProperties = { background: "var(--bg-panel, #fff)", color: "var(--text-primary)", border: "1px solid var(--border)", borderRadius: 14, width: "min(760px, 100%)", maxHeight: "94vh", overflowY: "auto", boxShadow: "0 20px 60px rgba(0,0,0,.45)", padding: 22 };

const check = <span aria-hidden style={{ color: "#22C55E", marginRight: 8 }}>✓</span>;
const LEFT = ["Set up hundreds of mailboxes in minutes", "Discover best-fitting names and .com domains", "Enjoy pre-configured SPF, DKIM and DMARC", "Custom tracking domain included", "Scale your cold outreach safely", "Seamless syncing with Unibox"];
const RIGHT = ["Add unlimited number of accounts", "Check inbox placement and start warm-up", "Track replies from all accounts with Unibox"];

export function AddMailboxDialog({ act, onClose }: { act: Act; onClose: (added?: string) => void }) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [dfy, setDfy] = useState(false);
  const [google, setGoogle] = useState(false); // the Gmail / Workspace drop-down

  return (
    <div style={overlay} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="Add email account" style={sheet}>
        <div style={{ ...row, justifyContent: "space-between", flexWrap: "nowrap" }}>
          <h2 style={{ margin: 0, fontSize: "1.35rem", fontWeight: 500 }}>{kind && !dfy ? `Add ${PRESETS[kind].name} account` : "Add email account"}</h2>
          <button className="btn btn-ghost" aria-label="Close" onClick={() => onClose()} style={{ fontSize: "1.2rem", padding: "0 8px" }}>×</button>
        </div>

        {dfy ? <DoneForYou act={act} onBack={() => setDfy(false)} onClose={() => onClose()} /> : !kind ? (
          <>
            <p style={{ ...hint, marginTop: 2 }}>Create a new sender account or connect yours.</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16, marginTop: 8 }}>
              <div style={{ border: "1px solid var(--border)", borderRadius: 14, padding: 18, background: "linear-gradient(160deg, rgba(124,58,237,.10), rgba(99,102,241,.03))", }}>
                <strong style={{ fontSize: "1.05rem" }}>Done-for-you mailboxes</strong>
                <ul style={{ listStyle: "none", padding: 0, margin: "14px 0", display: "grid", gap: 9, fontSize: "0.85rem" }}>{LEFT.map((t) => <li key={t}>{check}{t}</li>)}</ul>
                <button className="btn btn-secondary" onClick={() => setDfy(true)} style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }}>
                  <span style={{ fontWeight: 800, marginRight: 8 }}>G</span><span><span style={{ ...hint, display: "block", margin: 0 }}>High credibility</span><strong>Google</strong></span>
                  <span aria-hidden style={{ marginLeft: "auto" }}>›</span>
                </button>
              </div>
              <div style={{ border: "2px solid var(--accent)", borderRadius: 14, padding: 18, background: "linear-gradient(160deg, rgba(251,146,60,.10), rgba(251,191,36,.04))" }}>
                <strong style={{ fontSize: "1.05rem" }}>Your existing account</strong>
                <ul style={{ listStyle: "none", padding: 0, margin: "14px 0", display: "grid", gap: 9, fontSize: "0.85rem" }}>{RIGHT.map((t) => <li key={t}>{check}{t}</li>)}</ul>
                <div style={{ display: "grid", gap: 10 }}>
                  <div>
                    <button className="btn btn-secondary" aria-expanded={google} onClick={() => setGoogle(!google)} style={{ width: "100%", display: "flex", alignItems: "center", textAlign: "left" }}>
                      <span style={{ fontWeight: 800, marginRight: 8, color: "#EA4335" }}>M</span><span><span style={{ ...hint, display: "block", margin: 0 }}>Google</span><strong>Gmail / Workspace</strong></span>
                      <span aria-hidden style={{ marginLeft: "auto" }}>{google ? "⌃" : "⌄"}</span>
                    </button>
                    {google ? (
                      <div role="menu" style={{ border: "1px solid var(--border)", borderRadius: 8, marginTop: 4, padding: 4 }}>
                        <button role="menuitem" className="btn btn-ghost" style={{ display: "block", width: "100%", textAlign: "left" }} onClick={() => { setKind("gmail"); setGoogle(false); }}>Gmail (personal address)</button>
                        <button role="menuitem" className="btn btn-ghost" style={{ display: "block", width: "100%", textAlign: "left" }} onClick={() => { setKind("workspace"); setGoogle(false); }}>Google Workspace (your own domain)</button>
                      </div>
                    ) : null}
                  </div>
                  <button className="btn btn-secondary" onClick={() => setKind("office365")} style={{ width: "100%", display: "flex", alignItems: "center", textAlign: "left" }}>
                    <span style={{ fontWeight: 800, marginRight: 8, color: "#2563EB" }}>O</span><span><span style={{ ...hint, display: "block", margin: 0 }}>Microsoft</span><strong>Office 365 / Outlook</strong></span>
                  </button>
                  <button className="btn btn-secondary" onClick={() => setKind("other")} style={{ width: "100%", display: "flex", alignItems: "center", textAlign: "left" }}>
                    <span style={{ fontWeight: 800, marginRight: 8, color: "#3B82F6" }}>➤</span><span><span style={{ ...hint, display: "block", margin: 0 }}>Other providers</span><strong>IMAP / SMTP</strong></span>
                  </button>
                </div>
              </div>
            </div>
          </>
        ) : (
          <div style={{ marginTop: 6 }}><MailboxSettings act={act} kind={kind} onBack={() => setKind(null)} onDone={(email) => onClose(email)} /></div>
        )}
      </div>
    </div>
  );
}
