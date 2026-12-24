// The preview inlines a project's own files and nothing else, and adds a content policy.

import { describe, expect, it } from "vitest";
import { assetRefs, buildPreview, dataUri, localPath, localRefs, MAX_ASSETS, PREVIEW_CSP, PREVIEW_SANDBOX } from "../preview";

const PAGE = `<!doctype html><html><head><title>x</title>
<link rel="stylesheet" href="./css/site.css?v=2">
<link rel="stylesheet" href="https://cdn.example.com/lib.css">
<link rel="icon" href="favicon.ico">
</head><body><script src="app.js"></script><script src="https://cdn.example.com/lib.js"></script><script src="../secret.js"></script></body></html>`;

describe("localPath", () => {
  it("accepts plain files inside the project, without query or ./", () => {
    expect(localPath("./css/site.css?v=2")).toBe("css/site.css");
    expect(localPath("app.js#x")).toBe("app.js");
    expect(localPath("/img/logo.svg")).toBe("img/logo.svg");
  });
  it("refuses addresses, data, anchors and anything that climbs out", () => {
    for (const bad of ["https://x.com/a.js", "//x.com/a.js", "data:text/css,a{}", "#top", "", "../a.js", "a/../../b.js", "a//b.js", "javascript:alert(1)", null]) {
      expect(localPath(bad as string | null), String(bad)).toBeNull();
    }
  });
});

describe("localRefs", () => {
  it("lists only the project's own stylesheets and scripts", () => {
    expect(localRefs(PAGE).sort()).toEqual(["app.js", "css/site.css"]);
  });
});

describe("buildPreview", () => {
  const files = { "css/site.css": "body{color:red}", "app.js": "document.title='hi'" };

  it("inlines local files, leaves outside addresses and missing files alone", () => {
    const out = buildPreview(PAGE, files);
    expect(out).toContain("<style>body{color:red}</style>");
    expect(out).toContain("<script>document.title='hi'</script>");
    expect(out).toContain('href="https://cdn.example.com/lib.css"');
    expect(out).toContain('src="https://cdn.example.com/lib.js"');
    expect(out).toContain('src="../secret.js"'); // refused path stays as written, and the policy blocks it
    expect(out).toContain('rel="icon"');
    expect(buildPreview(PAGE, {})).toContain('href="./css/site.css?v=2"');
  });

  it("puts the content policy first in the head", () => {
    const out = buildPreview(PAGE, files);
    expect(out).toContain(`<head><meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`);
    expect(PREVIEW_CSP).toContain("default-src 'none'");
    expect(PREVIEW_CSP).toContain("form-action 'none'");
    expect(buildPreview("<p>no head</p>", {})).toMatch(/^<meta http-equiv="Content-Security-Policy"/);
  });

  it("cannot be broken out of by a script or style that contains its own closing tag", () => {
    const out = buildPreview('<head><link rel="stylesheet" href="a.css"></head><script src="b.js"></script>', {
      "a.css": "a{}</style><img src=x onerror=alert(1)>",
      "b.js": "var s='</script><img src=x onerror=alert(1)>'",
    });
    // Only our own closing tags remain, and neither is followed by the injected markup
    expect(out.match(/<\/style>/g)).toHaveLength(1);
    expect(out.match(/<\/script>/g)).toHaveLength(1);
    expect(out).not.toMatch(/<\/style>\s*<img/);
    expect(out).not.toMatch(/<\/script>\s*<img/);
    expect(out).toContain("<\\/style><img");
    expect(out).toContain("<\\/script><img");
  });

  it("is shown without access to the Cluvex page", () => {
    expect(PREVIEW_SANDBOX).not.toContain("allow-same-origin");
    expect(PREVIEW_SANDBOX).not.toContain("allow-top-navigation");
    expect(PREVIEW_SANDBOX).not.toContain("allow-popups");
  });
});

describe("images and fonts in the console preview", () => {
  it("finds the local images and fonts a page and its stylesheets use, and nothing else", () => {
    const html = `<img src="img/logo.png"><img class="x" src='/hero.jpg'><img src="https://cdn.example.com/a.png"><img src="data:image/png;base64,AAAA"><img src="../up.png"><img src="notes.txt">`;
    const css = `body{background:url(img/bg.webp)} @font-face{src:url("fonts/a.woff2")} .x{background:url('//evil.com/x.png')} .y{background:url(secrets.env)}`;
    expect(assetRefs(html, css).sort()).toEqual(["fonts/a.woff2", "hero.jpg", "img/bg.webp", "img/logo.png"]);
  });

  it("makes data: addresses only for images and fonts, from valid base64", () => {
    expect(dataUri("a.png", "AAAA")).toBe("data:image/png;base64,AAAA");
    expect(dataUri("f.woff2", "AAAA")).toBe("data:font/woff2;base64,AAAA");
    expect(dataUri("a.html", "AAAA")).toBeNull();
    expect(dataUri("a.png", "AA\" onerror=\"x")).toBeNull();
  });

  it("puts the images into the page, inline styles and inlined stylesheets", () => {
    const html = `<head><link rel="stylesheet" href="style.css"></head><body><img src="img/logo.png" alt="x"><div style="background:url(img/bg.png)"></div></body>`;
    const out = buildPreview(html, { "style.css": `h1{background:url("img/h.png")}` }, { "img/logo.png": "data:image/png;base64,AAA1", "img/bg.png": "data:image/png;base64,AAA2", "img/h.png": "data:image/png;base64,AAA3" });
    expect(out).toContain('<img src="data:image/png;base64,AAA1" alt="x">');
    expect(out).toContain("url(data:image/png;base64,AAA2)");
    expect(out).toContain('url("data:image/png;base64,AAA3")');
    expect(out).not.toMatch(/img\/logo\.png/);
  });

  it("leaves an image it has no bytes for as it was, and never reaches outside the project", () => {
    const out = buildPreview(`<img src="missing.png"><img src="../x.png">`, {}, { "../x.png": "data:image/png;base64,AAAA" });
    expect(out).toContain('src="missing.png"');
    expect(out).toContain('src="../x.png"');
  });

  it("asks for a bounded number of files", () => {
    const html = Array.from({ length: MAX_ASSETS + 20 }, (_, i) => `<img src="i${i}.png">`).join("");
    expect(assetRefs(html)).toHaveLength(MAX_ASSETS);
  });
});
