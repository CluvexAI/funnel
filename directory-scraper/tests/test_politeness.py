import socket
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from dirscrape.politeness import HostGate, Robots, is_public_url, looks_blocked, parse_robots  # noqa: E402

YC = "User-agent: *\nDisallow: /library?categories=*&*\nDisallow: /library?*\nDisallow: /companies?*\n"


class RobotsTxt(unittest.TestCase):
    def test_wildcards_and_prefixes(self):
        r = parse_robots(YC)
        self.assertFalse(r.allowed("/companies?batch=W21"))
        self.assertTrue(r.allowed("/companies/industry/b2b"))
        self.assertFalse(r.allowed("/library?x=1"))

    def test_longest_rule_wins_and_allow_wins_a_tie(self):
        r = parse_robots("User-agent: *\nDisallow: /a\nAllow: /a/public\nDisallow: /b$\nAllow: /b$\n")
        self.assertFalse(r.allowed("/a/private"))
        self.assertTrue(r.allowed("/a/public/x"))
        self.assertTrue(r.allowed("/b"))
        self.assertTrue(r.allowed("/b/c"))

    def test_end_anchor(self):
        r = parse_robots("User-agent: *\nDisallow: /*.pdf$\n")
        self.assertFalse(r.allowed("/files/x.pdf"))
        self.assertTrue(r.allowed("/files/x.pdf?download=1"))

    def test_our_own_group_beats_the_star_group_and_other_bots_do_not_apply(self):
        txt = "User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /private\n\nUser-agent: CluvexLeadFinder\nDisallow: /nothing-here\n"
        r = parse_robots(txt)
        self.assertTrue(r.allowed("/private"))      # our group names only /nothing-here
        self.assertFalse(r.allowed("/nothing-here"))
        self.assertTrue(parse_robots("User-agent: GPTBot\nDisallow: /\n").allowed("/anything"))  # a rule for another bot is not ours

    def test_crawl_delay_and_comments(self):
        r = parse_robots("User-agent: *  # everyone\nCrawl-delay: 7\nDisallow: /x # no\n")
        self.assertEqual(r.delay, 7.0)
        self.assertFalse(r.allowed("/x/y"))

    def test_unreadable_robots_means_no_but_missing_means_yes(self):
        def make(status, text=""):
            return Robots(lambda url: (status, text))
        self.assertFalse(make(403).allowed("https://a.test/page"))
        self.assertFalse(make(500).allowed("https://a.test/page"))
        self.assertFalse(make(0).allowed("https://a.test/page"))
        self.assertTrue(make(404).allowed("https://a.test/page"))
        self.assertTrue(make(200, "User-agent: *\nDisallow: /no").allowed("https://a.test/yes"))
        self.assertFalse(make(200, "User-agent: *\nDisallow: /no").allowed("https://a.test/no?q=1"))

    def test_robots_is_fetched_once_per_site(self):
        calls = []
        r = Robots(lambda url: (calls.append(url), (200, "User-agent: *\nCrawl-delay: 100"))[1])
        r.allowed("https://a.test/1"); r.allowed("https://a.test/2"); r.allowed("https://b.test/1")
        self.assertEqual(calls, ["https://a.test/robots.txt", "https://b.test/robots.txt"])
        self.assertEqual(r.gap_for("https://a.test/1"), 30.0)  # a long Crawl-delay is honoured up to a limit


class Gate(unittest.TestCase):
    def test_waits_only_for_the_same_host(self):
        now = [100.0]
        slept = []
        def sleep(s): slept.append(round(s, 2)); now[0] += s
        g = HostGate(clock=lambda: now[0], sleep=sleep)
        g.wait("https://a.test/1", 3); g.wait("https://b.test/1", 3)
        self.assertEqual(slept, [])
        now[0] += 1
        g.wait("https://a.test/2", 3)
        self.assertEqual(slept, [2.0])


class Addresses(unittest.TestCase):
    @staticmethod
    def resolver(ip):
        return lambda host, port, type=0: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port))]

    def test_private_and_local_addresses_are_refused(self):
        for ip in ("127.0.0.1", "10.0.0.5", "192.168.1.9", "169.254.169.254", "172.16.0.1", "0.0.0.0"):
            self.assertFalse(is_public_url("https://x.example.com/", self.resolver(ip)), ip)
        self.assertTrue(is_public_url("https://x.example.com/", self.resolver("93.184.216.34")))

    def test_odd_urls_are_refused(self):
        r = self.resolver("93.184.216.34")
        for u in ("ftp://x.example.com/", "file:///etc/passwd", "http://localhost/", "http://user:pw@x.example.com/", "http://printer.local/", "javascript:alert(1)"):
            self.assertFalse(is_public_url(u, r), u)

    def test_unresolvable_hosts_are_refused(self):
        def boom(*a, **k): raise OSError("no dns")
        self.assertFalse(is_public_url("https://nope.example.com/", boom))


class Blocks(unittest.TestCase):
    def test_refusals_and_captcha_pages(self):
        for s in (401, 403, 429, 503):
            self.assertTrue(looks_blocked(s, ""))
        self.assertTrue(looks_blocked(200, "<html>Please complete the CAPTCHA to continue</html>"))
        self.assertFalse(looks_blocked(200, "<html>Plumbers in Leeds</html>"))
        self.assertFalse(looks_blocked(404, "not found"))


if __name__ == "__main__":
    unittest.main()
