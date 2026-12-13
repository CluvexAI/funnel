// npm run higgsfield: starts the Open-Higgsfield studio (AI Video Creation in the Tool Library) next to Cluvex. Cluvex also runs this by itself the first time
// AI Video Creation is opened (lib/ai-video/supervisor.ts), so nobody has to.
//   - the studio is the project in ./open-higgsfield (its own git history, node_modules and keys);
//   - it needs PROVIDER_CONFIG_ENCRYPTION_KEY to save provider connections: one is made once in open-higgsfield/.env.local and kept (never printed, never replaced);
//   - it listens on localhost only (never on the network), on HIGGSFIELD_PORT (default 3010), which is where Cluvex looks (OPEN_HIGGSFIELD_URL, default http://localhost:3010).

import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const KEY = "PROVIDER_CONFIG_ENCRYPTION_KEY";
const STRONG = /^[\x21-\x7e]{32,256}$/; // what the studio accepts: printable, 32 to 256 characters

/** The .env.local text with an encryption key in it: the one already there if it is usable, otherwise a new one is added. Never changes another line. */
export function withEncryptionKey(text, makeKey = () => randomBytes(32).toString("base64url")) {
  const line = new RegExp(`^\\s*${KEY}\\s*=\\s*(.*)$`, "m").exec(text);
  const have = line ? line[1].trim().replace(/^["']|["']$/g, "") : "";
  if (STRONG.test(have)) return { text, added: false };
  const key = makeKey();
  if (!STRONG.test(key)) throw new Error("The generated key is not usable.");
  const keep = line ? text.replace(line[0], "").replace(/\n{3,}/g, "\n\n") : text;
  const sep = keep.length && !keep.endsWith("\n") ? "\n" : "";
  return { text: `${keep}${sep}${KEY}=${key}\n`, added: true };
}

/** The value of KIE_API_KEY in a .env file's text ("" when it is missing or empty). Only that one setting is ever read; nothing else from Cluvex's env files goes to the studio. */
export function kieKeyFromEnvText(text) {
  const m = /^\s*(?:export\s+)?KIE_API_KEY\s*=\s*(.*)$/m.exec(text ?? "");
  if (!m) return "";
  const v = m[1].replace(/\s+#.*$/, "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();
  return v;
}

/** A port number from HIGGSFIELD_PORT, or 3010. */
export const studioPort = (env = process.env) => {
  const n = Number(env.HIGGSFIELD_PORT);
  return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : 3010;
};

/** Where Cluvex shows the studio (same address as Cluvex itself). Must match lib/ai-video/studio.ts STUDIO_BASE. */
export const STUDIO_BASE = "/ai-video/studio";
const TOKEN_FILE = ".cluvex-studio-token";
const BASE_MARK = ".cluvex-base-path";
const BUILD_MARK = ".cluvex-build";
const PATCH = "patches/open-higgsfield-embed.patch";
const SEEDANCE_PATCH = "patches/open-higgsfield-seedance.patch";
const INCOMING_IMAGE_PATCH = "patches/open-higgsfield-incoming-image.patch";
const DURATION_PATCH = "patches/open-higgsfield-duration-dropdown.patch";

/** The private token Cluvex sends with every request to the studio: made once, kept in the studio folder, never printed. */
export function readOrMakeToken(dir, makeKey = () => randomBytes(32).toString("base64url")) {
  const file = path.join(dir, TOKEN_FILE);
  if (existsSync(file)) {
    const have = readFileSync(file, "utf8").trim();
    if (STRONG.test(have)) return have;
  }
  const token = makeKey();
  if (!STRONG.test(token)) throw new Error("The generated token is not usable.");
  writeFileSync(file, `${token}\n`, { mode: 0o600 });
  return token;
}

/** What the studio needs to run under Cluvex: the base path it is served under, who may frame it, and the private token. */
export const studioEnv = (token, base = STUDIO_BASE) => ({
  NEXT_PUBLIC_STUDIO_BASE_PATH: base,
  EMBED_ANCESTORS: "'self'",
  CLUVEX_STUDIO_TOKEN: token,
});

/** What a production build of the studio needs to run on this computer, behind Cluvex: its own address, one process, files in its own folder, generation on. */
export const productionEnv = (port, dir) => ({
  APP_ORIGIN: `http://localhost:${port}`,
  DEPLOYMENT_PROFILE: "single-process",
  TASK_WORKER_MODE: "local",
  ASSET_STORAGE_MODE: "local",
  OPEN_HIGGSFIELD_STORAGE_DIR: dir,
  GENERATION_ENABLED: "true",
});

/** Settings of Cluvex's own environment that must never reach the studio: APP_ORIGIN there is Cluvex's address, but the studio's own address is what its same-origin check compares with (Cluvex sends that as the Origin of every change). */
export const studioOwn = ["APP_ORIGIN"];

/** Bumped when the studio's own source is changed here (for example its model catalogue), so a production build made before is built again. */
export const STUDIO_REVISION = "kie-market-5";

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));

/** The production settings for the studio: its own defaults, which Cluvex's environment may override except for the studio's own address. */
export const productionSettings = (parent, port, dir) => {
  const own = productionEnv(port, dir);
  return { ...own, ...pick(parent, Object.keys(own).filter((k) => !studioOwn.includes(k))) };
};

/** A fingerprint of the Cluvex patches (the embed patch, the Seedance provider and the incoming-image fix): the studio is built again when any changes. */
export function patchHash(root) {
  const files = [PATCH, SEEDANCE_PATCH, INCOMING_IMAGE_PATCH, DURATION_PATCH].map((name) => path.join(root, name)).filter((file) => existsSync(file));
  if (!files.length) return "none";
  const hash = createHash("sha256");
  for (const file of files) hash.update(readFileSync(file));
  return hash.digest("hex").slice(0, 16);
}

/** The studio source has the Cluvex changes (base path, embedding, token) once src/lib/base-path.ts exists. */
export const patchApplied = (dir) => existsSync(path.join(dir, "src", "lib", "base-path.ts"));

/** Applies patches/open-higgsfield-embed.patch to a fresh clone. Returns "applied", "already" or an error text. */
export function applyPatch(root, dir) {
  if (patchApplied(dir)) return "already";
  const file = path.join(root, PATCH);
  if (!existsSync(file)) return `Missing ${PATCH}.`;
  const r = spawnSync("git", ["apply", "--whitespace=nowarn", file], { cwd: dir, encoding: "utf8" });
  return r.status === 0 ? "applied" : `git apply failed: ${(r.stderr || r.stdout || "").trim()}`;
}

/** The Seedance provider (video models through muapi.ai) is in the studio once its adapter file exists. */
export const seedanceApplied = (dir) => existsSync(path.join(dir, "src", "server", "providers", "seedance.ts"));

/** Applies patches/open-higgsfield-seedance.patch on top of the embed patch. Returns "applied", "already", "skipped" (no patch file here) or an error text. */
export function applySeedancePatch(root, dir) {
  if (seedanceApplied(dir)) return "already";
  const file = path.join(root, SEEDANCE_PATCH);
  if (!existsSync(file)) return "skipped";
  if (!patchApplied(dir)) return "The Cluvex changes must be applied before the Seedance provider.";
  const r = spawnSync("git", ["apply", "--whitespace=nowarn", file], { cwd: dir, encoding: "utf8" });
  return r.status === 0 ? "applied" : `git apply failed: ${(r.stderr || r.stdout || "").trim()}`;
}

/** The fix for a picture sent to video while the chosen model takes none is in the studio once its marker comment is in the command bar. */
export const incomingImageApplied = (dir) => {
  const file = path.join(dir, "src", "features", "studio", "components", "command-bar", "CommandBar.tsx");
  try { return readFileSync(file, "utf8").includes("cluvex:incoming-image"); } catch { return false; }
};

/** Applies patches/open-higgsfield-incoming-image.patch: a picture sent to video switches to a video model that takes pictures. Returns "applied", "already", "skipped" or an error text. */
export function applyIncomingImagePatch(root, dir) {
  if (incomingImageApplied(dir)) return "already";
  const file = path.join(root, INCOMING_IMAGE_PATCH);
  if (!existsSync(file)) return "skipped";
  const r = spawnSync("git", ["apply", "--whitespace=nowarn", file], { cwd: dir, encoding: "utf8" });
  return r.status === 0 ? "applied" : `git apply failed: ${(r.stderr || r.stdout || "").trim()}`;
}

/** The duration list is a dropdown in the studio once its marker comment is in DurationPill. */
export const durationDropdownApplied = (dir) => {
  try { return readFileSync(path.join(dir, "src", "features", "studio", "components", "command-bar", "DurationPill.tsx"), "utf8").includes("cluvex:duration-dropdown"); } catch { return false; }
};

/** Applies patches/open-higgsfield-duration-dropdown.patch. Returns "applied", "already", "skipped" or an error text. */
export function applyDurationDropdownPatch(root, dir) {
  if (durationDropdownApplied(dir)) return "already";
  const file = path.join(root, DURATION_PATCH);
  if (!existsSync(file)) return "skipped";
  const r = spawnSync("git", ["apply", "--whitespace=nowarn", file], { cwd: dir, encoding: "utf8" });
  return r.status === 0 ? "applied" : `git apply failed: ${(r.stderr || r.stdout || "").trim()}`;
}

export function main() {
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const dir = path.join(root, "open-higgsfield");
  if (!existsSync(path.join(dir, "package.json"))) {
    console.error("The studio is not here yet. Clone it next to Cluvex, then run this again:\n  git clone https://github.com/TechBeme/open-higgsfield open-higgsfield");
    process.exit(1);
  }
  const patched = applyPatch(root, dir);
  if (patched !== "already" && patched !== "applied") { console.error(patched); process.exit(1); }
  if (patched === "applied") console.log("Applied the Cluvex changes to the studio.");
  // Seedance is an addition: if it cannot be applied the studio still starts, without it.
  const seedance = applySeedancePatch(root, dir);
  if (seedance === "applied") console.log("Added the Seedance provider to the studio.");
  else if (seedance !== "already" && seedance !== "skipped") console.warn(`Seedance was not added: ${seedance}`);
  // A small fix on top: if it cannot be applied the studio still starts, without it.
  const incoming = applyIncomingImagePatch(root, dir);
  if (incoming === "applied") console.log("Added the picture-to-video fix to the studio.");
  else if (incoming !== "already" && incoming !== "skipped") console.warn(`The picture-to-video fix was not added: ${incoming}`);
  const duration = applyDurationDropdownPatch(root, dir);
  if (duration === "applied") console.log("Made the duration list a dropdown in the studio.");
  else if (duration !== "already" && duration !== "skipped") console.warn(`The duration dropdown was not added: ${duration}`);
  if (!existsSync(path.join(dir, "node_modules"))) {
    console.log("Installing the studio's packages (first run only)...");
    const r = spawnSync("npm install", { cwd: dir, stdio: "inherit", shell: true });
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
  const envFile = path.join(dir, ".env.local");
  const out = withEncryptionKey(existsSync(envFile) ? readFileSync(envFile, "utf8") : "");
  if (out.added) { writeFileSync(envFile, out.text, { mode: 0o600 }); console.log("Made the studio's encryption key (kept in open-higgsfield/.env.local). Keep a backup of that file: saved provider keys cannot be read without it."); }
  const token = readOrMakeToken(dir);
  const port = studioPort();
  // The studio is its own Next.js app: it must not inherit Cluvex's dev-server settings. TURBOPACK=1 clashes with --webpack ("Multiple bundler flags set", which made
  // every start and build exit at once), a non-standard NODE_ENV breaks its build, and a DATABASE_URL meant for Cluvex fails its local-storage startup check.
  const env = { ...process.env, ...studioEnv(token) };
  for (const k of ["TURBOPACK", "TURBOPACK_DEV", "NODE_ENV", "DATABASE_URL"]) delete env[k];
  // Kie AI: the studio connects to it by itself when KIE_API_KEY is in its environment, which gives it every Kie image and video model. When the studio is started
  // from a terminal (npm run higgsfield) Cluvex's .env.local was not loaded, so the key is read from there (only that one setting; the value is never printed).
  if (!env.KIE_API_KEY?.trim()) {
    for (const f of [".env.local", ".env"]) {
      const file = path.join(root, f);
      const key = existsSync(file) ? kieKeyFromEnvText(readFileSync(file, "utf8")) : "";
      if (key) { env.KIE_API_KEY = key; break; }
    }
  }
  console.log(env.KIE_API_KEY?.trim() ? "Kie AI key found: the studio will offer the Kie AI models." : "No KIE_API_KEY found in Cluvex's .env.local: add it there, or connect Kie AI on the studio's Providers page.");
  const dev = process.env.HIGGSFIELD_DEV === "1";

  if (!dev) {
    // A production build: no compiling on the first visit, no page reloads, a small download. It is built once, and again when the base path or the Cluvex patch changes.
    const stamp = `${STUDIO_BASE}|${patchHash(root)}|${STUDIO_REVISION}`;
    const mark = path.join(dir, BUILD_MARK);
    if (!existsSync(path.join(dir, ".next", "BUILD_ID")) || !existsSync(mark) || readFileSync(mark, "utf8").trim() !== stamp) {
      console.log("Building the studio (first run, and after an update; takes a few minutes)...");
      rmSync(path.join(dir, ".next"), { recursive: true, force: true });
      const r = spawnSync("npm run build -- --webpack", { cwd: dir, stdio: "inherit", shell: true, env });
      if (r.status !== 0) { console.error("The studio could not be built."); process.exit(r.status ?? 1); }
      writeFileSync(mark, `${stamp}
`);
    }
    Object.assign(env, productionSettings(process.env, port, dir));
  } else {
    // Development mode (HIGGSFIELD_DEV=1): the base path is compiled in, so a changed one needs a fresh cache.
    const mark = path.join(dir, BASE_MARK);
    if (!existsSync(mark) || readFileSync(mark, "utf8").trim() !== STUDIO_BASE) { rmSync(path.join(dir, ".next"), { recursive: true, force: true }); writeFileSync(mark, `${STUDIO_BASE}
`); }
  }

  console.log(`Starting the studio at http://localhost:${port}${STUDIO_BASE} ${dev ? "(development mode) " : ""}... (Ctrl+C to stop)`);
  // Webpack, not Turbopack, in development: the studio reads and writes its own data files with paths worked out at run time, and under Turbopack that made `next dev` rebuild and
  // reload the page again and again. One command string (the port is a checked number): passing an argument list together with a shell is deprecated in Node.
  // Its Next.js stops once on its first start to print a notice and works when the same command is run again: one retry if it exits early.
  const command = dev ? `npm run dev -- --port ${port} --hostname localhost --webpack` : `npm run start -- --port ${port} --hostname localhost`;
  let current;
  const run = (attempt) => {
    const startedAt = Date.now();
    current = spawn(command, { cwd: dir, stdio: "inherit", shell: true, env });
    current.on("exit", (code) => {
      if (code && attempt < 2 && Date.now() - startedAt < 120_000) { console.log("The studio stopped while starting. Starting it once more..."); run(attempt + 1); return; }
      process.exit(code ?? 0);
    });
  };
  run(1);
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => current?.kill(sig));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
