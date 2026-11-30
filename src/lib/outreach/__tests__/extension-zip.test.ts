// The downloadable extension: a valid .zip built from the extension folder, holding every file and nothing secret. No network.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildZip, crc32, extensionZip } from "../extension-zip";
import { EXTENSION_FILES } from "../extension-files.generated";

/** A small reader for the zip format the builder writes (stored entries), to check the file is well formed. */
function readZip(zip: Buffer): { name: string; data: Buffer; crc: number }[] {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(end).toBeGreaterThan(0);
  const count = zip.readUInt16LE(end + 10), centralAt = zip.readUInt32LE(end + 16);
  const out: { name: string; data: Buffer; crc: number }[] = [];
  let at = centralAt;
  for (let i = 0; i < count; i++) {
    expect(zip.readUInt32LE(at)).toBe(0x02014b50);
    const crc = zip.readUInt32LE(at + 16), size = zip.readUInt32LE(at + 20), nameLen = zip.readUInt16LE(at + 28), localAt = zip.readUInt32LE(at + 42);
    const name = zip.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    expect(zip.readUInt32LE(localAt)).toBe(0x04034b50);
    const lNameLen = zip.readUInt16LE(localAt + 26), start = localAt + 30 + lNameLen;
    out.push({ name, data: zip.subarray(start, start + size), crc });
    at += 46 + nameLen;
  }
  return out;
}

describe("the zip builder", () => {
  it("computes the standard CRC-32", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
    expect(crc32(Buffer.alloc(0))).toBe(0);
  });
  it("writes every file back out unchanged, with the right names, sizes and checksums", () => {
    const files = [{ name: "a/readme.txt", data: Buffer.from("hello") }, { name: "a/ünï.js", data: Buffer.from("console.log(1)") }, { name: "empty.txt", data: Buffer.alloc(0) }];
    const back = readZip(buildZip(files, new Date(2026, 10, 18, 10, 30, 20)));
    expect(back.map((f) => f.name)).toEqual(["a/readme.txt", "a/ünï.js", "empty.txt"]);
    for (let i = 0; i < files.length; i++) { expect(back[i].data.equals(files[i].data)).toBe(true); expect(back[i].crc).toBe(crc32(files[i].data)); }
  });
});

describe("the extension download", () => {
  it("contains the whole extension in one folder, and nothing that is not the extension", () => {
    const built = extensionZip()!;
    expect(built).not.toBeNull();
    const files = readZip(built.zip);
    const names = files.map((f) => f.name);
    for (const must of ["manifest.json", "popup.html", "popup.js", "background.js", "reader.js", "panel.js", "runner.js", "run.html", "run.js", "README.md"]) expect(names, must).toContain(`cluvex-prospect-finder/${must}`);
    expect(names.every((n) => n.startsWith("cluvex-prospect-finder/"))).toBe(true);
    expect(names.some((n) => /(^|\/)\.|node_modules|\.env|project\.json/i.test(n))).toBe(false);
    const manifest = JSON.parse(files.find((f) => f.name.endsWith("/manifest.json"))!.data.toString("utf8")) as { manifest_version: number; version: string };
    expect(manifest.manifest_version).toBe(3);
    expect(built.version).toBe(manifest.version);
    // no key or token is baked in
    expect(files.some((f) => /oc_[A-Za-z0-9_-]{20,}|INSFORGE_API_KEY|Bearer [A-Za-z0-9]/.test(f.data.toString("utf8").replace(/Bearer \$\{token\}/g, "")))).toBe(false);
  });
  it("says it isn't there when there are no files", () => {
    expect(extensionZip([])).toBeNull();
    expect(extensionZip([["popup.js", "x"]])).toBeNull(); // no manifest, no extension
  });
  it("the embedded copy is exactly what is in the extension folder (run `npm run extension:embed` if this fails)", () => {
    const dir = path.resolve(__dirname, "../../../../extensions/li-prospect-finder");
    const walk = (d: string, prefix = ""): string[] => readdirSync(d).sort().flatMap((n) => (n.startsWith(".") || n === "node_modules" ? [] : statSync(path.join(d, n)).isDirectory() ? walk(path.join(d, n), `${prefix}${n}/`) : [`${prefix}${n}`]));
    const onDisk = walk(dir);
    expect(EXTENSION_FILES.map(([n]) => n)).toEqual(onDisk);
    for (const [name, text] of EXTENSION_FILES) expect(text, name).toBe(readFileSync(path.join(dir, name), "utf8").replace(/\r\n/g, "\n")); // Windows checkouts may use CRLF
  });
});
