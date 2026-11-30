"use client";

import { hasContactDetails, telHref, websiteHref, websiteLabel, whatsappHref, type AuditContact } from "@/lib/ai-audit/contact";

/**
 * The end of a report: who prepared it and how to reach them: the account holder's name, company name, website, WhatsApp number and phone number,
 * with WhatsApp and Call buttons. The same block on the reseller's report page, on the shared public link and on the printed PDF.
 * Anything not filled in under Settings, Branding is simply left out.
 */
export function ContactFooter({ contact, host }: { contact: AuditContact | null | undefined; host: string }) {
  if (!hasContactDetails(contact)) return null;
  const c = contact!;
  const wa = whatsappHref(c, host), tel = telHref(c), site = websiteHref(c);
  const rows: [string, React.ReactNode][] = [];
  if (c.person) rows.push(["Contact person", c.person]);
  if (c.company) rows.push(["Company", c.company]);
  if (site) rows.push(["Website", <a key="w" href={site} target="_blank" rel="noopener noreferrer">{websiteLabel(c)}</a>]);
  if (c.whatsapp) rows.push(["WhatsApp", wa ? <a key="a" href={wa} target="_blank" rel="noopener noreferrer">{c.whatsapp}</a> : c.whatsapp]);
  if (c.phone) rows.push(["Phone", tel ? <a key="p" href={tel}>{c.phone}</a> : c.phone]);
  return (
    <footer className="pa-contact ps-contact" aria-label="Who prepared this report">
      <div className="pa-contact-k">Report prepared by</div>
      <div className="pa-contact-co">{c.company || c.person || "Your digital consultant"}</div>
      {rows.length ? (
        <dl className="ps-contact-list">
          {rows.map(([k, v]) => (<div key={k} className="ps-contact-row"><dt>{k}</dt><dd>{v}</dd></div>))}
        </dl>
      ) : null}
      {wa || tel ? (
        <div className="pa-contact-btns ps-noprint">
          {wa ? <a className="pa-btn pa-btn-wa" href={wa} target="_blank" rel="noopener noreferrer">Fix this on WhatsApp</a> : null}
          {tel ? <a className="pa-btn" href={tel}>Call {c.phone}</a> : null}
        </div>
      ) : null}
    </footer>
  );
}
