# Ad tracking for funnel and website pages (Facebook Ads, Google Ads)

Written 2027-01-02. Phases 0 to 2 are built; Phase 3 is not.

## 1. Goal

For every funnel and website page, answer:

- Which ad brought the visitor (platform, campaign, ad set, ad, keyword)?
- How far did they get (each step, form, video, button)?
- Do Meta and Google receive those results, so their ads can optimise on them?

## 2. How Connector AI does it

Read from the signed-in account on 2027-01-02. Nothing was changed there.

| Part | What it does |
|---|---|
| Tracking link | One address per campaign that redirects (302) to the funnel page. Weighted paths, routing rules, cost per click, custom domain. UTM and click-ID passthrough are switches, both off on the `cluvex` link. |
| Tracking pixel | A script in `<head>` loaded from `iclickgo.com`. It reads `click_id`, measures engagement, runs A/B redirects, and hides the page for up to 3 s while deciding. Has a `<noscript>` image fallback. |
| Conversion pixel | A script on the thank-you page with an action type such as `sale`. Ties the conversion to the earlier click. |
| Link report | Clicks, unique, conversions, purchases, trials, contacts, schedules, revenue, cost, profit, ROI, CTR, EPC, average time, scroll %, bot %, ad spend. |
| Click log | One row per click: time, IP, channel, source, medium, campaign, content, term, country, device, browser, referrer, bot, ISP, user agent. |
| Measurement | Pixels, events and forwarding to Meta or Google belong to a connected ad account. |

In this account no ad account is connected and no traffic source is added, so Connector AI is currently counting clicks but sending nothing back to Meta or Google.

## 3. What cluvexfunnel already has

From reading the code.

- Click IDs (`fbclid`, `gclid`, `gbraid`, `wbraid`) and UTMs are remembered in the browser and saved with each lead.
- Server-side lead events to Meta, Google, TikTok, Pinterest and Snapchat, with retries and one event ID for de-duplication (`src/lib/tracking/`).
- The funnel link `/go/<name>` keeps the ad's query string and split-tests start pages.
- Daily page-view count per website, video watch percentage and offer-button clicks.
- Source shown on each Funnel & Website CRM card.

## 4. Gaps

| # | Gap | Effect |
|---|---|---|
| G1 | Custom code is removed on `/site/<name>` addresses (`custom-code.ts`). The Facebook Pixel ID on the video setup screen is stored as custom code. | That pixel fires only on a connected custom domain. |
| G2 | Website pages do not load the admin's browser pixel, and website forms fire no browser `Lead` event. | Meta gets the server event only. |
| G3 | Tracking destinations are one global list (`tracking/store.ts`). `dispatchEvent` sends every lead to every enabled destination. | A reseller's leads are sent, hashed, to the agency's ad accounts. Resellers cannot set their own. |
| G4 | No Google tag in the browser. The server upload needs a `gclid`, and the code notes that `uploadClickConversions` is now allow-listed per developer token. | Google conversions may not arrive. Verify before building on it. |
| G5 | Only `lead` and `won` are sent. | Meta cannot optimise for "watched the demo". |
| G6 | No per-visit record. | No funnel step conversion, no source report, no bot share. |

## 5. Design

**IDs, not scripts.** The owner types a Meta Pixel ID, a Google tag ID (`AW-…`) and conversion labels. The server validates them and writes a fixed snippet. This works on both `/site/` and custom domains without allowing owner-written code on the console's address. Google Tag Manager is not offered this way, because a container can run any code.

Vendor scripts would then run on the console's address for `/site/` pages, as they already can on `/f/` pages. A custom domain avoids that and should be recommended in the screen.

**Per funnel, with a workspace default.** Settings live in the funnel; tokens are encrypted and never sent to the browser.

**One event ID for browser and server**, so each platform counts once.

| Visitor action | Meta event | Google |
|---|---|---|
| Opens a step | `PageView`, `ViewContent` | page view (remarketing) |
| Sends the form | `Lead` | conversion: lead |
| Watches 50% / 90% | custom `DemoWatched50`, `DemoWatched90` | conversion: demo watched (optional) |
| Presses the offer button | `InitiateCheckout` or custom `OfferClick` | conversion: offer click (optional) |
| Lead moved to Approved account | `Purchase` or `Won` (server only) | offline conversion |

**Ad URL settings** the screen will show, ready to copy:

- Meta, "URL parameters": `utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&utm_term={{adset.name}}&utm_content={{ad.name}}`
- Google Ads, "Final URL suffix", with auto-tagging on: `utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_content={creative}&utm_term={keyword}`

## 6. Phases

Times are rough, for one developer.

### Phase 0: fix what leaks or silently fails (2–3 days)

Built 2027-01-02 and unit-tested; the pixel has not been checked on a real published page. Resellers have no destinations of their own yet, so their leads are sent to none until Phase 2. The funnel's Pixel ID now loads only on the steps of a published funnel.

- [x] Tracking destinations per workspace. Existing ones stay with the agency. (G3)
- [x] Render the Pixel ID from settings, not from custom code, so it fires on `/site/` too. Move saved IDs across. (G1)
- [x] Tests: a reseller lead never reaches an agency destination.

### Phase 1: browser tracking (3–4 days)

Built 2027-01-02 and unit-tested; not yet checked on a published funnel or in Meta's and Google's test tools. The demo conversion for Google counts at 50%.

- [x] "Ads tracking" panel on the funnel: Meta Pixel ID, Google tag ID, conversion labels, on/off per event. (G2, G4)
- [x] Fire the events in the table, including video and button events. (G5)
- [x] Optional consent banner; when on, nothing loads before the visitor accepts.
- [x] Copyable ad URL settings.

### Phase 2: server side (3–4 days)

Built 2027-01-02 and unit-tested with a stubbed network; not yet run against Meta or Google. Google uses the Data Manager API with a service account and receives form and won conversions only.

- [x] Per-funnel Meta Conversions API token and test-event code.
- [x] Send `Lead`, video and button events with the browser's event ID.
- [x] Google: check the current upload route (Data Manager API or enhanced conversions for leads) and build that one.
- [x] Delivery log on the panel: sent, skipped, failed and why.

### Phase 3: own reports (4–5 days)

- [ ] Visit table in InsForge (new migration): funnel, step, random visitor ID, source, campaign, ad, device type, time. No IP address stored. Kept 180 days.
- [ ] Drop known bots.
- [ ] Funnel **Stats**: visitors and conversion per step, by source, campaign and ad; date range; CSV. (G6)

### Later, if wanted

- Ad spend from connected Meta and Google accounts, then cost per lead and ROI.
- Routing rules by country or device.

## 7. Assumptions to change if wrong

- Leads and watching matter more than a click log with IP, ISP and user agent, so those are left out.
- The consent banner is optional and off by default. Whether you need it depends on where your visitors are.
- No affiliate tracking.

## 8. How to check each phase

- Meta: Events Manager → Test events shows browser and server events with the same ID, de-duplicated.
- Google: Tag Assistant shows the tag and conversion; the conversion action moves from "Unverified" to "Recording".
- Ours: open `/go/<name>?utm_source=facebook&fbclid=test`, sign up, and check the lead's source on the board.
