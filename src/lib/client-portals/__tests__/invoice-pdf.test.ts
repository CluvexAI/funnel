import { describe, expect, it } from "vitest";
import { pagesToPdf } from "../invoice-render";

// A 1×1 JPEG is enough to exercise the PDF container (no canvas in node).
const JPEG_B64 = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==";
const fakePage = () => ({ width: 1240, height: 1754, toDataURL: () => `data:image/jpeg;base64,${JPEG_B64}` }) as unknown as HTMLCanvasElement;

describe("pagesToPdf", () => {
  it("writes a structurally valid multi-page PDF", async () => {
    const blob = pagesToPdf([fakePage(), fakePage()]);
    expect(blob.type).toBe("application/pdf");
    const text = new TextDecoder("latin1").decode(new Uint8Array(await blob.arrayBuffer()));
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("/Count 2");
    expect((text.match(/\/Type \/Page /g) ?? []).length).toBe(2);
    // every xref entry must point at "N 0 obj"
    const xrefAt = Number(/startxref\n(\d+)/.exec(text)?.[1]);
    expect(text.slice(xrefAt, xrefAt + 4)).toBe("xref");
    const entries = [...text.slice(xrefAt).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
    entries.forEach((off, i) => expect(text.slice(off, off + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
  });
});
