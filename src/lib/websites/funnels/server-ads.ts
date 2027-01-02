// The server side of a funnel's ad tracking: its Meta Conversions API token and Google service account, and what was sent.
// Secrets are encrypted in the tracking store and never go back to the browser.

import { sendTest } from "@/lib/tracking/dispatch";
import { allDeliveries, allEvents, decryptedSecret, funnelDestinations, removeFunnelDestinations, saveFunnelDestination } from "@/lib/tracking/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { getSite } from "@/lib/websites/store";
import { pixelIdOf } from "./pixel";
import { getFunnel, type SiteFunnel } from "./store";

export interface ServerView {
  meta: { saved: boolean; testCode: string };
  google: { saved: boolean; email: string; customerId: string; loginCustomerId: string; leadAction: string; wonAction: string };
  log: { at: number; platform: string; event: string; status: string; note: string }[];
}
export type ServerResult = { ok: true; note?: string } | { ok: false; status: number; code: string; error: string };
const fail = (error: string, status = 400, code = "invalid"): ServerResult => ({ ok: false, status, code, error });

const EVENT_LABEL: Record<string, string> = { lead: "Form sent", won: "Deal won", demo50: "Watched 50%", demo90: "Watched 90%", offer: "Button pressed" };
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

function emailOf(secret: string): string {
  try { return String((JSON.parse(secret) as { client_email?: unknown }).client_email ?? ""); } catch { return ""; }
}

export function serverView(f: SiteFunnel): ServerView {
  const dests = funnelDestinations(f.id);
  const meta = dests.find((d) => d.platform === "meta");
  const google = dests.find((d) => d.platform === "google");
  const names = new Map(allEvents().filter((e) => e.funnelId === f.id).map((e) => [e.id, e.name]));
  const own = new Map(dests.map((d) => [d.id, d]));
  const log = allDeliveries()
    .filter((x) => own.has(x.destinationId))
    .sort((a, b) => b.at - a.at)
    .slice(0, 30)
    .map((x) => ({ at: x.at, platform: x.platform === "meta" ? "Meta" : "Google", event: x.test ? "Test" : EVENT_LABEL[names.get(x.eventId) ?? ""] ?? "Event", status: x.status, note: x.error ?? "" }));
  return {
    meta: { saved: !!meta?.tokenEnc, testCode: meta?.testCode ?? "" },
    google: {
      saved: !!google?.tokenEnc, email: google ? emailOf(decryptedSecret(google)) : "", customerId: google?.extra.customerId ?? "",
      loginCustomerId: google?.extra.loginCustomerId ?? "", leadAction: google?.pixelId ?? "", wonAction: google?.extra.wonAction ?? "",
    },
    log,
  };
}

function saveMeta(f: SiteFunnel, input: Record<string, unknown>): ServerResult {
  if (input.remove === true) { removeFunnelDestinations(f.id, "meta"); return { ok: true }; }
  const token = text(input.token, 1000);
  const testCode = text(input.testCode, 40);
  const saved = funnelDestinations(f.id).some((d) => d.platform === "meta");
  if (!token && !saved) return testCode ? fail("Add the Conversions API access token.") : { ok: true };
  if (token && !/^[A-Za-z0-9_\-|.]{20,}$/.test(token)) return fail("That doesn't look like a Conversions API access token.");
  if (testCode && !/^[A-Za-z0-9]+$/.test(testCode)) return fail("A test event code has letters and numbers only.");
  const pixelId = f.pixelId ?? pixelIdOf(getSite(f.siteId)?.doc.tracking.header ?? "");
  if (!pixelId) return fail("Save your Pixel ID above first.");
  saveFunnelDestination({ funnelId: f.id, workspaceId: currentWorkspace(), platform: "meta", pixelId, secret: token, extra: {}, testCode });
  return { ok: true };
}

function saveGoogle(f: SiteFunnel, input: Record<string, unknown>): ServerResult {
  if (input.remove === true) { removeFunnelDestinations(f.id, "google"); return { ok: true }; }
  const digits = (v: unknown) => text(v, 40).replace(/-/g, "");
  const customerId = digits(input.customerId), loginCustomerId = digits(input.loginCustomerId), leadAction = digits(input.leadAction), wonAction = digits(input.wonAction);
  const key = text(input.key, 8000);
  const saved = funnelDestinations(f.id).some((d) => d.platform === "google");
  if (!saved && !key && !customerId && !leadAction) return { ok: true };
  if (!/^\d{10}$/.test(customerId) || (loginCustomerId && !/^\d{10}$/.test(loginCustomerId))) return fail("A Google Ads customer ID has 10 digits.");
  if (!/^\d{4,20}$/.test(leadAction) || (wonAction && !/^\d{4,20}$/.test(wonAction))) return fail("A conversion action ID is a number. It is the ctId in the action's page address.");
  let secret = "";
  if (key) {
    let parsed: { client_email?: unknown; private_key?: unknown } = {};
    try { parsed = JSON.parse(key) as typeof parsed; } catch { /* reported below */ }
    if (typeof parsed.client_email !== "string" || !parsed.client_email.endsWith(".gserviceaccount.com") || typeof parsed.private_key !== "string" || !parsed.private_key.includes("PRIVATE KEY"))
      return fail("Paste the whole JSON key file of a Google service account.");
    secret = JSON.stringify({ client_email: parsed.client_email, private_key: parsed.private_key });
  } else if (!saved) return fail("Paste the service account's JSON key.");
  saveFunnelDestination({ funnelId: f.id, workspaceId: currentWorkspace(), platform: "google", pixelId: leadAction, secret, extra: { customerId, ...(loginCustomerId ? { loginCustomerId } : {}), ...(wonAction ? { wonAction } : {}) }, testCode: "" });
  return { ok: true };
}

const part = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" ? (v as Record<string, unknown>) : null);

export function saveServerAds(funnelId: string, input: Record<string, unknown>): ServerResult {
  const f = getFunnel(funnelId);
  if (!f) return fail("Funnel not found.", 404, "not_found");
  const meta = part(input.meta), google = part(input.google);
  const first = meta ? saveMeta(f, meta) : { ok: true as const };
  if (!first.ok) return first;
  return google ? saveGoogle(f, google) : first;
}

export async function testServerAds(funnelId: string, platform: unknown): Promise<ServerResult> {
  const f = getFunnel(funnelId);
  const d = f ? funnelDestinations(f.id).find((x) => x.platform === platform) : undefined;
  if (!d) return fail("Save this connection first.", 404, "not_found");
  // Without a test code Meta would count the made-up lead as a real one.
  if (d.platform === "meta" && !d.testCode) return fail("Add the test event code from Events Manager, and save, before testing.");
  const out = await sendTest(d.id);
  return out.ok ? { ok: true, note: out.skipped ?? (d.platform === "meta" ? "Meta accepted the test event." : "Google accepted the test request.") } : fail(out.error ?? "The test failed.", 502, "test");
}
