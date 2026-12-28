import json
import re
import sys
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from dirscrape import runner  # noqa: E402
from dirscrape.politeness import HostGate  # noqa: E402
from dirscrape.runner import Job, run_job  # noqa: E402
from dirscrape.server import Store, make_handler  # noqa: E402
from dirscrape import yc  # noqa: E402
from dirscrape.sources import BY_ID, SOURCES, Source, _city, slug  # noqa: E402

# The reader no longer lists Yell (it refuses readers), but its page layout is a good stand-in for "a directory with a search page and listing pages".
YELL = Source("yell", "Yell", "United Kingdom", ("yell.com",),
              lambda q, loc: f"https://www.yell.com/s/{slug(q)}-{slug(_city(loc))}.html" if _city(loc) and q.strip() else None,
              re.compile(r"^/biz/[^/]+/?$"), "test stand-in")
with_yell = mock.patch.dict(BY_ID, {"yell": YELL})

SEARCH = "https://www.yell.com/s/plumbers-leeds.html"
LD = lambda name, extra="": '<script type="application/ld+json">{"@type":"Plumber","name":"%s"%s}</script>' % (name, extra)  # noqa: E731
PAGES = {
    "https://www.yell.com/robots.txt": (200, "User-agent: *\nDisallow: /biz/private-co/\n"),
    SEARCH: (200, '<html>%s<a href="/biz/one/">1</a><a href="/biz/two/">2</a><a href="/biz/private-co/">3</a></html>' % LD("Listed Direct", ',"telephone":"0113 496 0000"')),
    "https://www.yell.com/biz/one/": (200, "<html>%s</html>" % LD("One Plumbing", ',"telephone":"0113 496 1111","url":"https://one.example.co.uk"')),
    "https://www.yell.com/biz/two/": (200, "<html>%s</html>" % LD("Two Plumbing", ',"telephone":"0113 496 2222","email":"two@two.example.co.uk"')),
    "https://one.example.co.uk/robots.txt": (404, ""),
    "https://one.example.co.uk": (200, '<html><a href="/contact">Contact us</a></html>'),
    "https://one.example.co.uk/contact": (200, '<html><a href="mailto:office@one.example.co.uk">email</a></html>'),
}


class Fake:
    def __init__(self, pages): self.pages, self.calls = dict(pages), []
    def __call__(self, url, limit=None):
        self.calls.append(url)
        s, t = self.pages.get(url, (404, ""))
        return s, url, t


def no_wait(): return HostGate(clock=lambda: 0.0, sleep=lambda s: None)


