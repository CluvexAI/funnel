"use client";

// Connect a custom domain to a Link in Bio page: type the domain, add the DNS records at your registrar, and watch it go
// Waiting for DNS → DNS verified → Securing (HTTPS) → Live. While it waits, the modal re-checks by itself every 15 seconds for 5 minutes.
// Nothing goes live until the server has really found the records.

import { useCallback, useEffect, useRef, useState } from "react";
import { Field, Modal, toast } from "@/components/pipeline/ui";
import type { BioDomain } from "@/lib/link-in-bio/shared";

interface Rec { type: string; name: string; value: string; purpose: string }
export interface DomainView extends BioDomain {
  state: "waiting" | "verified" | "securing" | "live" | "attention";
  next: string; live: boolean; records: Rec[]; isApex: boolean; recommendSubdomain: boolean;
}
interface Reply { ok: boolean; error?: string; message?: string; problems?: string[]; domain?: DomainView | null; nameserversAvailable?: boolean }
type Method = "records" | "nameservers";

async function call(url: string, method: "GET" | "POST", body?: object): Promise<Reply> {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  return res.json().catch(() => ({ ok: false, error: "Something went wrong." })) as Promise<Reply>;
}

const STEPS = ["Waiting for setup", "DNS verified", "Securing (HTTPS)", "Live"];
const stepOf = (d: DomainView): number => (d.state === "waiting" ? 0 : d.state === "verified" ? 1 : d.state === "securing" ? 2 : d.state === "live" ? 3 : d.status === "pending" ? 0 : 2);

const AUTO_MS = 15_000;
const AUTO_MAX = 20; // 20 x 15 s = 5 minutes

/** The page keeps the stored domain, not the extra fields the server adds for display. */
export const toStored = (v: DomainView | null | undefined): BioDomain | null => {
  if (!v) return null;
  const { state: _s, next: _n, live: _l, records: _r, isApex: _a, recommendSubdomain: _rs, ...d } = v as DomainView & Record<string, unknown>;
  void _s; void _n; void _l; void _r; void _a; void _rs;
  return d as unknown as BioDomain;
};

