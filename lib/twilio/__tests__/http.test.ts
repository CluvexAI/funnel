import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { sameSiteJson } from "../http";

const req = (headers: Record<string, string>) => new NextRequest("http://localhost:3000/api/twilio/call", { method: "POST", headers: { host: "localhost:3000", ...headers }, body: "{}" });

describe("sameSiteJson (guards every Twilio action that spends money or contacts someone)", () => {
  it("lets a same-site JSON request through", () => {
    expect(sameSiteJson(req({ "content-type": "application/json", origin: "http://localhost:3000" }))).toBeNull();
    expect(sameSiteJson(req({ "content-type": "application/json; charset=utf-8" }))).toBeNull(); // no Origin header (same-origin GET-like tools, tests)
  });
  it("refuses another website's request, even if it is JSON", async () => {
    const r = sameSiteJson(req({ "content-type": "application/json", origin: "https://evil.example" }))!;
    expect(r.status).toBe(403);
    expect(sameSiteJson(req({ "content-type": "application/json", origin: "http://localhost:3001" }))?.status).toBe(403); // same host, different port
    expect(sameSiteJson(req({ "content-type": "application/json", origin: "not a url" }))?.status).toBe(403);
    expect(sameSiteJson(req({ "content-type": "application/json", "sec-fetch-site": "cross-site" }))?.status).toBe(403);
  });
  it("refuses non-JSON bodies (the kind a cross-site HTML form can send)", () => {
    expect(sameSiteJson(req({ "content-type": "application/x-www-form-urlencoded" }))?.status).toBe(415);
    expect(sameSiteJson(req({ "content-type": "text/plain" }))?.status).toBe(415);
    expect(sameSiteJson(req({}))?.status).toBe(415);
  });
});
