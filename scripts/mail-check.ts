// Checks the SMTP settings: connects to the server and signs in, WITHOUT sending anything.
//   npm run mail:check                    verify the connection and login
//   npm run mail:check -- --send you@x.in also send one short test email to that address

import { sendViaSmtp, smtpConfig, verifySmtp } from "../src/lib/mail/smtp";

async function main() {
  const cfg = smtpConfig();
  if (!cfg) {
    console.error("SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS (and MAIL_FROM) in .env.local.");
    process.exit(1);
  }
  console.log(`Server: ${cfg.host}:${cfg.port} (${cfg.secure ? "SSL" : "STARTTLS"}), user ${cfg.user}, from ${cfg.fromName ? `${cfg.fromName} <${cfg.from}>` : cfg.from}`);
  const v = await verifySmtp(cfg);
  if (!v.ok) {
    console.error(`FAILED: ${v.error}`);
    if (/535|Invalid login|Username and Password/i.test(v.error)) console.error("Gmail needs an App Password (Google Account > Security > 2-Step Verification > App passwords), not the account password.");
    process.exit(1);
  }
  console.log("OK: connected and signed in.");
  const to = process.argv.includes("--send") ? process.argv[process.argv.indexOf("--send") + 1] : null;
  if (to) {
    const r = await sendViaSmtp({ to, subject: "Cluvex email test", text: "This is a test message from your Cluvex console. SMTP is working." }, cfg);
    console.log(r.ok ? `Test email sent to ${to}.` : `Test email FAILED: ${r.error}`);
    if (!r.ok) process.exit(1);
  }
  process.exit(0);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
