// Deliverability check. Two parts, both honest about what they can see:
//  1. The sending domain's DNS: MX, SPF, DKIM and DMARC, which mailbox providers use to decide whether to trust the sender.
//  2. The message itself: wording, links and length that commonly send cold email to spam.
// It does NOT measure inbox placement. Only a real send to real inboxes shows that, and nobody can promise it.

import { promises as dns } from "node:dns";

export type CheckStatus = "pass" | "warn" | "fail" | "unknown";
export interface Check { id: string; label: string; status: CheckStatus; detail: string; fix: string }
export interface Report { score: number; checks: Check[] }

/** TXT records for a name, joined per record. null = could not look it up (offline, timeout), [] = nothing there. */
export type TxtLookup = (name: string) => Promise<string[] | null>;
export type MxCheck = (domain: string) => Promise<boolean | null>;

export const dnsTxt: TxtLookup = async (name) => {
  try {
    const rows = await Promise.race([dns.resolveTxt(name), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 4000))]);
    return rows.map((r) => r.join(""));
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return code === "ENOTFOUND" || code === "ENODATA" ? [] : null;
  }
};
const dnsMxHas: MxCheck = async (d) => { try { return (await dns.resolveMx(d)).length > 0; } catch (e) { const c = (e as NodeJS.ErrnoException).code; return c === "ENOTFOUND" || c === "ENODATA" ? false : null; } };

export const DKIM_SELECTORS = ["google", "default", "selector1", "selector2", "k1", "s1", "s2", "mail", "dkim", "zoho", "mandrill"];

const score = (checks: Check[]): number => {
  const known = checks.filter((c) => c.status !== "unknown");
  if (!known.length) return 0;
  return Math.round((known.reduce((n, c) => n + (c.status === "pass" ? 1 : c.status === "warn" ? 0.5 : 0), 0) / known.length) * 100);
};

export async function checkDomain(domainRaw: string, txt: TxtLookup = dnsTxt, mx: MxCheck = dnsMxHas): Promise<Report> {
  const domain = domainRaw.trim().toLowerCase().replace(/^.*@/, "");
  const checks: Check[] = [];
  const has = await mx(domain);
  checks.push(has === null ? { id: "mx", label: "Mail servers (MX)", status: "unknown", detail: "Couldn't look this up just now.", fix: "Try again in a minute." }
    : has ? { id: "mx", label: "Mail servers (MX)", status: "pass", detail: `${domain} can receive mail.`, fix: "" }
    : { id: "mx", label: "Mail servers (MX)", status: "fail", detail: `${domain} has no mail servers, so replies can't reach it.`, fix: "Add the MX records your email provider gives you." });

  const root = await txt(domain);
  const spfRows = (root ?? []).filter((r) => /^v=spf1\b/i.test(r));
  if (root === null) checks.push({ id: "spf", label: "SPF", status: "unknown", detail: "Couldn't look this up just now.", fix: "Try again in a minute." });
  else if (!spfRows.length) checks.push({ id: "spf", label: "SPF", status: "fail", detail: "No SPF record. Providers can't tell your mailbox is allowed to send for this domain.", fix: "Add a TXT record on the domain, for example v=spf1 include:_spf.google.com ~all (your provider shows the exact value)." });
  else if (spfRows.length > 1) checks.push({ id: "spf", label: "SPF", status: "fail", detail: "More than one SPF record. Receivers treat that as an error.", fix: "Merge them into a single v=spf1 record." });
  else {
    const spf = spfRows[0];
    const lookups = (spf.match(/\b(include:|a\b|mx\b|ptr\b|exists:|redirect=)/gi) ?? []).length;
    if (/\+all\b/i.test(spf) || /\s\?all\b/i.test(spf) || !/[~-]all\b/i.test(spf)) checks.push({ id: "spf", label: "SPF", status: "warn", detail: "The SPF record doesn't end in ~all or -all, so it allows anyone to send.", fix: "End the record with ~all (or -all once you're sure it lists every sender)." });
    else if (lookups > 10) checks.push({ id: "spf", label: "SPF", status: "warn", detail: `The record triggers about ${lookups} lookups; the limit is 10.`, fix: "Remove includes you no longer use." });
    else checks.push({ id: "spf", label: "SPF", status: "pass", detail: "One valid SPF record.", fix: "" });
  }

  let dkim: string | null = null, dkimUnknown = false;
  for (const sel of DKIM_SELECTORS) {
    const r = await txt(`${sel}._domainkey.${domain}`);
    if (r === null) { dkimUnknown = true; continue; }
    if (r.some((x) => /v=DKIM1|k=rsa|p=/i.test(x))) { dkim = sel; break; }
  }
  checks.push(dkim ? { id: "dkim", label: "DKIM", status: "pass", detail: `Found a signing key (selector "${dkim}").`, fix: "" }
    : dkimUnknown ? { id: "dkim", label: "DKIM", status: "unknown", detail: "Couldn't look this up just now.", fix: "Try again in a minute." }
    : { id: "dkim", label: "DKIM", status: "warn", detail: "No signing key found under the common selector names. Yours may use a different name.", fix: "Turn on DKIM signing in your email provider and publish the key it gives you. If it's already on, this check just couldn't find the selector." });

  const dm = await txt(`_dmarc.${domain}`);
  const dmarc = (dm ?? []).find((r) => /^v=DMARC1\b/i.test(r));
  if (dm === null) checks.push({ id: "dmarc", label: "DMARC", status: "unknown", detail: "Couldn't look this up just now.", fix: "Try again in a minute." });
  else if (!dmarc) checks.push({ id: "dmarc", label: "DMARC", status: "fail", detail: "No DMARC record. Gmail and Yahoo now expect one from anyone sending in volume.", fix: "Add a TXT record at _dmarc with v=DMARC1; p=none; rua=mailto:you@yourdomain, then tighten the policy once reports look clean." });
  else {
    const p = /\bp=(none|quarantine|reject)\b/i.exec(dmarc)?.[1]?.toLowerCase();
    checks.push(p === "none" ? { id: "dmarc", label: "DMARC", status: "warn", detail: "DMARC exists but only monitors (p=none).", fix: "Once SPF and DKIM pass, move to p=quarantine." }
      : p ? { id: "dmarc", label: "DMARC", status: "pass", detail: `Policy is ${p}.`, fix: "" }
      : { id: "dmarc", label: "DMARC", status: "warn", detail: "The DMARC record has no valid policy.", fix: "Add p=none, p=quarantine or p=reject." });
  }
  return { score: score(checks), checks };
}

