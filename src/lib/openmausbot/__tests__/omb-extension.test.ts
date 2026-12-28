// The script that puts the GMB Everywhere extension into the OpenMausBot browser: reading a Chrome extension file, unpacking it safely, and removing the welcome tab.

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";

const SCRIPT = ["..", "..", "..", "..", "scripts", "omb-extension.mjs"].join("/");
const load = async () => (await import(/* @vite-ignore */ new URL(SCRIPT, import.meta.url).href)) as { crxZip: (b: Buffer) => Buffer; unzipTo: (z: Buffer, d: string) => string[]; patchWelcomeTab: (s: string) => string | null };

/** A ZIP with the given files (stored or deflated). */
function makeZip(files: Record<string, string>, deflate = false): Buffer {
  const parts: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), data = deflate ? deflateRawSync(raw) : raw, n = Buffer.from(name), crc = crc32(raw);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(deflate ? 8 : 0, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(deflate ? 8 : 0, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(offset, 42);
    parts.push(lh, n, data); central.push(Buffer.concat([ch, n])); offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length, 8); end.writeUInt16LE(central.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}
const crx3 = (zip: Buffer) => { const h = Buffer.alloc(12); h.write("Cr24", 0, "latin1"); h.writeUInt32LE(3, 4); h.writeUInt32LE(5, 8); return Buffer.concat([h, Buffer.from("12345"), zip]); };

describe("reading and unpacking a Chrome extension file", () => {
  it("finds the ZIP inside a CRX (version 3 and 2) and unpacks stored and compressed files", async () => {
    const { crxZip, unzipTo } = await load();
    const zip = makeZip({ "manifest.json": '{"name":"X"}', "dist/content.js": "a".repeat(500) }, true);
    expect(crxZip(crx3(zip)).equals(zip)).toBe(true);
    const h2 = Buffer.alloc(16); h2.write("Cr24", 0, "latin1"); h2.writeUInt32LE(2, 4); h2.writeUInt32LE(3, 8); h2.writeUInt32LE(2, 12);
    expect(crxZip(Buffer.concat([h2, Buffer.from("abcde"), zip])).equals(zip)).toBe(true);
    const dir = mkdtempSync(join(tmpdir(), "ext-"));
    expect(unzipTo(zip, dir).sort()).toEqual(["dist\\content.js", "manifest.json"].map((f) => f.replace("\\", process.platform === "win32" ? "\\" : "/")).sort());
    expect(readFileSync(join(dir, "manifest.json"), "utf8")).toBe('{"name":"X"}');
    expect(readFileSync(join(dir, "dist", "content.js"), "utf8")).toBe("a".repeat(500));
    const dir2 = mkdtempSync(join(tmpdir(), "ext-"));
    unzipTo(makeZip({ "manifest.json": "{}" }), dir2);
    expect(readFileSync(join(dir2, "manifest.json"), "utf8")).toBe("{}");
  });
  it("refuses a file that is not an extension, an unknown version and a damaged archive", async () => {
    const { crxZip, unzipTo } = await load();
    expect(() => crxZip(Buffer.from("not an extension at all"))).toThrow(/not a Chrome extension/);
    const h = Buffer.alloc(16); h.write("Cr24", 0, "latin1"); h.writeUInt32LE(9, 4);
    expect(() => crxZip(h)).toThrow(/Unsupported/);
    expect(() => unzipTo(Buffer.from("garbage garbage garbage garbage"), mkdtempSync(join(tmpdir(), "ext-")))).toThrow(/damaged/);
  });
  it("stops on a file name that would land outside the folder", async () => {
    const { unzipTo } = await load();
    const dir = mkdtempSync(join(tmpdir(), "ext-"));
    expect(() => unzipTo(makeZip({ "../evil.txt": "x" }), dir)).toThrow(/unsafe path/);
    expect(() => unzipTo(makeZip({ "a/../../evil.txt": "x" }), dir)).toThrow(/unsafe path/);
  });
});

describe("removing the welcome tab", () => {
  const worker = (eol: string) => ["chrome.runtime.onInstalled.addListener(function (details) {", "  if (details.reason == \"install\") {", "    chrome.tabs.create({", "      url: \"https://www.google.com/maps/search/dentist%20nearby\",", "      active: true,", "    });", "  }", "  return;", "});", "chrome.action.onClicked.addListener((tab) => {", "  chrome.tabs.create({ url: \"https://www.google.com/maps/search/dentist%20nearby\" });", "});"].join(eol);
  it("removes the first-run tab and leaves the toolbar button's alone, with either kind of line ending", async () => {
    const { patchWelcomeTab } = await load();
    for (const eol of ["\n", "\r\n"]) {
      const out = patchWelcomeTab(worker(eol))!;
      expect(out).not.toContain("active: true");
      expect(out).toContain("removed by Cluvex");
      expect(out).toContain('chrome.tabs.create({ url: "https://www.google.com/maps/search/dentist%20nearby" });'); // the toolbar button
      expect(out).toContain("chrome.runtime.onInstalled.addListener");
    }
  });
  it("changes nothing when the code is not what it expects", async () => {
    const { patchWelcomeTab } = await load();
    expect(patchWelcomeTab("chrome.runtime.onInstalled.addListener(() => {});")).toBeNull();
    expect(patchWelcomeTab('chrome.tabs.create({ url: "https://example.com", active: true });')).toBeNull();
  });
});
