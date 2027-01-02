// Safeguards for the reseller workspaces: no owner route is left open, and a reseller can only reach tools whose data is
// already separated per workspace.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AGENCY_API_OPEN, AGENCY_API_PREFIXES, KIND_HOME, resellerMayCall } from "../../proxy";
import { toolsBlockedReason } from "../workspace-guard";

const root = path.resolve(__dirname, "../..");
function routes(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) out.push(...routes(p));
    else if (name === "route.ts") out.push(p);
  }
  return out;
}
const urlOf = (file: string) => "/" + path.relative(path.join(root, "app"), path.dirname(file)).split(path.sep).join("/");
const api = routes(path.join(root, "app/api"));

describe("owner routes are not left open", () => {
  const OWNER = ["/api/courses", "/api/webinars", "/api/booking", "/api/voice-keys", "/api/twilio", "/api/settings/payments"];
  const owner = api.map(urlOf).filter((u) => OWNER.some((p) => u === p || u.startsWith(`${p}/`)));

  it("finds the owner routes it expects", () => expect(owner.length).toBeGreaterThan(20));

  it("every owner route is behind the sign-in gate (only the token-protected calendar feed is open)", () => {
    for (const u of owner) {
      const gated = AGENCY_API_PREFIXES.some((p) => u === p || u.startsWith(`${p}/`));
      const open = AGENCY_API_OPEN.includes(u);
      expect(gated && (!open || u === "/api/booking/feed"), u).toBe(true);
    }
  });

  it("upload routes require a signed-in account", () => {
    for (const f of api.filter((f) => urlOf(f).startsWith("/api/upload") && urlOf(f) !== "/api/uploads/[file]")) {
      expect(readFileSync(f, "utf8"), urlOf(f)).toContain("guard(request");
    }
  });

  it("workspace documents (sync, CRM) go through the workspace guard", () => {
    for (const f of api.filter((f) => ["/api/sync/[name]", "/api/crm"].includes(urlOf(f)))) {
      expect(readFileSync(f, "utf8"), urlOf(f)).toContain("workspaceGuard(");
    }
  });
});

