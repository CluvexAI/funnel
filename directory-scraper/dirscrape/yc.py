"""Y Combinator companies, from the public company list at https://yc-oss.github.io/api/companies/all.json (an open, unofficial mirror of the companies
Y Combinator lists publicly; MIT licensed, see github.com/yc-oss/api). ycombinator.com builds its own list in the browser and disallows its company search in
robots.txt, so this reads the data file, which is meant to be downloaded, instead of the site. One download, then the keywords and the place are matched here.

The list holds name, website, place(s), a one-line description, industry and tags. It has no phone numbers or emails (the reader can still look for an email on
each company's own website). The match is simple on purpose: every record is scored, the best are returned."""

from __future__ import annotations

import json
import re

DATA_URL = "https://yc-oss.github.io/api/companies/all.json"
MAX_BYTES = 24_000_000  # the file is about 11 MB

STOPWORDS = {"company", "companies", "business", "businesses", "services", "service", "firm", "firms", "agency", "agencies", "shop", "shops", "store", "stores", "near", "in", "the", "and", "of", "for", "a"}
# A short or general word people type for a startup list, and the words the list itself uses for it.
SYNONYMS = {
    "it": ("software", "saas", "developer tools", "devops", "cloud", "infrastructure", "enterprise"),
    "tech": ("software", "saas", "developer tools", "ai", "infrastructure"),
    "software": ("saas", "developer tools", "enterprise software"),
    "ai": ("artificial intelligence", "machine learning", "generative ai", "llm"),
    "health": ("healthcare", "biotech", "medical"),
    "finance": ("fintech", "payments", "banking"),
    "ecommerce": ("e-commerce", "retail", "marketplace"),
}

US_STATES = {
    "alabama": "AL", "alaska": "AK", "arizona": "AZ", "arkansas": "AR", "california": "CA", "colorado": "CO", "connecticut": "CT", "delaware": "DE", "florida": "FL",
    "georgia": "GA", "hawaii": "HI", "idaho": "ID", "illinois": "IL", "indiana": "IN", "iowa": "IA", "kansas": "KS", "kentucky": "KY", "louisiana": "LA", "maine": "ME",
    "maryland": "MD", "massachusetts": "MA", "michigan": "MI", "minnesota": "MN", "mississippi": "MS", "missouri": "MO", "montana": "MT", "nebraska": "NE", "nevada": "NV",
    "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", "ohio": "OH", "oklahoma": "OK",
    "oregon": "OR", "pennsylvania": "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", "tennessee": "TN", "texas": "TX", "utah": "UT",
    "vermont": "VT", "virginia": "VA", "washington": "WA", "west virginia": "WV", "wisconsin": "WI", "wyoming": "WY", "district of columbia": "DC",
}
COUNTRIES = {
    "united states": ("United States", "USA"), "usa": ("United States", "USA"), "us": ("United States", "USA"), "united kingdom": ("United Kingdom", "UK", "England", "Scotland", "Wales"),
    "uk": ("United Kingdom", "UK", "England", "Scotland", "Wales"), "uae": ("United Arab Emirates", "UAE"),
}


def _words(text: str) -> list[str]:
    return [w for w in re.split(r"[^a-z0-9+#.-]+", text.lower()) if w]


def query_terms(query: str) -> list[str]:
    return [w for w in _words(query) if w not in STOPWORDS]


def _has(haystack: str, term: str) -> bool:
    """A short word must stand alone ("it" is not in "with"); a longer one may be part of a word."""
    if len(term) <= 3:
        return re.search(r"(?<![a-z0-9])" + re.escape(term) + r"(?![a-z0-9])", haystack) is not None
    return term in haystack


def _location_forms(token: str) -> list[str]:
    t = token.strip()
    if not t:
        return []
    low = t.lower()
    forms = [t]
    if low in US_STATES:
        forms.append(US_STATES[low])  # "California" is written "CA" in the list
    return forms


def _place_matches(all_locations: str, forms: list[str]) -> bool:
    low = all_locations.lower()
    for f in forms:
        if len(f) == 2 and f.isupper():  # a state code: capitals, standing alone (", CA,"), so it is not "ca" inside a word
            if re.search(r"(?<![A-Za-z])" + re.escape(f) + r"(?![A-Za-z])", all_locations):
                return True
        elif f.lower() in low:
            return True
    return False


def _place_tokens(location: str) -> tuple[list[str], list[str]]:
    """(city or state forms, country forms) from "City, State, Country"."""
    parts = [p.strip() for p in (location or "").split(",") if p.strip()]
    local = [f for p in parts[:2] for f in _location_forms(p)]
    country: list[str] = []
    if len(parts) >= 3 or (len(parts) == 2 and parts[-1].lower() in COUNTRIES):
        last = parts[-1]
        country = list(COUNTRIES.get(last.lower(), (last,)))
    return local, country


def _record(c: dict) -> dict:
    slug = str(c.get("slug") or "").strip()
    industry = str(c.get("industry") or "").strip()
    sub = str(c.get("subindustry") or "").split("->")[-1].strip()
    return {
        "name": str(c.get("name") or "").strip(),
        "category": " · ".join(x for x in (industry if industry != "Unspecified" else "", sub) if x),
        "phone": "", "email": "",
        "website": str(c.get("website") or "").strip(),
        "address": str(c.get("all_locations") or "").strip(),
        "description": str(c.get("one_liner") or "").strip()[:200],
        "source_url": f"https://www.ycombinator.com/companies/{slug}" if re.fullmatch(r"[a-z0-9-]+", slug) else "",
        "rating": None, "reviews": None,
    }


def rows(text: str, query: str, location: str, limit: int) -> list[dict]:
    """The best `limit` companies for the keywords and the place, best first. Companies that closed (status Inactive) are left out."""
    try:
        data = json.loads(text)
    except ValueError:
        return []
    if not isinstance(data, list):
        return []
    terms = query_terms(query)
    local, country = _place_tokens(location)
    scored: list[tuple[float, dict]] = []
    for c in data:
        if not isinstance(c, dict) or str(c.get("status") or "") == "Inactive" or not c.get("name"):
            continue
        places = str(c.get("all_locations") or "")
        place_score = 0.0
        if local:
            if not _place_matches(places, local):
                continue  # a city or state was given: it has to be there
            place_score = 2.0
        elif country:
            if not _place_matches(places, country):
                continue
            place_score = 1.0
        tags = " ".join(str(t) for t in (c.get("tags") or []))
        strong = f"{c.get('name', '')} {tags} {c.get('industry', '')} {c.get('subindustry', '')}".lower()
        weak = f"{c.get('one_liner', '')} {c.get('long_description', '')}".lower()
        score = place_score
        if terms:
            hit = 0.0
            for t in terms:
                alts = (t,) + SYNONYMS.get(t, ())
                if any(_has(strong, a) for a in alts):
                    hit += 2.0
                elif len(t) > 2 and any(_has(weak, a) for a in alts):
                    hit += 1.0
            if hit == 0:
                continue
            score += hit
        if c.get("top_company"):
            score += 0.2
        scored.append((score, c))
    scored.sort(key=lambda x: -x[0])
    return [_record(c) for _s, c in scored[: max(1, limit)]]
