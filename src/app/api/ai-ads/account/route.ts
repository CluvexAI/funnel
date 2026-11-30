// AI Ads Portal account API (sign-up profile + sign-in), stored server-side per workspace (lib/ai-ads/accounts.ts).
//   GET                 -> the signed-in console user's Ad Portal account (or null)
//   POST {action:"signup", ...profile, password}  -> creates the account
//   POST {action:"signin", email, password}       -> signs in and records it
//   POST {action:"inserts", ...fields}           -> saves the Inserts (business default values + custom insert)
//   POST {action:"forgot", email}                 -> emails a new temporary password (never returned in the response)

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clientIp, failure, readJson, str } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { accountByEmail, accountOf, adoptProfile, changePassword, publicAccount, resetPassword, saveInserts, signIn, signUp } from "@/lib/ai-ads/accounts";
import { emailConfigured, sendEmail } from "@/lib/mail/send";
import { ownerRoute } from "@/lib/workspace-guard";

// Sign-in guesses are throttled per address + email.
const attempts = new Map<string, number[]>();
const MAX_ATTEMPTS = 8;

function throttled(key: string, now: number, max = MAX_ATTEMPTS): boolean {
  const list = (attempts.get(key) ?? []).filter((at) => now - at < 60_000);
  list.push(now);
  attempts.set(key, list);
  return list.length > max;
}

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const mine = await accountOf(g.user?.id ?? "local");
  return NextResponse.json({ ok: true, account: mine ? publicAccount(mine) : null });
}

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const now = Date.now();

  if (r.body.action === "signin") {
    if (throttled(`${clientIp(request)}:${str(r.body.email).toLowerCase()}`, now)) {
      return failure({ error: "Too many attempts. Wait a minute and try again.", code: "throttled", status: 429 });
    }
    const out = await signIn(r.body.email, r.body.password, now);
    if (!out.ok) return failure({ error: out.error, code: out.code, status: out.code === "no_password" ? 403 : 401 });
    return NextResponse.json({ ok: true, account: publicAccount(out.account) });
  }

  if (r.body.action === "signup") {
    const out = await signUp(r.body, g.user?.id ?? "local", now);
    if (!out.ok) return failure({ error: out.error, code: out.code, status: out.code === "exists" ? 409 : 400 });
    return NextResponse.json({ ok: true, account: publicAccount(out.account) });
  }

  if (r.body.action === "forgot") {
    const email = str(r.body.email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return failure({ error: "Please enter a valid email address.", code: "invalid", status: 400 });
    if (throttled(`forgot:${clientIp(request)}:${email}`, now, 3)) {
      return failure({ error: "Too many requests. Wait a minute and try again.", code: "throttled", status: 429 });
    }
    // Refuse before changing anything when mail can't be sent, so nobody is locked out by a reset that never arrives.
    if (!emailConfigured()) {
      return failure({ error: "Email isn't set up on this server, so a reset email can't be sent. Ask your admin to configure email.", code: "email_unavailable", status: 503 });
    }
    const reset = await resetPassword(email, now);
    if (reset) {
      await sendEmail({
        to: email,
        subject: "Your Ad Portal password has been reset",
        text: `Hi ${reset.account.firstName || "there"},\n\nYour Ad Portal password was reset. Your temporary password is:\n\n${reset.temporary}\n\nLog in with it and keep it safe. If you didn't ask for this, someone entered your email on the Forgot password page; your old password no longer works, so please log in and tell your admin.`,
      });
    }
    // Same answer whether or not the email has an account (no account enumeration).
    return NextResponse.json({ ok: true, sent: true });
  }

  if (r.body.action === "password") {
    if (throttled(`pw:${clientIp(request)}:${g.user?.id ?? "local"}`, now, 5)) {
      return failure({ error: "Too many attempts. Wait a minute and try again.", code: "throttled", status: 429 });
    }
    const out = await changePassword(g.user?.id ?? "local", r.body.currentPassword, r.body.newPassword, now);
    if (!out.ok) return failure({ error: out.error, code: out.code, status: out.code === "not_found" ? 404 : out.code === "mismatch" ? 401 : 400 });
    return NextResponse.json({ ok: true });
  }

  if (r.body.action === "adopt") {
    const out = await adoptProfile(g.user?.id ?? "local", r.body, now);
    if (!out.ok) return failure({ error: out.error, code: out.code, status: out.code === "exists" ? 409 : 400 });
    return NextResponse.json({ ok: true, account: publicAccount(out.account) });
  }

  if (r.body.action === "inserts") {
    const out = await saveInserts(g.user?.id ?? "local", r.body, now);
    if (!out.ok) return failure({ error: out.error, code: out.code, status: out.code === "not_found" ? 404 : 400 });
    return NextResponse.json({ ok: true, account: publicAccount(out.account) });
  }

  // Used by the client to tell "already signed up" from "new" before it asks for the business profile.
  if (r.body.action === "exists") return NextResponse.json({ ok: true, exists: !!(await accountByEmail(r.body.email)) });

  return failure({ error: "Unknown action.", code: "bad_request", status: 400 });
}

export const GET = ownerRoute(GET_);
export const POST = ownerRoute(POST_);
