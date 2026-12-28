// GMB Everywhere: the sign-in (PKCE, host checks), which tools an audit may call and with what, reading an answer into findings, and the stored connection.

import { describe, expect, it } from "vitest";
import { authorizeUrl, discover, exchangeCode, onGmbeHost, pkce, refreshTokens, registerClient } from "../oauth";
import { argsFor, parseChecks, parseGmbeFacts, pickAuditTools } from "../audit";
import type { ToolInfo } from "../client";
import { createHash } from "node:crypto";

const meta = { authorization_endpoint: "https://mcp.gmbeverywhere.com/oauth/authorize", token_endpoint: "https://mcp.gmbeverywhere.com/oauth/token", registration_endpoint: "https://mcp.gmbeverywhere.com/oauth/register" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const tool = (name: string, description: string, props: Record<string, unknown>, required: string[] = [], readOnly = true): ToolInfo => ({ name, description, readOnly, required, schema: { type: "object", properties: props, required } });

describe("sign-in", () => {
  it("only trusts https addresses on GMB Everywhere's host", async () => {
    expect(onGmbeHost("https://mcp.gmbeverywhere.com/x")).toBe(true);
    expect(onGmbeHost("http://mcp.gmbeverywhere.com/x")).toBe(false);
    expect(onGmbeHost("https://evil.example/x")).toBe(false);
    await expect(discover((async () => json({ ...meta, token_endpoint: "https://evil.example/token" })) as typeof fetch)).rejects.toThrow(/another host/);
    await expect(discover((async () => json(meta)) as typeof fetch)).resolves.toMatchObject({ token_endpoint: meta.token_endpoint });
  });
  it("makes a PKCE pair and puts it, the state and the resource in the sign-in address", () => {
    const { verifier, challenge } = pkce();
    expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
    const u = new URL(authorizeUrl(meta, "cid", "http://localhost:3000/cb", "st", challenge));
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("state")).toBe("st");
    expect(u.searchParams.get("client_id")).toBe("cid");
    expect(u.searchParams.get("resource")).toBe("https://mcp.gmbeverywhere.com/mcp");
  });
  it("registers once, swaps a code for tokens and refreshes (keeping the old refresh token when none comes back)", async () => {
    const seen: { url: string; body: string }[] = [];
    const f = (async (url: string, init?: RequestInit) => {
      seen.push({ url: String(url), body: String(init?.body ?? "") });
      if (String(url).endsWith("/register")) return json({ client_id: "abc" });
      return json(String(init?.body).includes("refresh_token") ? { access_token: "a2", expires_in: 100 } : { access_token: "a1", refresh_token: "r1", expires_in: 3600 });
    }) as typeof fetch;
    expect(await registerClient(meta, "http://localhost:3000/cb", f)).toBe("abc");
    expect(JSON.parse(seen[0].body)).toMatchObject({ token_endpoint_auth_method: "none", redirect_uris: ["http://localhost:3000/cb"] });
    const t = await exchangeCode(meta, "abc", "http://localhost:3000/cb", "CODE", "VER", f, 1000);
    expect(t).toEqual({ access: "a1", refresh: "r1", expiresAt: 1000 + 3600_000 });
    expect(seen[1].body).toContain("code_verifier=VER");
    const n = await refreshTokens(meta, "abc", "r1", f, 2000);
    expect(n.access).toBe("a2");
    expect(n.refresh).toBe("r1");
  });
  it("tells the person to connect again when the sign-in was refused", async () => {
    await expect(refreshTokens(meta, "abc", "old", (async () => json({ error: "invalid_grant" }, 400)) as typeof fetch)).rejects.toMatchObject({ code: "invalid_grant" });
  });
});

