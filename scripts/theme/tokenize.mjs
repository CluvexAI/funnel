// Phase 6.1 codemod: replace hard-coded colours in the console's styling with CSS variables, changing nothing on screen.
//
//   node scripts/theme/tokenize.mjs            dry run: report what would change
//   node scripts/theme/tokenize.mjs --apply    rewrite the files
//   node scripts/theme/tokenize.mjs --verbose  also list skipped lines and unmapped colours
//
// Rules (all chosen so the result renders identically):
//  * only .tsx / .css files in the console scope. .ts files hold colour DATA (lane colours, node colours, presets that
//    users pick and that get stored), which must stay literal.
//  * "#rrggbb" -> var(--token) using lib/theme/palette.json; "rgba(r,g,b,a)" -> color-mix(in srgb, var(--token) a%, transparent),
//    which resolves to exactly the same rgba.
//  * a colour with no token in the palette is left alone and reported (never guessed).
//  * lines that must keep real hex are skipped: <input type="color">, a list of preset swatches, and hex used as a form
//    field's value (value="#ec4899").
//  * "${colour}22" (hex alpha glued onto a colour) is rewritten as color-mix(), because that idiom breaks with var().
//  * app/globals.css is only touched below the token definitions.
//
// The codemod is idempotent: running it again after --apply changes nothing.

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const APPLY = process.argv.includes("--apply");
const VERBOSE = process.argv.includes("--verbose");

export const SCOPE = [
  "src/app/(console)", "src/components/pipeline", "src/components/booking", "src/components/ai-ads", "src/components/automation",
  "src/components/reselling", "src/components/payments", "src/components/nav", "src/components/content-studio",
];
const EXTRA_FILES = ["src/app/globals.css"];

const palette = JSON.parse(readFileSync("src/lib/theme/palette.json", "utf8"));
const hexToToken = new Map();
for (const [name, hex] of Object.entries(palette.tokens)) if (!hexToToken.has(hex.toLowerCase())) hexToToken.set(hex.toLowerCase(), `var(--${name})`);
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",");
const rgbToToken = new Map();
for (const [hex, token] of hexToToken) if (!rgbToToken.has(rgbOf(hex))) rgbToToken.set(rgbOf(hex), token);
for (const [rgb, token] of Object.entries(palette.semantic.rgbBase)) rgbToToken.set(rgb, token);
const semanticHex = new Map(Object.entries(palette.semantic.hex));
const semanticRgba = new Map(Object.entries(palette.semantic.rgba));

