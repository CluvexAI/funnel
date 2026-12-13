// AI Video Creation: where the Open-Higgsfield studio is, whether it is running, and the script that starts it. No network, nothing started.
import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { checkStudio, STUDIO_BASE, studioLinks, studioOrigin } from "../studio";
// scripts/higgsfield.mjs is a plain Node script
import { STUDIO_BASE as SCRIPT_BASE, applySeedancePatch, patchHash, productionSettings, readOrMakeToken, seedanceApplied, studioEnv, studioPort, withEncryptionKey, kieKeyFromEnvText, applyIncomingImagePatch, incomingImageApplied, applyDurationDropdownPatch, durationDropdownApplied } from "../../../../scripts/higgsfield.mjs";

const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;
const json = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

describe("the studio's address", () => {
  it("is http://localhost:3010 until OPEN_HIGGSFIELD_URL says otherwise, and is an origin and nothing else", () => {
    expect(studioOrigin(env({}))).toEqual({ ok: true, origin: "http://localhost:3010", local: true });
    expect(studioOrigin(env({ OPEN_HIGGSFIELD_URL: "https://studio.example.com/" }))).toEqual({ ok: true, origin: "https://studio.example.com", local: false });
    expect(studioOrigin(env({ OPEN_HIGGSFIELD_URL: "http://localhost:4000" }))).toMatchObject({ ok: true, local: true });
  });
  it("refuses plain http off this computer, sign-in details in the address, a path, and something that is not an address", () => {
    for (const bad of ["http://studio.example.com", "https://user:pw@studio.example.com", "https://studio.example.com/app", "https://studio.example.com/?x=1", "ftp://studio.example.com", "not a url"]) {
      expect(studioOrigin(env({ OPEN_HIGGSFIELD_URL: bad })).ok, bad).toBe(false);
    }
  });
  it("shows the studio on Cluvex's own address: the links never name the studio's own origin", () => {
    expect(studioLinks()).toEqual({ studio: "/ai-video/studio/en", providers: "/ai-video/studio/en/settings" });
    expect(STUDIO_BASE).toBe(SCRIPT_BASE); // the launcher script and the forwarder agree on where the studio lives
  });
});