describe("tools an audit may use", () => {
  const tools = [
    tool("audit_profile", "Audit a Google Business Profile and list the problems.", { place_id: { type: "string" }, business_name: { type: "string" } }, ["business_name"]),
    tool("get_profile_health", "Profile health score.", { query: { type: "string" } }, ["query"]),
    tool("update_business_hours", "Update the opening hours.", { place_id: { type: "string" } }, ["place_id"], false),
    tool("reply_to_review", "Reply to a review of the profile.", { review_id: { type: "string" } }, ["review_id"], false),
    tool("list_weather", "Weather forecast.", {}),
  ];
  it("keeps profile audit tools and never a tool that could write", () => {
    expect(pickAuditTools(tools).map((t) => t.name)).toEqual(["audit_profile", "get_profile_health"]);
  });
  it("fills inputs from the business and skips a tool when a required input is unknown", () => {
    const biz = { name: "Zion Beauty", website: "https://zion.example", city: "Kolkata", placeId: "ChIJ123" };
    expect(argsFor(tools[0], biz)).toEqual({ place_id: "ChIJ123", business_name: "Zion Beauty" });
    expect(argsFor(tools[1], biz)).toEqual({ query: "Zion Beauty Kolkata" });
    expect(argsFor(tool("by_cid", "x", { cid: { type: "string" } }, ["cid"]), { name: "A", website: "" })).toBeNull();
    expect(argsFor(tool("t", "x", { mode: { type: "string", enum: ["full", "quick"] } }, ["mode"]), biz)).toEqual({ mode: "full" });
  });
});

describe("reading an answer", () => {
  it("reads JSON issues with severity and fix, and strengths as passed", () => {
    const c = parseChecks(JSON.stringify({ score: 61, issues: [{ title: "No business description", severity: "high", description: "The profile has no description.", recommendation: "Write 2 sentences." }, { title: "Few photos", severity: "medium", fix: "Add 10 photos." }], strengths: ["Opening hours are complete"] }), "audit_profile");
    expect(c.map((x) => [x.label, x.status])).toEqual([["No business description", "fail"], ["Few photos", "warn"], ["Opening hours are complete", "pass"]]);
    expect(c[0]).toMatchObject({ detail: "The profile has no description.", fix: "Write 2 sentences.", source: "GMB Everywhere" });
  });
  it("reads bullet lines from plain text and drops repeats", () => {
    const c = parseChecks("Profile review\n- Missing secondary categories\n- Missing secondary categories\n1. No posts in the last 30 days\n✓ Phone number is listed\n\nThanks!", "t");
    expect(c.map((x) => x.label)).toEqual(["Missing secondary categories", "No posts in the last 30 days", "Phone number is listed"]);
    expect(c[0].status).toBe("fail");
    expect(c[2].status).toBe("pass");
  });
  it("gives nothing for an answer with no findings", () => { expect(parseChecks("", "t")).toEqual([]); expect(parseChecks("{}", "t")).toEqual([]); });
});

describe("the facts its answer states", () => {
  it("reads JSON by key, however deep", () => {
    // the CID is written as a plain JSON number, as a tool may well write it: it must not be rounded
    const f = parseGmbeFacts('{"profile":{"is_claimed":true,"is_verified":"Yes","kg_id":"/g/1tf0p0nl","place_id":"ChIJ6ae-1Ad3AjoR29woPL5IhF0","cid":6738590924343401691,"business_profile_id":"5998485156821760923","services":[{"name":"Dine-in"},"Takeaway"]}}');
    expect(f).toEqual({ claimed: true, verified: true, kgId: "/g/1tf0p0nl", placeId: "ChIJ6ae-1Ad3AjoR29woPL5IhF0", cid: "6738590924343401691", profileId: "5998485156821760923", services: ["Dine-in", "Takeaway"] });
  });
  it("reads plain 'Key: value' lines, including bold keys, and says no services when it says none", () => {
    const f = parseGmbeFacts("**Business status**: Claimed\n- Verified: no\nKnowledge Panel ID: /g/11abc_d2\nServices: Services not found");
    expect(f).toEqual({ claimed: true, verified: false, kgId: "/g/11abc_d2", services: [] });
    expect(parseGmbeFacts("Services: Dine-in, Takeaway; Delivery").services).toEqual(["Dine-in", "Takeaway", "Delivery"]);
  });
  it("leaves out what it does not clearly state and what is not in the right form", () => {
    expect(parseGmbeFacts("The profile looks fine overall.")).toEqual({});
    expect(parseGmbeFacts(JSON.stringify({ claimed: "maybe", kg_id: "not-a-kg", place_id: "short", cid: "12" }))).toEqual({});
    expect(parseGmbeFacts("")).toEqual({});
    expect(parseGmbeFacts("Claimed: unclaimed").claimed).toBe(false);
  });
});
