// Done-for-you mailboxes, honestly: the owner connects a domain they own, publishes the DNS records we show, we check them, and then they add the
// mailbox addresses (up to 5 per domain). Cluvex does NOT create the accounts at Google: the owner creates each address in their Google
// Workspace, then opens it under Mailboxes and adds its app password; it sends only after that login works.

import { randomBytes } from "node:crypto";
import { MAX_DOMAINS, MAX_DOMAIN_MAILBOXES, cleanDomain, cleanText, domainOf, newId, type Sender, type SendingDomain } from "./model";
import { load, mutate } from "./store";
import { checkDomain, dnsTxt, type MxCheck, type Report, type TxtLookup } from "./deliverability";

type Fail = { ok: false; error: string; status: number };
const fail = (status: number, error: string): Fail => ({ ok: false, error, status });

const FREE = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "aol.com", "proton.me", "protonmail.com"]);
const NAME = /^(?=.{4,100}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

export interface DnsRecord { type: "TXT"; host: string; value: string; purpose: string }

/** The records to publish for a domain. The DKIM key is made in the Google Admin console, so it is a note, not a record we can fill in. */
export function dnsRecords(d: Pick<SendingDomain, "name" | "token">): DnsRecord[] {
  return [
    { type: "TXT", host: "@", value: `cluvex-verify=${d.token}`, purpose: "Proves you own the domain (required)" },
    { type: "TXT", host: "@", value: "v=spf1 include:_spf.google.com ~all", purpose: "SPF: lets Google send for your domain. Keep one SPF record: merge it if you already have one." },
    { type: "TXT", host: "_dmarc", value: `v=DMARC1; p=quarantine; rua=mailto:postmaster@${d.name}`, purpose: "DMARC: tells receivers what to do with mail that fails SPF and DKIM" },
  ];
}

export function addDomain(raw: unknown): { ok: true; domain: SendingDomain } | Fail {
  const name = cleanDomain(raw);
  if (!NAME.test(name)) return fail(400, "Enter a domain you own, like acme.com.");
  if (FREE.has(name)) return fail(400, `${name} is a free email service. Connect a domain you own.`);
  return mutate((db) => {
    if (db.domains.some((d) => d.name === name)) return fail(409, "That domain is already connected.");
    if (db.domains.length >= MAX_DOMAINS) return fail(400, `You can connect up to ${MAX_DOMAINS} domains.`);
    const d: SendingDomain = { id: newId("dm"), name, token: randomBytes(12).toString("hex"), verifiedAt: 0, addedAt: Date.now() };
    db.domains.push(d);
    return { ok: true as const, domain: d };
  });
}

export function removeDomain(id: string): { ok: true } | Fail {
  return mutate((db) => {
    const d = db.domains.find((x) => x.id === id);
    if (!d) return fail(404, "Domain not found.");
    db.domains = db.domains.filter((x) => x.id !== id);
    return { ok: true as const };
  });
}

/** Look for the verification record. When it is there the domain is verified; SPF, DKIM and DMARC are checked too and shown, but do not block. */
export async function verifyDomain(id: string, txt: TxtLookup = dnsTxt, now = Date.now(), mx?: MxCheck): Promise<{ ok: true; verified: boolean; report: Report; lookedUp: boolean } | Fail> {
  const d = load().domains.find((x) => x.id === id);
  if (!d) return fail(404, "Domain not found.");
  const rows = await txt(d.name);
  const found = !!rows && rows.some((r) => r.trim() === `cluvex-verify=${d.token}`);
  const report = await checkDomain(d.name, txt, mx);
  mutate((db) => { const x = db.domains.find((y) => y.id === id); if (x) x.verifiedAt = found ? x.verifiedAt || now : 0; });
  return { ok: true, verified: found, report, lookedUp: rows !== null };
}

export interface NewMailbox { firstName: string; lastName: string; username: string; domainId: string }

/** Add the addresses as mailboxes that are not connected yet (no password), up to MAX_DOMAIN_MAILBOXES per domain. All or nothing. */
export function createMailboxes(input: unknown): { ok: true; created: { id: string; email: string }[] } | Fail {
  const list = Array.isArray(input) ? input.slice(0, 50) : [];
  if (!list.length) return fail(400, "Add at least one mailbox.");
  return mutate((db) => {
    const made: Sender[] = [];
    const taken = new Set(db.senders.map((s) => s.fromEmail.toLowerCase()));
    const perDomain = new Map<string, number>();
    for (let i = 0; i < list.length; i++) {
      const r = (list[i] && typeof list[i] === "object" ? list[i] : {}) as Record<string, unknown>;
      const n = i + 1;
      const d = db.domains.find((x) => x.id === r.domainId);
      if (!d) return fail(400, `Mailbox ${n}: pick a domain.`);
      if (!d.verifiedAt) return fail(400, `Mailbox ${n}: verify ${d.name} first.`);
      const username = cleanText(r.username, 64).toLowerCase();
      if (!/^[a-z0-9]([a-z0-9._-]{0,62}[a-z0-9])?$/.test(username)) return fail(400, `Mailbox ${n}: the username can have letters, numbers, dots, dashes and underscores.`);
      const email = `${username}@${d.name}`;
      if (taken.has(email)) return fail(409, `${email} is already added.`);
      taken.add(email);
      const have = db.senders.filter((s) => domainOf(s.fromEmail).toLowerCase() === d.name).length + (perDomain.get(d.id) ?? 0);
      if (have >= MAX_DOMAIN_MAILBOXES) return fail(400, `${d.name} can have up to ${MAX_DOMAIN_MAILBOXES} mailboxes.`);
      perDomain.set(d.id, (perDomain.get(d.id) ?? 0) + 1);
      const fromName = `${cleanText(r.firstName, 40)} ${cleanText(r.lastName, 40)}`.trim();
      made.push({ id: newId("sd"), label: email, host: "smtp.gmail.com", port: 465, secure: true, user: email, pass: "", fromEmail: email, fromName, dailyLimit: 30, sentToday: { day: "", n: 0 }, paused: false, lastError: "Create this address in Google Workspace, then add its app password.", verifiedAt: 0, createdAt: Date.now() });
    }
    db.senders.push(...made);
    return { ok: true as const, created: made.map((s) => ({ id: s.id, email: s.fromEmail })) };
  });
}