describe("content studio routes", () => {
  it("every handler checks the caller and the client (guardCs) before doing anything", () => {
    const studio = api.filter((f) => urlOf(f).startsWith("/api/content-studio"));
    expect(studio.length).toBeGreaterThanOrEqual(30);
    for (const f of studio) {
      const src = readFileSync(f, "utf8");
      const handlers = src.match(/^export (async function|const) (GET|POST|PUT|PATCH|DELETE)\b/gm) ?? [];
      const checks = src.match(/guardCs\(request, portalId, /g) ?? [];
      expect(handlers.length, urlOf(f)).toBeGreaterThan(0);
      expect(checks.length, urlOf(f)).toBeGreaterThanOrEqual(handlers.length);
    }
  });
});

describe("the admin control center", () => {
  const control = api.filter((f) => urlOf(f).startsWith("/api/control"));
  it("every control route is admin-only (adminRoute) and behind the proxy gate", () => {
    expect(control.length).toBeGreaterThanOrEqual(9);
    for (const f of control) {
      const src = readFileSync(f, "utf8");
      expect(src, urlOf(f)).toContain("adminRoute(");
      expect(/^export async function /m.test(src), `${urlOf(f)} exports an unwrapped handler`).toBe(false);
      expect(AGENCY_API_PREFIXES.some((p) => urlOf(f).startsWith(p)), urlOf(f)).toBe(true);
    }
  });

  it("a reseller can never call a control route or open a control page", () => {
    expect(resellerMayCall("GET", "/api/control/accounts", "rs_1")).toBe(false);
    expect(resellerMayCall("POST", "/api/control/accounts/rs_2", "rs_1")).toBe(false);
    expect(KIND_HOME.reseller.allow.some((p) => p.startsWith("/control"))).toBe(false);
  });
});

describe("what a reseller can reach", () => {
  it("only opens tools whose data is separated per workspace; everything else is Coming soon", () => {
    // Every tool now has its own workspace store, so the whole menu is open; this list must grow only with a store behind it.
    const separated = ["/", "/account", "/apps", "/vsl", "/ai-ads", "/ai-audit", "/ideal-persona", "/assistant", "/analytics", "/automation", "/calendar", "/client-portals", "/coming-soon", "/contacts", "/courses", "/digital-products", "/online-store", "/social-media", "/short-video-reels", "/inbox", "/lead-finder", "/lead-magnets", "/link-in-bio", "/notifications", "/pipeline", "/record-sale", "/reselling", "/sales-pipeline", "/settings", "/support", "/tasks", "/tool-library", "/webinars", "/website-builder", "/logo-maker", "/thumbnail-generator", "/seo-geo", "/outreach", "/reactivation", "/ai-video", "/ai-voice-assistant", "/ai-meeting", "/whatsapp-automation", "/ai-coding-agent"]; // the coding agent's projects are per workspace (lib/ai-coding/store.ts) and its files live under PROJECTS_ROOT/<workspace>
    expect([...KIND_HOME.reseller.allow].sort()).toEqual(separated.sort());
  });

  it("reaches the owner APIs of the separated tools (each route then runs inside their own workspace)", () => {
    for (const u of ["/api/courses", "/api/courses/x/students", "/api/webinars", "/api/booking/calendars", "/api/voice-keys", "/api/twilio/call", "/api/settings/payments"]) {
      expect(resellerMayCall("GET", u, "rs_1"), u).toBe(true);
    }
    expect(resellerMayCall("GET", "/api/courses", null)).toBe(false);
  });

  it("every owner route of those tools is wrapped so it runs in the caller's workspace", () => {
    const OWNER = ["/api/courses", "/api/webinars", "/api/booking", "/api/voice-keys", "/api/twilio", "/api/settings/payments", "/api/link-in-bio", "/api/ai-meeting", "/api/vsl", "/api/ai-audit", "/api/ai-ads", "/api/digital-products", "/api/online-store", "/api/lead-finder", "/api/white-label", "/api/websites", "/api/logos", "/api/thumbnails", "/api/seo-geo", "/api/outreach", "/api/reactivation"];
    for (const f of api) {
      const u = urlOf(f);
      if (!OWNER.some((p) => u === p || u.startsWith(`${p}/`))) continue;
      const src = readFileSync(f, "utf8");
      expect(/ownerRoute\(|publicRoute\(/.test(src), u).toBe(true);
      expect(/^export async function (GET|POST|PUT|PATCH|DELETE)\(/m.test(src), `${u} exports an unwrapped handler`).toBe(false);
    }
  });

  it("every public page route of the per-workspace tools runs inside the workspace that owns the slug", () => {
    for (const f of api) {
      const u = urlOf(f);
      if (!/^\/api\/(c|w|bio|book|pay|audit|s|site)\/\[slug\]/.test(u)) continue;
      expect(readFileSync(f, "utf8"), u).toContain("publicRoute(");
    }
  });

  it("the AI Meeting webhook and consent routes are public but run inside the workspace that owns the meeting or persona", () => {
    for (const u of ["/api/webhooks/recall/[id]/[sig]", "/api/ai-consent/[token]", "/api/ai-stage/[id]/[token]", "/api/ai-room/[id]/[token]/[action]"]) {
      const f = api.find((x) => urlOf(x) === u);
      expect(f, u).toBeTruthy();
      const src = readFileSync(f!, "utf8");
      expect(src, u).toContain("publicRoute(");
      expect(/^export async function (GET|POST|PUT|PATCH|DELETE)\(/m.test(src), `${u} exports an unwrapped handler`).toBe(false);
    }
  });

  it("a suspended or expired reseller is refused on every tool", () => {
    expect(toolsBlockedReason({ kind: "reseller", accountState: "suspended", resellerId: "rs_1" })).toMatch(/suspended/);
    expect(toolsBlockedReason({ kind: "reseller", accountState: "expired", resellerId: "rs_1" })).toMatch(/expired/);
    expect(toolsBlockedReason({ kind: "reseller", accountState: "trial", resellerId: "rs_1" })).toBeNull();
    expect(toolsBlockedReason({ kind: "reseller", accountState: "paid", resellerId: null })).toMatch(/isn't linked/);
    expect(toolsBlockedReason({ kind: "admin", accountState: undefined, resellerId: null })).toBeNull();
  });
});
