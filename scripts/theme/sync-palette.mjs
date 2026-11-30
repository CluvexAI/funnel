// Writes the palette primitives from lib/theme/palette.json into app/globals.css (between the palette markers).
//   node scripts/theme/sync-palette.mjs          write
//   node scripts/theme/sync-palette.mjs --check  exit 1 if globals.css is out of date
import { readFileSync, writeFileSync } from "node:fs";

const palette = JSON.parse(readFileSync("src/lib/theme/palette.json", "utf8"));
const css = readFileSync("src/app/globals.css", "utf8");
const nl = css.includes("\r\n") ? "\r\n" : "\n"; // keep the file's own line endings
const BEGIN = "/* palette:begin */";
const END = "/* palette:end */";

const start = css.indexOf(BEGIN);
const stop = css.indexOf(END);
if (start < 0 || stop < start) {
  console.error(`app/globals.css needs a ${BEGIN} ... ${END} block inside :root`);
  process.exit(2);
}

const lines = Object.entries(palette.tokens).map(([name, hex]) => `  --${name}: ${hex};`);
const next = css.slice(0, start) + BEGIN + nl + lines.join(nl) + nl + "  " + END + css.slice(stop + END.length);

if (process.argv.includes("--check")) {
  if (next !== css) {
    console.error("app/globals.css palette block is out of date: run node scripts/theme/sync-palette.mjs");
    process.exit(1);
  }
  console.log("palette block is up to date");
} else {
  writeFileSync("src/app/globals.css", next);
  console.log(`wrote ${lines.length} palette tokens to app/globals.css`);
}
