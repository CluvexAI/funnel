// Social Media: the developer-app keys an admin saves in the Socials dialog. They count as "set up", are encrypted at rest, never come back, and the environment wins.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(tmpdir(), "sm-keys-"));
const file = path.join(dir, "keys.json");
process.env.SOCIAL_APP_KEYS_STORE_PATH = file;

const keys = await import("../app-keys");
const { platformSetups } = await import("../platform-config");
const { providerConfigured, buildAuthUrl } = await import("../oauth-more");

afterEach(() => { delete process.env.TIKTOK_CLIENT_KEY; delete process.env.TIKTOK_CLIENT_SECRET; for (const p of ["tiktok", "threads", "pinterest"] as const) keys.clearKeys(p); });
const setup = (k: string) => platformSetups().find((p) => p.key === k)!;

describe("saved platform keys", () => {
  it("make a platform available, are encrypted on disk, and the secret is never shown", () => {
    expect(setup("tiktok").configured).toBe(false);
    expect(providerConfigured("tiktok")).toBe(false);
    expect(keys.saveKeys("tiktok", { id: "client-key-123", secret: "super-secret-value" })).toEqual({ ok: true });
    expect(setup("tiktok").configured).toBe(true);
    expect(buildAuthUrl("tiktok", "st")).toContain("client_key=client-key-123");
    const onDisk = readFileSync(file, "utf8");
    expect(onDisk).not.toContain("super-secret-value");
    expect(onDisk).not.toContain("client-key-123");
    const view = keys.keyView("tiktok");
    expect(view).toMatchObject({ idSet: true, secretSet: true, idHint: "••••-123" });
    expect(JSON.stringify(view)).not.toContain("super-secret");
  });

  it("work for Threads too, can be removed, and an empty field keeps what is saved", () => {
    keys.saveKeys("threads", { id: "th-id", secret: "th-secret" });
    expect(setup("threads").configured).toBe(true);
    keys.saveKeys("threads", { id: "th-id-2" });
    expect(keys.appKey("THREADS_APP_SECRET")).toBe("th-secret");
    expect(keys.appKey("THREADS_APP_ID")).toBe("th-id-2");
    keys.clearKeys("threads");
    expect(setup("threads").configured).toBe(false);
  });

  it("refuse nothing, spaces, and keys the environment already sets", () => {
    expect(keys.saveKeys("pinterest", {})).toMatchObject({ ok: false });
    expect(keys.saveKeys("pinterest", { id: "has space", secret: "x" })).toMatchObject({ ok: false });
    process.env.TIKTOK_CLIENT_KEY = "env-key"; process.env.TIKTOK_CLIENT_SECRET = "env-secret";
    expect(keys.saveKeys("tiktok", { id: "other", secret: "other" })).toMatchObject({ ok: false });
    expect(keys.appKey("TIKTOK_CLIENT_KEY")).toBe("env-key"); // the environment wins
    expect(keys.keyView("tiktok").pinned).toBe(true);
    expect(keys.isKeyedPlatform("facebook")).toBe(false);
  });
});
