# Snov.io Database Search: Analysis and Implementation Plan
Source analyzed: https://app.snov.io/database-search/prospects (Nov 17, 2026)

## 1. What the page does
- AI prompt box (BETA), example: "Founders of US companies in healthcare industry". The prompt is converted into structured filters.
- Left filter rail: person, industry, company, location and similar filters.
- Saved searches and recent searches (each recent search can be opened to see details).
- Daily AI-search quota shown as a counter (0/10).
- Results are prospects. Email and phone are revealed per prospect using credits.
- Related tools in the same app: Domain Search, LinkedIn Search (Chrome extension), Email Search, Bulk Email Search, Email Verifier, campaigns.

How Snov gets LinkedIn leads: a Chrome extension reads the LinkedIn page the user is viewing (search results or profile). Emails are not read from LinkedIn. They are found from name + company domain using pattern guessing plus verification. Phones come from a data provider.

## 2. Target system

```
Chrome extension (user-viewed LinkedIn pages)
        |  POST /api/ingest
        
FastAPI backend ---- SQLite/Postgres
   |-- /api/search           (AI prompt -> filters -> SQL)
   |-- /api/prospects/{id}/enrich
   |       |-- email finder: patterns -> MX -> SMTP probe
   |       |-- phone enrich: licensed provider API
   |-- /api/export.csv
   |-- /api/suppress         (opt-out / erase)
```

### Data model
```sql
CREATE TABLE prospects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  linkedin_url TEXT UNIQUE,
  first_name TEXT, last_name TEXT, full_name TEXT,
  headline TEXT, title TEXT, company TEXT, company_domain TEXT,
  location TEXT, industry TEXT, seniority TEXT,
  email TEXT, email_status TEXT DEFAULT 'unknown', -- unknown|valid|risky|invalid|catch_all
  phone TEXT, phone_source TEXT,
  source TEXT DEFAULT 'extension',
  captured_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE suppression (email TEXT PRIMARY KEY, linkedin_url TEXT, reason TEXT, created_at TEXT);
CREATE TABLE saved_searches (id INTEGER PRIMARY KEY AUTOINCREMENT, query TEXT, filters TEXT, created_at TEXT);
```

## 3. Components

### 3.1 Prompt to filters (`nlquery.py`)
Rule-based parser (swap for an LLM call later). Extracts titles (founder, CEO, VP, director), locations (US, UK, India, etc.), industry ("in X industry"), and employee range.
Example: "Founders of US companies in healthcare industry" becomes
`{"titles":["founder"],"locations":["United States"],"industries":["healthcare"]}`.

### 3.2 LinkedIn capture (Chrome MV3 extension)
- Content script runs on `linkedin.com/search/results/people/*` and `linkedin.com/in/*`.
- Two buttons: **Capture page** and **Capture & next**. One click equals one page. No background crawling.
- Extracts from what is already rendered: profile URL, full name, headline, title, company, location.
- Selectors are heuristic (profile links and visible text lines, not class names) because LinkedIn's DOM changes often. Tune as needed.
- Background service worker forwards data to your backend with `X-API-Key`.

Headline split used for title and company:
```js
const splitHeadline = (h) => {
  const m = h.match(/^(.*?)\s+(?:at|@|\|)\s+(.+)$/i);
  return m ? { title: m[1].trim(), company: m[2].trim() } : { title: h.trim(), company: null };
};
```

### 3.3 Email finder (`emailfinder.py`)
1. Normalize name (strip accents and punctuation).
2. Generate candidates: `{f}.{l}`, `{f}{l}`, `{fi}{l}`, `{f}`, `{f}_{l}`, `{l}.{f}`, `{fi}.{l}`, `{f}{li}`, `{l}{fi}`, `{l}`.
3. MX lookup for the domain (dnspython). No MX means invalid domain.
4. SMTP RCPT probe on port 25. Also probe a random address: if it is accepted too, mark the domain `catch_all`.
5. Return the first `valid` candidate, else the best guess with its status.

Caveats: port 25 is blocked on most clouds and ISPs, so results stay `unknown` there. Use a VPS that allows it, or a verification API.

### 3.4 Phone enrichment (`phone.py`)
LinkedIn does not expose phone numbers. Use a licensed provider. Configure `PHONE_PROVIDER_URL` and `PHONE_PROVIDER_KEY`. The backend posts `{linkedin_url, email, full_name, company}` and reads `phone` from the JSON response. Without a provider it returns null.

### 3.5 API
| Endpoint | Purpose |
|---|---|
| `POST /api/ingest` | Upsert captured prospects (skips suppressed people) |
| `POST /api/search` | `{query}` or `{filters}`, returns `{filters,total,results}` |
| `POST /api/prospects/{id}/enrich` | Email and/or phone enrichment (`domain` optional) |
| `POST /api/suppress` | Opt-out: records and erases, blocks re-ingest |
| `GET /api/export.csv` | CSV export |

All endpoints require the `X-API-Key` header.

## 4. Build order
1. Backend + DB + ingest + search (done in the accompanying project).
2. Extension capture and tuning selectors against live LinkedIn.
3. Email finder; deploy where port 25 is open.
4. Company domain resolution (capture the company website from the company page, or a domain lookup).
5. Phone provider integration.
6. UI: prompt box, filter rail, saved searches, reveal-with-credits table (mirror Snov's layout).
7. Lists, campaign integration, usage/credit metering.

## 5. Run (accompanying project)
```
pip install fastapi uvicorn dnspython httpx pytest
PROSPECTOR_KEY=change-me uvicorn app.main:app --port 8000
```
Load `extension/` at chrome://extensions with Developer mode on. Set server URL and key in the extension options.

## 6. Limits and compliance
- LinkedIn's terms prohibit automated scraping and accounts can be restricted. The design is user-driven, with no CAPTCHA bypass or fake-account rotation.
- GDPR applies to EU individuals: lawful basis (legitimate interest assessment), privacy notice, honoring opt-outs, retention limits. India's DPDP Act also applies.
- Cold email requires an unsubscribe mechanism, and B2B rules vary by EU country.
- Selectors are untested against live LinkedIn. SMTP verification may return `unknown`. Phone data needs a paid provider.
