// Minimal QR Code encoder (ISO/IEC 18004), byte mode, error-correction M (falls back to L when the text needs the room),
// versions 1-10 (up to 213 bytes at M / 271 at L). Enough for an otpauth:// link. No dependencies, runs in the browser.

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

const gfMul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]]);

function rsGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: number[], ecLen: number): number[] {
  const gen = rsGenerator(ecLen);
  const rem = new Array<number>(ecLen).fill(0);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.shift();
    rem.push(0);
    for (let i = 0; i < ecLen; i++) rem[i] ^= gfMul(gen[i + 1], factor);
  }
  return rem;
}

type Level = "L" | "M";
// [ecCodewordsPerBlock, [[blockCount, dataCodewordsPerBlock], ...]] for versions 1..10.
const BLOCKS: Record<Level, Array<[number, Array<[number, number]>]>> = {
  M: [
    [10, [[1, 16]]], [16, [[1, 28]]], [26, [[1, 44]]], [18, [[2, 32]]], [24, [[2, 43]]],
    [16, [[4, 27]]], [18, [[4, 31]]], [22, [[2, 38], [2, 39]]], [22, [[3, 36], [2, 37]]], [26, [[4, 43], [1, 44]]],
  ],
  L: [
    [7, [[1, 19]]], [10, [[1, 34]]], [15, [[1, 55]]], [20, [[1, 80]]], [26, [[1, 108]]],
    [18, [[2, 68]]], [20, [[2, 78]]], [24, [[2, 97]]], [30, [[2, 116]]], [18, [[2, 68], [2, 69]]],
  ],
};
const ALIGN: number[][] = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const FORMAT_BITS: Record<Level, number> = { L: 1, M: 0 };

const dataCodewords = (v: number, l: Level) => BLOCKS[l][v - 1][1].reduce((n, [c, d]) => n + c * d, 0);
const countBits = (v: number) => (v < 10 ? 8 : 16);

function pickVersion(len: number): { version: number; level: Level } {
  for (const level of ["M", "L"] as Level[]) {
    for (let v = 1; v <= 10; v++) {
      if (4 + countBits(v) + len * 8 <= dataCodewords(v, level) * 8) return { version: v, level };
    }
  }
  throw new Error("Text is too long for the QR code.");
}

function bchBits(value: number, poly: number, bits: number): number {
  let rem = value;
  for (let i = 0; i < bits; i++) rem = (rem << 1) ^ ((rem >>> (bits === 10 ? 9 : 11)) * poly);
  return rem;
}

const MASKS: Array<(r: number, c: number) => boolean> = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function penalty(m: boolean[][]): number {
  const n = m.length;
  let score = 0;
  const runScore = (line: boolean[]) => {
    let s = 0, run = 1;
    for (let i = 1; i <= line.length; i++) {
      if (i < line.length && line[i] === line[i - 1]) run++;
      else { if (run >= 5) s += 3 + (run - 5); run = 1; }
    }
    // finder-like 1:1:3:1:1 patterns with 4 light modules on a side
    const str = line.map((b) => (b ? "1" : "0")).join("");
    for (const pat of ["10111010000", "00001011101"]) {
      let from = 0;
      while ((from = str.indexOf(pat, from)) !== -1) { s += 40; from++; }
    }
    return s;
  };
  for (let i = 0; i < n; i++) {
    score += runScore(m[i]);
    score += runScore(m.map((row) => row[i]));
  }
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) {
    const v = m[r][c];
    if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
  }
  let dark = 0;
  for (const row of m) for (const b of row) if (b) dark++;
  score += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return score;
}

