// @vitest-environment jsdom
// HTML sanitizer for the Code widget (plan §10 custom-code safety).
import { describe, expect, it } from "vitest";
import { sanitizeHtml, sanitizeSvg } from "../sanitize";

describe("HTML sanitizer (plan §10)", () => {
  it("keeps safe markup and text", () => {
    expect(sanitizeHtml("<h3>Hi</h3><p>Text with <strong>bold</strong>.</p>")).toBe(
      "<h3>Hi</h3><p>Text with <strong>bold</strong>.</p>",
    );
  });

  it("removes scripts, styles and embeds entirely", () => {
    const out = sanitizeHtml("<p>ok</p><script>alert(1)</script><style>p{color:red}</style><iframe src='https://x.test'></iframe>");
    expect(out).toBe("<p>ok</p>");
    expect(out).not.toContain("alert");
  });

  it("strips event handlers and unsafe URL schemes", () => {
    const out = sanitizeHtml('<a href="javascript:alert(1)" onclick="evil()">x</a><img src="data:text/html,x" onerror="evil()" />');
    expect(out).not.toContain("javascript:");
    expect(out).not.toContain("onclick");
    expect(out).not.toContain("onerror");
    expect(out).not.toContain("data:text/html");
  });

  it("allows http/https/mailto links and forces rel on links", () => {
    const out = sanitizeHtml('<a href="https://example.com">go</a><a href="mailto:a@b.test">mail</a>');
    expect(out).toContain('href="https://example.com"');
    expect(out).toContain('href="mailto:a@b.test"');
    expect(out.match(/rel="noopener noreferrer"/g)).toHaveLength(2);
  });

  it("allows data: image sources but not data: markup", () => {
    const out = sanitizeHtml('<img src="data:image/png;base64,AAAA" alt="ok" />');
    expect(out).toContain("data:image/png;base64,AAAA");
  });

  it("unwraps unknown tags but keeps their text", () => {
    expect(sanitizeHtml("<custom-el>kept text</custom-el>")).toBe("kept text");
  });
});

describe("SVG sanitizer (plan §10)", () => {
  it("keeps drawing markup and presentation attributes", () => {
    const out = sanitizeSvg('<svg viewBox="0 0 10 10"><path d="M0 0 L10 10" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="5" cy="5" r="2" fill="red"/></svg>');
    expect(out).toContain('viewBox="0 0 10 10"');
    expect(out).toContain('d="M0 0 L10 10"');
    expect(out).toContain('stroke-width="2"');
    expect(out).toContain('fill="red"');
  });

  it("removes scripts, foreignObject, animation and external references", () => {
    const out = sanitizeSvg(
      '<svg><script>alert(1)</script><foreignObject><p>x</p></foreignObject><use href="https://evil.test/x.svg#a"/><animate onbegin="evil()" attributeName="x" to="1"/><path d="M0 0" onclick="evil()"/></svg>',
    );
    expect(out).toContain('d="M0 0"');
    expect(out).not.toContain("script");
    expect(out).not.toContain("foreignObject");
    expect(out).not.toContain("evil");
    expect(out).not.toContain("https://evil.test");
  });

  it("allows same-document fragment references only", () => {
    const out = sanitizeSvg('<svg><defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs><rect fill="url(#g)" href="#g"/><a href="https://x.test"><rect /></a></svg>');
    expect(out).toContain('fill="url(#g)"');
    expect(out).toContain('href="#g"');
    expect(out).toContain("linearGradient");
    expect(out).not.toContain("https://x.test");
  });
});
