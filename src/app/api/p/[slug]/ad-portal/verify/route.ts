// POST /api/p/:slug/ad-portal/verify — email verification for the Ad Portal sign-up (Owner Dashboard → Paid Ads).
//   { action: "send",  email }                → emails a 6-digit code, returns a signed token (no code inside it)
//   { action: "check", email, code, token }   → ok when the code matches the token and has not expired
// Stateless: the token is an HMAC of slug|email|code|expiry, so nothing is stored. Behind the owner code-gate session.

import { createHmac, timingSafeEqual, randomInt } from "node:crypto";
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { readJsonBody } from "@/lib/client-portals/api-helpers";
import { failure } from "@/lib/auth/http";
import { guardOwner } from "@/lib/client-portals/guard";
import { sessionSecret } from "@/lib/security/secrets";
import { emailConfigured, sendEmail } from "@/lib/mail/send";

const TTL_MS = 10 * 60 * 1000;
const SEND_COOLDOWN_MS = 30_000;
const MAX_WRONG = 5;
const LOCK_MS = 10 * 60 * 1000;
// Per portal+email throttle, in memory (resets on restart; the code itself still expires after 10 minutes).
const sends = new Map<string, number>();
const wrong = new Map<string, { n: number; until: number }>();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface Body {
  action?: string;
  email?: string;
  code?: string;
  token?: string;
}

function sign(slug: string, email: string, code: string, exp: number): string {
  return createHmac("sha256", sessionSecret(["SESSION_SECRET", "PORTAL_ENC_KEY", "TOKEN_ENC_KEY"]))
    .update(`ad-portal-email-v1|${slug}|${email}|${code}|${exp}`)
    .digest("base64url");
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  const parsed = await readJsonBody<Body>(request);
  if (!parsed.ok) return parsed.response;
  const { action } = parsed.body;
  const email = String(parsed.body.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return failure({ error: "Enter a valid email address.", code: "bad_request", status: 400 });

  const throttleKey = `${guard.portal.id}|${email}`;

  if (action === "send") {
    const last = sends.get(throttleKey) ?? 0;
    if (Date.now() - last < SEND_COOLDOWN_MS) {
      const wait = SEND_COOLDOWN_MS - (Date.now() - last);
      return failure({ error: `Please wait ${Math.ceil(wait / 1000)}s before requesting another code.`, code: "throttled", status: 429, retryInMs: wait });
    }
    sends.set(throttleKey, Date.now());
    wrong.delete(throttleKey);
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const exp = Date.now() + TTL_MS;
    const token = `${exp}.${sign(guard.portal.slug, email, code, exp)}`;
    const out = await sendEmail({
      to: email,
      subject: "Your Ad Portal verification code",
      text: `Your verification code is ${code}.\n\nIt expires in 10 minutes. If you didn't request it, you can ignore this email.`,
    });
    if (!out.ok) {
      if (!emailConfigured() && process.env.NODE_ENV !== "production") {
        console.log(`[ad-portal verify → ${email}] code ${code}`);
        return NextResponse.json({ ok: true, token, dev: true });
      }
      return failure({ error: "We couldn't send the email. Try again in a moment.", code: "email_failed", status: 502 });
    }
    return NextResponse.json({ ok: true, token });
  }

  if (action === "check") {
    const lock = wrong.get(throttleKey);
    if (lock && lock.n >= MAX_WRONG && Date.now() < lock.until) {
      const wait = lock.until - Date.now();
      return failure({ error: "Too many wrong codes. Request a new code later.", code: "throttled", status: 429, retryInMs: wait });
    }
    const code = String(parsed.body.code ?? "").trim();
    const token = String(parsed.body.token ?? "");
    const [expRaw, mac] = token.split(".");
    const exp = Number(expRaw);
    if (!/^\d{6}$/.test(code) || !mac || !Number.isFinite(exp)) return failure({ error: "Enter the 6-digit code.", code: "bad_request", status: 400 });
    if (Date.now() > exp) return failure({ error: "That code has expired. Request a new one.", code: "expired", status: 400 });
    const want = Buffer.from(sign(guard.portal.slug, email, code, exp));
    const got = Buffer.from(mac);
    if (want.length !== got.length || !timingSafeEqual(want, got)) {
      const cur = wrong.get(throttleKey);
      wrong.set(throttleKey, { n: (cur && Date.now() < cur.until ? cur.n : 0) + 1, until: Date.now() + LOCK_MS });
      return failure({ error: "Incorrect verification code.", code: "bad_code", status: 400 });
    }
    wrong.delete(throttleKey);
    return NextResponse.json({ ok: true });
  }

  return failure({ error: "Unknown action.", code: "bad_request", status: 400 });
}