@with_yell
@mock.patch.object(runner, "is_public_url", lambda u: True)
class Runner(unittest.TestCase):
    def job(self, **kw): return Job(**{"query": "plumbers", "location": "Leeds, West Yorkshire, United Kingdom", "count": 10, "sources": ["yell"], **kw})

    def test_reads_the_search_page_and_the_listings_it_is_allowed_to_open(self):
        f = Fake(PAGES); j = self.job()
        run_job(j, f, gate=no_wait())
        self.assertEqual(sorted(r["name"] for r in j.results), ["Listed Direct", "One Plumbing", "Two Plumbing"])
        self.assertNotIn("https://www.yell.com/biz/private-co/", f.calls)  # robots.txt said no: never opened
        rep = j.reports[0]
        self.assertEqual((rep.status, rep.found), ("ok", 3))
        self.assertTrue(all(r["source"] == "yell" and r["source_label"] == "Yell" for r in j.results))

    def test_finds_an_email_on_the_business_own_website(self):
        j = self.job(); run_job(j, Fake(PAGES), gate=no_wait())
        one = next(r for r in j.results if r["name"] == "One Plumbing")
        self.assertEqual((one["email"], one["email_from"]), ("office@one.example.co.uk", "website"))
        self.assertEqual(next(r for r in j.results if r["name"] == "Two Plumbing")["email"], "two@two.example.co.uk")

    def test_website_reading_can_be_switched_off(self):
        f = Fake(PAGES); j = self.job(follow_websites=False); run_job(j, f, gate=no_wait())
        self.assertNotIn("https://one.example.co.uk", f.calls)
        self.assertFalse(next(r for r in j.results if r["name"] == "One Plumbing").get("email"))

    def test_a_site_that_disallows_the_search_page_is_not_opened(self):
        pages = {**PAGES, "https://www.yell.com/robots.txt": (200, "User-agent: *\nDisallow: /s/\n")}
        f = Fake(pages); j = self.job(); run_job(j, f, gate=no_wait())
        self.assertNotIn(SEARCH, f.calls)
        self.assertEqual(j.reports[0].status, "robots")
        self.assertEqual(j.results, [])

    def test_a_block_stops_that_directory_and_nothing_is_retried(self):
        pages = {**PAGES, "https://www.yell.com/biz/two/": (429, "slow down")}
        f = Fake(pages); j = self.job(); run_job(j, f, gate=no_wait())
        self.assertEqual(j.reports[0].status, "blocked")
        self.assertEqual(f.calls.count("https://www.yell.com/biz/two/"), 1)
        self.assertEqual(sum(1 for c in f.calls if "yell.com/biz/" in c), 2)  # one (opened), two (refused): then stopped

    def test_a_captcha_search_page_is_a_block(self):
        pages = {**PAGES, SEARCH: (200, "<html>Please solve this CAPTCHA</html>")}
        j = self.job(); run_job(j, Fake(pages), gate=no_wait())
        self.assertEqual(j.reports[0].status, "blocked")

    def test_a_directory_that_needs_a_city_says_so(self):
        j = self.job(location="", sources=["sulekha"]); run_job(j, Fake(PAGES), gate=no_wait())
        self.assertEqual(j.reports[0].status, "no_url")

    def test_unknown_sources_are_ignored_and_the_page_budget_holds(self):
        many = {SEARCH: (200, "<html>" + "".join(f'<a href="/biz/b{i}/">{i}</a>' for i in range(60)) + "</html>"), "https://www.yell.com/robots.txt": (404, "")}
        for i in range(60):
            many[f"https://www.yell.com/biz/b{i}/"] = (200, "<html>%s</html>" % LD(f"Biz {i}", ',"telephone":"0113 496 %04d"' % i))
        f = Fake(many); j = self.job(sources=["nope", "yell"], count=30); run_job(j, f, gate=no_wait())
        self.assertLessEqual(len([c for c in f.calls if c.endswith("/")]), runner.MAX_PAGES_PER_SOURCE)
        self.assertLessEqual(len(j.results), 30)
        self.assertEqual([r.id for r in j.reports], ["yell"])

    def test_private_addresses_are_never_fetched(self):
        with mock.patch.object(runner, "is_public_url", lambda u: "intranet" not in u):
            pages = {**PAGES, SEARCH: (200, "<html>%s</html>" % LD("Sneaky", ',"url":"http://intranet.example.com/"'))}
            f = Fake(pages); j = self.job(sources=["yell"]); run_job(j, f, gate=no_wait())
        self.assertFalse(any("intranet" in c for c in f.calls))


@mock.patch.object(runner, "is_public_url", lambda u: True)
class Noise(unittest.TestCase):
    def test_the_directorys_own_entry_headings_and_nameless_contacts_are_not_leads(self):
        page = ('<html><script type="application/ld+json">{"@graph":['
                '{"@type":"Organization","name":"Sulekha.com","url":"https://www.sulekha.com/"},'
                '{"@type":"LocalBusiness","name":"Plumbers in Mumbai","url":"https://www.sulekha.com/plumbers/mumbai"},'
                '{"@type":"LocalBusiness","name":"No Contact Plumbing"},'
                '{"@type":"LocalBusiness","name":"Omkar Enterprise","telephone":"+91 98200 11111","url":"https://www.sulekha.com/profile/omkar-mumbai"}]}</script></html>')
        pages = {"https://www.sulekha.com/robots.txt": (404, ""), "https://www.sulekha.com/plumbers/mumbai": (200, page)}
        j = Job(query="plumbers", location="Mumbai", count=10, sources=["sulekha"], follow_websites=False)
        run_job(j, Fake(pages), gate=no_wait())
        self.assertEqual([r["name"] for r in j.results], ["Omkar Enterprise"])
        # the directory's own page for the business is its listing link, not its website
        self.assertEqual((j.results[0]["website"], j.results[0]["source_url"]), ("", "https://www.sulekha.com/profile/omkar-mumbai"))

    def test_a_category_page_that_does_not_exist_says_so(self):
        pages = {"https://www.tradeindia.com/robots.txt": (404, ""), "https://www.tradeindia.com/products/packaging-boxes.html": (404, "")}
        j = Job(query="packaging boxes", location="", count=5, sources=["tradeindia"], follow_websites=False)
        run_job(j, Fake(pages), gate=no_wait())
        self.assertEqual(j.reports[0].status, "missing")
        self.assertIn("exact category name", j.reports[0].message)


