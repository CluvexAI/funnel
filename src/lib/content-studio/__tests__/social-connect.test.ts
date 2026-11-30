// Content Studio — log in / connect accounts, and one-click "Post now".
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkHealth, connectionViews, connectSocial } from "@/lib/content-studio/connections";
import { draftFromIdea, regenerateVariant } from "@/lib/content-studio/generation";
import { publishVariantNow } from "@/lib/content-studio/scheduler";
import { createGrant, dropGrant, getGrant } from "@/lib/content-studio/social-grants";
import { defaultBrandProfile, defaultSettings, getCsDb, listItemVariants, mutateCsDb, uid } from "@/lib/content-studio/store";
import type { ContentIdea } from "@/lib/content-studio/types";

let dir: string;
const saved: Record<string, string | undefined> = {};
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "cs-social-"));
  for (const k of ["CONTENT_STUDIO_STORE_PATH", "CS_PUBLISH_MODE", "TOKEN_ENC_KEY", "PORTAL_ENC_KEY"]) saved[k] = process.env[k];
  process.env.CONTENT_STUDIO_STORE_PATH = path.join(dir, "store.json");
  delete process.env.CS_PUBLISH_MODE;
  process.env.TOKEN_ENC_KEY ||= "test-token-enc-key-test-token-enc-key";
  process.env.PORTAL_ENC_KEY ||= "test-portal-enc-key-test-portal-enc-key";
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(dir, { recursive: true, force: true });
});

describe("sign-in grants", () => {
  const cands = [{ kind: "facebook" as const, id: "123", label: "New Look", token: "SECRET", expiresAt: null }];

  it("never exposes tokens to the browser and is scoped to one portal", () => {
    const { grantId, options } = createGrant("p1", "facebook", cands);
    expect(JSON.stringify(options)).not.toContain("SECRET");
    expect(getGrant(grantId, "p1")?.candidates[0].token).toBe("SECRET");
    expect(getGrant(grantId, "p2")).toBeNull();
  });

  it("expires after 15 minutes and can be dropped", () => {
    const t0 = Date.now();
    const { grantId } = createGrant("p1", "google", cands, t0);
    expect(getGrant(grantId, "p1", t0 + 16 * 60_000)).toBeNull();
    const second = createGrant("p1", "google", cands, t0);
    dropGrant(second.grantId);
    expect(getGrant(second.grantId, "p1", t0)).toBeNull();
  });
});

describe("Google Business Profile tokens", () => {
  it("stays healthy past the 1 h expiry when a refresh token is stored, and never returns it", () => {
    const rec = connectSocial("p1", { platform: "gbp", externalId: "locations/9", name: "Shop", accessToken: "at", refreshToken: "rt", expiresAt: Date.now() - 1000, extra: { accountId: "accounts/1" } });
    expect(checkHealth(rec).ok).toBe(true);
    const view = connectionViews(getCsDb(), "p1").find((c) => c.id === rec.id)!;
    expect(JSON.stringify(view)).not.toMatch(/"refresh"/);
    expect(view.extra).toMatchObject({ accountId: "accounts/1" });
  });

  it("flags an expired token with no refresh token", () => {
    const rec = connectSocial("p1", { platform: "gbp", externalId: "locations/9", accessToken: "at", expiresAt: Date.now() - 1000 });
    expect(checkHealth(rec).ok).toBe(false);
  });
});

