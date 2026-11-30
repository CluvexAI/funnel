// The browser extension as a downloadable .zip, built on the server from the extension folder (no compression, so no library is needed).
// The person unzips it, opens chrome://extensions, turns on Developer mode and chooses Load unpacked. Nothing secret is in it: the server
// address and the capture token are typed into its popup and kept only in that browser.
import { EXTENSION_FILES } from "./extension-files.generated";


const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipFile { name: string; data: Buffer }

/** A .zip with every file stored as-is. Names use forward slashes and are written as UTF-8. */
export function buildZip(files: ZipFile[], when: Date = new Date()): Buffer {
  const dosTime = (when.getHours() << 11) | (when.getMinutes() << 5) | Math.floor(when.getSeconds() / 2);
  const dosDate = (Math.max(0, when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8);
    local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(f.data.length, 18); local.writeUInt32LE(f.data.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    locals.push(local, name, f.data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(0, 10);
    central.writeUInt16LE(dosTime, 12); central.writeUInt16LE(dosDate, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(f.data.length, 20); central.writeUInt32LE(f.data.length, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + f.data.length;
  }
  const centralBytes = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBytes.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBytes, end]);
}

/**
 * The extension's files as a zip, or null when there are none. They come from extension-files.generated.ts (a copy made by
 * `npm run extension:embed`), not from disk, so a download is instant and never makes the bundler scan the project.
 * The folder name inside the zip is cluvex-prospect-finder.
 */
export function extensionZip(source: readonly (readonly [string, string])[] = EXTENSION_FILES): { zip: Buffer; version: string } | null {
  const files = source.map(([rel, text]) => ({ name: `cluvex-prospect-finder/${rel}`, data: Buffer.from(text, "utf8") }));
  const manifest = files.find((f) => f.name === "cluvex-prospect-finder/manifest.json");
  if (!manifest) return null;
  let version = "";
  try { version = String((JSON.parse(manifest.data.toString("utf8")) as { version?: unknown }).version ?? ""); } catch { /* unnamed version */ }
  return { zip: buildZip(files), version: /^[0-9.]{1,20}$/.test(version) ? version : "" };
}
