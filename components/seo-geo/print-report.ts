// Print or save as PDF: only the report, in colour. Printing the page itself prints the whole console (menu, top bar, buttons) and browsers drop background
// colours unless asked to keep them, which is what made the PDF plain and grey. So the report is copied into a hidden frame together with the page's own
// stylesheets, with "print backgrounds" switched on, and that frame is printed.

const FRAME_CSS = `
@page { size: A4; margin: 10mm; }
html, body { margin: 0; padding: 0; background: #fdf3df; }
*, *::before, *::after { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
.ps-noprint, .ps-btn, .ps-pick { display: none !important; }
.pa-page.ps-page { min-height: 0 !important; padding: 0 !important; border: 0 !important; }
.pa-card, .ps-bot, .ps-sbox, .pa-loss, .pa-contact { break-inside: avoid; page-break-inside: avoid; }
.ps-stage, .ps-phone, .ps-prow { break-inside: auto !important; overflow: visible !important; }
.pa-sec { break-after: avoid; page-break-after: avoid; }
.pa-scroll { overflow: visible !important; }
details > summary { list-style: none; }
`;

const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/** Prints the report element in a clean frame. Resolves when the print dialog has been opened (or the attempt was given up). */
export async function printReport(report: HTMLElement | null, title: string): Promise<boolean> {
  if (!report) return false;
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(frame);
  const doc = frame.contentDocument, win = frame.contentWindow;
  if (!doc || !win) { frame.remove(); return false; }

  // The page's own CSS (including the report's fonts and colours) and the font variables the report is drawn with.
  const css = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map((n) => n.outerHTML).join("\n");
  const cs = getComputedStyle(report);
  const vars = ["--pa-display", "--pa-body"].map((v) => { const x = cs.getPropertyValue(v).trim(); return x ? `${v}:${x}` : ""; }).filter(Boolean).join(";");
  const safeTitle = title.replace(/[<>&"]/g, " ");
  doc.open();
  doc.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${safeTitle}</title><base href="${location.origin}/">${css}<style>${FRAME_CSS}</style></head><body><div class="${report.className}" style="${vars}">${report.innerHTML}</div></body></html>`);
  doc.close();

  // Wait for the stylesheets and fonts, but never for long.
  const sheets = Array.from(doc.querySelectorAll('link[rel="stylesheet"]')) as HTMLLinkElement[];
  await Promise.race([
    Promise.all(sheets.map((l) => new Promise<void>((res) => { if (l.sheet) res(); else { l.addEventListener("load", () => res()); l.addEventListener("error", () => res()); } }))),
    wait(4000),
  ]);
  try { await Promise.race([doc.fonts?.ready ?? Promise.resolve(), wait(1500)]); } catch { /* fonts are a nicety */ }
  await wait(150);

  const done = () => window.setTimeout(() => frame.remove(), 500);
  win.addEventListener("afterprint", done, { once: true });
  window.setTimeout(done, 120_000); // never leave the frame behind
  try { win.focus(); win.print(); return true; } catch { frame.remove(); return false; }
}
