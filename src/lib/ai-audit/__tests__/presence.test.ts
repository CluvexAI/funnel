import { describe, expect, it } from "vitest";
import { presenceOf } from "../presence";

const PAGE = `<html><head><script>fbq('init','1');</script><script src="https://www.googletagmanager.com/gtag/js?id=AW-123456789"></script></head>
<body><a href="https://www.instagram.com/sufipalace/">IG</a><a href="/contact">c</a><a href="https://wa.me/919999999999">wa</a></body></html>`;

describe("presenceOf", () => {
  it("finds the social links, ad tags, tracking and WhatsApp on a homepage", () => {
    const p = presenceOf(PAGE, "https://rival.example/");
    expect(p.social).toEqual(["Instagram"]);
    expect(p.adTags).toEqual(["Meta (Facebook / Instagram) pixel", "Google Ads"]);
    expect(p.analytics).toBe(true);
    expect(p.whatsapp).toBe(true);
    expect(p.read).toBe(true);
  });
  it("reports nothing for a bare page", () => {
    const p = presenceOf("<html><body>Hello</body></html>", "https://x.example/");
    expect(p).toEqual({ social: [], adTags: [], analytics: false, whatsapp: false, read: true });
  });
});
