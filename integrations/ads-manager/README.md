# ads-manager — Facebook Marketing API actions that always affect Ads Manager

A single dependency-free ES module (`meta-ads-actions.mjs`) implementing **every
campaign action** against the Facebook Marketing API (Graph API v26.0), with the
correct call shapes verified against a live ad account. Drop it into any backend
(Node 18+, Deno, Bun, edge runtimes — anything with `fetch`).

```js
import {
  listCampaigns, createCampaign, updateCampaign,
  pauseCampaign, resumeCampaign, cloneCampaign, deleteCampaign,
  MetaAdsError,
} from "./meta-ads-actions.mjs";

const token = process.env.FB_USER_TOKEN; // a token with ads_management
```

## The rule that fixes "delete shows success but Ads Manager is unchanged"

**Meta first, your database second.** For every action:

```js
// ❌ what most broken integrations do (and what your screenshot shows):
await db.campaigns.delete(id);        // local row gone…
showToast("Campaign deleted");        // …success message shown…
await deleteCampaign(token, id);      // …Facebook call forgotten / failed silently

// ✅ the contract this module enforces by example:
await deleteCampaign(token, id);      // 1) Facebook FIRST — throws if Meta refuses
await db.campaigns.delete(id);        // 2) only then your own record
showToast("Campaign deleted");        // 3) only then the success message
```