YC_LIST = json.dumps([
    {"name": "Amplitude", "slug": "amplitude", "website": "https://amplitude.com", "all_locations": "San Francisco, CA, USA", "one_liner": "Product analytics", "industry": "B2B", "subindustry": "B2B -> Analytics", "tags": ["SaaS", "Analytics"], "status": "Public"},
    {"name": "Sixfold", "slug": "sixfold", "website": "https://sixfold.bio", "all_locations": "London, England, United Kingdom", "one_liner": "Drug delivery", "industry": "Healthcare", "subindustry": "Healthcare -> Drug Discovery", "tags": ["Biotech"], "status": "Active"},
    {"name": "Gone Co", "slug": "gone-co", "website": "https://gone.example", "all_locations": "San Francisco, CA, USA", "one_liner": "software", "industry": "B2B", "tags": ["SaaS"], "status": "Inactive"},
    {"name": "Bad Slug", "slug": "../evil", "website": "https://evil.example", "all_locations": "San Francisco, CA, USA", "one_liner": "Product analytics tool", "industry": "B2B", "tags": ["SaaS"], "status": "Active"},
    {"name": "Cascade Lake", "slug": "cascade", "website": "https://cascade.example", "all_locations": "Barcelona, Catalonia, Spain", "one_liner": "Wine", "industry": "Consumer", "tags": ["Food"], "status": "Active"},
])


@mock.patch.object(runner, "is_public_url", lambda u: True)
class YCombinator(unittest.TestCase):
    def setUp(self): runner._DATASETS.clear()

    def run_yc(self, query, location, fetch=None):
        f = fetch or Fake({"https://yc-oss.github.io/robots.txt": (404, ""), yc.DATA_URL: (200, YC_LIST)})
        j = Job(query=query, location=location, count=10, sources=["ycombinator"], follow_websites=False)
        run_job(j, f, gate=no_wait())
        return j, f

    def test_matches_the_words_and_the_place_from_the_data_file(self):
        j, _f = self.run_yc("IT Company", "California, Florida, United States")  # "California" is written "CA" in the list; "it" means software
        self.assertEqual([r["name"] for r in j.results], ["Amplitude", "Bad Slug"])
        self.assertEqual(j.reports[0].status, "ok")
        top = j.results[0]
        self.assertEqual((top["website"], top["address"], top["source_url"]), ("https://amplitude.com", "San Francisco, CA, USA", "https://www.ycombinator.com/companies/amplitude"))
        self.assertEqual(j.results[1]["source_url"], "")  # a slug that is not letters, digits and dashes never becomes a link

    def test_closed_companies_and_other_places_are_left_out(self):
        j, _f = self.run_yc("software saas", "London, England, United Kingdom")
        self.assertEqual(j.results, [])
        self.assertEqual(j.reports[0].status, "empty")
        j2, _f2 = self.run_yc("saas", "San Francisco, California, United States")
        self.assertNotIn("Gone Co", [r["name"] for r in j2.results])

    def test_a_state_code_is_not_matched_inside_a_word(self):
        j, _f = self.run_yc("wine", "California, United States")
        self.assertEqual(j.results, [])  # "Barcelona, Catalonia" contains "ca" but is not California

    def test_the_file_is_downloaded_once_and_robots_txt_is_respected(self):
        f = Fake({"https://yc-oss.github.io/robots.txt": (404, ""), yc.DATA_URL: (200, YC_LIST)})
        self.run_yc("saas", "San Francisco", fetch=f)
        self.run_yc("health", "London", fetch=f)
        self.assertEqual(f.calls.count(yc.DATA_URL), 1)
        runner._DATASETS.clear()
        blocked = Fake({"https://yc-oss.github.io/robots.txt": (200, "User-agent: *\nDisallow: /api/\n"), yc.DATA_URL: (200, YC_LIST)})
        j, _f = self.run_yc("saas", "San Francisco", fetch=blocked)
        self.assertEqual(j.reports[0].status, "robots")
        self.assertNotIn(yc.DATA_URL, blocked.calls)

    def test_a_file_that_is_not_json_is_an_empty_result_not_a_crash(self):
        j, _f = self.run_yc("saas", "San Francisco", fetch=Fake({"https://yc-oss.github.io/robots.txt": (404, ""), yc.DATA_URL: (200, "<html>oops</html>")}))
        self.assertEqual((j.results, j.reports[0].status), ([], "empty"))


