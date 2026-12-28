"""The directories the reader knows: where to look for a search, and which links on the page are a business's own listing.
These addresses were written from each site's public pages and robots.txt. Sites change: when one stops matching, the job reports it for that source (it does not guess)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Callable

from . import yc


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def title_slug(text: str) -> str:
    return "-".join(w.capitalize() for w in re.split(r"[^A-Za-z0-9]+", text) if w)


@dataclass(frozen=True)
class Source:
    id: str
    label: str
    region: str
    hosts: tuple[str, ...]
    search: Callable[[str, str], str | None]
    listing: re.Pattern[str]
    note: str
    # A directory published as one data file instead of pages: `data_rows(text, query, location, limit)` turns the download into businesses.
    data_rows: Callable[[str, str, str, int], list[dict]] | None = None
    max_bytes: int = 0


def _city(location: str) -> str:
    return (location or "").split(",")[0].strip()


SOURCES: tuple[Source, ...] = (
    Source("tradeindia", "TradeIndia", "India", ("tradeindia.com",),
           lambda q, loc: f"https://www.tradeindia.com/products/{slug(q)}.html" if q.strip() else None,
           re.compile(r"^/(?:[a-z0-9-]+/?|products/[^/]+/?)$"), "India, suppliers. Its search pages are disallowed by robots.txt, so only category pages are tried."),
    Source("sulekha", "Sulekha", "India", ("sulekha.com",),
           lambda q, loc: f"https://www.sulekha.com/{slug(q)}/{slug(_city(loc))}" if _city(loc) and q.strip() else None,
           re.compile(r"^/[^/]+/[^/]+/[^/]+$"), "India, local services."),
    Source("ycombinator", "Y Combinator", "Startups, worldwide", ("yc-oss.github.io",),
           lambda q, loc: yc.DATA_URL,
           re.compile(r"^$"), "Startups. Read from the public Y Combinator company list (name, website, place, what they do), not from ycombinator.com. No phone numbers or emails.",
           data_rows=yc.rows, max_bytes=yc.MAX_BYTES),
)

# Directories that were tried and taken out because a plain, polite reader cannot read them (checked 2026-12-21): JustDial and Yell refuse the request,
# Yellow Pages (US) and Better Business Bureau do not allow their search pages in robots.txt, IndiaMART has no page for a free-text category.
# Getting round that would mean pretending to be a browser or ignoring robots.txt, which the reader does not do.

BY_ID = {s.id: s for s in SOURCES}


def public_list() -> list[dict[str, str]]:
    return [{"id": s.id, "label": s.label, "region": s.region, "note": s.note} for s in SOURCES]
