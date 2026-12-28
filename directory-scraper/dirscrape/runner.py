"""One search job: for each chosen directory, open its search page (if robots.txt allows), pick out the businesses it lists, read a limited number of listing pages,
and optionally read each business's own website for an email. Stops on a block. Every page costs one polite request."""

from __future__ import annotations

import math
import re
import time
from dataclasses import dataclass, field
from typing import Callable
from urllib.parse import urlparse

from . import extract
from .fetch import Fetch
from .politeness import HostGate, Robots, is_public_url, looks_blocked
from .sources import BY_ID, Source

MAX_PAGES_PER_SOURCE = 10
MAX_PAGES_PER_JOB = 40
MAX_WEBSITE_PAGES = 12
MAX_LINKS = 5  # links a person may paste in one search
DATASET_KEEP_SECONDS = 3600  # a data file (Y Combinator's list is ~11 MB) is downloaded once an hour, not once a search
_DATASETS: dict[str, tuple[float, str]] = {}


@dataclass
class SourceReport:
    id: str
    label: str
    status: str = "pending"   # ok, empty, robots, blocked, unreachable, missing, no_url, budget
    pages: int = 0
    found: int = 0
    message: str = ""


@dataclass
class Job:
    query: str
    location: str
    count: int
    sources: list[str]
    follow_websites: bool = True
    # Pasted links instead of directories: read these pages (a business's website, or a directory page whose listings are followed).
    urls: list[str] = field(default_factory=list)
    follow_links: bool = True
    results: list[dict] = field(default_factory=list)
    reports: list[SourceReport] = field(default_factory=list)
    percent: int = 0
    cancelled: bool = False


def _key(b: dict) -> str:
    phone = re.sub(r"\D", "", b.get("phone", ""))[-9:]
    return (b.get("email") or "") or (f"{b.get('name', '').lower()}|{phone}" if phone else b.get("name", "").lower())