SITE = "https://shop.example.in"
SITE_HOME = ('<html><head><title>Sharma Plumbing | Pune</title></head><body><h1>Sharma Plumbing</h1><a href="tel:+91 98765 43210">call</a>'
             '<a href="mailto:hello@shop.example.in">mail</a><a href="https://wa.me/919876543210?text=Hi">WhatsApp</a></body></html>')
DIR = "https://dir.example.com/plumbers/pune"


def dir_pages(n=4):
    pages = {"https://dir.example.com/robots.txt": (200, "User-agent: *\nDisallow: /plumbers/pune/private\n"),
             DIR: (200, "<html><a href='/login'>x</a>" + "".join(f"<a href='/plumbers/pune/biz-{i}'>b</a>" for i in range(n)) + "<a href='/plumbers/pune/private-co'>p</a></html>")}
    for i in range(n):
        pages[f"https://dir.example.com/plumbers/pune/biz-{i}"] = (200, "<html>%s</html>" % LD(f"Biz {i}", ',"telephone":"020 5550 %04d"' % i))
    pages["https://dir.example.com/plumbers/pune/private-co"] = (200, "<html>%s</html>" % LD("Private Co", ',"telephone":"020 5559 9999"'))
    return pages


@mock.patch.object(runner, "is_public_url", lambda u: True)
class Links(unittest.TestCase):
    def run_links(self, urls, pages, **kw):
        j = Job(query="", location="", count=kw.pop("count", 10), sources=[], urls=urls, follow_websites=kw.pop("follow_websites", False), **kw)
        f = Fake(pages)
        run_job(j, f, gate=no_wait())
        return j, f

    def test_a_business_website_gives_its_email_phone_and_whatsapp(self):
        j, _f = self.run_links([SITE], {SITE + "/robots.txt": (404, ""), SITE: (200, SITE_HOME)})
        self.assertEqual(len(j.results), 1)
        r = j.results[0]
        self.assertEqual((r["name"], r["email"], r["phone"], r["whatsapp"], r["website"]), ("Sharma Plumbing", "hello@shop.example.in", "+919876543210", "+919876543210", SITE))
        self.assertEqual((j.reports[0].id, j.reports[0].label, j.reports[0].status), ("link", "shop.example.in", "ok"))
        self.assertEqual((r["source"], r["source_label"]), ("link", "Your link"))

    def test_a_directory_page_has_its_listings_followed_and_robots_txt_respected(self):
        j, f = self.run_links([DIR], dir_pages(), follow_websites=False)
        self.assertEqual(sorted(r["name"] for r in j.results), [f"Biz {i}" for i in range(4)])
        self.assertNotIn("https://dir.example.com/plumbers/pune/private-co", f.calls)
        self.assertTrue(all(r["source_url"].startswith("https://dir.example.com/plumbers/pune/biz-") for r in j.results))

    def test_following_listings_can_be_switched_off(self):
        j, f = self.run_links([DIR], dir_pages(), follow_links=False)
        self.assertEqual(j.results, [])
        self.assertEqual(j.reports[0].status, "empty")
        self.assertEqual(f.calls.count("https://dir.example.com/plumbers/pune/biz-0"), 0)

    def test_businesses_listed_on_the_page_itself_are_all_taken(self):
        page = '<html><script type="application/ld+json">{"@graph":[{"@type":"Plumber","name":"One Co","telephone":"020 1111 1111"},{"@type":"Plumber","name":"Two Co","telephone":"020 2222 2222"}]}</script><a href="mailto:support@dir.example.com">support</a></html>'
        j, _f = self.run_links([DIR], {"https://dir.example.com/robots.txt": (404, ""), DIR: (200, page)})
        self.assertEqual(sorted(r["name"] for r in j.results), ["One Co", "Two Co"])
        self.assertTrue(all(not r.get("email") for r in j.results))  # the directory's own support address is not a business's email

    def test_the_websites_of_listed_businesses_are_read_for_whatsapp(self):
        pages = {"https://dir.example.com/robots.txt": (404, ""), DIR: (200, "<html>" + "".join(f"<a href='/plumbers/pune/biz-{i}'>b</a>" for i in range(3)) + "</html>"),
                 SITE + "/robots.txt": (404, ""), SITE: (200, SITE_HOME)}
        for i in range(3):
            extra = ',"url":"%s"' % SITE if i == 0 else ""
            pages[f"https://dir.example.com/plumbers/pune/biz-{i}"] = (200, "<html>%s</html>" % LD(f"Biz {i}", ',"telephone":"020 5550 %04d"%s' % (i, extra)))
        j, _f = self.run_links([DIR], pages, follow_websites=True)
        biz0 = next(r for r in j.results if r["name"] == "Biz 0")
        self.assertEqual((biz0["email"], biz0["whatsapp"]), ("hello@shop.example.in", "+919876543210"))

    def test_blocks_robots_and_missing_pages_are_reported_per_link(self):
        pages = {SITE + "/robots.txt": (200, "User-agent: *\nDisallow: /\n"), "https://b.example.com/robots.txt": (404, ""), "https://b.example.com/x": (429, "slow down"),
                 "https://c.example.com/robots.txt": (404, ""), "https://c.example.com/y": (404, "")}
        j, _f = self.run_links([SITE, "https://b.example.com/x", "https://c.example.com/y"], pages)
        self.assertEqual([(r.label, r.status) for r in j.reports], [("shop.example.in", "robots"), ("b.example.com", "blocked"), ("c.example.com", "missing")])

    def test_private_addresses_are_never_fetched_and_the_page_limit_holds(self):
        with mock.patch.object(runner, "is_public_url", lambda u: "192.168" not in u):
            j, f = self.run_links(["http://192.168.1.1/admin"], {"http://192.168.1.1/admin": (200, SITE_HOME)})
        self.assertEqual((f.calls, j.reports[0].status), ([], "unreachable"))
        j2, f2 = self.run_links([DIR], dir_pages(30), count=30)
        self.assertLessEqual(len(f2.calls), runner.MAX_PAGES_PER_JOB + 2)  # + robots.txt


