"""Reads business details out of a directory page: schema.org JSON-LD first, then the page's own tel: and mailto: links. Standard library only."""

from __future__ import annotations

import html
import json
import re
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]{1,64}@[A-Za-z0-9\-]{1,63}(?:\.[A-Za-z0-9\-]{1,63})*\.[A-Za-z]{2,24}")
JUNK_EMAIL_END = (".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".css", ".js", ".woff", ".woff2", ".ico")
JUNK_EMAIL_DOMAINS = {"example.com", "example.org", "domain.com", "email.com", "yourdomain.com", "sentry.io", "wixpress.com", "sentry-next.wixpress.com"}
JUNK_EMAIL_LOCAL = {"example", "your", "yourname", "name", "email", "user", "username", "test", "noreply", "no-reply", "donotreply"}

# schema.org types that mean "a business or organisation" (anything ending in Business, Store or Restaurant also counts).
BUSINESS_TYPES = {
    "localbusiness", "organization", "corporation", "store", "restaurant", "dentist", "physician", "medicalbusiness", "medicalclinic", "hospital", "pharmacy", "lodgingbusiness", "hotel",
    "professionalservice", "legalservice", "attorney", "accountingservice", "financialservice", "bank", "realestateagent", "autorepair", "autodealer", "beautysalon", "hairsalon", "gym",
    "healthclub", "sportsactivitylocation", "childcare", "school", "educationalorganization", "cafeorcoffeeshop", "bakery", "barorpub", "foodestablishment", "homeandconstructionbusiness",
    "electrician", "plumber", "roofingcontractor", "movingcompany", "locksmith", "veterinarycare", "travelagency", "drycleaningorlaundry", "ngo", "onlinebusiness", "onlinestore",
}


class Page:
    """What a parser pass found on one page."""

    def __init__(self) -> None:
        self.jsonld: list[str] = []
        self.links: list[tuple[str, str]] = []
        self.mailtos: list[str] = []
        self.tels: list[str] = []
        self.title = ""
        self.meta: dict[str, str] = {}
        self.h1 = ""


class _Parser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.page = Page()
        self._in_ld = False
        self._ld: list[str] = []
        self._in_title = False
        self._in_h1 = False
        self._a_href: str | None = None
        self._a_text: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "script" and "ld+json" in a.get("type", "").lower():
            self._in_ld, self._ld = True, []
        elif tag == "title":
            self._in_title = True
        elif tag == "h1" and not self.page.h1:
            self._in_h1 = True
        elif tag == "meta":
            key = (a.get("property") or a.get("name") or "").lower()
            if key and a.get("content"):
                self.page.meta.setdefault(key, a["content"].strip())
        elif tag == "a" and a.get("href"):
            self._a_href, self._a_text = a["href"].strip(), []
            href = self._a_href
            low = href.lower()
            if low.startswith("mailto:"):
                self.page.mailtos.append(html.unescape(href[7:].split("?")[0]).strip())
            elif low.startswith("tel:"):
                self.page.tels.append(html.unescape(href[4:]).strip())

    def handle_endtag(self, tag: str) -> None:
        if tag == "script" and self._in_ld:
            self.page.jsonld.append("".join(self._ld))
            self._in_ld = False
        elif tag == "title":
            self._in_title = False
        elif tag == "h1":
            self._in_h1 = False
        elif tag == "a" and self._a_href is not None:
            self.page.links.append((self._a_href, " ".join("".join(self._a_text).split())[:120]))
            self._a_href = None

    def handle_data(self, data: str) -> None:
        if self._in_ld:
            self._ld.append(data)
        if self._in_title and len(self.page.title) < 200:
            self.page.title += data
        if self._in_h1 and len(self.page.h1) < 200:
            self.page.h1 += data
        if self._a_href is not None:
            self._a_text.append(data)


def parse_page(markup: str) -> Page:
    p = _Parser()
    try:
        p.feed(markup[:2_000_000])
        p.close()
    except Exception:  # broken markup must never stop a job
        pass
    p.page.title = " ".join(p.page.title.split())
    p.page.h1 = " ".join(p.page.h1.split())
    return p.page


# ─── Cleaning ─────────────────────────────────────────────────────────────────

def clean_text(v: object, limit: int = 200) -> str:
    return " ".join(html.unescape(str(v or "")).split())[:limit]


def clean_phone(v: object) -> str:
    raw = html.unescape(str(v or "")).strip()
    digits = re.sub(r"\D", "", raw)
    if not 7 <= len(digits) <= 15:
        return ""
    return ("+" if raw.lstrip().startswith("+") else "") + digits


def clean_email(v: object) -> str:
    e = html.unescape(str(v or "")).strip().strip("<>.,;:").lower()
    if not EMAIL_RE.fullmatch(e):
        return ""
    local, domain = e.rsplit("@", 1)
    if e.endswith(JUNK_EMAIL_END) or domain in JUNK_EMAIL_DOMAINS or local in JUNK_EMAIL_LOCAL or "@2x" in e:
        return ""
    return e


def http_url(v: object) -> str:
    u = str(v or "").strip()
    return u[:300] if re.match(r"^https?://[^\s]+$", u, re.I) else ""


def emails_in(markup: str, limit: int = 3) -> list[str]:
    """Addresses written on the page (the page's own contact details). Junk, image names and placeholders are dropped."""
    out: list[str] = []
    for m in EMAIL_RE.finditer(html.unescape(markup[:1_500_000])):
        e = clean_email(m.group(0))
        if e and e not in out:
            out.append(e)
        if len(out) >= limit:
            break
    return out


# ─── JSON-LD ──────────────────────────────────────────────────────────────────

def _types(node: dict) -> set[str]:
    t = node.get("@type")
    items = t if isinstance(t, list) else [t]
    return {str(x).rsplit("/", 1)[-1].lower() for x in items if x}


def _is_business(node: dict) -> bool:
    for t in _types(node):
        if t in BUSINESS_TYPES or t.endswith(("business", "store", "restaurant", "clinic", "shop", "service")):
            return True
    return False


def _address(a: object) -> dict[str, str]:
    if isinstance(a, str):
        return {"address": clean_text(a, 300)}
    if isinstance(a, dict):
        street, city = clean_text(a.get("streetAddress")), clean_text(a.get("addressLocality"))
        state, pin = clean_text(a.get("addressRegion")), clean_text(a.get("postalCode"), 20)
        full = ", ".join(x for x in (street, city, state, pin) if x)
        return {"address": full, "street": street, "city": city, "state": state, "pin_code": pin}
    return {}


def _category(node: dict) -> str:
    for key in ("category", "servesCuisine", "knowsAbout"):
        v = node.get(key)
        if isinstance(v, list):
            v = ", ".join(str(x) for x in v[:3])
        if v:
            return clean_text(v, 80)
    for t in sorted(_types(node) - {"localbusiness", "organization", "thing"}):
        return re.sub(r"(?<!^)(?=[A-Z])", " ", t.title())[:60] if t.isalpha() else t[:60]
    return ""


def _walk(obj: object, out: list[dict], depth: int = 0) -> None:
    if depth > 6:
        return
    if isinstance(obj, list):
        for x in obj[:200]:
            _walk(x, out, depth + 1)
    elif isinstance(obj, dict):
        if _is_business(obj) and obj.get("name"):
            out.append(obj)
        for key in ("@graph", "itemListElement", "item", "mainEntity", "hasPart", "subOrganization", "provider"):
            if key in obj:
                _walk(obj[key], out, depth + 1)


def businesses_from_jsonld(blocks: list[str], page_url: str) -> list[dict]:
    """Every business that a page declares in its schema.org data, as plain dicts. Bad JSON is skipped."""
    found: list[dict] = []
    for raw in blocks:
        try:
            data = json.loads(raw.strip().rstrip(";"))
        except ValueError:
            continue
        _walk(data, found)
    out: list[dict] = []
    for n in found:
        name = clean_text(n.get("name"), 120)
        if not name:
            continue
        email = clean_email(n.get("email"))
        site = http_url(urljoin(page_url, str(n.get("url") or ""))) if n.get("url") else ""
        rating = n.get("aggregateRating") if isinstance(n.get("aggregateRating"), dict) else {}
        rec = {
            "name": name, "category": _category(n), "phone": clean_phone(n.get("telephone")), "email": email, "website": site,
            "rating": _num(rating.get("ratingValue")), "reviews": _num(rating.get("reviewCount") or rating.get("ratingCount")), "source_url": page_url,
            **_address(n.get("address")),
        }
        out.append(rec)
    return out


def _num(v: object) -> float | None:
    try:
        f = float(str(v).replace(",", ""))
        return f if f == f else None
    except (TypeError, ValueError):
        return None


def business_from_page(page: Page, page_url: str) -> dict | None:
    """A single-business page with no schema.org data: its heading plus the phone and email it prints. Needs a name and a way to reach them."""
    name = clean_text(page.h1 or page.meta.get("og:title") or page.title, 120)
    name = re.split(r"\s[|\u2013\u2014-]\s", name)[0].strip()
    phone = next((p for p in (clean_phone(t) for t in page.tels) if p), "")
    email = next((e for e in (clean_email(m) for m in page.mailtos) if e), "")
    if len(name) < 2 or not (phone or email):
        return None
    return {"name": name, "category": "", "phone": phone, "email": email, "website": "", "rating": None, "reviews": None, "address": "", "source_url": page_url}


WA_RE = re.compile(r"(?:wa\.me/|whatsapp\.com/send/?\?(?:[^\"'#\s]*&)?phone=|whatsapp://send\?(?:[^\"'#\s]*&)?phone=)\+?(\d{7,15})", re.I)


def whatsapp_from_page(page: Page) -> str:
    """The number behind a WhatsApp chat link (wa.me/…, api.whatsapp.com/send?phone=…) on the page, in international form; empty when there is none."""
    for href, _text in page.links:
        m = WA_RE.search(href)
        if m:
            return "+" + m.group(1)
    return ""


def contact_from_page(page: Page, markup: str) -> dict[str, str]:
    """An email, phone and WhatsApp number a business prints on its own site: mailto:, tel: and chat links first, then addresses written in the page."""
    email = next((e for e in (clean_email(m) for m in page.mailtos) if e), "") or next(iter(emails_in(markup, 1)), "")
    phone = next((p for p in (clean_phone(t) for t in page.tels) if p), "")
    return {"email": email, "phone": phone, "whatsapp": whatsapp_from_page(page)}


# ─── Links ────────────────────────────────────────────────────────────────────

def listing_links(page: Page, base_url: str, allowed_hosts: tuple[str, ...], path_re: re.Pattern[str], limit: int = 60) -> list[str]:
    """Links on the page that look like a business's own listing, on the directory's own hosts, without repeats."""
    seen: set[str] = set()
    out: list[str] = []
    for href, _text in page.links:
        if href.startswith(("#", "javascript:", "mailto:", "tel:")):
            continue
        url = urljoin(base_url, href).split("#")[0]
        u = urlparse(url)
        host = (u.hostname or "").lower()
        if u.scheme not in ("http", "https") or not any(host == h or host.endswith("." + h) for h in allowed_hosts):
            continue
        if not path_re.search(u.path) or url in seen or url == base_url:
            continue
        seen.add(url)
        out.append(url)
        if len(out) >= limit:
            break
    return out


def contact_links(page: Page, base_url: str) -> list[str]:
    """A business website's own contact pages (same site only), at most two."""
    host = (urlparse(base_url).hostname or "").lower()
    out: list[str] = []
    for href, text in page.links:
        if not re.search(r"contact|reach-us|get-in-touch", f"{href} {text}", re.I):
            continue
        url = urljoin(base_url, href).split("#")[0]
        u = urlparse(url)
        if u.scheme in ("http", "https") and (u.hostname or "").lower() == host and url not in out and url != base_url:
            out.append(url)
        if len(out) >= 2:
            break
    return out


NOT_A_LISTING = re.compile(r"/(?:login|log-in|signin|sign-in|signup|sign-up|register|account|cart|checkout|about|contact|privacy|terms|policy|cookie|faq|help|support|blog|news|careers?|jobs|sitemap|search|tag|tags|category|categories|page|feed|rss|wp-admin|wp-json|cdn-cgi)(?:/|$|\?)|\.(?:jpe?g|png|gif|webp|svg|css|js|pdf|zip|xml|ico)$", re.I)


def shape_links(page: Page, base_url: str, limit: int = 40) -> list[str]:
    """For a directory page the reader does not know: the links to individual businesses, guessed from the page itself. Links on the same site are grouped by the
    shape of their path (how many parts, which section); the biggest group of at least three, without navigation and account pages, is taken as the listings."""
    base = urlparse(base_url)
    host = (base.hostname or "").lower()
    groups: dict[tuple, list[str]] = {}
    seen: set[str] = set()
    for href, _text in page.links:
        if href.startswith(("#", "javascript:", "mailto:", "tel:", "sms:")):
            continue
        url = urljoin(base_url, href).split("#")[0]
        u = urlparse(url)
        if u.scheme not in ("http", "https") or (u.hostname or "").lower() != host or url in seen or url.rstrip("/") == base_url.rstrip("/"):
            continue
        parts = [p for p in u.path.split("/") if p]
        if not parts or NOT_A_LISTING.search(u.path):
            continue
        seen.add(url)
        key = (len(parts), parts[0] if len(parts) > 1 else "", bool(re.search(r"[0-9]|-", parts[-1])))
        groups.setdefault(key, []).append(url)
    big = [(len(v), k, v) for k, v in groups.items() if len(v) >= 3]
    if not big:
        return []
    big.sort(key=lambda t: (-t[0], -t[1][0]))
    return big[0][2][:limit]
