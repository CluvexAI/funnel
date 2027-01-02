"use client";

// Connect a custom domain to a Link in Bio page: type the domain, add the DNS records at your registrar, and watch it go
// Waiting for DNS → DNS verified → Securing (HTTPS) → Live. While it waits, the modal re-checks by itself every 15 seconds for 5 minutes.
// Nothing goes live until the server has really found the records.

import { useEffect, useState } from "react";
import { Field, Modal } from "@/components/pipeline/ui";
import type { BioDomain } from "@/lib/link-in-bio/shared";
import { DomainStatus, useDomain, type Method } from "./domain-status";

export { toStored, type DomainView } from "./domain-status";

/** `endpoint` is the domain API of whatever owns the domain: a Link in Bio page (the default) or a website. */
export function DomainModal({ pageId, initial, onChange, onClose, endpoint, subtitle, defaultMethod, unavailableHint, hideUnavailable, cloudflareOption }: { pageId: string; initial: BioDomain | null; onChange: (d: BioDomain | null) => void; onClose: () => void; endpoint?: string; subtitle?: string; defaultMethod?: Method; unavailableHint?: string; hideUnavailable?: boolean; cloudflareOption?: boolean }) {
  const url = endpoint ?? `/api/link-in-bio/${pageId}/domain`;
  const { domain, nsAvailable, loaded: nsLoaded, busy, problems, error, checking, act } = useDomain(url, onChange);
  const [input, setInput] = useState(initial?.hostname ?? "");
  const [method, setMethod] = useState<Method>(initial?.method === "nameservers" ? "nameservers" : "records"); // a new domain starts on nameservers only once the server says they work
  // "Main domain: use Cloudflare": the owner has the domain on their own Cloudflare account and adds the two records there. Same API as DNS records.
  // null = follow the saved domain (a main domain starts on Cloudflare); true/false = the owner clicked an option, which always wins.
  const [cf, setCf] = useState<boolean | null>(null);

  useEffect(() => { if (!initial && defaultMethod === "nameservers" && nsAvailable) setMethod("nameservers"); }, [initial, defaultMethod, nsAvailable]);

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
      <form onSubmit={(e) => { e.preventDefault(); void act("connect", { hostname: input, method }); }} style={{ display: "flex", gap: "0.5rem", alignItems: "flex-end", flexWrap: "wrap" }}>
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

      {domain ? <DomainStatus domain={domain} cloudflare={cloudflare} busy={busy} problems={problems} checking={checking} onVerify={() => void act("verify")} onRemove={() => void act("remove").then((ok) => { if (ok) setInput(""); })} /> : null}
    </Modal>
  );
}
