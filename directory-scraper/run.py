"""Starts the directory reader: python directory-scraper/run.py [--port 8090] [--fetcher scrapling|urllib]"""
import argparse
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def _use_private_environment() -> None:
    """`npm run directories:start` calls plain `python`. When the reader was installed into directory-scraper/.venv, run with that Python instead."""
    candidates = [os.path.join(HERE, ".venv", "Scripts", "python.exe"), os.path.join(HERE, ".venv", "bin", "python")]
    for exe in candidates:
        if os.path.isfile(exe):
            if os.path.normcase(os.path.abspath(sys.prefix)) == os.path.normcase(os.path.abspath(os.path.join(HERE, ".venv"))):
                return  # already running inside it
            sys.exit(subprocess.call([exe, os.path.join(HERE, "run.py"), *sys.argv[1:]]))


if __name__ == "__main__":
    _use_private_environment()

from dirscrape.fetch import scrapling_fetch, urllib_fetch  # noqa: E402
from dirscrape.server import serve  # noqa: E402

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=int(os.environ.get("DIRECTORY_ENGINE_PORT", "8090")))
    ap.add_argument("--fetcher", choices=["scrapling", "urllib"], default="scrapling", help="urllib is only for checking the reader without Scrapling installed")
    a = ap.parse_args()
    serve(port=a.port, fetch=scrapling_fetch() if a.fetcher == "scrapling" else urllib_fetch())