/** `endpoint` is the domain API of whatever owns the domain: a Link in Bio page (the default) or a website. */
export function DomainModal({ pageId, initial, onChange, onClose, endpoint, subtitle, defaultMethod, unavailableHint, hideUnavailable, cloudflareOption }: { pageId: string; initial: BioDomain | null; onChange: (d: BioDomain | null) => void; onClose: () => void; endpoint?: string; subtitle?: string; defaultMethod?: Method; unavailableHint?: string; hideUnavailable?: boolean; cloudflareOption?: boolean }) {
  const url = endpoint ?? `/api/link-in-bio/${pageId}/domain`;
  const [domain, setDomain] = useState<DomainView | null>(null);
  const [input, setInput] = useState(initial?.hostname ?? "");
  const [method, setMethod] = useState<Method>(initial?.method === "nameservers" ? "nameservers" : "records"); // a new domain starts on nameservers only once the server says they work (see the load below)
  const [nsAvailable, setNsAvailable] = useState(false);
  const [nsLoaded, setNsLoaded] = useState(false);
  // "Main domain: use Cloudflare": the owner has the domain on their own Cloudflare account and adds the two records there. Same API as DNS records.
  // null = follow the saved domain (a main domain starts on Cloudflare); true/false = the owner clicked an option, which always wins.
  const [cf, setCf] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [ticks, setTicks] = useState(0);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const adopt = useCallback((d: DomainView | null | undefined) => { setDomain(d ?? null); onChangeRef.current(toStored(d)); }, []);

  // Load the saved domain with its DNS records (worked out on the server).
  useEffect(() => {
    let alive = true;
    void call(url, "GET").then((r) => {
      if (!alive || !r.ok) return;
      setNsAvailable(!!r.nameserversAvailable);
      setNsLoaded(true);
      if (!initial && defaultMethod === "nameservers" && r.nameserversAvailable) setMethod("nameservers");
      if (initial) setDomain(r.domain ?? null);
    });
    return () => { alive = false; };
  }, [url, initial, defaultMethod]);

  const act = useCallback(async (action: "connect" | "verify" | "remove", quiet = false) => {
    if (!quiet) { setBusy(true); setError(""); setProblems([]); }
    const r = await call(url, "POST", { action, hostname: input, method });
    if (!quiet) setBusy(false);
    if (!r.ok) { if (!quiet) setError(r.error ?? "That didn't work."); return; }
    adopt(r.domain);
    if (action === "remove") { setInput(""); setTicks(0); }
    if (!quiet) { setProblems(r.problems ?? []); toast(r.message ?? "Done.", r.problems?.length ? "error" : "success"); }
  }, [url, input, method, adopt]);

  // While waiting for DNS or HTTPS: look again every 15 seconds, for up to 5 minutes.
  const state = domain?.state;
  useEffect(() => {
    if ((state !== "waiting" && state !== "securing") || ticks >= AUTO_MAX) return;
    const t = window.setTimeout(() => {
      setTicks((n) => n + 1);
      if (state === "waiting") void act("verify", true);
      else void call(url, "GET").then((r) => { if (r.ok) adopt(r.domain); });
    }, AUTO_MS);
    return () => window.clearTimeout(t);
  }, [state, ticks, act, adopt, url]);

  const copy = (v: string) => navigator.clipboard.writeText(v).then(() => toast("Copied.", "success"), () => toast("Copy failed. Select it and copy.", "error"));
  const cell = { padding: "0.4rem 0.5rem", borderBottom: "1px solid var(--border)", fontSize: "0.76rem", verticalAlign: "top" as const, overflowWrap: "anywhere" as const };
  const step = domain ? stepOf(domain) : 0;

  const cloudflare = !!cloudflareOption && method === "records" && (cf ?? !!domain?.isApex);
  const isSel = (key: string): boolean => (key === "cloudflare" ? cloudflare : key === "records" ? method === "records" && !cloudflare : method === "nameservers");
  const pick = (key: string): void => {
    if (key === "cloudflare") { setMethod("records"); setCf(true); }
    else if (key === "records") { setMethod("records"); setCf(false); }
    else setMethod("nameservers");
  };

  return (
    <Modal
      title="Custom domain" subtitle={subtitle ?? "Show this page on your own web address, like links.yourbrand.com"} onClose={onClose} width={640}
      footer={<button className="btn-secondary" style={{ fontSize: "0.82rem" }} onClick={onClose}>Close</button>}
    >
      <div role="radiogroup" aria-label="How to connect" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "0.5rem", marginBottom: "0.8rem" }}>
        {([
          ["nameservers", "🌐 Main domain: change name servers", "brand.com. You change its name servers once and we do the rest (records and HTTPS).", !nsAvailable],
          ["cloudflare", "☁️ Main domain: use Cloudflare", "brand.com on your own Cloudflare account (free). You add two records in Cloudflare.", false],
          ["records", "🔗 Subdomain: add DNS records", "links.brand.com. You add two records at your registrar.", false],
        ] as const).filter(([key, , , disabled]) => !(key === "cloudflare" && !cloudflareOption) && !(hideUnavailable && key === "nameservers" && (disabled || !nsLoaded))).map(([key, title, hint, disabled]) => (
          <button
            key={key} type="button" role="radio" aria-checked={isSel(key)} disabled={disabled}
            onClick={() => pick(key)}
            style={{ textAlign: "left", padding: "0.6rem 0.7rem", borderRadius: 12, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.55 : 1, background: "transparent", color: "inherit", border: `1.5px solid ${isSel(key) ? "var(--accent)" : "var(--border)"}` }}
          >
            <div style={{ fontSize: "0.8rem", fontWeight: 700 }}>{title}</div>
            <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 2 }}>{disabled ? (unavailableHint ?? "Not available yet. An admin turns it on in Control Center → Domains, or use a subdomain.") : hint}</div>
          </button>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void act("connect"); }} style={{ display: "flex", gap: "0.5rem", alignItems: "flex-end", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <Field label="Your domain" htmlFor="bio-domain">
            <input id="bio-domain" className="input" value={input} onChange={(e) => setInput(e.target.value)} placeholder={method === "nameservers" || cloudflare ? "yourbrand.com" : "links.yourbrand.com"} maxLength={253} autoComplete="off" spellCheck={false} />
          </Field>
        </div>
        <button type="submit" className="btn-primary" style={{ fontSize: "0.8rem" }} disabled={busy || !input.trim()}>{domain ? "Change domain" : "Connect"}</button>
      </form>
      <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", margin: "0.4rem 0 0" }}>
        {cloudflare
          ? "Use this when your domain is on Cloudflare, or move it there for free. Cloudflare allows a record on the main domain itself, so you do not need a subdomain."
          : method === "nameservers"
          ? "Heads up: this hands the whole domain's DNS to us. Email and any other records on it stop working unless you add them in your domain's DNS. Use a subdomain if the domain is already in use."
          : "Tip: a subdomain such as links.yourbrand.com or www.yourbrand.com is the easiest to set up."}
      </p>
      {error ? <p role="alert" style={{ color: "var(--red-400)", fontSize: "0.78rem", margin: "0.5rem 0 0" }}>{error}</p> : null}

      {domain ? (
        <div style={{ marginTop: "1rem" }}>
          <ol aria-label="Progress" style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0,1fr))", gap: "0.35rem", listStyle: "none", margin: "0 0 0.7rem", padding: 0 }}>
            {STEPS.map((label, i) => {
              const done = domain.state !== "attention" ? i < step || (i === step && domain.state === "live") : i < step;
              const here = i === step;
              return (
                <li key={label} aria-current={here ? "step" : undefined} style={{ fontSize: "0.68rem", fontWeight: here ? 800 : 600, textAlign: "center", padding: "0.35rem 0.2rem", borderRadius: 8, border: `1px solid ${here ? (domain.state === "attention" ? "var(--red-400)" : "var(--accent)") : "var(--border)"}`, color: done ? "var(--text-primary)" : "var(--text-muted)", background: done ? "color-mix(in srgb, var(--accent) 14%, transparent)" : "transparent" }}>
                  {done ? "✓ " : ""}{label}
                </li>
              );
            })}
          </ol>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.4rem" }}>
            {domain.live ? <span className="badge badge-success" style={{ fontSize: "0.66rem" }}>● Domain live</span> : domain.state === "attention" ? <span className="badge badge-neutral" style={{ fontSize: "0.66rem", color: "var(--red-400)" }}>⚠ Needs attention</span> : <span className="badge badge-neutral" style={{ fontSize: "0.66rem" }}>● In progress</span>}
            <code style={{ fontSize: "0.82rem" }}>{domain.hostname}</code>
            {domain.live ? <a className="btn-ghost" style={{ fontSize: "0.74rem", textDecoration: "none" }} href={`https://${domain.hostname}`} target="_blank" rel="noopener noreferrer">Open https://{domain.hostname} ↗</a> : null}
          </div>
          <p role="status" style={{ fontSize: "0.8rem", margin: "0 0 0.7rem" }}>{domain.next}</p>

          {(domain.state === "waiting" || domain.status === "lapsed") && domain.method === "nameservers" ? (
            <>
              <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", margin: "0 0 0.5rem" }}>At your registrar (where you bought the domain), switch to <strong>custom name servers</strong> and enter exactly these two. Remove the old ones.</p>
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "0.35rem" }}>
                {(domain.nameServers ?? []).map((n) => (
                  <li key={n} style={{ display: "flex", alignItems: "center", gap: "0.5rem", padding: "0.4rem 0.6rem", border: "1px solid var(--border)", borderRadius: 10 }}>
                    <code style={{ flex: 1, fontSize: "0.8rem", overflowWrap: "anywhere" }}>{n}</code>
                    <button type="button" className="btn-ghost" style={{ fontSize: "0.68rem", padding: "0.1rem 0.4rem" }} aria-label={`Copy ${n}`} onClick={() => void copy(n)}>⧉ Copy</button>
                  </li>
                ))}
              </ul>
              <details style={{ marginTop: "0.6rem", fontSize: "0.76rem" }}>
                <summary style={{ cursor: "pointer", fontWeight: 700 }}>Where do I change name servers?</summary>
                <ul style={{ margin: "0.4rem 0 0", paddingLeft: "1.1rem", color: "var(--text-muted)", lineHeight: 1.6 }}>
                  <li><strong>GoDaddy:</strong> My Products → your domain → DNS → Nameservers → Change → &quot;I&apos;ll use my own nameservers&quot;.</li>
                  <li><strong>Namecheap:</strong> Domain List → Manage → Nameservers → Custom DNS.</li>
                  <li><strong>Google Domains / Squarespace:</strong> DNS → Name servers → Use custom name servers.</li>
                  <li>Changes can take from a few minutes to 24 hours. This window checks by itself.</li>
                </ul>
              </details>
            </>
          ) : null}

          {(domain.state === "waiting" || domain.status === "lapsed") && domain.method !== "nameservers" ? (
            <>
              {domain.recommendSubdomain && !cloudflare ? <p style={{ fontSize: "0.76rem", color: "var(--text-muted)", margin: "0 0 0.5rem" }}>A bare domain needs a provider that supports an ALIAS or ANAME record. Using <code>www.</code> or <code>links.</code> in front is simpler.</p> : null}
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr>{["Type", "Name", "Value"].map((h) => <th key={h} style={{ ...cell, textAlign: "left", color: "var(--text-muted)", fontWeight: 700 }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {domain.records.map((r) => (
                      <tr key={r.type + r.name}>
                        <td style={cell}><strong>{r.type}</strong></td>
                        <td style={cell}><code>{r.name}</code></td>
                        <td style={cell}>
                          <code>{r.value}</code>{" "}
                          <button type="button" className="btn-ghost" style={{ fontSize: "0.68rem", padding: "0.1rem 0.4rem" }} aria-label={`Copy the ${r.type} value`} onClick={() => void copy(r.value)}>⧉ Copy</button>
                          <div style={{ color: "var(--text-muted)", marginTop: 2 }}>{r.purpose}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {cloudflare ? (
                <ol style={{ margin: "0.6rem 0 0", paddingLeft: "1.1rem", fontSize: "0.76rem", lineHeight: 1.65 }}>
                  <li>Add your domain to Cloudflare (dash.cloudflare.com → Add a site → Free plan), and at your registrar set the two Cloudflare name servers it shows you. This is once, and it is your own Cloudflare account.</li>
                  <li>In Cloudflare open <strong>DNS → Records</strong> and add the records above. For the <code>CNAME</code>, use the name <code>@</code> (the main domain itself); Cloudflare flattens it for you. Set <strong>Proxy status: DNS only</strong> (grey cloud) until this page says Live.</li>
                  <li>Press <strong>Check DNS</strong>. HTTPS is set up for you once DNS is verified.</li>
                </ol>
              ) : null}
              <details style={{ marginTop: "0.6rem", fontSize: "0.76rem" }}>
                <summary style={{ cursor: "pointer", fontWeight: 700 }}>Where do I add these?</summary>
                <ul style={{ margin: "0.4rem 0 0", paddingLeft: "1.1rem", color: "var(--text-muted)", lineHeight: 1.6 }}>
                  <li><strong>GoDaddy:</strong> My Products → your domain → DNS → Add. Use the name without your domain (for example <code>links</code>).</li>
                  <li><strong>Namecheap:</strong> Domain List → Manage → Advanced DNS → Add New Record.</li>
                  <li><strong>Cloudflare:</strong> DNS → Records → Add record. Turn the orange cloud <strong>off</strong> (DNS only) while verifying.</li>
                  <li>Don&apos;t use a trailing dot and don&apos;t add <code>https://</code>. Changes take a few minutes to a few hours.</li>
                </ul>
              </details>
            </>
          ) : null}

          {problems.length ? <ul role="alert" style={{ color: "var(--red-400)", fontSize: "0.76rem", margin: "0.6rem 0 0", paddingLeft: "1.1rem" }}>{problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
          <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.8rem", flexWrap: "wrap", alignItems: "center" }}>
            <button className="btn-primary" style={{ fontSize: "0.8rem" }} disabled={busy} onClick={() => void act("verify")}>{busy ? "Checking…" : domain.state === "waiting" ? (domain.method === "nameservers" ? "Check name servers" : "Check DNS") : "Check again"}</button>
            <button className="btn-ghost" style={{ fontSize: "0.78rem", color: "var(--red-400)" }} disabled={busy} onClick={() => void act("remove")}>Remove domain</button>
            {(state === "waiting" || state === "securing") && ticks < AUTO_MAX ? <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Checking again automatically…</span> : null}
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
