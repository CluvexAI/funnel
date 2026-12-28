# Directory reader (Lead Finder)

A small local service that reads business directories for **name, category, phone, email, website and address**, built on [Scrapling](https://github.com/D4Vinci/Scrapling)'s HTTP fetcher
(BSD-3-Clause; `CluvexAI/Scrapling` is a fork of it). Lead Finder's "Business directories" option talks to it, the same way it talks to the Google Maps engine.

Directories: TradeIndia, Sulekha and Y Combinator. (JustDial, IndiaMART, Yell, Yellow Pages (US) and Better Business Bureau were tried and taken out: see "What was tried" below.) Each business's own website can also be read for an email.

## Install (you run this; Cluvex never installs it for you)

Use a virtual environment so the packages stay out of your system Python. Python 3.10 or newer.

```bash
python -m venv directory-scraper/.venv
directory-scraper/.venv/Scripts/activate          # Windows   (macOS, Linux: source directory-scraper/.venv/bin/activate)
pip install -r directory-scraper/requirements.txt
```

`requirements.txt` asks for `scrapling[fetchers]`. Your note used `scrapling[ai]`: that adds an MCP server and text converters this service does not use (and includes `fetchers`), so it also works, just with more packages.
Review what you install and pin the version you have reviewed.

## Run

1. In `.env.local`: `DIRECTORY_ENGINE_URL=http://127.0.0.1:8090` (and, optionally, `DIRECTORY_ENGINE_API_KEY=` a long random value; the service reads the same variable).
2. With the virtual environment active: `npm run directories:start` (port 8090; `--port` to change).
3. Lead Finder → **Search in → Business directories**.

Checks without Scrapling or the network: `npm run directories:test` (33 tests, standard library only).

## How it behaves (on purpose)

- **robots.txt first.** Every page, and every redirect to another site, is checked against the site's robots.txt (wildcards, longest rule wins). Not allowed: the page is not opened, and the result says so. If robots.txt cannot be read (401, 403, a server error), the answer is no.
- **Honest.** It sends `CluvexLeadFinder/1.0` as its user-agent. Scrapling's browser impersonation and fake browser headers are switched off.
- **Slow.** At least 3 seconds between two requests to the same site (more if the site asks with `Crawl-delay`), at most 40 pages per search and 12 business-website pages.
- **It stops when a site says no.** A 401, 403, 429 or 503, or a CAPTCHA page, ends that directory for the search. There is no retry, proxy, rotation, CAPTCHA solving or browser automation.
- **Public addresses only.** Business websites found in listings are untrusted: http(s) only, and the host must resolve to a public address, so a listing can never point the reader at this computer or your network.
- **Local only.** It listens on 127.0.0.1, answers only local Host names, and needs the API key if one is set. Two searches at a time.
- It reads what a listing publishes (schema.org data, `tel:` and `mailto:` links, addresses printed on the page). It does not log in or read anything behind a login.

## What to expect

## What was tried

One small search per directory, with the reader's own manners, on 2026-12-21:

| Directory | Result | Now |
|---|---|---|
| Sulekha | Works: providers with names and some phone numbers. | Kept. India only. |
| TradeIndia | Opens, but pages carry little contact data. | Kept. India, suppliers. |
| Y Combinator | The site builds its list in the browser and disallows its company search in robots.txt. | Kept, but read from the public company list (`https://yc-oss.github.io/api/companies/all.json`, an open mirror of Y Combinator's public list) instead of the site. Matches your words and place. Name, website, place and what the company does; no phone or email. |
| JustDial | Refuses the request. | Removed. |
| Yell | Refuses the request. | Removed. |
| Yellow Pages (US) | robots.txt does not allow the search page. | Removed. |
| Better Business Bureau | robots.txt does not allow the search page. | Removed. |
| IndiaMART | No page exists for a free-text category (404). | Removed. |

Making the removed ones work would mean pretending to be a browser, solving CAPTCHAs or ignoring robots.txt. The reader does none of that. For the United States, United Kingdom and most other places, the Google Maps source in Lead Finder is the one with phone numbers and websites.

- Several of these sites **do not allow** automated reading of their search pages (Y Combinator's `/companies?` search, IndiaMART and TradeIndia search paths) or **refuse unknown readers** (Yellow Pages answered 403 to a plain request; JustDial and BBB build much of their listings in the browser). For those the result shows the reason and no businesses. That is the intended outcome, not a bug.
- The search addresses in `dirscrape/sources.py` were written from each site's public pages and robots.txt, **not tested against the live sites**. Sites change; when one stops matching, only that directory comes back empty.
- Each site's terms of use may also restrict automated copying, whatever robots.txt says. Check them before you rely on a directory. Contact details you collect are personal data in many places: use them in line with the law where the business is (for example India's DPDP Act, the UK's PECR and UK GDPR, CAN-SPAM), and with Cluvex's own outreach rules.
