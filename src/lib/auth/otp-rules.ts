// The rules of emailed sign-in codes, shared by the reseller codes (otp.ts) and the admin's second step (admin-otp.ts). It imports
// neither of them: admin-otp reads these while it loads, and an import loop through otp.ts would leave them not yet set. Server only.

import { createHmac } from "node:crypto";
import { sessionSecret } from "@/lib/security/secrets";

export const OTP_MINUTES = 10;
export const OTP_MAX_TRIES = 5;
export const OTP_RESEND_GAP_MS = 60_000;
export const OTP_PER_HOUR = 5;

export const hashOtp = (userId: string, code: string): string =>
  createHmac("sha256", sessionSecret(["SESSION_SECRET", "AUTH_ENC_KEY", "TOKEN_ENC_KEY"])).update(`signin-code-v1|${userId}|${code}`).digest("hex");
