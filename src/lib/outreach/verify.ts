// Email checks and the address finder. Honest limits: this checks the address format, role and throwaway names, and that the
// domain can receive mail (an MX lookup). It does NOT open a mailbox connection to ask "does this person exist", because that is
// unreliable, gets servers blacklisted, and many domains accept everything. So the best a checked address can be is "valid
// domain", shown as "valid" only when the format, domain and name all look right; guessed addresses stay "guessed".

import { promises as dns } from "node:dns";
import { EMAIL_RE, domainOf, type EmailStatus } from "./model";
import { checkWithService, type ServiceCheck } from "./email-verifier";

export type MxLookup = (domain: string) => Promise<boolean | null>;

const ROLE = new Set(["info", "admin", "sales", "support", "contact", "hello", "office", "team", "help", "billing", "accounts", "marketing", "hr", "jobs", "careers", "enquiries", "inquiries", "mail", "webmaster", "noreply", "no-reply", "postmaster", "abuse"]);
const DISPOSABLE = new Set(["mailinator.com", "10minutemail.com", "guerrillamail.com", "tempmail.com", "yopmail.com", "trashmail.com", "sharklasers.com", "getnada.com", "throwawaymail.com", "dispostable.com", "maildrop.cc"]);
const FREE = new Set(["gmail.com", "yahoo.com", "outlook.com", "hotmail.com", "icloud.com", "aol.com", "proton.me", "protonmail.com", "live.com", "rediffmail.com"]);

/** Real lookup. true = has mail servers, false = no mail servers (or domain missing), null = couldn't tell (timeout, offline). */
export const dnsMx: MxLookup = async (domain) => {
  try {
    const rows = await Promise.race([dns.resolveMx(domain), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 4000))]);
    return rows.length > 0;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return code === "ENOTFOUND" || code === "ENODATA" ? false : null;
  }
};

export interface Verdict { status: EmailStatus; note: string }

export async function verifyEmail(email: string, mx: MxLookup = dnsMx, service: ServiceCheck = checkWithService): Promise<Verdict> {
  const e = email.trim().toLowerCase();
  if (!EMAIL_RE.test(e) || e.includes("..")) return { status: "invalid", note: "Not a valid address format." };
  const [local] = e.split("@");
  const domain = domainOf(e);
  if (DISPOSABLE.has(domain)) return { status: "invalid", note: "Throwaway mailbox provider." };
  // The local email-verifier service (when it is running) knows far more throwaway domains and spots typos like gmial.com.
  const svc = await service(e);
  if (svc) {
    const hint = svc.suggestion ? ` Did you mean ${svc.suggestion}?` : "";
    if (!svc.syntax) return { status: "invalid", note: `Not a valid address format.${hint}` };
    if (svc.disposable) return { status: "invalid", note: "Throwaway mailbox provider." };
    if (!svc.mx) return { status: "invalid", note: `${domain} has no mail servers.${hint}` };
    if (svc.role) return { status: "risky", note: "Shared role address (nobody in particular reads it)." };
  }
  const has = await mx(domain);
  if (has === false) return { status: "invalid", note: `${domain} has no mail servers.` };
  if (ROLE.has(local)) return { status: "risky", note: "Shared role address (nobody in particular reads it)." };
  if (has === null) return { status: "unknown", note: "Couldn't reach the domain's DNS just now. Try again." };
  if (FREE.has(domain)) return { status: "valid", note: "Format and mail server look right. Personal mailbox provider." };
  return { status: "valid", note: "Format and mail server look right. The mailbox itself isn't tested." };
}

const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, "");

/** Likely addresses for a person at a company domain, most common pattern first (the plan's ten patterns). Guesses, never promises. */
export function guessEmails(first: string, last: string, domain: string): string[] {
  const f = slug(first), l = slug(last), d = domain.trim().toLowerCase();
  if (!f || !d) return [];
  const fi = f[0], li = l[0];
  const out = l ? [`${f}.${l}`, `${f}${l}`, `${fi}${l}`, `${f}`, `${f}_${l}`, `${l}.${f}`, `${fi}.${l}`, `${f}${li}`, `${l}${fi}`, `${l}`] : [f];
  return [...new Set(out)].map((p) => `${p}@${d}`).filter((e) => EMAIL_RE.test(e));
}

/** Guess an address and keep it only when the domain can receive mail. The result is "guessed": never treated as verified. */
export async function findEmail(first: string, last: string, domain: string, mx: MxLookup = dnsMx): Promise<{ email: string; status: EmailStatus; note: string; alternatives: string[] } | null> {
  const guesses = guessEmails(first, last, domain);
  if (!guesses.length) return null;
  const has = await mx(domain.toLowerCase());
  if (has === false) return null;
  return { email: guesses[0], status: "guessed", note: `Pattern guess for ${domain}. ${has === null ? "Domain not checked." : "The domain takes mail, but this mailbox isn't confirmed."}`, alternatives: guesses.slice(1, 4) };
}

