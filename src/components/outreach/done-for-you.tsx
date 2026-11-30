"use client";

// Done-for-you mailboxes, in two steps inside "Add email account":
//   1. Connect a domain: publish the DNS records we show (ownership, SPF, DMARC) and press Verify.
//   2. Create mailboxes: first name, last name and username on a verified domain, up to 5 per domain.
// Cluvex adds the addresses; the owner creates each one in Google Workspace and then adds its app password (Mailboxes > Settings), after which it sends.

import { useCallback, useEffect, useState } from "react";
import { hint, lab, row, type Act, type Snap } from "./api";

type Domain = Snap["domains"][number];
type Check = { id: string; label: string; status: "pass" | "warn" | "fail" | "unknown"; detail: string; fix: string };
const MAX = 5;
const COLOR = { pass: "#22C55E", warn: "#EAB308", fail: "#EF4444", unknown: "#94A3B8" } as const;
const field: React.CSSProperties = { width: "100%", height: 40, padding: "0 12px", border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg-panel, #fff)", color: "var(--text-primary)", fontSize: "0.88rem", boxSizing: "border-box" };

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return <button className="btn btn-ghost" onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }, () => {}); }} style={{ padding: "0 6px", fontSize: "0.75rem" }}>{done ? "Copied" : "Copy"}</button>;
}

