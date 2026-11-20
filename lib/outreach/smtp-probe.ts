// SMTP RCPT probe: asks a domain's mail server "would you accept mail for this address?" without sending any mail. It is how the email
// finder tells a real mailbox from a guess. Caveats, as in the plan: port 25 is blocked on most clouds and home connections (then every
// answer is "unknown"), many servers accept everything (catch-all) or tarpit unknown senders, and probing from a reputable IP matters.
// OFF by default; turn it on with OUTREACH_SMTP_PROBE=1 on a host that is allowed to connect out on port 25.

import net from "node:net";
import { promises as dns } from "node:dns";

export type RcptResult = "accept" | "reject" | "unknown";
export type Probe = (domain: string, rcpt: string) => Promise<RcptResult>;

export const probeEnabled = (): boolean => process.env.OUTREACH_SMTP_PROBE === "1" && !process.env.VITEST;

/** One SMTP conversation up to RCPT TO. 250/251 = accept, 550/551/553/554 = reject, anything else (greylisting, timeouts, errors) = unknown. */
export function rcptConversation(host: string, port: number, rcpt: string, opts: { from?: string; helo?: string; timeoutMs?: number } = {}): Promise<RcptResult> {
  const from = opts.from ?? "probe@example.com", helo = opts.helo ?? "mail.example.com", timeoutMs = opts.timeoutMs ?? 8000;
  return new Promise((resolve) => {
    const sock = net.connect({ host, port });
    let buf = "", step: "greet" | "ehlo" | "mail" | "rcpt" | "done" = "greet", settled = false;
    const finish = (r: RcptResult) => { if (settled) return; settled = true; try { sock.write("QUIT\r\n"); } catch { /* closing anyway */ } sock.destroy(); resolve(r); };
    sock.setTimeout(timeoutMs, () => finish("unknown"));
    sock.on("error", () => finish("unknown"));
    sock.on("close", () => finish("unknown"));
    sock.on("data", (d) => {
      buf += d.toString("utf8");
      // A reply is complete at a line whose 4th character is a space ("250 OK"); "250-..." lines continue it.
      for (;;) {
        const lines = buf.split("\r\n");
        const end = lines.findIndex((l) => /^\d{3} /.test(l));
        if (end < 0) return;
        const code = Number(lines[end].slice(0, 3));
        buf = lines.slice(end + 1).join("\r\n");
        if (step === "greet") { if (code !== 220) return finish("unknown"); step = "ehlo"; sock.write(`EHLO ${helo}\r\n`); }
        else if (step === "ehlo") { if (code !== 250) return finish("unknown"); step = "mail"; sock.write(`MAIL FROM:<${from}>\r\n`); }
        else if (step === "mail") { if (code !== 250) return finish("unknown"); step = "rcpt"; sock.write(`RCPT TO:<${rcpt}>\r\n`); }
        else if (step === "rcpt") { step = "done"; return finish(code === 250 || code === 251 ? "accept" : [550, 551, 553, 554].includes(code) ? "reject" : "unknown"); }
      }
    });
  });
}

const recent: number[] = [];
const MAX_PER_MINUTE = 40;
/** The real probe: the domain's best mail server on port 25. Throttled so one busy minute can't turn into a flood of connections. */
export const mxProbe: Probe = async (domain, rcpt) => {
  if (!probeEnabled()) return "unknown";
  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return "unknown";
  recent.push(now);
  try {
    const mx = (await dns.resolveMx(domain)).sort((a, b) => a.priority - b.priority)[0];
    if (!mx) return "unknown";
    return await rcptConversation(mx.exchange, Number(process.env.OUTREACH_SMTP_PORT) || 25, rcpt, { from: process.env.OUTREACH_PROBE_FROM || undefined, helo: process.env.OUTREACH_PROBE_HELO || undefined });
  } catch { return "unknown"; }
};
