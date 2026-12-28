// npm run omb:extension [install|status] — puts the GMB Everywhere Chrome extension into the OpenMausBot browser that AI Audit uses.
// It downloads the extension from the Chrome Web Store's own update service (clients2.google.com), checks it, unpacks it into
// ~/.cluvex/openmausbot/extensions/gmb-everywhere (OPENMAUSBOT_STATE_DIR changes the folder) and removes the one thing that would get in the way of a browser nobody
// sits in front of: the first-run "welcome" tab the extension opens and makes the active page. Nothing else in the extension is changed.
// Cluvex's server passes the folder to OpenMausBot (see src/lib/openmausbot/supervisor.ts), for AI Audit's browser only.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { inflateRawSync } from "node:zlib";

const EXTENSIONS = {
  "gmb-everywhere": { id: "oibcaeeplepnjfjhokfcabnaafodppik", name: /GMB Everywhere/i, maker: "Upwards Company Inc. (gmbeverywhere.com)" },
};
const MAX_BYTES = 20 * 1024 * 1024;

export const stateDir = (env = process.env) => env.OPENMAUSBOT_STATE_DIR?.trim() || join(homedir(), ".cluvex", "openmausbot");

/** The ZIP inside a CRX (versions 2 and 3). */
export function crxZip(buf) {
  if (buf.length < 16 || buf.subarray(0, 4).toString("latin1") !== "Cr24") throw new Error("That is not a Chrome extension file.");
  const version = buf.readUInt32LE(4);
  const start = version === 3 ? 12 + buf.readUInt32LE(8) : version === 2 ? 16 + buf.readUInt32LE(8) + buf.readUInt32LE(12) : -1;
  if (start < 0 || start >= buf.length) throw new Error(`Unsupported extension file version (${version}).`);
  return buf.subarray(start);
}

/** Unpacks a ZIP into `dest`. A name that would land outside it (../ or an absolute path) stops everything. */
export function unzipTo(zip, dest) {
  let e = zip.length - 22;
  while (e >= 0 && zip.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error("The extension archive is damaged.");
  const count = zip.readUInt16LE(e + 10);
  let p = zip.readUInt32LE(e + 16);
  const root = resolve(dest);
  const files = [];
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error("The extension archive is damaged.");
    const method = zip.readUInt16LE(p + 10), csize = zip.readUInt32LE(p + 20), nlen = zip.readUInt16LE(p + 28), xlen = zip.readUInt16LE(p + 30), clen = zip.readUInt16LE(p + 32), off = zip.readUInt32LE(p + 42);
    const name = zip.subarray(p + 46, p + 46 + nlen).toString("utf8");
    p += 46 + nlen + xlen + clen;
    if (name.endsWith("/")) continue;
    const target = resolve(root, name);
    const rel = relative(root, target);
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new Error(`The extension archive has an unsafe path (${name}).`);
    const lh = off + 30 + zip.readUInt16LE(off + 26) + zip.readUInt16LE(off + 28);
    const raw = zip.subarray(lh, lh + csize);
    const data = method === 0 ? raw : method === 8 ? inflateRawSync(raw) : null;
    if (!data) throw new Error(`The extension archive uses an unsupported compression (${method}).`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data);
    files.push(rel);
  }
  return files;
}

/** Removes the first-run tab the extension opens when it is installed; false when the code is not what we expect (a newer version), and nothing is changed. */
export function patchWelcomeTab(source) {
  const re = /\r?\n[ \t]*chrome\.tabs\.create\(\{\s*url:\s*"https:\/\/www\.google\.com\/maps\/search\/dentist%20nearby",\s*active:\s*true,?\s*\}\);[ \t]*\r?\n/;
  if (!re.test(source)) return null;
  return source.replace(re, "\n    // (removed by Cluvex: the first-run welcome tab would take over the OpenMausBot browser)\n");
}

async function install(key, env = process.env) {
  const ext = EXTENSIONS[key];
  if (!ext) throw new Error(`Unknown extension "${key}". Use: ${Object.keys(EXTENSIONS).join(", ")}.`);
  const url = `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=159.0.0.0&acceptformat=crx2,crx3&x=${encodeURIComponent(`id=${ext.id}&uc`)}`;
  console.log(`Downloading ${key} (${ext.id}) from the Chrome Web Store ...`);
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`The Chrome Web Store answered ${res.status}.`);
  const final = new URL(res.url);
  if (!/(^|\.)(google\.com|googleusercontent\.com)$/.test(final.hostname)) throw new Error(`The download came from an unexpected host (${final.hostname}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new Error("The extension file is larger than expected.");
  const sha = createHash("sha256").update(buf).digest("hex");
  const dest = join(stateDir(env), "extensions", key);
  const tmp = `${dest}.new`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  try {
    unzipTo(crxZip(buf), tmp);
    const manifest = JSON.parse(readFileSync(join(tmp, "manifest.json"), "utf8"));
    if (!ext.name.test(String(manifest.name))) throw new Error(`The download is "${manifest.name}", not ${key}. Nothing was installed.`);
    let patched = false;
    const sw = manifest.background?.service_worker;
    if (sw && existsSync(join(tmp, sw))) {
      const next = patchWelcomeTab(readFileSync(join(tmp, sw), "utf8"));
      if (next) { writeFileSync(join(tmp, sw), next); patched = true; }
      else console.warn("Note: the extension's start-up code is not what this script expects, so its first-run welcome tab was NOT removed.");
    }
    writeFileSync(join(tmp, ".cluvex-installed.json"), JSON.stringify({ key, id: ext.id, name: manifest.name, version: manifest.version, sha256: sha, bytes: buf.length, welcomeTabRemoved: patched, at: new Date().toISOString() }, null, 2));
    rmSync(dest, { recursive: true, force: true });
    mkdirSync(dirname(dest), { recursive: true });
    const { renameSync } = await import("node:fs");
    renameSync(tmp, dest);
    console.log(`✓ ${manifest.name} ${manifest.version} installed (${(buf.length / 1024).toFixed(0)} KB, sha256 ${sha.slice(0, 16)}…, by ${ext.maker}).`);
    console.log(`  Folder: ${dest}${patched ? "\n  The first-run welcome tab was removed from this copy." : ""}`);
    console.log("  Restart OpenMausBot (Cluvex does it by itself within a minute of the next start) so its AI Audit browser loads it.");
  } catch (e) { rmSync(tmp, { recursive: true, force: true }); throw e; }
}

function status(env = process.env) {
  for (const key of Object.keys(EXTENSIONS)) {
    const f = join(stateDir(env), "extensions", key, ".cluvex-installed.json");
    if (!existsSync(f)) { console.log(`✗ ${key}: not installed. Run: npm run omb:extension`); continue; }
    const j = JSON.parse(readFileSync(f, "utf8"));
    console.log(`✓ ${key}: ${j.name} ${j.version}, installed ${j.at}${j.welcomeTabRemoved ? "" : " (welcome tab NOT removed)"}`);
  }
}

if (import.meta.url === new URL(process.argv[1], "file:///").href || process.argv[1]?.endsWith("omb-extension.mjs")) {
  const [action = "install", key = "gmb-everywhere"] = process.argv.slice(2);
  try {
    if (action === "status") status();
    else if (action === "install") await install(key);
    else { console.error("Use: install [name] | status"); process.exit(1); }
  } catch (e) { console.error(`✗ ${e instanceof Error ? e.message : e}`); process.exit(1); }
}