const HEX = /#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g;
const RGBA = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/g;
const ALPHA_SUFFIX = /\$\{([^{}]+)\}([0-9a-fA-F]{2})(?![0-9a-zA-Z])/g;
/** A hex that is the VALUE of a form field (value="#ec4899") is data, not styling: hide it from the conversion. */
const FORM_VALUE = /\b(?:defaultValue|value)=\{?["']#[0-9a-fA-F]{3,8}["']\}?/g;
const MARK = "\u0001";

const expand = (h) => (h.length === 4 ? `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}` : h).toLowerCase();
const pct = (a) => `${+(a * 100).toFixed(4)}%`;
const alphaMix = (token, a) => (a >= 1 ? token : `color-mix(in srgb, ${token} ${pct(a)}, transparent)`);

const stats = { files: 0, changedFiles: 0, replaced: 0, alphaSuffix: [], unmapped: new Map(), skipped: [], perToken: new Map() };

/** Lines that hold colour DATA (a list of preset swatches that gets saved or compared) stay literal. */
function skipLine(line) {
  if (/type=["']color["']/.test(line)) return "colour input";
  if (/\[\s*["']#[0-9a-fA-F]{3,8}["']\s*,\s*["']#[0-9a-fA-F]{3,8}["']/.test(line)) return "preset / swatch list";
  return null;
}

function convertLine(line, file) {
  const held = [];
  let out = line.replace(FORM_VALUE, (m) => { held.push(m); return `${MARK}${held.length - 1}${MARK}`; });

  // rgba() first so its numbers are not mistaken for anything else.
  out = out.replace(RGBA, (whole, r, g, b, a) => {
    const alpha = a === undefined ? 1 : parseFloat(a);
    const exact = semanticRgba.get(`rgba(${r},${g},${b},${alpha})`);
    const token = exact ?? rgbToToken.get(`${r},${g},${b}`);
    if (!token) { stats.unmapped.set(whole, (stats.unmapped.get(whole) ?? 0) + 1); return whole; }
    stats.replaced++;
    stats.perToken.set(token, (stats.perToken.get(token) ?? 0) + 1);
    return exact ?? alphaMix(token, alpha);
  });

  out = out.replace(HEX, (whole) => {
    if (whole.length === 9) {
      const base = `#${whole.slice(1, 7).toLowerCase()}`;
      const token = semanticHex.get(base) ?? hexToToken.get(base);
      if (!token) { stats.unmapped.set(whole, (stats.unmapped.get(whole) ?? 0) + 1); return whole; }
      stats.replaced++;
      return alphaMix(token, parseInt(whole.slice(7, 9), 16) / 255);
    }
    const h = expand(whole);
    const token = semanticHex.get(h) ?? hexToToken.get(h);
    if (!token) { stats.unmapped.set(whole, (stats.unmapped.get(whole) ?? 0) + 1); return whole; }
    stats.replaced++;
    stats.perToken.set(token, (stats.perToken.get(token) ?? 0) + 1);
    return token;
  });

  out = out.replace(ALPHA_SUFFIX, (_whole, expr, aa) => {
    stats.alphaSuffix.push(`${relative(".", file)}: \${${expr}}${aa}`);
    return `color-mix(in srgb, \${${expr}} ${+((parseInt(aa, 16) / 255) * 100).toFixed(4)}%, transparent)`;
  });

  return out.replace(new RegExp(`${MARK}(\\d+)${MARK}`, "g"), (_, i) => held[+i]);
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (name !== "__tests__" && name !== "node_modules") yield* walk(p); }
    else if (/\.(tsx|css)$/.test(name)) yield p;
  }
}

const interesting = (line) => {
  HEX.lastIndex = 0;
  ALPHA_SUFFIX.lastIndex = 0;
  const hit = HEX.test(line) || /rgba?\(/.test(line) || ALPHA_SUFFIX.test(line);
  HEX.lastIndex = 0;
  ALPHA_SUFFIX.lastIndex = 0;
  return hit;
};

const files = [...SCOPE.flatMap((d) => [...walk(d)]), ...EXTRA_FILES];
for (const file of files) {
  stats.files++;
  const lines = readFileSync(file, "utf8").split("\n");
  // globals.css: leave the token definitions (everything up to the Tailwind theme block) exactly as written.
  const firstLine = file.endsWith("globals.css") ? lines.findIndex((l) => l.includes("Tailwind v4 theme")) : 0;
  let changed = false;
  const next = lines.map((line, i) => {
    if (i < firstLine || !interesting(line)) return line;
    const why = skipLine(line);
    if (why) { stats.skipped.push(`${relative(".", file)}:${i + 1} (${why})`); return line; }
    const out = convertLine(line, file);
    if (out !== line) changed = true;
    return out;
  });
  if (changed) {
    stats.changedFiles++;
    if (APPLY) writeFileSync(file, next.join("\n"));
  }
}

console.log(`${APPLY ? "applied" : "dry run"}: ${stats.replaced} colours -> variables in ${stats.changedFiles}/${stats.files} files`);
console.log(`${stats.alphaSuffix.length} glued-on alpha suffixes rewritten as color-mix()`);
console.log(`skipped ${stats.skipped.length} lines (kept as real hex), ${stats.unmapped.size} distinct colours without a token (left alone)`);
if (VERBOSE) {
  console.log("\nAlpha suffixes:\n  " + stats.alphaSuffix.join("\n  "));
  console.log("\nSkipped lines:\n  " + stats.skipped.join("\n  "));
  console.log("\nNo token for:\n  " + [...stats.unmapped].map(([c, n]) => `${c} x${n}`).join("\n  "));
}
