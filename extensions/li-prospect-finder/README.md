# Cluvex Prospect Finder for LinkedIn (Chrome extension)

Saves what you are looking at on LinkedIn to Cluvex Outreach, and sends your campaign's connection requests from your own signed-in browser.

## Install
1. Download it from Outreach (LinkedIn accounts, Download extension) and unzip it.
2. In Chrome open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked** and choose the unzipped `cluvex-prospect-finder` folder.
3. Open the extension's popup (click its icon; use the puzzle piece to pin it).
4. **Your Cluvex address** is the web address you use to open Cluvex, with nothing after it, for example `https://app.yourdomain.com`. The LinkedIn accounts page in Outreach shows it for you under *Set up the extension*, with a Copy button.
5. **Capture token**: in Outreach open **LinkedIn accounts**, then *Set up the extension*, and press **Make a capture token**. Copy it at once: it is shown only once. (It can also be made under Prospects, My lists, LinkedIn capture.) It lets the extension save prospects to your Outreach and nothing else, and you can revoke it there at any time.
6. Paste both into the popup, press **Save settings**, and choose **Allow** when Chrome asks to let the extension reach your address.

## Save prospects
Open a LinkedIn person's profile, a company page (its About tab has the most detail) or a people search and press **Save this page** in the popup, or use the **Capture page** and **Capture & next** buttons on the page. It reads only the page in front of you, only when you click.

## Link your LinkedIn account
1. In Outreach, LinkedIn accounts, add your account (name and profile link) and press **Connect account**. A one-time code appears.
2. Sign in to LinkedIn yourself in this browser and open your own profile page.
3. In the popup, enter the code and press **Link this LinkedIn account**. Outreach turns green when it is linked.
No LinkedIn password is ever entered into Cluvex or the extension.

## Send connection requests
Create the campaign in Outreach (LinkedIn accounts, Automate connection requests), then press **Send connection requests…** in the popup. A run page opens; tick the acknowledgement and press Start. It sends one request at a time in a background tab, pausing 45 to 120 seconds between them, within the daily number set in Outreach. It stops at any LinkedIn security check or limit and pauses the account in Outreach. It runs only while that page stays open.

## Know the risks
- LinkedIn's User Agreement restricts collecting its data and automating its actions. Your account can be limited or closed. Keep the daily numbers low.
- LinkedIn changes its page layout often. The reading and clicking code (`reader.js`, `runner.js`) is best-effort and has not been verified against the live site. If fields come back empty or requests fail, those files are the place to adjust.

## Google results (SERP)

On a Google results page (google.com, .co.in, .co.uk, .com.au or .ca `/search`) the same two buttons appear. Build the search in Outreach (Prospects, "Google search"), open it on Google, then press **Capture page**: for each result that is a LinkedIn profile or company page the extension reads the title, the description and the link as Google shows them, and sends them to your Cluvex server, which pulls out the name, job title, company, place and any email or phone number written in that public text.

- **Capture & next** saves the page, then presses Google's own Next link once. The next page is read only when you press again. It does not search or page on its own, so Google is used the way a person uses it.
- Google changes its page layout from time to time. The reader is `serp.js`; if results come back empty, that is the file to adjust.