// ── The message ──────────────────────────────────────────────────────────────

const SPAMMY = ["free", "guarantee", "guaranteed", "act now", "limited time", "urgent", "winner", "congratulations", "100%", "risk-free", "no obligation", "click here", "buy now", "order now", "cash", "earn money", "make money", "double your", "once in a lifetime", "no cost", "special promotion", "dear friend", "this isn't spam", "$$$"];
const SHORTENERS = /\b(bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|cutt\.ly|rb\.gy)\//i;

export function lintEmail(subject: string, body: string): Report {
  const checks: Check[] = [];
  const text = body.replace(/\{\{[^}]*\}\}/g, " ");
  const lower = `${subject} ${text}`.toLowerCase();
  const words = text.split(/\s+/).filter(Boolean).length;
  const links = text.match(/https?:\/\/\S+/g) ?? [];
  const add = (id: string, label: string, ok: boolean, warn: boolean, okD: string, badD: string, fix: string) => checks.push({ id, label, status: ok ? "pass" : warn ? "warn" : "fail", detail: ok ? okD : badD, fix: ok ? "" : fix });

  add("unsub", "Opt-out line", /\{\{\s*unsubscribe\s*\}\}/i.test(body), false, "Has {{unsubscribe}}.", "No {{unsubscribe}}. Bulk senders must offer an easy opt-out.", "Add {{unsubscribe}} at the end.");
  add("subject-len", "Subject length", subject.trim().length > 0 && subject.length <= 60, subject.length > 0 && subject.length <= 80, `${subject.length} characters.`, subject.trim() ? `${subject.length} characters. Long subjects get cut off on phones.` : "No subject.", "Aim for 25 to 55 characters.");
  const hits = SPAMMY.filter((w) => new RegExp(`(^|\\W)${w.replace(/[$.*+?^{}()|[\]\\]/g, "\\$&")}(\\W|$)`, "i").test(lower));
  add("spam-words", "Spam trigger words", hits.length === 0, hits.length <= 1, "None found.", `Found: ${hits.slice(0, 5).join(", ")}.`, "Reword these plainly, as you'd write to one person.");
  const letters = (subject + text).replace(/[^A-Za-z]/g, "");
  const caps = letters.length ? (subject + text).replace(/[^A-Z]/g, "").length / letters.length : 0;
  add("caps", "Capital letters", caps < 0.2, caps < 0.35, "Normal.", "A lot of the text is in capitals.", "Write in normal sentence case.");
  const bangs = (subject + text).split("!").length - 1;
  add("bangs", "Exclamation marks", bangs <= 1, bangs <= 3, "Fine.", `${bangs} exclamation marks.`, "Keep it to one at most.");
  add("links", "Links", links.length <= 2 && !links.some((l) => SHORTENERS.test(l)), links.length <= 3 && !links.some((l) => SHORTENERS.test(l)), links.length ? `${links.length} link(s).` : "No links (best for a first email).", links.some((l) => SHORTENERS.test(l)) ? "A link shortener. Providers distrust them." : `${links.length} links.`, "Use at most one or two links, written out in full, not shortened.");
  add("length", "Length", words >= 25 && words <= 150, words >= 15 && words <= 220, `${words} words.`, words < 15 ? `${words} words is very short.` : `${words} words is long for a first cold email.`, "Aim for 50 to 120 words: one idea and one question.");
  add("personal", "Personalisation", /\{\{\s*(first_name|company_name|icebreaker)/i.test(body), true, "Uses the person's details.", "Nothing is personalised. Identical mass emails get filtered more.", "Add {{first_name|there}} or an {{icebreaker}}.");
  return { score: score(checks), checks };
}