export function DoneForYou({ act, onBack, onClose }: { act: Act; onBack: () => void; onClose: () => void }) {
  const [domains, setDomains] = useState<Domain[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [step, setStep] = useState<"domains" | "create" | "done">("domains");
  const [name, setName] = useState("");
  const [open, setOpen] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [checks, setChecks] = useState<Record<string, Check[]>>({});
  const [created, setCreated] = useState<string[]>([]);

  const refresh = useCallback(async () => { const r = await act({ action: "domains" }); if (r.ok) setDomains((r.data.domains as Domain[]) ?? []); setLoaded(true); }, [act]);
  useEffect(() => { void refresh(); }, [refresh]);

  const verifiedList = domains.filter((d) => d.verifiedAt > 0);

  async function add() {
    setBusy("add"); setErr(""); setMsg("");
    const r = await act({ action: "addDomain", name });
    setBusy("");
    if (!r.ok) { setErr(r.error); return; }
    setName(""); setOpen(String((r.data.domain as { id?: string } | undefined)?.id ?? "")); await refresh();
  }
  async function verify(d: Domain) {
    setBusy(d.id); setErr(""); setMsg("");
    const r = await act({ action: "verifyDomain", id: d.id });
    setBusy("");
    if (!r.ok) { setErr(r.error); return; }
    setChecks((c) => ({ ...c, [d.id]: ((r.data.report as { checks?: Check[] } | undefined)?.checks ?? []) }));
    if (r.data.verified) setMsg(`${d.name} is verified.`);
    else setErr(r.data.lookedUp === false ? "We couldn't look up your DNS just now. Try again in a minute." : "We can't see the verification record yet. DNS changes can take a few minutes, sometimes longer. Check the host and value, then try again.");
    await refresh();
  }
  async function remove(d: Domain) {
    const r = await act({ action: "removeDomain", id: d.id });
    if (!r.ok) setErr(r.error); else await refresh();
  }

  if (step === "create") return <Create act={act} domains={verifiedList} onBack={() => { setStep("domains"); void refresh(); }} onDone={(emails) => { setCreated(emails); setStep("done"); }} />;

  if (step === "done") {
    return (
      <div style={{ marginTop: 6 }}>
        <p style={{ margin: "0 0 8px", fontWeight: 600 }}>{created.length} mailbox{created.length === 1 ? "" : "es"} added.</p>
        <ul style={{ margin: "0 0 10px", paddingLeft: 18, fontSize: "0.88rem" }}>{created.map((e) => <li key={e}>{e}</li>)}</ul>
        <p style={hint}>They are not connected yet. Cluvex does not create the accounts at Google for you. Next, for each address: create it in your Google Workspace admin (admin.google.com, Users), turn on 2-step verification, make an app password, then open the mailbox under Mailboxes, press Settings, paste the app password and press Check connection. A mailbox sends only after that login works.</p>
        <div style={{ ...row, justifyContent: "flex-end", marginTop: 10 }}><button className="btn btn-primary" onClick={onClose}>Done</button></div>
      </div>
    );
  }

  return (
    <div style={{ marginTop: 6 }}>
      <p style={{ ...hint, marginTop: 2 }}>Connect the domain your mailboxes will use. Add the records below at your domain provider (GoDaddy, Cloudflare, Namecheap…), then press Verify.</p>
      <div style={{ ...row, flexWrap: "nowrap", marginBottom: 8 }}>
        <input aria-label="Domain" style={field} placeholder="yourcompany.com" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) void add(); }} />
        <button className="btn btn-primary" disabled={!name.trim() || busy === "add"} onClick={add} style={{ whiteSpace: "nowrap" }}>{busy === "add" ? "Adding…" : "Connect domain"}</button>
      </div>
      {err ? <p role="alert" style={{ ...hint, color: "#EF4444" }}>{err}</p> : null}
      {msg ? <p role="status" style={{ ...hint, color: "#22C55E" }}>{msg}</p> : null}

      {!loaded ? null : !domains.length ? <p style={hint}>No domains connected yet.</p> : domains.map((d) => {
        const ok = d.verifiedAt > 0, shown = open === d.id || (!ok && domains.length === 1);
        return (
          <div key={d.id} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 12, marginBottom: 8 }}>
            <div style={{ ...row, justifyContent: "space-between", flexWrap: "nowrap" }}>
              <span><strong>{d.name}</strong> <span style={{ marginLeft: 8, fontSize: "0.74rem", fontWeight: 700, color: ok ? "#22C55E" : "#EAB308" }}>{ok ? "● Verified" : "● Not verified"}</span> <span style={hint}>{d.mailboxes}/{MAX} mailboxes</span></span>
              <span style={row}>
                <button className="btn btn-secondary" disabled={busy === d.id} onClick={() => verify(d)}>{busy === d.id ? "Checking…" : ok ? "Check again" : "Verify"}</button>
                <button className="btn btn-ghost" onClick={() => setOpen(shown ? "none" : d.id)} aria-expanded={shown}>{shown ? "Hide records" : "DNS records"}</button>
                <button className="btn btn-ghost" aria-label={`Remove ${d.name}`} onClick={() => remove(d)}>🗑</button>
              </span>
            </div>
            {shown ? (
              <div style={{ marginTop: 10, overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8rem" }}>
                  <thead><tr style={{ textAlign: "left", color: "var(--text-muted)" }}><th style={{ padding: 4 }}>Type</th><th style={{ padding: 4 }}>Host</th><th style={{ padding: 4 }}>Value</th><th /></tr></thead>
                  <tbody>{d.records.map((r, i) => (
                    <tr key={i} style={{ borderTop: "1px solid var(--border)", verticalAlign: "top" }}>
                      <td style={{ padding: 4 }}>{r.type}</td><td style={{ padding: 4 }}><code>{r.host}</code></td>
                      <td style={{ padding: 4, wordBreak: "break-all" }}><code>{r.value}</code><div style={hint}>{r.purpose}</div></td><td style={{ padding: 4 }}><Copy text={r.value} /></td>
                    </tr>
                  ))}</tbody>
                </table>
                <p style={hint}>DKIM: after you create your Google Workspace mailboxes, turn on DKIM in the Google Admin console (Apps, Google Workspace, Gmail, Authenticate email) and publish the key it shows.</p>
              </div>
            ) : null}
            {checks[d.id]?.length ? (
              <ul style={{ listStyle: "none", margin: "10px 0 0", padding: 0, display: "grid", gap: 4, fontSize: "0.8rem" }}>
                {checks[d.id].map((c) => <li key={c.id}><span style={{ color: COLOR[c.status], fontWeight: 700 }}>● {c.label}</span> {c.detail}{c.fix && c.status !== "pass" ? <span style={{ color: "var(--text-muted)" }}> {c.fix}</span> : null}</li>)}
              </ul>
            ) : null}
          </div>
        );
      })}

      <div style={{ ...row, justifyContent: "space-between", marginTop: 12 }}>
        <button className="btn btn-secondary" onClick={onBack}>Back</button>
        <button className="btn btn-primary" disabled={!verifiedList.length} title={verifiedList.length ? "" : "Verify a domain first"} onClick={() => setStep("create")}>Continue to create mailboxes</button>
      </div>
    </div>
  );
}

interface Line { firstName: string; lastName: string; username: string; domainId: string }
const blank = (): Line => ({ firstName: "", lastName: "", username: "", domainId: "" });