// ── The finder with the SMTP probe ───────────────────────────────────────────

export interface Found { email: string; status: EmailStatus; note: string; alternatives: string[] }
export type ProbeFn = (domain: string, rcpt: string) => Promise<"accept" | "reject" | "unknown">;

/**
 * Plan 3.3. Candidates from the name, MX check, then (when a probe is given) an RCPT probe per candidate, after one probe of a random
 * address to spot a catch-all domain. Returns the first valid candidate; a catch-all or unverifiable domain returns the best guess with that
 * status; null when the domain takes no mail or every common pattern was refused.
 */
export async function findVerified(first: string, last: string, domain: string, deps: { mx?: MxLookup; probe?: ProbeFn; random?: () => string } = {}): Promise<{ found: Found | null; note: string }> {
  const d = domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
  const cands = guessEmails(first, last, d);
  if (!cands.length) return { found: null, note: "Needs a first name and a company website." };
  const has = await (deps.mx ?? dnsMx)(d);
  if (has === false) return { found: null, note: `${d} has no mail servers.` };
  const alternatives = (skip: string) => cands.filter((c) => c !== skip).slice(0, 3);
  if (!deps.probe) return { found: { email: cands[0], status: "guessed", note: `Pattern guess for ${d}. ${has === null ? "Domain not checked." : "The domain takes mail, but this mailbox isn't confirmed."}`, alternatives: alternatives(cands[0]) }, note: "" };

  const rand = (deps.random ?? (() => Math.random().toString(36).slice(2, 12)))();
  const probeAll = await deps.probe(d, `zz${rand}@${d}`);
  if (probeAll === "accept") return { found: { email: cands[0], status: "catch_all", note: `${d} accepts mail for any address, so a real mailbox can't be told from a wrong one. Best guess shown.`, alternatives: alternatives(cands[0]) }, note: "" };
  if (probeAll === "unknown") return { found: { email: cands[0], status: "unknown", note: "The mail server can't be asked (port 25 blocked, or it didn't answer). Best guess shown, not confirmed.", alternatives: alternatives(cands[0]) }, note: "" };
  let sawUnknown = false;
  for (const c of cands.slice(0, 8)) {
    const r = await deps.probe(d, c);
    if (r === "accept") return { found: { email: c, status: "valid", note: `${d}'s mail server accepted this address.`, alternatives: alternatives(c) }, note: "" };
    if (r === "unknown") sawUnknown = true;
  }
  if (sawUnknown) return { found: { email: cands[0], status: "unknown", note: "The mail server gave no clear answer for some patterns. Best guess shown, not confirmed.", alternatives: alternatives(cands[0]) }, note: "" };
  return { found: null, note: `None of the common address patterns exist at ${d}.` };
}

// ── Bulk verification ────────────────────────────────────────────────────────

export type CatchAllCache = Map<string, "yes" | "no" | "unknown">;

/**
 * verifyEmail plus, when a mail-server probe is allowed, the mailbox itself: one probe of a random address per domain to spot a catch-all
 * domain, then one probe of the address. valid = the server accepted it; invalid = it refused it (or the format, throwaway or MX check
 * failed); catch_all = the domain accepts everything; unknown = the server couldn't be asked. Without a probe it stays at "valid: the
 * mailbox itself isn't tested", which says exactly what was checked.
 */
export async function verifyDeep(email: string, deps: { mx?: MxLookup; probe?: ProbeFn; catchAll?: CatchAllCache; random?: () => string } = {}): Promise<Verdict> {
  const base = await verifyEmail(email, deps.mx);
  if (base.status !== "valid" || !deps.probe) return base;
  const e = email.trim().toLowerCase();
  const domain = domainOf(e);
  const cache = deps.catchAll ?? new Map();
  let ca = cache.get(domain);
  if (!ca) {
    const r = await deps.probe(domain, `zz${(deps.random ?? (() => Math.random().toString(36).slice(2, 12)))()}@${domain}`);
    ca = r === "accept" ? "yes" : r === "reject" ? "no" : "unknown";
    cache.set(domain, ca);
  }
  if (ca === "yes") return { status: "catch_all", note: `${domain} accepts mail for any address, so this mailbox can't be confirmed.` };
  if (ca === "unknown") return { status: "unknown", note: "The mail server couldn't be asked (port 25 blocked, or it didn't answer). Format and domain are fine." };
  const r = await deps.probe(domain, e);
  if (r === "accept") return { status: "valid", note: "The mail server accepted this mailbox." };
  if (r === "reject") return { status: "invalid", note: "The mail server refused this mailbox." };
  return { status: "unknown", note: "The mail server gave no clear answer for this mailbox." };
}