def _alnum(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", text.lower())


def tidy(rec: dict, src: Source, query: str) -> dict | None:
    """Keeps real businesses only. A directory's own entry ("Sulekha.com"), a list heading ("Plumbers in Mumbai") or a name with no way to reach it is not a lead.
    A "website" that is the directory's own page is the listing link, not the business's site."""
    name = rec.get("name", "").strip()
    key = _alnum(name)
    stems = {_alnum(src.label)} | {_alnum(h) for h in src.hosts} | {h.split(".")[0] for h in src.hosts}
    if len(key) < 2 or any(st and st in key and len(key) <= len(st) + 4 for st in stems):
        return None
    q = query.strip().lower()
    if q and re.match(r"^" + re.escape(q) + r"\b.*\b(in|near|around)\b", name.lower()):
        return None
    out = dict(rec)
    host = (urlparse(out.get("website", "")).hostname or "").lower()
    if host and any(host == h or host.endswith("." + h) for h in src.hosts):
        out["source_url"] = out["website"]  # more specific than the page the business was found on
        out["website"] = ""
    if not (out.get("phone") or out.get("email") or out.get("address") or out.get("website")):
        return None
    return out


def _fetch_page(url: str, fetch: Fetch, robots: Robots, gate: HostGate, budget: list[int], limit: int = 0) -> tuple[str, int, str]:
    """('ok'|'robots'|'blocked'|'unreachable'|'budget', status, text). robots.txt first, then the gap, then one request."""
    if budget[0] <= 0:
        return "budget", 0, ""
    if not is_public_url(url):
        return "unreachable", 0, ""
    if not robots.allowed(url):
        return "robots", 0, ""
    gate.wait(url, robots.gap_for(url))
    budget[0] -= 1
    status, final, text = fetch(url, limit) if limit else fetch(url)
    if final != url and (urlparse(final).netloc != urlparse(url).netloc) and not robots.allowed(final):
        return "robots", status, ""  # sent to another site that does not allow it: the page is not used
    if looks_blocked(status, text):
        return "blocked", status, ""
    if status in (404, 410):
        return "missing", status, ""
    if status == 0 or status >= 400:
        return "unreachable", status, ""
    return "ok", status, text


def run_job(job: Job, fetch: Fetch, on_progress: Callable[[], None] = lambda: None, gate: HostGate | None = None) -> None:
    gate = gate or HostGate()
    robots = Robots(lambda u: (lambda s, _f, t: (s, t))(*fetch(u)) if is_public_url(u) else (0, ""))
    budget = [MAX_PAGES_PER_JOB]
    wanted = [] if job.urls else [BY_ID[s] for s in job.sources if s in BY_ID]
    job.reports = [SourceReport(s.id, s.label) for s in wanted]
    per_source = max(1, math.ceil(job.count * 1.5 / max(1, len(wanted))))
    seen: set[str] = set()

    def add(rec: dict, src: Source, rep: SourceReport) -> None:
        rec = tidy(rec, src, job.query)
        if rec is None:
            return
        k = _key(rec)
        if not k or k in seen:
            return
        seen.add(k)
        rec = {**rec, "source": src.id, "source_label": src.label}
        job.results.append(rec)
        rep.found += 1

    if job.urls:
        _run_links(job, fetch, robots, gate, budget, add)
        job.percent = int(100 * (0.85 if job.follow_websites else 1))
        on_progress()

    for i, (src, rep) in enumerate(zip(wanted, job.reports)):
        if job.cancelled:
            break
        _read_source(job, src, rep, fetch, robots, gate, budget, per_source, add)
        job.percent = int(100 * (i + 1) / max(1, len(wanted)) * (0.85 if job.follow_websites else 1))
        on_progress()
        if len(job.results) >= job.count * 2:
            break

    if job.follow_websites and not job.cancelled:
        _read_websites(job, fetch, robots, gate, budget)
    job.results = job.results[: max(job.count, 1)]
    job.percent = 100
    on_progress()


def _read_source(job: Job, src: Source, rep: SourceReport, fetch: Fetch, robots: Robots, gate: HostGate, budget: list[int], per_source: int, add: Callable) -> None:
    url = src.search(job.query, job.location)
    if not url:
        rep.status, rep.message = "no_url", "This directory needs a city as well as a category."
        return
    if src.data_rows:
        _read_dataset(job, src, rep, url, fetch, robots, gate, budget, per_source, add)
        return
    outcome, _status, text = _fetch_page(url, fetch, robots, gate, budget)
    rep.pages += 1 if outcome in ("ok", "blocked", "unreachable", "missing") else 0
    if outcome != "ok":
        _explain(rep, outcome)
        return
    page = extract.parse_page(text)
    for rec in extract.businesses_from_jsonld(page.jsonld, url):
        add(rec, src, rep)
    pages_left = min(MAX_PAGES_PER_SOURCE - 1, per_source)
    for link in extract.listing_links(page, url, src.hosts, src.listing):
        if rep.found >= per_source or pages_left <= 0 or job.cancelled:
            break
        outcome, _s, body = _fetch_page(link, fetch, robots, gate, budget)
        if outcome in ("robots", "unreachable", "missing"):
            continue
        rep.pages += 1
        pages_left -= 1
        if outcome == "blocked":
            rep.status, rep.message = "blocked", "The site started refusing requests, so this directory was stopped (no workaround is tried)."
            return
        if outcome == "budget":
            break
        p = extract.parse_page(body)
        recs = extract.businesses_from_jsonld(p.jsonld, link) or [r for r in [extract.business_from_page(p, link)] if r]
        for rec in recs:
            add(rec, src, rep)
    if rep.found:
        rep.status = "ok"
    else:
        rep.status, rep.message = "empty", "The page opened but no businesses could be read from it. The site may have changed or builds its listings in the browser."


def _read_dataset(job: Job, src: Source, rep: SourceReport, url: str, fetch: Fetch, robots: Robots, gate: HostGate, budget: list[int], per_source: int, add: Callable) -> None:
    """A directory published as one data file: download it (robots.txt and the page budget still apply), then take the best matches for the keywords and the place."""
    kept = _DATASETS.get(url)
    if kept and time.monotonic() - kept[0] < DATASET_KEEP_SECONDS:
        text = kept[1]
    else:
        outcome, _status, text = _fetch_page(url, fetch, robots, gate, budget, limit=src.max_bytes)
        rep.pages += 1 if outcome in ("ok", "blocked", "unreachable", "missing") else 0
        if outcome != "ok":
            _explain(rep, outcome)
            return
        _DATASETS[url] = (time.monotonic(), text)
    for rec in (src.data_rows or (lambda *_a: []))(text, job.query, job.location, per_source * 3):
        if rep.found >= per_source:
            break
        add(rec, src, rep)
    if rep.found:
        rep.status = "ok"
    else:
        rep.status, rep.message = "empty", "Nothing in this list matched those words and that place. Try a broader word (for example software, health, fintech) or a larger area."


def _origin(url: str) -> str:
    u = urlparse(url)
    return f"{u.scheme}://{u.netloc}"


def _link_source(host: str) -> Source:
    """A stand-in 'directory' for a pasted link. With a host, a business whose "website" is just that page is treated as listed there (its website is left empty)."""
    return Source("link", "Your link", "Any", (host,) if host else (), lambda q, loc: None, re.compile(r"^$"), "A link you gave.")


def _with_contact(rec: dict, contact: dict, url: str) -> dict:
    """One business on the page: the contact details the page itself prints are the business's. Fills only what the record does not already have."""
    out = dict(rec)
    for k in ("email", "phone", "whatsapp"):
        if contact.get(k) and not out.get(k):
            out[k] = contact[k]
            if k == "email":
                out["email_from"] = "page"
    if not out.get("source_url"):
        out["source_url"] = url
    return out


def _run_links(job: Job, fetch: Fetch, robots: Robots, gate: HostGate, budget: list[int], add: Callable) -> None:
    """Pasted links. A page that is one business (its own website, or a profile page) gives that business's details. A page that lists several businesses gives
    those, and, when 'follow listings' is on, the pages it links to for each business are read too (the biggest group of look-alike links on the page)."""
    urls = job.urls[:MAX_LINKS]
    per_url = max(3, min(MAX_PAGES_PER_SOURCE, math.ceil(job.count * 1.2 / max(1, len(urls)))))
    job.reports = []
    for url in urls:
        if job.cancelled:
            break
        host = (urlparse(url).hostname or "").lower()
        rep = SourceReport("link", host or "link")
        job.reports.append(rep)
        outcome, _status, text = _fetch_page(url, fetch, robots, gate, budget)
        rep.pages += 1 if outcome in ("ok", "blocked", "unreachable", "missing") else 0
        if outcome != "ok":
            _explain(rep, outcome)
            continue
        page = extract.parse_page(text)
        recs = extract.businesses_from_jsonld(page.jsonld, url)
        contact = extract.contact_from_page(page, text)
        listing = len(recs) >= 2
        if len(recs) == 1:
            recs = [_with_contact(recs[0], contact, url)]
        elif not recs:
            one = extract.business_from_page(page, url)
            if one:
                recs = [_with_contact({**one, "website": one.get("website") or _origin(url)}, contact, url)]
        for rec in recs:
            add(rec, _link_source(host if listing else ""), rep)
        blocked = False
        if job.follow_links and len(recs) != 1:
            pages_left = per_url
            for link in extract.shape_links(page, url):
                if rep.found >= job.count or pages_left <= 0 or job.cancelled:
                    break
                o, _s, body = _fetch_page(link, fetch, robots, gate, budget)
                if o in ("robots", "unreachable", "missing"):
                    continue
                rep.pages += 1
                pages_left -= 1
                if o == "blocked":
                    blocked = True
                    break
                if o == "budget":
                    break
                p = extract.parse_page(body)
                found = extract.businesses_from_jsonld(p.jsonld, link) or [r for r in [extract.business_from_page(p, link)] if r]
                for rec in found:
                    add(rec, _link_source((urlparse(link).hostname or "").lower()), rep)
        if blocked:
            rep.status, rep.message = "blocked", "The site started refusing requests, so reading it was stopped (no workaround is tried)."
        elif rep.found:
            rep.status = "ok"
        else:
            rep.status, rep.message = "empty", "No business details could be read from this page. If it builds its list in the browser, paste the link of one business's own page instead."


def _explain(rep: SourceReport, outcome: str) -> None:
    rep.status = outcome
    rep.message = {
        "robots": "The site's robots.txt does not allow automated reading of this page, so it was not opened.",
        "blocked": "The site refused the request (or asked for a CAPTCHA), so this directory was stopped. No workaround is tried.",
        "unreachable": "The page could not be opened.",
        "missing": "The site has no page at the address built from this category. This directory can only be read by an exact category name that the site uses; try that name.",
        "budget": "The page limit for this search was reached.",
    }.get(outcome, "")


def _read_websites(job: Job, fetch: Fetch, robots: Robots, gate: HostGate, budget: list[int]) -> None:
    """For a business that lists a website but no email: its home page, then at most one contact page, for an address it prints itself."""
    left = [MAX_WEBSITE_PAGES]
    for rec in job.results:
        if job.cancelled or left[0] <= 0 or rec.get("email") or not rec.get("website"):
            continue
        site = rec["website"]
        urls = [site]
        for n in range(2):
            if not urls or left[0] <= 0:
                break
            url = urls.pop(0)
            outcome, _s, text = _fetch_page(url, fetch, robots, gate, budget)
            left[0] -= 1
            if outcome != "ok":
                break
            p = extract.parse_page(text)
            found = extract.contact_from_page(p, text)
            if found["email"]:
                rec["email"] = found["email"]
                rec["email_from"] = "website"
            if found["phone"] and not rec.get("phone"):
                rec["phone"] = found["phone"]
            if found.get("whatsapp") and not rec.get("whatsapp"):
                rec["whatsapp"] = found["whatsapp"]
            if found["email"]:
                break
            if n == 0:
                urls = extract.contact_links(p, url)[:1]
