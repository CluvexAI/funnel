# Funnel & Website CRM: split Pipeline CRM into two (implementation plan)

## 1. Goal

Under **Apps**, Pipeline CRM becomes two entries:

1. **Lead Magnet CRM** (`/pipeline`): today's Pipeline CRM. It works, so it does not change.
2. **Funnel & Website CRM** (`/funnel-crm`), with two screens:
   - **Funnel video tracking setup**: the demo video, the offer button and tracking (reference image 1).
   - **Lead CRM**: a board of funnel and website leads showing how much of the demo each one watched, with their form details (reference images 2 and 3).

Main case: a person clicks a Facebook ad, signs up, watches the recorded demo, and you follow up from the board.

## 2. What already exists

Built in `funnel-video-watch-tracking-plan.md`. None of it is committed, the deployed database still needs `migrations/014_video_watches.sql`, and it has not been run signed in on a real funnel.

| Need | Existing piece |
|---|---|
| Watch tracking for uploaded, YouTube and Vimeo videos | `lib/websites/funnels/watch*.ts`, `api/site/[slug]/watch` |
| Lead linked to what they watched | `video_visitor_leads`, joined on the form's event id |
| Percent and 100-part bar per lead | `lib/websites/funnels/report.ts`, funnel **Contacts** tab |
| Stages, drag and drop, notes, lead drawer | `components/pipeline/*` |
| A second board that fills itself | Sales Pipeline: `Pipeline.system = "sales"`, `sales-board.tsx` |
| Server asking the CRM to move a card forward only | `lead_stage` event with `onlyFrom`, `lib/crm/events.ts` |
| Ad source of a lead (UTM, `fbclid`) | `sourceMeta.attribution` |
| Campaign link that keeps ad tags | `/go/[slug]` |

Missing: the board, the timed offer button, button-click counting, a trash bin, and the two menu entries.

## 3. Design decisions

- **One CRM database, two boards.** The new board is a system pipeline, `system: "funnel"`. `usePipelines()` already hides system pipelines, so Lead Magnet CRM stays as it is. No lead data moves to new tables.
- **Check every use of `system` first.** `applyPreset` in `pipeline/store.ts` refuses any system pipeline, which also suits the funnel board; other checks test for `"sales"` by name.
- **Watch data stays in the video tables.** Cards read the percentage from the report and match on the event id. It is not copied onto the lead.
- **Stages move forward only.** Watching can advance a card; it never pulls back a card you moved.
- **Form details come from `formSnapshot`**, which holds name, email and phone for the website form today. Custom questions need form-builder work (phase 5).

## 4. The Lead CRM board

**Header counts** (all time or a date range):

| Count | Meaning |
|---|---|
| Sign-ups | Sent the form |
| Joined demo | Played the video; % of sign-ups |
| Watched 50% | At least 50%; % of joined |
| Watched full | At least 90%; % of joined |
| Button clicks | Clicked the offer button; % of sign-ups |

**Columns**, named as in the reference:

| Column | A card arrives when |
|---|---|
| Joined demo | They sign up (shows "Not joined yet" until they play) |
| Recording sent | You send the recording |
| Watched 50% | Automatically, at 50% |
| Watched full demo | Automatically, at 90% |
| Trial requested | You drag it there |
| Approved account | You drag it there |

**Card:** name, sign-up date, phone, email, watch bar with "Left the demo 69%" or "Watched till the end", "Clicked your button", source badge (for example Facebook Ads), **Send on WhatsApp**, **Add note**, and a menu.

**Opening a card:** every form answer, campaign and ad names from the UTM tags, and the 100-part watch bar for each video.

**Toolbar:** search by name, phone or email; **Add lead**; **Trash bin** (restore or delete for good); filters for funnel, date and source.

The percentage is the share of the video actually played, so skipping to the end does not count as watching it.

**WhatsApp** opens `wa.me` with a message you can edit. Numbers without a country code need one added; default `+91`.

## 5. Video tracking setup

One form per funnel:

| Field | Saved to |
|---|---|
| Funnel | which funnel this configures |
| Demo video (YouTube, Vimeo or upload) | the video element on the funnel's demo page |
| Button text, button link | the same element (new `offerText`, `offerUrl`) |
| Show button at (min : sec) | new `offerAt` |
| Facebook Pixel ID | the website's tracking code |
| Tracking on | `trackVideo` (already exists) |

