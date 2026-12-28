"""What keeps the reader polite and safe: robots.txt (with * and $ rules and longest-match precedence, as in RFC 9309), a gap between requests to the same site,
a guard against private network addresses, and detection of a block page. Nothing here tries to get around a block: when a site says no, the reader stops."""

from __future__ import annotations

import ipaddress
import re
import socket
import time
from typing import Callable
from urllib.parse import urlparse

PRODUCT_TOKEN = "cluvexleadfinder"
USER_AGENT = "CluvexLeadFinder/1.0 (business directory reader; follows robots.txt)"
DEFAULT_GAP = 3.0   # seconds between two requests to one site
MAX_GAP = 30.0      # a site's Crawl-delay is honoured up to this


# ─── robots.txt ───────────────────────────────────────────────────────────────

class RobotsRules:
    """The rules that apply to us in one robots.txt. `allowed(path)`: the longest matching rule wins, Allow wins a tie, no match means allowed."""

    def __init__(self, rules: list[tuple[bool, str]] | None = None, delay: float = 0.0, allow_all: bool = True) -> None:
        self.rules = [(ok, self._compile(p), len(p)) for ok, p in (rules or []) if p]
        self.delay = delay
        self.allow_all = allow_all

    @staticmethod
    def _compile(pattern: str) -> re.Pattern[str]:
        end = pattern.endswith("$")
        body = pattern[:-1] if end else pattern
        rx = "".join(".*" if ch == "*" else re.escape(ch) for ch in body)
        return re.compile("^" + rx + ("$" if end else ""))

    def allowed(self, path_and_query: str) -> bool:
        if not self.allow_all:
            return False
        best_len, best_ok = -1, True
        for ok, rx, length in self.rules:
            if rx.match(path_and_query) and (length > best_len or (length == best_len and ok)):
                best_len, best_ok = length, ok
        return best_ok


def parse_robots(text: str) -> RobotsRules:
    """Our group if the file names us, else the * group (RFC 9309: the most specific user-agent group, not both)."""
    groups: list[tuple[list[str], list[tuple[bool, str]], float]] = []
    agents: list[str] = []
    rules: list[tuple[bool, str]] = []
    delay = 0.0
    in_rules = False
    for line in text.splitlines():
        line = line.split("#", 1)[0].strip()
        if ":" not in line:
            continue
        key, _, val = line.partition(":")
        key, val = key.strip().lower(), val.strip()
        if key == "user-agent":
            if in_rules:
                groups.append((agents, rules, delay))
                agents, rules, delay, in_rules = [], [], 0.0, False
            agents.append(val.lower())
        elif key in ("allow", "disallow"):
            in_rules = True
            if val:
                rules.append((key == "allow", val))
        elif key == "crawl-delay":
            in_rules = True
            try:
                delay = max(0.0, float(val))
            except ValueError:
                pass
    if agents:
        groups.append((agents, rules, delay))
    chosen = next((g for g in groups if any(a == PRODUCT_TOKEN or (len(a) >= 4 and a in PRODUCT_TOKEN) for a in g[0])), None) or next((g for g in groups if "*" in g[0]), None)
    return RobotsRules(chosen[1], chosen[2]) if chosen else RobotsRules()


class Robots:
    """robots.txt per site, fetched once and kept. `fetch_text(url)` returns (status, text); it is the same polite fetcher used for pages."""

    def __init__(self, fetch_text: Callable[[str], tuple[int, str]]) -> None:
        self._fetch = fetch_text
        self._cache: dict[str, RobotsRules] = {}

    def rules_for(self, url: str) -> RobotsRules:
        u = urlparse(url)
        origin = f"{u.scheme}://{u.netloc}".lower()
        if origin not in self._cache:
            try:
                status, text = self._fetch(origin + "/robots.txt")
            except Exception:
                status, text = 0, ""
            if status == 200:
                rules = parse_robots(text)
            elif status in (401, 403) or status == 0 or status >= 500:
                rules = RobotsRules(allow_all=False)  # cannot be read: assume no
            else:
                rules = RobotsRules()  # 404 and the like: the site has no rules
            self._cache[origin] = rules
        return self._cache[origin]

    def allowed(self, url: str) -> bool:
        u = urlparse(url)
        return self.rules_for(url).allowed((u.path or "/") + (f"?{u.query}" if u.query else ""))

    def gap_for(self, url: str) -> float:
        return min(MAX_GAP, max(DEFAULT_GAP, self.rules_for(url).delay))


# ─── Rate limit ───────────────────────────────────────────────────────────────

class HostGate:
    """At least `gap` seconds between two requests to the same host (the clock and sleep can be replaced for tests)."""

    def __init__(self, clock: Callable[[], float] = time.monotonic, sleep: Callable[[float], None] = time.sleep) -> None:
        self._last: dict[str, float] = {}
        self._clock, self._sleep = clock, sleep

    def wait(self, url: str, gap: float) -> None:
        host = (urlparse(url).hostname or "").lower()
        now = self._clock()
        due = self._last.get(host, -1e9) + gap
        if due > now:
            self._sleep(due - now)
            now = due
        self._last[host] = now


# ─── Addresses ────────────────────────────────────────────────────────────────

def is_public_url(url: str, resolve: Callable[..., list] = socket.getaddrinfo) -> bool:
    """http(s) only, with a host that resolves to public addresses. Scraped websites are untrusted: they must never point the reader at this machine or the local network."""
    u = urlparse(url)
    host = (u.hostname or "").strip("[]")
    if u.scheme not in ("http", "https") or not host or u.username or u.password:
        return False
    if host.lower() in ("localhost",) or host.lower().endswith((".local", ".internal", ".localhost")):
        return False
    try:
        infos = resolve(host, u.port or (443 if u.scheme == "https" else 80), type=socket.SOCK_STREAM)
    except OSError:
        return False
    if not infos:
        return False
    for info in infos:
        ip = ipaddress.ip_address(info[4][0].split("%")[0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved or ip.is_unspecified:
            return False
    return True


# ─── Blocks ───────────────────────────────────────────────────────────────────

BLOCK_STATUSES = {401, 403, 407, 429, 451, 503}
_BLOCK_WORDS = re.compile(r"captcha|are you a (?:human|robot)|verify you are (?:a )?human|access denied|unusual traffic|automated (?:access|requests)|bot detection|cf-challenge|just a moment\.\.\.", re.I)


def looks_blocked(status: int, body: str) -> bool:
    """A refusal, a rate-limit or a CAPTCHA page. The reader stops on these for that site: it does not retry, wait it out or change how it looks."""
    if status in BLOCK_STATUSES:
        return True
    return status == 200 and len(body) < 20_000 and bool(_BLOCK_WORDS.search(body))