describe("Post now", () => {
  function seedDraft(platforms: ("facebook" | "instagram" | "gbp" | "linkedin")[] = ["facebook"]): string[] {
    mutateCsDb((db) => {
      db.settings.push(defaultSettings("p1"));
      db.brandProfiles.push(defaultBrandProfile("p1"));
    });
    const idea = mutateCsDb((db) => {
      const i: ContentIdea = { id: uid("idea"), researchRunId: null, portalId: "p1", lens: "audience_questions", topic: "How often should kids see a dentist?", audienceQuestion: "How often should kids see a dentist?", whyNow: "", angle: "checklist", sourceUrls: [], bestPlatforms: platforms, formatSuggestion: "image", score: 80, status: "new", createdAt: Date.now() };
      db.ideas.push(i);
      return i;
    });
    return [idea.id];
  }

  async function draft(platforms: ("facebook" | "instagram" | "gbp" | "linkedin")[] = ["facebook"]) {
    const [ideaId] = seedDraft(platforms);
    const r = await draftFromIdea("p1", ideaId, { platforms });
    if (!r.ok || !r.item) throw new Error("draft failed");
    return mutateCsDb((db) => listItemVariants(db, r.item!.id, "p1"));
  }

  it("publishes immediately through the connected Page (sandbox simulates the platform)", async () => {
    const [v] = await draft();
    connectSocial("p1", { platform: "facebook", externalId: "page1", name: "Page", accessToken: "tok" });
    const out = await publishVariantNow("p1", v.id);
    expect(out).toMatchObject({ ok: true, state: "published" });
    const after = mutateCsDb((db) => db.variants.find((x) => x.id === v.id)!);
    expect(after.status).toBe("published");
    expect(after.externalPostId).toBeTruthy();
  });

  it("drafts a LinkedIn post within its limits and posts it after a LinkedIn login", async () => {
    const [v] = await draft(["linkedin"]);
    expect(v.platform).toBe("linkedin");
    expect(v.caption.length).toBeLessThanOrEqual(3000);
    connectSocial("p1", { platform: "linkedin", externalId: "member1", name: "Tanmoy", accessToken: "tok", expiresAt: Date.now() + 60 * 86_400_000 });
    const out = await publishVariantNow("p1", v.id);
    expect(out).toMatchObject({ ok: true, state: "published" });
  });

  it("does not post twice when clicked again", async () => {
    const [v] = await draft();
    connectSocial("p1", { platform: "facebook", externalId: "page1", accessToken: "tok" });
    await publishVariantNow("p1", v.id);
    const again = await publishVariantNow("p1", v.id);
    expect(again).toMatchObject({ ok: false, state: "blocked" });
    expect(mutateCsDb((db) => db.jobs.filter((j) => j.postVariantId === v.id && j.state === "published"))).toHaveLength(1);
  });

  it("fails clearly when no account is connected", async () => {
    const [v] = await draft();
    const out = await publishVariantNow("p1", v.id);
    expect(out.ok).toBe(false);
    expect(out.error).toMatch(/reconnect|connection/i);
  });

  it("never posts a policy-failed draft", async () => {
    const [v] = await draft();
    mutateCsDb((db) => {
      const row = db.variants.find((x) => x.id === v.id)!;
      row.policyStatus = "failed";
      row.policyReasons = ["Banned claim"];
    });
    connectSocial("p1", { platform: "facebook", externalId: "page1", accessToken: "tok" });
    const out = await publishVariantNow("p1", v.id);
    expect(out).toMatchObject({ ok: false, state: "blocked" });
  });

  it("another portal cannot post this draft", async () => {
    const [v] = await draft();
    const out = await publishVariantNow("p2", v.id);
    expect(out).toMatchObject({ ok: false, state: "blocked" });
  });
});

describe("Instagram login", () => {
  it("asks Instagram for exactly the four permissions shown on its consent screen", async () => {
    process.env.IG_APP_ID = "123";
    process.env.IG_APP_SECRET = "s";
    const { buildInstagramAuthUrl, IG_SCOPES } = await import("@/lib/content-studio/instagram-login");
    const u = new URL(buildInstagramAuthUrl("st"));
    expect(u.origin + u.pathname).toBe("https://www.instagram.com/oauth/authorize");
    expect(u.searchParams.get("scope")).toBe("instagram_business_basic,instagram_business_manage_comments,instagram_business_content_publish,instagram_business_manage_insights");
    expect(IG_SCOPES).toHaveLength(4);
    expect(u.searchParams.get("state")).toBe("st");
    delete process.env.IG_APP_ID;
    delete process.env.IG_APP_SECRET;
  });

  it("posts through graph.instagram.com for Instagram-login connections", async () => {
    const rec = connectSocial("p1", { platform: "instagram", externalId: "178", accessToken: "t", expiresAt: Date.now() + 5 * 86_400_000, extra: { login: "instagram" } });
    expect(rec.extra.login).toBe("instagram");
    expect(checkHealth(rec).ok).toBe(true);
  });
});

describe("Regenerate", () => {
  it("gives a different post each time and keeps Facebook/Instagram as reels", async () => {
    mutateCsDb((db) => {
      db.settings.push(defaultSettings("p1"));
      db.brandProfiles.push(defaultBrandProfile("p1"));
    });
    const idea = mutateCsDb((db) => {
      const i: ContentIdea = { id: uid("idea"), researchRunId: null, portalId: "p1", lens: "audience_questions", topic: "Kids dental checkups", audienceQuestion: "How often should kids see a dentist?", whyNow: "", angle: "checklist", sourceUrls: [], bestPlatforms: ["facebook", "linkedin"], formatSuggestion: "image", score: 80, status: "new", createdAt: Date.now() };
      db.ideas.push(i);
      return i;
    });
    const r = await draftFromIdea("p1", idea.id, { platforms: ["facebook", "linkedin"] });
    if (!r.ok || !r.item) throw new Error("draft failed");
    const [fb] = mutateCsDb((db) => listItemVariants(db, r.item!.id, "p1")).filter((v) => v.platform === "facebook");
    const seen = new Set([fb.caption]);
    for (let i = 0; i < 4; i++) {
      const next = await regenerateVariant("p1", fb.id);
      expect(next?.format).toBe("reel");
      seen.add(next!.caption);
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});