- The button appears once playback reaches the chosen time and stays. This works on all three video types using the existing player adapters.
- Save puts these fields live without publishing other draft edits.
- **Edit page text and colours** opens the website editor on that page.
- If the funnel has no demo page, offer to create a sign-up page and a demo page.

## 6. Phases

Rough estimates for one developer.

### Phase 1: Two entries and the funnel pipeline (2–3 days)
Built and unit-tested. Not yet checked signed in.
- [x] Rename the menu and tile to **Lead Magnet CRM**; add **Funnel & Website CRM** (`lib/nav/registry.ts`, `lib/white-label/tools.ts`, `tool-visuals.tsx`).
- [x] Route `/funnel-crm`; gate it with the existing `pipeline` access switch (`lib/admin/access.ts`, `PAGES` in `tools.ts`).
- [x] Create the `funnel` system pipeline with the six stages, saved before any lead can arrive (the server refuses unknown pipelines).
- [x] New funnels use it automatically, which removes the "no pipeline, lead lost" trap. Existing websites keep their chosen pipeline, with a button to move them.
- [x] Fix the hint in `publish-dialog.tsx` that says "Sales Pipeline" but opens Pipeline CRM.

### Phase 2: Lead CRM board (4–5 days)
Built and unit-tested; layout checked with sample data, not yet signed in. Changed from this plan: cards move forward when the board reads the watch data (the CRM is only ever written from the console), so no server event is queued. The button-clicks count comes with phase 3.
- [x] `funnel-board.tsx`, header counts, cards with watch progress, search and filters.
- [x] One API returning watch data for all funnels of the workspace.
- [x] Queue a stage event at 50% and 90%. Today's `lead_stage` event finds a lead by audit id in the Sales Pipeline only, so it needs a funnel variant that matches on the form's event id.
- [x] Detail drawer with form answers, ad source and watch bars.
- [x] Add lead, notes, WhatsApp.

### Phase 3: Video tracking setup and offer button (3–4 days)
Built and unit-tested; migration 015 applied to the local InsForge only. Checked with sample data, not yet signed in.
- [x] Offer button fields on the video element and in the published player.
- [x] Click reporting and `migrations/015_video_offer_clicks.sql`.
- [x] Setup screen.

### Phase 4: Trash bin and follow-up (2 days)
Built and unit-tested; not yet checked signed in. Changed from this plan: binned leads move to a separate list in the CRM rather than carrying a flag, so nothing else counts or contacts them. Added afterwards: each recording link carries the lead's form id (`?fl=`), so watching counts for them in any browser; the page removes it from the address before pixels load. A forwarded link counts as that lead.
- [x] `trashedAt` on leads: hidden from boards and counts, restorable. Permanent delete also removes watch links.
- [x] Moving a card to **Recording sent** when you send the recording.
- [x] CSV export.

### Phase 5: Later, if wanted
- Custom form questions.
- "Shared by" board with view or edit access for team members. This exposes lead phone numbers and emails, so it needs its own access design.
- Automations on "watched 50%" or "did not join".
- Facebook conversion events for "watched full demo".

**Total for phases 1–4:** about 11–14 working days.

## 7. Tests and checks

- Stage moves: forward only; a manually moved card stays.
- A lead-magnet lead never appears on the funnel board, and the reverse.
- Counts: skipping does not count as full; trashed leads are excluded.
- One reseller cannot read another's leads or watch data; a client without the `pipeline` switch cannot open `/funnel-crm`.
- Offer button: hidden before its time, visible after, click counted once per visitor.
- `route-coverage.test.ts`, `lib/nav/__tests__/registry.test.ts`, `npx tsc --noEmit -p .`.
- A signed-in run: ad-style link with UTM tags → sign up → watch → card moves.

## 8. Decisions for you

| Question | This plan assumes |
|---|---|
| Name of the existing CRM | Renamed to Lead Magnet CRM; it keeps your own boards and automations |
| Where do website leads already in the old CRM go? | They stay; only new ones use the new board |
| "Watched full" threshold | 90% |
| How is a trial or account request detected? | You drag the card; no link to your signup system yet |
| Shared board like the reference | Later (phase 5) |
