"use client";

// What a connected domain needs next, shared by the Link in Bio dialog and a website's Domain tab: the server calls, the automatic
// re-checks, the progress steps and the DNS records or name servers to set.

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/pipeline/ui";
import type { BioDomain } from "@/lib/link-in-bio/shared";
import type { DomainSetup } from "@/lib/websites/domain-setup";

export interface Rec { type: string; name: string; value: string; purpose: string }
export interface DomainView extends BioDomain {
  state: "waiting" | "verified" | "securing" | "live" | "attention";
  next: string; live: boolean; records: Rec[]; isApex: boolean; recommendSubdomain: boolean;
}
interface Reply { ok: boolean; error?: string; message?: string; problems?: string[]; domain?: DomainView | null; nameserversAvailable?: boolean; setup?: DomainSetup }
export type Method = "records" | "nameservers";

export async function call(url: string, method: "GET" | "POST", body?: object): Promise<Reply> {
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

/** Loads the saved domain, connects, verifies and removes it. While it waits it re-checks by itself every 15 seconds for 5 minutes. */
export function useDomain(url: string, onChange?: (d: BioDomain | null) => void) {
  const [domain, setDomain] = useState<DomainView | null>(null);
  const [nsAvailable, setNsAvailable] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [setup, setSetup] = useState<DomainSetup | null>(null);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [ticks, setTicks] = useState(0);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const adopt = useCallback((d: DomainView | null | undefined) => { setDomain(d ?? null); onChangeRef.current?.(toStored(d)); }, []);

  // Load the saved domain with its DNS records (worked out on the server).
  useEffect(() => {
    let alive = true;
    void call(url, "GET").then((r) => {
      if (!alive) return;
      if (!r.ok) { setError(r.error ?? "Could not load the domain."); return; }
      setNsAvailable(!!r.nameserversAvailable);
      setDomain(r.domain ?? null);
      setSetup(r.setup ?? null);
      setLoaded(true);
    });
    return () => { alive = false; };
  }, [url]);

  const act = useCallback(async (action: "connect" | "verify" | "remove", extra: { hostname?: string; method?: Method } = {}, quiet = false): Promise<boolean> => {
    if (!quiet) { setBusy(true); setError(""); setProblems([]); }
    const r = await call(url, "POST", { action, ...extra });
    if (!quiet) setBusy(false);
    if (!r.ok) { if (!quiet) setError(r.error ?? "That didn't work."); return false; }
    adopt(r.domain);
    if (action !== "verify") setTicks(0);
    if (!quiet) { setProblems(r.problems ?? []); toast(r.message ?? "Done.", r.problems?.length ? "error" : "success"); }
    return true;
  }, [url, adopt]);

  // While waiting for DNS or HTTPS: look again every 15 seconds, for up to 5 minutes.
  const state = domain?.state;
  const checking = (state === "waiting" || state === "securing") && ticks < AUTO_MAX;
  useEffect(() => {
    if (!checking) return;
    const t = window.setTimeout(() => {
      setTicks((n) => n + 1);
      if (state === "waiting") void act("verify", {}, true);
      else void call(url, "GET").then((r) => { if (r.ok) adopt(r.domain); });
    }, AUTO_MS);
    return () => window.clearTimeout(t);
  }, [state, checking, ticks, act, adopt, url]);

  return { domain, setup, nsAvailable, loaded, busy, problems, error, checking, act };
}

export function DomainStatus({ domain, cloudflare = false, busy, problems, checking, onVerify, onRemove }: {
  domain: DomainView; cloudflare?: boolean; busy: boolean; problems: string[]; checking: boolean; onVerify: () => void; onRemove: () => void;
}) {
  const copy = (v: string) => navigator.clipboard.writeText(v).then(() => toast("Copied.", "success"), () => toast("Copy failed. Select it and copy.", "error"));
  const cell = { padding: "0.4rem 0.5rem", borderBottom: "1px solid var(--border)", fontSize: "0.76rem", verticalAlign: "top" as const, overflowWrap: "anywhere" as const };

  const nowrap = { whiteSpace: "nowrap" as const, overflowWrap: "normal" as const };
  const step = stepOf(domain);

  return (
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
                  <thead><tr>{["Type", "Name", "Value"].map((h) => <th key={h} style={{ ...cell, textAlign: "left", color: "var(--text-muted)", fontWeight: 700, ...(h === "Type" ? nowrap : {}) }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {domain.records.map((r) => (
                      <tr key={r.type + r.name}>
                        <td style={{ ...cell, ...nowrap }}><strong>{r.type}</strong></td>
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
            <button className="btn-primary" style={{ fontSize: "0.8rem" }} disabled={busy} onClick={onVerify}>{busy ? "Checking…" : domain.state === "waiting" ? (domain.method === "nameservers" ? "Check name servers" : "Check DNS") : "Check again"}</button>
            <button className="btn-ghost" style={{ fontSize: "0.78rem", color: "var(--red-400)" }} disabled={busy} onClick={onRemove}>Remove domain</button>
            {checking ? <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Checking again automatically…</span> : null}
          </div>
        </div>
  );
}
