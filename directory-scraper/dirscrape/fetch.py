"""Fetching, through Scrapling's plain HTTP Fetcher. It is told NOT to pretend to be a browser: no stealth headers and no TLS impersonation, and it says who it is.
`fetch(url)` returns (status, final_url, text). It never raises: a failure is status 0."""

from __future__ import annotations

from typing import Callable

from .politeness import USER_AGENT

MAX_BYTES = 1_500_000
Fetch = Callable[..., "tuple[int, str, str]"]  # fetch(url) or fetch(url, limit): the text is cut at `limit` bytes (default MAX_BYTES)


def scrapling_fetch(timeout: int = 20) -> Fetch:
    try:
        from scrapling.fetchers import Fetcher  # installed with: pip install -r requirements.txt
    except ImportError as e:  # pragma: no cover - depends on the machine
        raise RuntimeError("Scrapling is not installed. Run: pip install -r requirements.txt (inside this folder's virtual environment).") from e

    def fetch(url: str, limit: int = MAX_BYTES) -> tuple[int, str, str]:
        try:
            page = Fetcher.get(
                url, stealthy_headers=False, impersonate=None, follow_redirects="safe", timeout=timeout, retries=1,
                headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml,text/plain;q=0.8"},
            )
            body = getattr(page, "body", b"") or b""
            text = body.decode("utf-8", "replace") if isinstance(body, (bytes, bytearray)) else str(body)
            final = str(getattr(page, "url", "") or url)
            return int(getattr(page, "status", 0) or 0), final, text[:limit]
        except Exception:
            return 0, url, ""

    return fetch


def urllib_fetch(timeout: int = 20) -> Fetch:
    """A stand-in with the same manners (same user-agent, no tricks), for checking the reader without Scrapling. Not used unless asked for."""
    import urllib.error
    import urllib.request

    def fetch(url: str, limit: int = MAX_BYTES) -> tuple[int, str, str]:
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml,text/plain;q=0.8"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:  # noqa: S310 - http(s) only, checked by the caller
                return r.status, r.geturl(), r.read(limit).decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            return e.code, url, ""
        except Exception:
            return 0, url, ""

    return fetch