/** Returns the QR module grid (true = dark) WITHOUT the quiet zone. */
export function qrMatrix(text: string): boolean[][] {
  const bytes = Array.from(new TextEncoder().encode(text));
  const { version, level } = pickVersion(bytes.length);
  const size = 17 + 4 * version;

  // ── data bits ──
  const bits: number[] = [];
  const push = (value: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  push(0b0100, 4);
  push(bytes.length, countBits(version));
  bytes.forEach((b) => push(b, 8));
  const capBits = dataCodewords(version, level) * 8;
  push(0, Math.min(4, capBits - bits.length));
  while (bits.length % 8) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let pad = 0xec; data.length < dataCodewords(version, level); pad ^= 0xec ^ 0x11) data.push(pad);

  // ── blocks + error correction, interleaved ──
  const [ecLen, groups] = BLOCKS[level][version - 1];
  const blocks: { data: number[]; ec: number[] }[] = [];
  let pos = 0;
  for (const [count, len] of groups) {
    for (let i = 0; i < count; i++) {
      const d = data.slice(pos, pos + len);
      pos += len;
      blocks.push({ data: d, ec: rsRemainder(d, ecLen) });
    }
  }
  const stream: number[] = [];
  const maxData = Math.max(...blocks.map((b) => b.data.length));
  for (let i = 0; i < maxData; i++) for (const b of blocks) if (i < b.data.length) stream.push(b.data[i]);
  for (let i = 0; i < ecLen; i++) for (const b of blocks) stream.push(b.ec[i]);
  const streamBits: number[] = [];
  stream.forEach((cw) => { for (let i = 7; i >= 0; i--) streamBits.push((cw >>> i) & 1); });

  // ── function patterns ──
  const modules: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (r: number, c: number, dark: boolean) => { modules[r][c] = dark; reserved[r][c] = true; };

  const finder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) {
      const r = top + dr, c = left + dc;
      if (r < 0 || c < 0 || r >= size || c >= size) continue;
      const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const dark = inside && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
      set(r, c, dark);
    }
  };
  finder(0, 0); finder(0, size - 7); finder(size - 7, 0);

  for (let i = 8; i < size - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }

  const centers = ALIGN[version - 1];
  for (const cr of centers) for (const cc of centers) {
    if ((cr === 6 && cc === 6) || (cr === 6 && cc === size - 7) || (cr === size - 7 && cc === 6)) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      set(cr + dr, cc + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
  }

  // reserve format + version areas, dark module
  for (let i = 0; i < 9; i++) { reserved[8][i] = true; reserved[i][8] = true; }
  for (let i = 0; i < 8; i++) { reserved[8][size - 1 - i] = true; reserved[size - 1 - i][8] = true; }
  set(size - 8, 8, true);
  if (version >= 7) {
    for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { reserved[i][size - 11 + j] = true; reserved[size - 11 + j][i] = true; }
  }

  // ── place data (zig-zag from bottom-right, skipping the timing column) ──
  let bi = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let dc = 0; dc < 2; dc++) {
        const c = right - dc;
        if (reserved[r][c]) continue;
        modules[r][c] = bi < streamBits.length ? streamBits[bi++] === 1 : false;
      }
    }
  }

  // ── choose the mask with the lowest penalty ──
  const withMask = (mask: number): boolean[][] => {
    const m = modules.map((row) => row.slice());
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      if (!reserved[r][c] && MASKS[mask](r, c)) m[r][c] = !m[r][c];
    }
    // format info
    const fmtData = (FORMAT_BITS[level] << 3) | mask;
    const fmt = ((fmtData << 10) | bchBits(fmtData, 0x537, 10)) ^ 0x5412;
    const bit = (i: number) => ((fmt >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) m[i][8] = bit(i);
    m[7][8] = bit(6); m[8][8] = bit(7); m[8][7] = bit(8);
    for (let i = 9; i < 15; i++) m[8][14 - i] = bit(i);
    for (let i = 0; i < 8; i++) m[8][size - 1 - i] = bit(i);
    for (let i = 8; i < 15; i++) m[size - 15 + i][8] = bit(i);
    m[size - 8][8] = true;
    if (version >= 7) {
      const ver = (version << 12) | bchBits(version, 0x1f25, 12);
      for (let i = 0; i < 18; i++) {
        const b = ((ver >>> i) & 1) === 1;
        const a = Math.floor(i / 3), c = (i % 3) + size - 11;
        m[a][c] = b; m[c][a] = b;
      }
    }
    return m;
  };
  let best = withMask(0), bestScore = penalty(best);
  for (let mask = 1; mask < 8; mask++) {
    const cand = withMask(mask), s = penalty(cand);
    if (s < bestScore) { best = cand; bestScore = s; }
  }
  return best;
}
