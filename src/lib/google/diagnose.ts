// Google Ads access diagnosis — tells apart the two causes that both surface as
// "The caller does not have permission":
//   · reads denied too  → the Cloud project's Google Ads API "Access levels" is
//     Basic (Basic only serves test accounts) — fix in the Cloud console;
//   · reads ok, writes denied → the signed-in account has READ-ONLY access to
//     that ad account — fix in Google Ads → Access & security.
// The write probe uses validateOnly=true: nothing is ever created.

import { classifyGoogleError } from "./logic";
import { adsApiBase, adsHeaders } from "./oauth";
import { conversionActionSpec } from "./ads-write";

export interface CustomerAccessProbe {
  customerId: string;
  /** Customer-scoped read (googleAds:search). */
  read: "ok" | "denied" | "failed";
  /** Customer-scoped write, validated only (nothing is created). */
  write: "ok" | "denied" | "failed";
  /** The login-customer-id that worked, if any (null = bare call worked). */
  loginCustomerId: string | null;
  detail: string;
}

async function classify(res: Response): Promise<{ ok: boolean; denied: boolean; message: string }> {
  const body = (await res.json().catch(() => ({}))) as { error?: unknown };
  if (res.ok) return { ok: true, denied: false, message: "" };
  const info = classifyGoogleError(res.status, body);
  return { ok: false, denied: info.permissionLost, message: info.message };
}

/** Probe one customer: read first, then a validateOnly write. Never mutates. */
export async function probeCustomerAccess(
  accessToken: string,
  customerId: string,
  loginCandidates: string[] = [],
): Promise<CustomerAccessProbe> {
  for (const login of [null as string | null, ...loginCandidates]) {
    const read = await classify(
      await fetch(`${adsApiBase()}/customers/${customerId}/googleAds:search`, {
        method: "POST",
        headers: { ...adsHeaders(accessToken, login), "Content-Type": "application/json" },
        body: JSON.stringify({ query: "SELECT customer.id, customer.descriptive_name FROM customer" }),
      }),
    );
    if (!read.ok) {
      if (read.denied) continue; // maybe another manager id unlocks it
      return { customerId, read: "failed", write: "failed", loginCustomerId: null, detail: read.message };
    }
    const write = await classify(
      await fetch(`${adsApiBase()}/customers/${customerId}/conversionActions:mutate?validateOnly=true`, {
        method: "POST",
        headers: { ...adsHeaders(accessToken, login), "Content-Type": "application/json" },
        body: JSON.stringify({
          operations: [{ create: conversionActionSpec("Access probe (validation only)", 1) }],
        }),
      }),
    );
    return {
      customerId,
      read: "ok",
      write: write.ok ? "ok" : write.denied ? "denied" : "failed",
      loginCustomerId: login,
      detail: write.message,
    };
  }
  return { customerId, read: "denied", write: "denied", loginCustomerId: null, detail: "" };
}

/** Human verdict — names the exact switch to flip. */
export function describeProbe(probe: CustomerAccessProbe): string {
  if (probe.read === "ok" && probe.write === "ok") {
    return "Access is fine — reads and writes are permitted.";
  }
  if (probe.read === "ok" && probe.write === "denied") {
    return (
      "READS work but WRITES are denied: the signed-in Google account has READ-ONLY access " +
      "to this ad account. Fix in Google Ads → Admin → Access & security — give this account " +
      "edit (or admin) access, then retry."
    );
  }
  if (probe.read === "denied") {
    return (
      "READS are denied too: this is project-level. Enabling the Google Ads API only grants " +
      '"Test" access (test accounts only) — your project needs at least "Basic" for real ' +
      "accounts. On the Google Ads API page (console.cloud.google.com/google/ads-apis/overview) " +
      'open "Access levels" → Manage: complete brand verification, then apply for Basic access ' +
      'in the "Upgrade access level" section (automated approval). The app re-checks when you ' +
      "refocus the tab."
    );
  }
  return `Google API error during the probe: ${probe.detail || "unknown"}`;
}
