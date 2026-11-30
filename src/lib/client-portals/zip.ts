// Minimal, dependency-free ZIP writer/reader. The Android Studio project the
// owner downloads is a handful of small text files plus one binary (the Gradle
// wrapper jar), so deflate + CRC32 is the entire format we need. The reader
// backs the Android build pipeline: unpacking SDK archives and re-packing APKs.

import { deflateRawSync, inflateRawSync } from "node:zlib";

export interface ZipEntry {
  /** Path inside the archive — always forward slashes. */
  path: string;
  content: Buffer | string;
  /** Preserve the executable bit (the `gradlew` script). */
  executable?: boolean;
  /** Force the stored (uncompressed) method — APKs keep resources.arsc raw. */
  stored?: boolean;
}

/** Fixed DOS timestamp so the same inputs always produce byte-identical archives. */
const DOS_TIME = 0; // 00:00:00
const DOS_DATE = ((2024 - 1980) << 9) | (1 << 5) | 1; // 2024-01-01

/** UTF-8 file names flag — harmless for ASCII, required if a slug ever isn't. */
const FLAG_UTF8 = 0x0800;

const CRC_TABLE = ((): Uint32Array => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Build a complete ZIP archive in memory.
 *
 * Entries are deflated only when that actually shrinks them — stored entries
 * (already-compressed jars, PNGs) stay verbatim, which keeps the archive valid
 * and avoids ballooning in size.
 */
export function createZip(entries: ZipEntry[]): Buffer {
  if (entries.length > 0xffff) throw new Error("Too many entries for a ZIP64-less archive");

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.path, "utf8");
    const raw = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content, "utf8");
    const crc = crc32(raw);

    const deflated = deflateRawSync(raw, { level: 9 });
    const useDeflate = !entry.stored && deflated.length < raw.length;
    const body = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;

    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0); // local file header signature
    local.writeUInt16LE(20, 4); // version needed to extract (2.0)
    local.writeUInt16LE(FLAG_UTF8, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28); // extra field length
    name.copy(local, 30);

    // Unix mode lives in the high word of the external attributes; "version made
    // by" carries 3 (UNIX) in its high byte so unzip actually honours it.
    const mode = entry.executable ? 0o100755 : 0o100644;
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0); // central directory header signature
    central.writeUInt16LE((3 << 8) | 20, 4); // version made by: UNIX, 2.0
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(FLAG_UTF8, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30); // extra
    central.writeUInt16LE(0, 32); // comment
    central.writeUInt16LE(0, 34); // disk number start
    central.writeUInt16LE(0, 36); // internal attributes
    central.writeUInt32LE((mode << 16) >>> 0, 38); // external attributes
    central.writeUInt32LE(offset, 42); // local header offset
    name.copy(central, 46);

    localParts.push(local, body);
    centralParts.push(central);
    offset += local.length + body.length;
  }

  const centralDir = Buffer.concat(centralParts);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // end of central directory signature
  eocd.writeUInt16LE(0, 4); // this disk
  eocd.writeUInt16LE(0, 6); // disk with central directory
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16); // central directory offset
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, centralDir, eocd]);
}

export interface ZipFileEntry {
  path: string;
  content: Buffer;
}

/**
 * Read a ZIP archive into memory. Supports the two methods that appear in the
 * SDK archives and APKs this project handles: stored (0) and deflate (8).
 * Directory entries (trailing "/") are skipped.
 */
export function extractZip(zip: Buffer): ZipFileEntry[] {
  // Locate the end-of-central-directory record (no comment → fixed 22 bytes
  // from the end is enough for everything we generate and download).
  let eocd = -1;
  for (let i = zip.length - 22; i >= 0; i -= 1) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a ZIP archive (no end-of-central-directory)");

  const count = zip.readUInt16LE(eocd + 10);
  let ptr = zip.readUInt32LE(eocd + 16);
  const out: ZipFileEntry[] = [];

  for (let i = 0; i < count; i += 1) {
    if (zip.readUInt32LE(ptr) !== 0x02014b50) throw new Error("Corrupt central directory");
    const method = zip.readUInt16LE(ptr + 10);
    const crc = zip.readUInt32LE(ptr + 16);
    const compressedSize = zip.readUInt32LE(ptr + 20);
    const nameLen = zip.readUInt16LE(ptr + 28);
    const extraLen = zip.readUInt16LE(ptr + 30);
    const commentLen = zip.readUInt16LE(ptr + 32);
    const localOffset = zip.readUInt32LE(ptr + 42);
    const name = zip.toString("utf8", ptr + 46, ptr + 46 + nameLen);
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith("/")) continue; // directory

    if (zip.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`Corrupt local header for ${name}`);
    const localNameLen = zip.readUInt16LE(localOffset + 26);
    const localExtraLen = zip.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = zip.subarray(dataStart, dataStart + compressedSize);

    let content: Buffer;
    if (method === 0) content = Buffer.from(raw);
    else if (method === 8) content = inflateRawSync(raw);
    else throw new Error(`Unsupported compression method ${method} for ${name}`);

    if (crc32(content) !== crc) throw new Error(`CRC mismatch for ${name}`);
    out.push({ path: name, content });
  }
  return out;
}
