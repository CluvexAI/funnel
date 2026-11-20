# LinkedIn Outreach: Search Prospects, Bright Data and Google errors - fix plan

Date: 2026-11-20. Scope: Outreach > Search prospects (Google search for LinkedIn profiles), Bright Data (SERP zone and Google Search scraper), Google fallback providers.

## 1. The rule to enforce
Every Google search sent to any provider must be exactly:

    https://www.google.com/search?q=<search words>

The prefix `https://www.google.com/search?q=` is fixed. Only the words after `q=` change. Extra parameters (&num, &start, &gl, &hl, &brd_json) may follow the words, never replace the prefix. Never `https://www.google.com/` alone, never the words in the path, never a keyword field instead of q=.

## 2. Analysis (what the code does today)
Search flow: Search prospects form -> `googleFind` (lib/outreach/google-find.ts) -> `buildQuery` (serp.ts) -> `fetchSerp` (serp-provider.ts) -> providers in this order: Bright Data, Google Programmable Search, DataForSEO. Errors from every provider that fails are joined into one message, which is why Bright Data and Google both show errors together.

- `googleUrl()` in serp.ts already builds `https://www.google.com/search?q=<terms>&num=10[&start=N]`. This is the single builder, used by googleFind (via fetchSerp -> brightSerp) and by serpSearch (the Chrome extension link).
- brightdata.ts has two routes, both given that URL: (a) SERP zone `POST /request {zone, url: <url>&gl&hl&brd_json=1}`, (b) Google Search scraper dataset `gd_mfz5x93lmsjjjylob` with `input: [{url: <url>, keyword: ""}]`. Its own header comment still shows the older `&num=10` form.
- Weak points found:
  1. The prefix is not a named constant and nothing checks it. `brightSerp` accepts any `req.url`, so a caller (or a test, which uses `https://www.google.com/search?q=a`) can pass something else without failing.
  2. Google CSE and DataForSEO do not use the URL at all (they take the words as `q` / `keyword`). Their failures are shown next to Bright Data's, which looks like "Google gives error" too.
  3. Errors do not show the URL that was actually sent, so a wrong search cannot be seen from the UI or the search log (logSearch stores only q and page).
  4. `num=10` is appended to every URL. Google has been dropping support for `num`, and Bright Data's scraper input may validate the URL shape. Needs one live check; it is not proven to be the cause.
  5. The Bright Data scraper dataset documents `url` + `keyword` inputs. If it rejects a /search?q= URL with an empty keyword, the zone route (a) must carry the load and the scraper should only be a fallback.

## 3. What I could not verify
- The attached file did not reach me, so I could not see the exact wrong search or error text you saw.
- I could not call Bright Data or read a live error from your running app. Part 5 includes the one live test that settles it.
- The edit to brightdata.ts is from 01:52 today. If the running dev server was not restarted since, it may still be serving older code.

## 4. Implementation steps
1. serp.ts: add `export const GOOGLE_SEARCH_PREFIX = "https://www.google.com/search?q="` and make `googleUrl()` return `GOOGLE_SEARCH_PREFIX + terms + params`. Add `assertGoogleSearchUrl(url)` that throws unless the url starts with the prefix and has a non-empty q.
2. brightdata.ts: call `assertGoogleSearchUrl(req.url)` at the top of `brightSerp`. Build the zone URL by appending to req.url only (gl, hl, brd_json). Scraper input keeps `url` = the full search URL. Update the header comment.
3. Params: keep `start=` for pages 2+, drop `num=10` unless the live test shows it is needed (Google returns 10 by default). Update SERP_PAGE_SIZE handling so paging stays start = page * 10.
4. Route order inside Bright Data: SERP zone first, scraper second (already so). If the live test shows the scraper rejects the /search?q= form, keep it only as a last fallback and say so in the error text instead of showing a raw Bright Data message.
5. serp-provider.ts: show errors per provider with a short reason and the URL searched (for Bright Data), e.g. "Bright Data (https://www.google.com/search?q=site:linkedin.com/in/%20...): <reason>". Skip showing providers that are not set up. Label Google Programmable Search failures separately so they are not mistaken for the Google URL problem.
6. li-hub.ts logSearch + li-search.tsx history: store and show `url` for each search so the exact search is visible in Outreach > Search history.
7. Extension (extensions/li-prospect-finder): no change needed, it opens the link from serpSearch; add a test that the link starts with the prefix.

## 5. Tests and verification
- brightdata.test.ts, serp.test.ts: add cases that every outgoing URL (zone body url, scraper input url, extension link) startsWith `https://www.google.com/search?q=`, that `https://www.google.com/` alone and a missing q are rejected, and that spaces, `site:`, `OR`, quotes and `+91` stay correctly encoded after `q=`.
- Run `npx vitest run lib/outreach` and `npx tsc --noEmit`.
- Live check (needs your Bright Data key, server side only): one search "site:linkedin.com/in/ digital marketer pune" through each route. Confirm in the Bright Data dashboard request log that the URL shown begins with the prefix, and note which route returns results.
- Restart the dev server, run Search prospects once, and read the search history entry for the URL.

## 6. Risks / decisions
- If Bright Data's scraper refuses a /search?q= URL, your fixed-URL rule and that scraper conflict; the SERP zone route is then the supported path and needs a valid zone name on the connector.
- Google Programmable Search availability for your key should be checked in its own console; it is independent of this fix.
