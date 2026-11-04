"use client";

// Store Studio → Domain. Free address (always live) + connect your own domain
// with DNS records. Flow: enter domain → add the shown records at your DNS
// provider → "Check DNS" runs a real lookup → verified (admin finishes SSL).

import { useEffect, useState } from "react";
import { toast } from "@/components/pipeline/ui";
import { domainAction, fetchDomain, type DomainView } from "./api";

const C = { text: "#F1F5F9", sub: "#94A3B8", muted: "#64748B", border: "rgba(255,255,255,0.1)" };

const eyebrow: React.CSSProperties = {
  fontSize: "0.62rem",
  fontWeight: 800,
  letterSpacing: "0.08em",
  color: C.sub,
  textTransform: "uppercase",
  display: "block",
  marginBottom: 6,
};

const field: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "0.7rem 0.85rem",
  fontSize: "0.85rem",
  background: "rgba(0,0,0,0.25)",
  border: `1px solid ${C.border}`,
  borderRadius: 12,
  color: "#fff",
  fontFamily: "inherit",
};

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied", "success");
  } catch {
    toast("Copy failed — select and copy manually.", "error");
  }
}

export function DomainPanel({ slug, freeAddress }: { slug: string; freeAddress: string }) {
  const [domain, setDomain] = useState<DomainView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [host, setHost] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState<"connect" | "verify" | "remove" | null>(null);
  const [problems, setProblems] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetchDomain(slug)
      .then((r) => {
        if (cancelled) return;
        setDomain(r.domain);
        if (r.domain) {
          setHost(r.domain.hostname);
          setName(r.domain.contactName);
          setPhone(r.domain.contactPhone);
        }
      })
      .catch(() => undefined)
      .finally(() => !cancelled && setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, [slug]);

  async function run(kind: "connect" | "verify" | "remove") {
    setBusy(kind);
    setProblems([]);
    try {
      const res =
        kind === "connect"
          ? await domainAction(slug, { action: "connect", hostname: host, contactName: name, contactPhone: phone })
          : await domainAction(slug, { action: kind });
      setDomain(res.domain);
      if (kind === "remove") {
        setHost("");
        setName("");
        setPhone("");
      }
      if (kind === "verify" && !res.verified) setProblems(res.problems ?? []);
      if (res.message) toast(res.message, kind === "verify" && !res.verified ? "info" : "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Something went wrong.", "error");
    } finally {
      setBusy(null);
    }
  }

  const verified = domain?.status === "verified";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      {/* Free address */}
      <div style={{ padding: "0.85rem 1rem", borderRadius: 14, background: "rgba(34,197,94,0.07)", border: "1px solid rgba(34,197,94,0.3)" }}>
        <div style={{ fontSize: "0.66rem", fontWeight: 700, color: C.sub }}>Free address (always live)</div>
        <a
          href={freeAddress}
          target="_blank"
          rel="noopener noreferrer"
          style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 4, color: "#22C55E", fontWeight: 800, fontSize: "0.92rem", textDecoration: "none", overflowWrap: "anywhere" }}
        >
          {freeAddress} ↗
        </a>
        <div style={{ marginTop: 8 }}>
          <button type="button" onClick={() => void copy(freeAddress)} style={{ background: "rgba(255,255,255,0.08)", color: C.text, border: "none", borderRadius: 8, padding: "0.3rem 0.7rem", fontSize: "0.7rem", fontWeight: 700, cursor: "pointer" }}>
            Copy link
          </button>
        </div>
      </div>

      {/* Custom domain */}
      <div>
        <span style={eyebrow}>Your custom domain</span>
        <div style={{ fontSize: "0.7rem", color: C.muted, lineHeight: 1.5, marginBottom: 8 }}>
          Connect a domain you own (e.g. example.com). Add the DNS records below at your provider, then check them — your admin does the final step.
        </div>
        <input
          value={host}
          onChange={(e) => setHost(e.target.value)}
          placeholder="example.com"
          aria-label="Custom domain"
          autoCapitalize="none"
          spellCheck={false}
          disabled={busy !== null}
          style={field}
        />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
        <div>
          <label style={eyebrow} htmlFor="dom-name">Your name</label>
          <input id="dom-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="John Smith" maxLength={80} style={field} />
        </div>
        <div>
          <label style={eyebrow} htmlFor="dom-phone">Phone number</label>
          <input id="dom-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" maxLength={30} inputMode="tel" style={field} />
        </div>
      </div>

      {/* DNS records */}
      {domain ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ ...eyebrow, margin: 0 }}>DNS records for {domain.hostname}</span>
            <span
              style={{
                marginLeft: "auto",
                fontSize: "0.64rem",
                fontWeight: 800,
                padding: "0.2rem 0.55rem",
                borderRadius: 999,
                background: verified ? "rgba(34,197,94,0.15)" : "rgba(245,158,11,0.15)",
                color: verified ? "#4ADE80" : "#FBBF24",
              }}
            >
              {verified ? (domain.sslStatus === "active" ? "● Live · SSL active" : "● DNS verified · SSL pending") : "● Waiting for DNS"}
            </span>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.72rem", color: C.text }}>
              <thead>
                <tr style={{ color: C.muted, textAlign: "left" }}>
                  <th style={{ padding: "0.3rem 0.4rem" }}>Type</th>
                  <th style={{ padding: "0.3rem 0.4rem" }}>Name / Host</th>
                  <th style={{ padding: "0.3rem 0.4rem" }}>Value / Points to</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {domain.records.map((r) => (
                  <tr key={r.type} style={{ borderTop: `1px solid ${C.border}`, verticalAlign: "top" }}>
                    <td style={{ padding: "0.5rem 0.4rem", fontWeight: 800 }}>{r.type}</td>
                    <td style={{ padding: "0.5rem 0.4rem", fontFamily: "monospace", overflowWrap: "anywhere" }}>{r.name}</td>
                    <td style={{ padding: "0.5rem 0.4rem", fontFamily: "monospace", overflowWrap: "anywhere" }}>{r.value}</td>
                    <td style={{ padding: "0.4rem 0" }}>
                      <button type="button" onClick={() => void copy(r.value)} style={{ background: "rgba(255,255,255,0.08)", color: C.text, border: "none", borderRadius: 6, padding: "0.2rem 0.5rem", fontSize: "0.64rem", cursor: "pointer" }}>
                        Copy
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.68rem", color: C.muted, lineHeight: 1.6 }}>
            {domain.records.map((r) => (
              <li key={r.type}>{r.purpose}</li>
            ))}
            <li>DNS changes can take a few minutes up to a few hours to spread.</li>
          </ul>
          {problems.length > 0 ? (
            <div style={{ fontSize: "0.7rem", color: "#FCA5A5", lineHeight: 1.55, background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.25)", borderRadius: 10, padding: "0.6rem 0.75rem" }}>
              {problems.map((p) => (
                <div key={p}>• {p}</div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Actions */}
      {!domain ? (
        <button
          type="button"
          onClick={() => void run("connect")}
          disabled={busy !== null || !host.trim()}
          style={{ background: "linear-gradient(135deg,#6366F1,#8B5CF6)", color: "#fff", border: "none", borderRadius: 14, padding: "0.9rem 1rem", fontSize: "0.88rem", fontWeight: 800, cursor: host.trim() ? "pointer" : "not-allowed", opacity: host.trim() ? 1 : 0.55 }}
        >
          {busy === "connect" ? "Saving…" : "🌐 Get my DNS records"}
        </button>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
          <button
            type="button"
            onClick={() => void run("verify")}
            disabled={busy !== null}
            style={{ background: "linear-gradient(135deg,#6366F1,#8B5CF6)", color: "#fff", border: "none", borderRadius: 14, padding: "0.9rem 1rem", fontSize: "0.88rem", fontWeight: 800, cursor: "pointer", lineHeight: 1.3 }}
          >
            {busy === "verify" ? "Checking DNS…" : "🌐 I've added the DNS records — Connect my domain"}
          </button>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {host.trim().toLowerCase() !== domain.hostname || name !== domain.contactName || phone !== domain.contactPhone ? (
              <button type="button" onClick={() => void run("connect")} disabled={busy !== null} style={{ background: "rgba(255,255,255,0.08)", color: C.text, border: "none", borderRadius: 10, padding: "0.5rem 0.9rem", fontSize: "0.74rem", fontWeight: 700, cursor: "pointer" }}>
                {busy === "connect" ? "Saving…" : "Save changes"}
              </button>
            ) : null}
            <button type="button" onClick={() => void run("remove")} disabled={busy !== null} style={{ background: "none", color: "#FCA5A5", border: "1px solid rgba(239,68,68,0.35)", borderRadius: 10, padding: "0.5rem 0.9rem", fontSize: "0.74rem", fontWeight: 700, cursor: "pointer" }}>
              Remove domain
            </button>
          </div>
        </div>
      )}
      {!loaded ? <div style={{ fontSize: "0.7rem", color: C.muted }}>Loading…</div> : null}
    </div>
  );
}