function Create({ act, domains, onBack, onDone }: { act: Act; domains: Domain[]; onBack: () => void; onDone: (emails: string[]) => void }) {
  const [lines, setLines] = useState<Line[]>([blank(), blank(), blank()]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (i: number, patch: Partial<Line>) => setLines((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const room = (d: Domain) => MAX - d.mailboxes;
  const used = (id: string) => lines.filter((l) => l.domainId === id).length;
  const filled = lines.filter((l) => l.username.trim() || l.firstName.trim() || l.lastName.trim());

  async function submit() {
    setErr("");
    const rows = filled.map((l) => ({ ...l, domainId: l.domainId || (domains.length === 1 ? domains[0].id : "") }));
    if (!rows.length) { setErr("Fill in at least one mailbox."); return; }
    const bad = rows.findIndex((l) => !l.username.trim() || !l.domainId);
    if (bad >= 0) { setErr(`Mailbox ${bad + 1}: enter a username and pick a domain.`); return; }
    setBusy(true);
    const r = await act({ action: "createMailboxes", mailboxes: rows });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    onDone(((r.data.created as { email: string }[]) ?? []).map((c) => c.email));
  }

  return (
    <div style={{ marginTop: 6 }}>
      <div style={{ ...row, flexWrap: "nowrap" }}>
        <button className="btn btn-ghost" aria-label="Back" onClick={onBack} style={{ fontSize: "1.1rem", padding: "0 8px" }}>←</button>
        <h3 style={{ margin: 0, fontSize: "1.2rem", fontWeight: 500 }}>Create mailboxes</h3>
      </div>
      <p style={{ ...hint, margin: "6px 0 12px" }}>Set names for your mailboxes and pick the domains they&apos;ll be linked to. Each domain can have up to {MAX} mailboxes in total.</p>
      <div style={{ background: "var(--bg-hover, rgba(127,127,127,.08))", borderRadius: 12, padding: 16, display: "grid", gap: 12 }}>
        {lines.map((l, i) => (
          <div key={i} style={{ display: "grid", gridTemplateColumns: "40px minmax(90px,1fr) minmax(90px,1fr) minmax(220px,1.6fr) 36px", gap: 10, alignItems: "end" }}>
            <span aria-hidden style={{ width: 38, height: 38, borderRadius: "50%", background: "var(--bg-panel, #fff)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)" }}>📷</span>
            <label><span style={lab}>First name</span><input style={field} placeholder="First name" value={l.firstName} onChange={(e) => set(i, { firstName: e.target.value })} /></label>
            <label><span style={lab}>Last name</span><input style={field} placeholder="Last name" value={l.lastName} onChange={(e) => set(i, { lastName: e.target.value })} /></label>
            <div>
              <span style={lab}>Username</span>
              <div style={{ display: "flex" }}>
                <input aria-label={`Username ${i + 1}`} style={{ ...field, borderRadius: "8px 0 0 8px", minWidth: 0 }} placeholder="Username" value={l.username} onChange={(e) => set(i, { username: e.target.value.replace(/\s/g, "") })} />
                <span aria-hidden style={{ display: "flex", alignItems: "center", padding: "0 10px", border: "1px solid var(--border)", borderLeft: 0, borderRight: 0, background: "var(--bg-panel, #fff)", fontWeight: 600 }}>@</span>
                <select aria-label={`Domain ${i + 1}`} style={{ ...field, borderRadius: "0 8px 8px 0", minWidth: 0 }} value={l.domainId} onChange={(e) => set(i, { domainId: e.target.value })}>
                  <option value="">All domains ({domains.length})</option>
                  {domains.map((d) => <option key={d.id} value={d.id} disabled={l.domainId !== d.id && used(d.id) >= room(d)}>{d.name}{room(d) <= 0 ? " (full)" : ""}</option>)}
                </select>
              </div>
            </div>
            <button className="btn btn-secondary" aria-label={`Remove mailbox ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines((x) => x.filter((_, j) => j !== i))} style={{ height: 40, padding: 0 }}>🗑</button>
          </div>
        ))}
        <div><button className="btn btn-ghost" disabled={lines.length >= domains.length * MAX || lines.length >= 20} onClick={() => setLines((x) => [...x, blank()])} style={{ color: "var(--accent)", padding: 0 }}>+ Add another mailbox</button></div>
      </div>
      <p style={hint}>Domains: {domains.map((d) => `${d.name} (${d.mailboxes}/${MAX} used)`).join(", ")}.</p>
      {err ? <p role="alert" style={{ ...hint, color: "#EF4444" }}>{err}</p> : null}
      <div style={{ ...row, justifyContent: "flex-end", marginTop: 10 }}>
        <button className="btn btn-secondary" onClick={onBack}>Back</button>
        <button className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? "Creating…" : "Create mailboxes"}</button>
      </div>
    </div>
  );
}
