import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from dirscrape import extract  # noqa: E402

LIST_PAGE = """<html><head><title>Plumbers in Leeds | Yell</title>
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"ItemList","itemListElement":[
 {"@type":"ListItem","position":1,"item":{"@type":"Plumber","name":"Aqua Fix Ltd","telephone":"+44 113 496 0000","url":"https://aquafix.example.co.uk",
   "address":{"@type":"PostalAddress","streetAddress":"1 High St","addressLocality":"Leeds","addressRegion":"West Yorkshire","postalCode":"LS1 1AA"},
   "aggregateRating":{"ratingValue":"4.6","reviewCount":"31"}}},
 {"@type":"ListItem","position":2,"item":{"@type":"LocalBusiness","name":"Pipe &amp; Co","email":"hello@pipeandco.example.com","telephone":"0113 496 0001"}}]}
</script>
<script type="application/ld+json">{ this is not json }</script>
</head><body><a href="/biz/aqua-fix-123/">Aqua Fix</a><a href="https://www.yell.com/biz/pipe-co-456">Pipe</a><a href="/s/other.html">x</a><a href="#top">top</a>
<a href="https://elsewhere.example.com/biz/x">other site</a></body></html>"""


class Extract(unittest.TestCase):
    def test_reads_businesses_from_schema_data(self):
        p = extract.parse_page(LIST_PAGE)
        recs = extract.businesses_from_jsonld(p.jsonld, "https://www.yell.com/s/plumbers-leeds.html")
        self.assertEqual([r["name"] for r in recs], ["Aqua Fix Ltd", "Pipe & Co"])
        a, b = recs
        self.assertEqual(a["phone"], "+441134960000")
        self.assertEqual((a["city"], a["state"], a["pin_code"]), ("Leeds", "West Yorkshire", "LS1 1AA"))
        self.assertEqual(a["website"], "https://aquafix.example.co.uk")
        self.assertEqual((a["rating"], a["reviews"]), (4.6, 31.0))
        self.assertEqual(b["email"], "hello@pipeandco.example.com")
        self.assertEqual(a["category"], "Plumber")

    def test_bad_json_and_non_business_types_are_skipped(self):
        self.assertEqual(extract.businesses_from_jsonld(["{nope", '{"@type":"BreadcrumbList","name":"x"}', '{"@type":"Person","name":"A Person"}'], "https://x.test/"), [])

    def test_listing_links_stay_on_the_directory_and_match_the_pattern(self):
        p = extract.parse_page(LIST_PAGE)
        links = extract.listing_links(p, "https://www.yell.com/s/plumbers-leeds.html", ("yell.com",), re.compile(r"^/biz/[^/]+/?$"))
        self.assertEqual(links, ["https://www.yell.com/biz/aqua-fix-123/", "https://www.yell.com/biz/pipe-co-456"])

    def test_contact_details_and_junk_filtering(self):
        html = '<a href="mailto:Info@Shop.example.in?subject=Hi">mail</a><a href="tel:+91 98765 43210">call</a><p>logo@2x.png sentry@sentry.io you@example.com real.person@shop.example.in</p>'
        p = extract.parse_page(html)
        c = extract.contact_from_page(p, html)
        self.assertEqual(c, {"email": "info@shop.example.in", "phone": "+919876543210", "whatsapp": ""})
        self.assertEqual(extract.emails_in(html), ["info@shop.example.in", "real.person@shop.example.in"])  # junk, images and placeholders are dropped
        self.assertEqual(extract.clean_phone("12"), "")
        self.assertEqual(extract.clean_email("no-reply@shop.example.in"), "")

    def test_whatsapp_numbers_come_from_chat_links_only(self):
        for href, want in [("https://wa.me/919876543210?text=Hi", "+919876543210"), ("https://api.whatsapp.com/send?phone=919876543210&text=x", "+919876543210"),
                           ("https://api.whatsapp.com/send/?text=x&phone=+44 7700 900123", ""), ("https://web.whatsapp.com/send?phone=14155550123", "+14155550123"),
                           ("whatsapp://send?phone=919876543210", "+919876543210"), ("https://wa.me/message/ABCDEF", ""), ("https://example.com/wa.me/123", "")]:
            self.assertEqual(extract.whatsapp_from_page(extract.parse_page(f'<a href="{href}">chat</a>')), want, href)
        self.assertEqual(extract.whatsapp_from_page(extract.parse_page("<p>WhatsApp us on 9876543210</p>")), "")  # a number in the text is not a chat link

    def test_look_alike_links_are_guessed_to_be_the_listings(self):
        html = ('<a href="/">Home</a><a href="/login">Log in</a><a href="/about">About</a><a href="/privacy">Privacy</a>'
                + "".join(f'<a href="/plumbers/leeds/biz-{i}">B{i}</a>' for i in range(5)) + '<a href="/blog/post-1">Post</a><a href="/blog/post-2">Post</a>'
                + '<a href="https://other.example.com/plumbers/x/y-1">off-site</a><a href="mailto:a@b.co">m</a><a href="/logo.png">img</a>')
        links = extract.shape_links(extract.parse_page(html), "https://dir.example.com/plumbers/leeds")
        self.assertEqual(links, [f"https://dir.example.com/plumbers/leeds/biz-{i}" for i in range(5)])
        self.assertEqual(extract.shape_links(extract.parse_page('<a href="/a/b-1">1</a><a href="/c/d-2">2</a>'), "https://x.example.com/"), [])  # fewer than three alike: not a list

    def test_single_page_business_needs_a_name_and_a_way_to_reach_them(self):
        ok = extract.parse_page('<title>x</title><h1>Raj Dental Clinic</h1><a href="tel:+912012345678">call</a>')
        self.assertEqual(extract.business_from_page(ok, "https://d.test/p")["name"], "Raj Dental Clinic")
        self.assertIsNone(extract.business_from_page(extract.parse_page("<h1>Just a heading</h1>"), "https://d.test/p"))

    def test_contact_links_stay_on_the_same_site(self):
        p = extract.parse_page('<a href="/contact-us">Contact</a><a href="https://other.example.com/contact">c</a><a href="/about">a</a>')
        self.assertEqual(extract.contact_links(p, "https://biz.example.in/"), ["https://biz.example.in/contact-us"])

    def test_only_http_urls_are_kept(self):
        self.assertEqual(extract.http_url("javascript:alert(1)"), "")
        self.assertEqual(extract.http_url("https://ok.example.com/a"), "https://ok.example.com/a")


if __name__ == "__main__":
    unittest.main()
