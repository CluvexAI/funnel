"""A small local HTTP service: Cluvex starts a search, then polls it. Same shape as the Maps scraper engine.
   GET  /health                   -> {ok}
   GET  /api/v1/sources           -> the directories it can read
   POST /api/v1/jobs              {name, query, location, sources[], count, follow_websites}  -> {id}
                                  or {name, urls[<=5], count, follow_websites, follow_links}  (pasted links instead of directories)  -> {id}
   GET  /api/v1/jobs/<id>         -> {id, name, status, percent, error, sources[], results[]}
   DELETE /api/v1/jobs/<id>       -> stops it
It only listens on this computer, only answers local Host names, and (when DIRECTORY_ENGINE_API_KEY is set) needs it in the x-api-key header."""

from __future__ import annotations

import hmac
import json
import os
import re
import threading
import time
import uuid
from dataclasses import asdict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Callable
from urllib.parse import urlparse

from .fetch import Fetch, scrapling_fetch
from .runner import Job, run_job
from .sources import BY_ID, public_list

MAX_RUNNING = 2
KEEP_JOBS = 50
MAX_BODY = 20_000
LOCAL_HOSTS = {"localhost", "127.0.0.1", "[::1]", "::1"}
COUNTS = (5, 10, 15, 20, 25, 30)


def _clean_urls(v: object) -> list[str]:
    """Pasted links: http(s) only, no passwords in them, no fragments, at most five, once each."""
    out: list[str] = []
    for raw in (v if isinstance(v, list) else []):
        t = str(raw or "").strip()[:2000]
        u = urlparse(t)
        if u.scheme not in ("http", "https") or not u.hostname or u.username or u.password:
            continue
        clean = t.split("#")[0]
        if clean not in out:
            out.append(clean)
    return out[:5]


class Store:
    def __init__(self, fetch: Fetch) -> None:
        self.fetch = fetch
        self.jobs: dict[str, dict] = {}
        self.lock = threading.Lock()

    def running(self) -> int:
        return sum(1 for j in self.jobs.values() if j["status"] in ("pending", "working"))

    def start(self, name: str, body: dict, runner: Callable[[Job, Fetch], None] = run_job) -> tuple[str | None, str]:
        query = str(body.get("query") or "").strip()[:80]
        location = str(body.get("location") or "").strip()[:120]
        sources = [s for s in dict.fromkeys(body.get("sources") or []) if s in BY_ID]
        count = int(body["count"]) if str(body.get("count", "")).isdigit() and int(body["count"]) in COUNTS else 20
        urls = _clean_urls(body.get("urls"))
        if body.get("urls") and not urls:
            return None, "Paste a link that starts with http:// or https://."
        if not urls and len(query) < 2:
            return None, "Enter what kind of business."
        if not urls and not sources:
            return None, "Choose at least one directory."
        with self.lock:
            if self.running() >= MAX_RUNNING:
                return None, "Two searches are already running. Try again in a minute."
            jid = str(uuid.uuid4())
            job = Job(query=query, location=location, count=count, sources=[] if urls else sources, follow_websites=body.get("follow_websites") is not False,
                      urls=urls, follow_links=body.get("follow_links") is not False)
            self.jobs[jid] = {"id": jid, "name": str(name)[:80], "status": "pending", "error": "", "job": job, "at": time.time()}
            for old in sorted(self.jobs, key=lambda k: self.jobs[k]["at"])[: max(0, len(self.jobs) - KEEP_JOBS)]:
                if self.jobs[old]["status"] not in ("pending", "working"):
                    del self.jobs[old]
        threading.Thread(target=self._run, args=(jid, runner), daemon=True).start()
        return jid, ""

    def _run(self, jid: str, runner: Callable[[Job, Fetch], None]) -> None:
        entry = self.jobs[jid]
        entry["status"] = "working"
        try:
            runner(entry["job"], self.fetch)
            entry["status"] = "ok"
        except Exception as e:  # a failed job reports; it never stops the service
            entry["status"], entry["error"] = "failed", f"The search stopped: {type(e).__name__}."

    def view(self, jid: str) -> dict | None:
        e = self.jobs.get(jid)
        if not e:
            return None
        j: Job = e["job"]
        return {"id": jid, "name": e["name"], "status": e["status"], "percent": j.percent, "error": e["error"], "places": len(j.results),
                "sources": [asdict(r) for r in j.reports], "results": j.results}

    def cancel(self, jid: str) -> bool:
        e = self.jobs.get(jid)
        if e:
            e["job"].cancelled = True
        return bool(e)


def make_handler(store: Store, api_key: str):
    class Handler(BaseHTTPRequestHandler):
        server_version = "DirectoryReader"

        def log_message(self, *_a) -> None:  # no request logging: queries are customers' business
            pass

        def _send(self, code: int, obj: object) -> None:
            data = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def _ok(self) -> bool:
            host = (self.headers.get("Host") or "").rsplit(":", 1)[0].lower() if not (self.headers.get("Host") or "").startswith("[") else "[::1]"
            if host not in LOCAL_HOSTS:
                self._send(403, {"error": "Not a local request."})
                return False
            if api_key and not hmac.compare_digest(self.headers.get("x-api-key", ""), api_key):
                self._send(401, {"error": "Wrong or missing API key."})
                return False
            return True

        def do_GET(self) -> None:  # noqa: N802
            if not self._ok():
                return
            if self.path == "/health":
                return self._send(200, {"ok": True, "running": store.running()})
            if self.path == "/api/v1/sources":
                return self._send(200, public_list())
            m = re.fullmatch(r"/api/v1/jobs/([0-9a-f-]{36})", self.path)
            v = store.view(m.group(1)) if m else None
            self._send(200, v) if v else self._send(404, {"error": "Not found."})

        def do_POST(self) -> None:  # noqa: N802
            if not self._ok():
                return
            if self.path != "/api/v1/jobs":
                return self._send(404, {"error": "Not found."})
            n = int(self.headers.get("Content-Length") or 0)
            if n <= 0 or n > MAX_BODY:
                return self._send(400, {"error": "Bad request."})
            try:
                body = json.loads(self.rfile.read(n))
                assert isinstance(body, dict)
            except (ValueError, AssertionError):
                return self._send(400, {"error": "Bad request."})
            jid, err = store.start(str(body.get("name") or ""), body)
            self._send(202, {"id": jid}) if jid else self._send(429 if "running" in err else 400, {"error": err})

        def do_DELETE(self) -> None:  # noqa: N802
            if not self._ok():
                return
            m = re.fullmatch(r"/api/v1/jobs/([0-9a-f-]{36})", self.path)
            self._send(200, {"ok": True}) if (m and store.cancel(m.group(1))) else self._send(404, {"error": "Not found."})

    return Handler


def serve(host: str = "127.0.0.1", port: int = 8090, fetch: Fetch | None = None) -> None:
    if host not in ("127.0.0.1", "::1", "localhost"):
        raise SystemExit("This service only listens on this computer (127.0.0.1).")
    store = Store(fetch or scrapling_fetch())
    key = (os.environ.get("DIRECTORY_ENGINE_API_KEY") or os.environ.get("SCRAPER_API_KEY") or "").strip()
    srv = ThreadingHTTPServer((host, port), make_handler(store, key))
    print(f"Directory reader listening on http://{host}:{port} (API key {'required' if key else 'not set'})", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
