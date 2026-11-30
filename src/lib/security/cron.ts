// Shared-secret check for platform cron callers (InsForge schedules). The secret is sent as
// "Authorization: Bearer <CRON_SECRET>". With no CRON_SECRET configured the endpoints refuse to run at all,
// so a missing env var can never leave a job-running URL open to the internet.

import { timingSafeEqual } from "node:crypto";

export type CronAuth = { ok: true } | { ok: false; status: 401 | 503; error: string };

export function checkCronAuth(authorization: string | null | undefined, secret = process.env.CRON_SECRET?.trim()): CronAuth {
  if (!secret) return { ok: false, status: 503, error: "CRON_SECRET is not configured." };
  const m = /^Bearer\s+(.+)$/i.exec(authorization ?? "");
  const a = Buffer.from(m?.[1]?.trim() ?? "");
  const b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, status: 401, error: "Unauthorized." };
  return { ok: true };
}
