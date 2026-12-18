// AI Meeting, Cluvex room: how a line is prepared for a browser's own voice. Pure text helpers, used by the room page (and tested on their own).

/** The language to speak a line in. A fixed English line (such as "I will now show you …") read by a Hindi voice comes out silent, so text written mostly in the Latin alphabet gets an English voice. */
export function langOfText(text: string, fallback: string): string {
  let latin = 0, other = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    if (c < 0x250) { if (/[A-Za-z]/.test(ch)) latin++; } else if (c >= 0x370) other++;
  }
  if (latin + other === 0) return fallback;
  return latin >= other * 4 && !fallback.toLowerCase().startsWith("en") ? "en-IN" : fallback;
}

/** A line as pieces of at most ~180 characters (a very long sentence is cut at spaces), because browsers stop reading long text part way. */
export function sentencePieces(text: string): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const parts = clean.match(/[^.?!।॥]+[.?!।॥]*\s*/g) ?? [clean];
  const out: string[] = [];
  for (const part of parts) {
    const t = part.trim();
    if (!t) continue;
    if (out.length && (out[out.length - 1] + " " + t).length <= 180) out[out.length - 1] += " " + t;
    else out.push(t);
  }
  return out.flatMap((t) => (t.length <= 260 ? [t] : (t.match(/.{1,240}(\s|$)/g) ?? [t]).map((x) => x.trim()).filter(Boolean)));
}