class Catalogue(unittest.TestCase):
    def test_every_source_builds_an_address_on_its_own_site_and_never_a_blocked_search_path(self):
        for s in SOURCES:
            u = s.search("dentists", "Mumbai, Maharashtra, India")
            self.assertTrue(u and u.startswith("https://"), s.id)
            self.assertTrue(any(h in u for h in s.hosts), s.id)
        self.assertIsNone(BY_ID["sulekha"].search("dentists", ""))  # needs a city

    def test_only_directories_a_plain_polite_reader_can_read_are_listed(self):
        self.assertEqual([s.id for s in SOURCES], ["tradeindia", "sulekha", "ycombinator"])
        for gone in ("justdial", "indiamart", "yell", "yellowpages", "bbb"):
            self.assertNotIn(gone, BY_ID)


@with_yell
class Service(unittest.TestCase):
    def setUp(self):
        self.gate = threading.Event()
        def runner_(job, fetch):
            self.gate.wait(3)
            job.results.append({"name": "A Shop", "phone": "+911234567890", "source": "yell"}); job.percent = 100
        self.store = Store(lambda u: (200, u, ""))
        self._start = self.store.start
        self.store.start = lambda name, body: self._start(name, body, runner=runner_)
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(self.store, "secret"))
        self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def tearDown(self): self.gate.set(); self.srv.shutdown()

    def call(self, method, path, body=None, key="secret", host=None):
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", method=method, data=json.dumps(body).encode() if body is not None else None, headers={"x-api-key": key, **({"Host": host} if host else {})})
        try:
            with urllib.request.urlopen(req, timeout=5) as r: return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e: return e.code, json.loads(e.read())

    def test_key_and_host_are_checked(self):
        self.assertEqual(self.call("GET", "/health")[0], 200)
        self.assertEqual(self.call("GET", "/health", key="wrong")[0], 401)
        self.assertEqual(self.call("GET", "/health", host="evil.example.com")[0], 403)

    def test_a_search_is_started_polled_and_finished(self):
        code, out = self.call("POST", "/api/v1/jobs", {"name": "cluvex:ws:10", "query": "plumbers", "location": "Leeds", "sources": ["yell", "bogus"], "count": 10})
        self.assertEqual(code, 202)
        jid = out["id"]
        self.assertEqual(self.call("GET", f"/api/v1/jobs/{jid}")[1]["status"], "working")
        self.gate.set()
        for _ in range(50):
            code, v = self.call("GET", f"/api/v1/jobs/{jid}")
            if v["status"] == "ok": break
            time.sleep(0.05)
        self.assertEqual((v["status"], v["percent"], v["places"]), ("ok", 100, 1))
        self.assertEqual(v["results"][0]["name"], "A Shop")
        self.assertEqual(self.call("GET", "/api/v1/jobs/" + "0" * 36)[0], 404)

    def test_bad_requests_and_the_running_limit(self):
        self.assertEqual(self.call("POST", "/api/v1/jobs", {"query": "x", "sources": ["yell"]})[0], 400)
        self.assertEqual(self.call("POST", "/api/v1/jobs", {"query": "plumbers", "sources": []})[0], 400)
        ok = {"query": "plumbers", "location": "Leeds", "sources": ["yell"]}
        self.assertEqual(self.call("POST", "/api/v1/jobs", ok)[0], 202)
        self.assertEqual(self.call("POST", "/api/v1/jobs", ok)[0], 202)
        self.assertEqual(self.call("POST", "/api/v1/jobs", ok)[0], 429)

    def test_pasted_links_start_a_job_without_a_keyword_and_are_cleaned(self):
        code, out = self.call("POST", "/api/v1/jobs", {"name": "cluvex-dir:ws:10", "urls": ["https://a.example.com/x#top", "https://a.example.com/x", "ftp://bad.example.com", "https://user:pw@c.example.com/", "javascript:alert(1)", "https://d.example.com/"], "count": 10})
        self.assertEqual(code, 202)
        job = self.store.jobs[out["id"]]["job"]
        self.assertEqual(job.urls, ["https://a.example.com/x", "https://d.example.com/"])
        self.assertEqual((job.sources, job.follow_links), ([], True))
        self.assertEqual(self.call("POST", "/api/v1/jobs", {"urls": ["ftp://x.example.com", "not a link"]})[0], 400)
        many = self.call("POST", "/api/v1/jobs", {"urls": [f"https://s{i}.example.com/" for i in range(9)], "follow_links": False})
        self.assertEqual(many[0], 202)
        self.assertEqual(len(self.store.jobs[many[1]["id"]]["job"].urls), 5)

    def test_the_directory_list_is_public_information_only(self):
        code, v = self.call("GET", "/api/v1/sources")
        self.assertEqual(code, 200)
        self.assertEqual([s["id"] for s in v], [s.id for s in SOURCES])
        self.assertTrue(all(set(s) == {"id", "label", "region", "note"} for s in v))


if __name__ == "__main__":
    unittest.main()