describe("is the studio running", () => {
  it("is up when its health check says alive, and asks that address and no other", async () => {
    const seen: string[] = [];
    const f = (async (u: string) => { seen.push(String(u)); return new Response(JSON.stringify({ status: "alive" })); }) as unknown as typeof fetch;
    expect(await checkStudio(env({}), f)).toEqual({ configured: true, url: "http://localhost:3010", up: true, reason: "", local: true });
    expect(seen).toEqual(["http://localhost:3010/ai-video/studio/api/health"]);
  });
  it("says why it is not: not running, answering with an error, answering as something else, an address that is not valid", async () => {
    const down = await checkStudio(env({}), (async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch);
    expect(down).toMatchObject({ up: false, local: true, reason: expect.stringMatching(/not running on this computer/) });
    const remote = await checkStudio(env({ OPEN_HIGGSFIELD_URL: "https://s.example.com" }), (async () => { throw new Error("x"); }) as unknown as typeof fetch);
    expect(remote.reason).toMatch(/did not answer/);
    expect(await checkStudio(env({}), json({}, 503) as unknown as typeof fetch)).toMatchObject({ up: false, reason: "The studio answered 503." });
    expect(await checkStudio(env({}), json({ hello: "world" }) as unknown as typeof fetch)).toMatchObject({ up: false, reason: expect.stringMatching(/not the Open-Higgsfield studio/) });
    expect(await checkStudio(env({ OPEN_HIGGSFIELD_URL: "http://evil.example.com" }), json({ status: "alive" }) as unknown as typeof fetch)).toMatchObject({ configured: false, up: false });
  });
  it("does not follow a redirect to somewhere else", async () => {
    let init: RequestInit | undefined;
    await checkStudio(env({}), (async (_u: string, i: RequestInit) => { init = i; return new Response("{}"); }) as unknown as typeof fetch);
    expect(init?.redirect).toBe("manual");
  });
});

describe("npm run higgsfield", () => {
  it("makes an encryption key the studio accepts when there is none, keeps the other lines, and never replaces a usable one", () => {
    const made = withEncryptionKey("# studio\nGENERATION_ENABLED=true", () => "k".repeat(40));
    expect(made).toEqual({ text: `# studio\nGENERATION_ENABLED=true\nPROVIDER_CONFIG_ENCRYPTION_KEY=${"k".repeat(40)}\n`, added: true });
    const again = withEncryptionKey(made.text, () => "z".repeat(40));
    expect(again).toEqual({ text: made.text, added: false });
    expect(withEncryptionKey("", () => "a".repeat(32))).toEqual({ text: `PROVIDER_CONFIG_ENCRYPTION_KEY=${"a".repeat(32)}\n`, added: true });
  });
  it("replaces a key that is too short, and a real generated key is printable and long enough", () => {
    const fixed = withEncryptionKey("PROVIDER_CONFIG_ENCRYPTION_KEY=short\nOTHER=1\n", () => "b".repeat(40));
    expect(fixed.added).toBe(true);
    expect(fixed.text).toContain("OTHER=1");
    expect(fixed.text).not.toContain("=short");
    expect(fixed.text.match(/PROVIDER_CONFIG_ENCRYPTION_KEY=/g)).toHaveLength(1);
    const real = withEncryptionKey("").text.split("=")[1].trim();
    expect(real).toMatch(/^[\x21-\x7e]{32,256}$/);
  });
  it("starts on 3010 unless HIGGSFIELD_PORT is a real port", () => {
    expect(studioPort(env({}))).toBe(3010);
    expect(studioPort(env({ HIGGSFIELD_PORT: "4100" }))).toBe(4100);
    for (const bad of ["80", "abc", "70000", ""]) expect(studioPort(env({ HIGGSFIELD_PORT: bad }))).toBe(3010);
  });
});

describe("how the studio is started under Cluvex", () => {
  it("runs under the base path, lets only Cluvex frame it, and carries the private token", () => {
    expect(studioEnv("t".repeat(40))).toEqual({ NEXT_PUBLIC_STUDIO_BASE_PATH: "/ai-video/studio", EMBED_ANCESTORS: "'self'", CLUVEX_STUDIO_TOKEN: "t".repeat(40) });
  });
  it("makes the token once, keeps it, and replaces one that is too short", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "hf-"));
    try {
      const first = readOrMakeToken(dir, () => "a".repeat(40));
      expect(first).toBe("a".repeat(40));
      expect(readOrMakeToken(dir, () => "b".repeat(40))).toBe(first); // kept
      writeFileSync(path.join(dir, ".cluvex-studio-token"), "short\n");
      expect(readOrMakeToken(dir, () => "c".repeat(40))).toBe("c".repeat(40));
      expect(() => readOrMakeToken(mkdtempSync(path.join(tmpdir(), "hf-")), () => "x")).toThrow();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe("the Seedance provider patch", () => {
  const folder = () => mkdtempSync(path.join(tmpdir(), "seedance-patch-"));
  const put = (root: string, rel: string, text = "x") => { mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); writeFileSync(path.join(root, rel), text); };

  it("ships next to the embed patch and adds the provider, its catalogue and its messages", async () => {
    const { readFileSync } = await import("node:fs");
    const patch = readFileSync(path.join(process.cwd(), "patches", "open-higgsfield-seedance.patch"), "utf8");
    for (const file of ["src/server/providers/seedance.ts", "src/server/catalog/seedance.ts", "src/providers/definitions.ts", "src/server/providers/registry.ts", "src/messages/en.json", "src/messages/es.json", "src/messages/pt-BR.json"]) expect(patch, file).toContain(`diff --git a/${file} b/${file}`);
    expect(patch).toContain("https://api.muapi.ai/api/v1");
    expect(patch).toContain("MUAPI_API_KEY");
  });
  it("never carries a key: no real-looking secret is in the patch", async () => {
    const { readFileSync } = await import("node:fs");
    const patch = readFileSync(path.join(process.cwd(), "patches", "open-higgsfield-seedance.patch"), "utf8");
    expect(patch).not.toMatch(/MUAPI_API_KEY\s*=\s*[0-9a-f]{20,}/i);
    expect(patch).not.toMatch(/[0-9a-f]{64}/i);
  });
  it("knows the provider is in the studio once its adapter file is there", () => {
    const dir = folder();
    try {
      expect(seedanceApplied(dir)).toBe(false);
      put(dir, "src/server/providers/seedance.ts");
      expect(seedanceApplied(dir)).toBe(true);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it("does nothing when it is already in, says so when the patch file is not here, and will not go before the embed patch", () => {
    const dir = folder(), root = folder();
    try {
      put(dir, "src/server/providers/seedance.ts");
      expect(applySeedancePatch(root, dir)).toBe("already");
      const bare = folder();
      expect(applySeedancePatch(root, bare)).toBe("skipped");
      put(root, "patches/open-higgsfield-seedance.patch", "diff --git a/x b/x");
      expect(applySeedancePatch(root, bare)).toMatch(/embed|Cluvex changes must be applied/i);
      rmSync(bare, { recursive: true, force: true });
    } finally { rmSync(dir, { recursive: true, force: true }); rmSync(root, { recursive: true, force: true }); }
  });
  it("changes the build fingerprint when either patch changes, so the studio is built again", () => {
    const root = folder();
    try {
      expect(patchHash(root)).toBe("none");
      put(root, "patches/open-higgsfield-embed.patch", "embed v1");
      const embedOnly = patchHash(root);
      expect(embedOnly).toMatch(/^[0-9a-f]{16}$/);
      put(root, "patches/open-higgsfield-seedance.patch", "seedance v1");
      const both = patchHash(root);
      expect(both).not.toBe(embedOnly);
      put(root, "patches/open-higgsfield-seedance.patch", "seedance v2");
      expect(patchHash(root)).not.toBe(both);
      put(root, "patches/open-higgsfield-embed.patch", "embed v2");
      expect(patchHash(root)).not.toBe(both);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

describe("the studio's own address", () => {
  it("is never replaced by Cluvex's APP_ORIGIN (the studio compares it with the Origin Cluvex sends for every change)", () => {
    const s = productionSettings({ APP_ORIGIN: "http://localhost:3000", GENERATION_ENABLED: "false" }, 3010, "/studio");
    expect(s.APP_ORIGIN).toBe("http://localhost:3010");
    expect(s.GENERATION_ENABLED).toBe("false"); // other settings can still be overridden
  });
});

describe("the Kie AI key the studio is started with", () => {
  it("reads only KIE_API_KEY from an env file", () => {
    expect(kieKeyFromEnvText("A=1\nKIE_API_KEY=abc123\nB=2\n")).toBe("abc123");
    expect(kieKeyFromEnvText('KIE_API_KEY="abc 123"  # note')).toBe("abc 123");
    expect(kieKeyFromEnvText("export KIE_API_KEY='k'")).toBe("k");
  });
  it("gives nothing when it is missing, empty or only a similar name", () => {
    expect(kieKeyFromEnvText("")).toBe("");
    expect(kieKeyFromEnvText("KIE_API_KEY=\n")).toBe("");
    expect(kieKeyFromEnvText("MY_KIE_API_KEY=x\nKIE_API_KEY_OLD=y")).toBe("");
    expect(kieKeyFromEnvText(undefined as unknown as string)).toBe("");
  });
});

describe("the picture-to-video fix", () => {
  it("is a patch the studio's start script knows to apply, and notices when it is already in", () => {
    const patch = readFileSync(path.join(process.cwd(), "patches", "open-higgsfield-incoming-image.patch"), "utf8");
    expect(patch).toContain("cluvex:incoming-image");
    expect(patch).toContain("CommandBar.tsx");
    expect(incomingImageApplied(path.join(process.cwd(), "no-such-studio-folder"))).toBe(false);
    expect(applyIncomingImagePatch(process.cwd(), path.join(process.cwd(), "no-such-studio-folder"))).toMatch(/git apply failed|already|skipped/);
  });
});

describe("the duration dropdown", () => {
  it("is a patch the start script applies, and notices when it is already in", () => {
    const patch = readFileSync(path.join(process.cwd(), "patches", "open-higgsfield-duration-dropdown.patch"), "utf8");
    expect(patch).toContain("cluvex:duration-dropdown");
    expect(patch).toContain("DurationPill.tsx");
    expect(patch).toContain('role="listbox"');
    expect(patch).toContain("/ai-video?long=1");
    expect(patch).toContain("cluvex-long-prefill");
    expect(patch).toContain("LONG_LENGTHS");
    expect(durationDropdownApplied(path.join(process.cwd(), "no-such-studio-folder"))).toBe(false);
    expect(applyDurationDropdownPatch(process.cwd(), path.join(process.cwd(), "no-such-studio-folder"))).toMatch(/git apply failed|already|skipped/);
    expect(durationDropdownApplied(path.join(process.cwd(), "open-higgsfield"))).toBe(true);
  });
});