If the Graph call throws, catch `MetaAdsError`, show `err.message` (Meta's
human-readable text, e.g. *"You can't delete this campaign because it has active
ads."*), and leave your UI state unchanged.

## Action → Graph call map

| UI action | Function | Graph call |
|---|---|---|
| Pause | `pauseCampaign(t, id)` | `POST /<id> {status: PAUSED}` |
| Resume | `resumeCampaign(t, id)` | `POST /<id> {status: ACTIVE}` |
| Edit name / budget | `updateCampaign(t, id, {name, dailyBudget})` | `POST /<id> {name, daily_budget}` (minor units handled for you) |
| Delete | `deleteCampaign(t, id)` | `POST /<id> {status: DELETED}` — **never** `DELETE /<id>` |
| Create / launch | `createCampaign(t, act, spec)` | campaign → ad set → creative → ad, **all PAUSED** |
| Clone | `cloneCampaign(t, act, id)` | campaign + ad sets + ads (creatives reused), **PAUSED copy** |
| Sync / list | `listCampaigns(t, act)` | `GET /act_<id>/campaigns` with full paging |
| **Create dataset** | `createDataset(t, act, name)` | `POST /act_<id>/adspixels` → new Meta Pixel / Dataset |
| List datasets | `listDatasets(t, act)` / `listBusinessDatasets(t, biz)` | `GET /act_<id>/adspixels` · `GET /<biz>/owned_pixels` |
| Dataset + pixel code | `getDataset(t, id)` | node read incl. `code` (the "Copy code" snippet) |

Notes:

- **Objective cannot change** after a campaign is created (Meta rule) — `updateCampaign`
  sends only name and budget. Show the objective as read-only in edit UIs.
- **Delete is permanent** on Meta and cascades to the campaign's ad sets and ads.
  Confirm in the UI before calling.
- **"Upload to template library"** and similar product features have no Meta
  equivalent — they are local-only by design (do NOT pretend they touch Meta).
- `createCampaign` and `cloneCampaign` **clean up after themselves**: if a later step
  fails, the partial campaign is deleted before the error is raised, so nothing
  half-created lingers in Ads Manager.

## Wiring each UI action (pseudo-code)

```js
// Edit
async function onEdit(id, { name, dailyBudget }) {
  try {
    await updateCampaign(token, id, { name, dailyBudget });
  } catch (e) {
    return toast.error(e instanceof MetaAdsError ? e.message : "Update failed");
  }
  await db.campaigns.update(id, { name, dailyBudget });
  toast.success("Saved");
}

// Pause / Resume
async function onToggle(id, next /* "ACTIVE" | "PAUSED" */) {
  await setCampaignStatus(token, id, next).catch((e) => fail(e));
  await db.campaigns.setStatus(id, next);
}

// Delete
async function onDelete(id) {
  await deleteCampaign(token, id).catch((e) => fail(e)); // throws → no local delete
  await db.campaigns.delete(id);
  toast.success("Deleted");
}

function fail(e) {
  toast.error(e instanceof MetaAdsError ? e.message : "Facebook rejected the change");
  throw e; // stop the handler — never update the local record after this
}
```

## Meta API v26.0 rules baked into this module

Each of these was reproduced against a live account (each omission produces a
confusing failure):

1. **Delete = `POST {status: DELETED}`.** A plain `DELETE /<id>` returns
   `"(#100) Invalid parameter"`.
2. **`bid_strategy` is campaign-level.** Omit it at campaign creation and Meta
   defaults to a bid-requiring strategy, then rejects every ad set with
   *"Bid amount required: you must provide a bid cap or target cost in bid_amount…"*.
3. **`bid_amount` on the ad set only exists under bid-capping strategies**
   (`LOWEST_COST_WITH_BID_CAP` / `TARGET_COST` / `COST_CAP`). Under
   `LOWEST_COST_WITHOUT_CAP` Meta rejects it: *"Bid amount can't be set For
   LOWEST_COST_WITHOUT_CAP bid strategy"*.
4. **Budget-less campaigns must declare `is_adset_budget_sharing_enabled: "true"`**
   (ad sets then carry their own budgets). Without it: *"You must specify True or
   False in the field is_adset_budget_sharing_enabled…"*.
5. **Listings must follow paging.** A single page is 100 campaigns; anything that
   treats a partial listing as "all campaigns" will drop real ones when diffing.

## Datasets (Meta Pixel)

A "Facebook Dataset" is the Meta Pixel / Conversions API event collector shown in
Events Manager as **Dataset name · Dataset ID · Pixel code**. On the API these are
AdsPixel nodes:

```js
import { createDataset, listDatasets, listBusinessDatasets, getDataset } from "./meta-ads-actions.mjs";

// Create — returns { id, name }; the id is the dataset/pixel id
const ds = await createDataset(token, "act_123", "Sales Campaign 27-10-26");

// The "Pixel code → Copy code" snippet
const { code } = await getDataset(token, ds.id);

// Your dataset list UI (per account and/or per business portfolio)
const perAccount = await listDatasets(token, "act_123", { includeCode: true });
const perBusiness = await listBusinessDatasets(token, "1024342030753199");
```

Rules (all verified live):

- **One dataset per ad account.** If the account already has one, create throws
  `MetaAdsError` `(#6200) A pixel already exists for this account`. Catch it and
  **reuse** the existing dataset (`listDatasets`) — don't surface it as a failure to
  the user, and don't retry in a loop.
- **Business portfolios can own up to 100 datasets** and share them across ad
  accounts, but creation there is Events Manager-only:
  `/{business}/owned_pixels` is read-only (POST returns "Unsupported post request").
  Use `listBusinessDatasets` for the portfolio list UI.
- **The dataset id is the `pixel_id`** in ad-set `promoted_object` (see
  `buildAdSetCreatePayload` / `spec.pixelId` in `createCampaign`) — creating a
  dataset is how you get an id for conversion-optimized launches.
- Renaming a dataset: `POST /<dataset_id> {name}` (the node accepts updates).

## Tokens and permissions

- The token needs **`ads_management`** (writes) and `ads_read` (listings), and its
  user (or system user / Business) must actually own the ad account.
- A shared/third-party connection (e.g. a CRM's LeadConnector token) is the most
  common cause of deletes that silently no-op against the real account — use a token
  from **your own** Facebook app for writes.
- Never ship the app secret to a browser; exchange tokens server-side only.

## Error handling

`MetaAdsError` carries Meta's human-readable message plus machine-readable flags:

```js
try {
  await deleteCampaign(token, id);
} catch (e) {
  if (e instanceof MetaAdsError) {
    e.message;             // e.g. "You can't delete this campaign…"
    e.code; e.subcode;     // e.g. 190 / 463
    e.reauthRequired;      // token dead → clear it, make the user sign in again
    e.permissionRequired;  // valid token, missing permission (e.g. ads_management)
    e.raw;                 // the raw Graph error, for logs
  }
}
```

Always prefer `error.error_user_msg` (done for you) over the generic
`"Invalid parameter"` — that generic message is what made the original bug so hard
to see.

## Tests

```bash
npx vitest run integrations/ads-manager/meta-ads-actions.test.mjs
```

16 tests lock the call shapes above (delete via POST status=DELETED, campaign-level
bidding, bid_amount gating, budget sharing, paging, cleanup-on-failure, error
surfacing). A full reference implementation with auth, account allowlists and UI
wiring lives in this repo at `lib/facebook/ads.ts` and
`app/api/facebook/campaign-action/route.ts`.
