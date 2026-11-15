# Link in Bio: every reseller connects their own custom domain

## 1. Goal

Every reseller can put their Link in Bio page on their own web address (for example `links.theirbrand.com`) from the Link in Bio editor, without needing admin work per domain. The domain only serves the page after the reseller proves they own it, it gets HTTPS automatically, and it stops serving if the DNS or the reseller account stops being valid.

## 2. Starting point: much of this already exists (verified by reading the code)

When I read the project today, a first version of the feature was already in place:

| Piece | What is there | File |
|---|---|---|
| Domain model | `BioPage.domain` = hostname, TXT token, `pending` or `verified`, `verifiedAt` | `lib/link-in-bio/shared.ts` |
| Connect, verify, remove | Hostname cleanup and validation, reserved-host check, one-domain-one-page check across all workspaces, real DNS check (TXT proof plus CNAME or matching A record). Reuses the Store Studio DNS helpers | `lib/link-in-bio/domain.ts`, `lib/client-portals/domains.ts` |
| API | `GET/POST /api/link-in-bio/[id]/domain` (actions connect, verify, remove), wrapped in `ownerRoute` | `app/api/link-in-bio/[id]/domain/route.ts` |
| Reseller UI | "Custom domain" button in the editor and a modal with the two DNS records and a **Check DNS** button | `components/link-in-bio/editor.tsx`, `domain-modal.tsx` |
| Serving | `proxy.ts` looks up the request host; if it is a verified, published page's domain, `/` is rewritten to `/bio/<slug>` | `proxy.ts`, `findBioPageByHost` |
| Tests | Normalising, reserved hosts, one domain per page, "served only when DNS is proven and published", changing/removing | `lib/link-in-bio/__tests__/domain.test.ts` |

So a reseller can already connect a domain and verify DNS. **This plan closes what stops it from working for every reseller.**

## 3. Gaps to close

| # | Gap | Why it matters | Where I saw it |
|---|---|---|---|
| G1 | **HTTPS is manual.** The modal says "your admin finishes the secure (https) setup", and `BioDomain` has no SSL state. With many resellers, an admin cannot bind and certify each hostname by hand | Biggest blocker. A verified domain is still not live | `domain-modal.tsx`, `domain.ts` header comment |
| G2 | **Every request pays for the lookup.** The proxy calls `findBioPageByHost(host)` for any host that is not a store host, including the platform's own host, and that function reads every workspace's page list | Slows every console and API request as resellers grow | `proxy.ts`, `domain.ts` |
| G3 | **Domain squatting.** `takenBy` counts *pending* claims, so anyone can enter a victim's domain first and the real owner gets "already connected" (409), though the squatter can never verify it | A reseller can be locked out of their own domain | `domain.ts` `takenBy` |
| G4 | **A custom host serves too much.** On a custom host the proxy lets every `/api/*` and `/bio/*` path through, so `theirdomain.com/bio/<someone else's slug>` shows another reseller's page | Brand confusion; needless API surface on a customer domain | `proxy.ts` custom-host branch |
| G5 | **Blocked reseller still served.** Store domains return 503 when the reseller is blocked (`heldKind`); the Link in Bio branch has no such check | Admin "block" does not take their page down | `proxy.ts` |
| G6 | **Verified once, trusted forever.** Nothing re-checks DNS, so an expired or moved domain stays marked verified | A domain that now points to someone else can keep serving the old page, and stale entries pile up | `verifyDomain` runs only on a button press; the cron tick has no step for it |
| G7 | **Apex domains are awkward.** For `brand.com` the modal shows a CNAME (not allowed at the root) | Many resellers will type a bare domain | `dnsRecordsFor`, `domain-modal.tsx` |
| G8 | **No admin view or limits.** No Control Center screen, no audit entries, no per-reseller cap, no notification when a domain goes live or breaks | Admin cannot support or police it | `app/(console)/control/*` has no domains page |
| G9 | **Platform hosts are not all reserved.** `isReservedHostname` blocks the shop target and shop base domain, but not the app's own host (`APP_ORIGIN`). DNS proof protects it today, but it should be refused outright | Defence in depth | `lib/client-portals/domains.ts` |
| G10 | **No canonical address.** The public page sets Open Graph data but no canonical link, so the same page exists at `/bio/<slug>` and on the custom domain | Duplicate pages in search | `app/bio/[slug]/page.tsx` |

## 4. Decision needed first: how certificates get issued (G1)

I could not tell from the repository where cluvex.in is hosted: there is no Dockerfile, reverse-proxy config or hosting config in `deploy/` (only `production.env.example` and `cron.md`). The right automation depends on that, so the plan puts it behind one small interface and lets you pick:

| Option | How it works | Fits when |
|---|---|---|
| **A. Caddy on-demand TLS** | The app gets an "ask" endpoint that says yes only for verified, published hosts. Caddy issues a Let's Encrypt certificate the first time a host is requested | You run your own server (VPS, Docker) |
| **B. Cloudflare for SaaS (Custom Hostnames)** | The app calls the Cloudflare API to add the hostname, then polls its status. Certificates and the edge are handled for you | You already use Cloudflare, or want a managed edge and a stable "CNAME target" |
| **C. Hosting-platform domains API** (for example Vercel's project domains API) | The app adds the hostname to the project and reads back its verification status | The app is deployed on that platform |
| **D. Manual (today)** | Admin binds the host and presses "SSL active" in a new Control screen | Fallback, and the default until you choose |

*Default if you don't choose: build the interface, the status model and the admin screen with option D working, and implement one automatic option once you tell me the host.* (Exact API calls for B and C must be confirmed against the provider's current docs at build time.)

## 5. Implementation steps

### Step 1: states and data (`lib/link-in-bio/shared.ts`, `store.ts`)
- Extend `BioDomain` with `ssl: "none" | "issuing" | "active" | "failed"`, `lastCheckedAt`, `failedChecks`, `suspended?: boolean` (admin switch), and `status: "pending" | "verified" | "lapsed"`.
- The reseller-facing steps become: **Waiting for DNS → DNS verified → Securing (HTTPS) → Live**, plus **Needs attention** (lapsed / failed). A page is served only when `status = verified`, `ssl = active`, the page is published and the domain is not suspended.
- Old records (verified, no `ssl`) are read as `ssl: "active"` for the manual option, so nothing already live goes dark.

### Step 2: fast host lookup (G2)
- New platform-level document `link-in-bio-hosts` (not per workspace, same pattern as the reselling store): `hostname → { ws, pageId, slug, status, ssl, suspended }`.
- Keep it in sync inside `saveDomain`, `updatePage` (published flag, slug) and `deletePage`.
- `findBioPageByHost(host)` reads this index through a short in-memory cache (about 30 s), and the proxy skips it completely for the platform's own hosts (`APP_ORIGIN`, the shop base domain, localhost). No more scanning every workspace per request.
- One-time rebuild of the index from existing pages on first read (and exposed as a script).

### Step 3: claims that cannot be squatted (G3, G9)
- Pending claims no longer block anyone. Several pages may hold the same pending hostname; each has its own TXT token, so only the real DNS owner can ever verify.
- The block applies when someone **verifies**: if another page already verified that hostname, the second one gets 409. First to prove ownership wins.
- When a hostname is verified for one page, other pending claims of it are cleared.
- `isReservedHostname`: also refuse the app's own host (from `APP_ORIGIN`), the platform's base domain and its subdomains.
- Per-reseller cap (default 3 connected domains; admin can raise it) through the same place the other workspace limits live (`lib/workspace-quota.ts` style).
- Rate-limit connect and verify per workspace (DNS lookups cost time): for example 10 per minute.

### Step 4: automatic HTTPS (G1)
- `lib/link-in-bio/provision.ts` with `DomainProvisioner { register(host), status(host), remove(host) }` and an env switch `DOMAIN_PROVISIONER=manual|caddy|cloudflare|platform`.
- On successful DNS verification the app calls `register` and sets `ssl: "issuing"`. The cron step (Step 6) polls `status` until `active`.
- **Caddy option:** `GET /api/internal/tls-allow?domain=` returns 200 only for hosts that are verified, published and not suspended; protected by a shared secret header and a strict rate limit. Add the matching Caddyfile snippet to `deploy/`.
- **Manual option:** the Control screen (Step 8) has "Mark SSL active".
- Add the new environment variables to `deploy/production.env.example`.

### Step 5: serving rules for a custom host (G4, G5, G10) in `proxy.ts`
- On a custom host, allow only: `/` (rewritten to the page's own `/bio/<slug>`), `/bio/<own slug>` (redirect to `/`), `/api/bio/<own slug>/…` (view beacon and link redirects), `/api/uploads/…` (images on the page), `/_next/…` and static assets. Everything else returns 404.
- If the page's reseller is blocked (`heldKind(...) === "blocked"`), return the same 503 "unavailable" notice that store domains use. Decision on expired trial accounts is in section 8.
- Public page metadata: `alternates.canonical` is the custom domain when the page has a live one; the `/bio/<slug>` address on the main host then points to it.
- Editor "Copy" and "Open page" already use the verified host; make them use the **live** host only.

### Step 6: keep it honest over time (G6) — cron
- New step `bio-domains` in `lib/cron/tick.ts` (the existing every-minute tick, throttled to run the heavy part about every 15 minutes):
  - re-check DNS for verified domains once a day; three misses in a row mark the domain `lapsed` and stop serving it after a 7-day grace period;
  - poll the provisioner for domains in `ssl: "issuing"`;
  - retry failed registrations with a back-off.
- Recovery: when DNS comes back, a lapsed domain returns to `verified` on the next check.

### Step 7: reseller experience (G7)
- `components/link-in-bio/domain-modal.tsx`:
  - a four-step progress strip (Waiting for DNS, DNS verified, Securing, Live) with the current state and a plain next action;
  - copy buttons on every record value;
  - **apex support:** for `brand.com` show an `A` record (the platform address from a new `BIO_PLATFORM_IPV4` setting, when set) as well as the ALIAS/ANAME hint, and recommend `www.` or a `links.` subdomain as the easy path;
  - while the modal is open and DNS is pending, re-check automatically every 15 s for up to 5 minutes;
  - short registrar tips (GoDaddy, Namecheap, Cloudflare including "turn the orange proxy off while verifying");
  - when live: "Open https://host" and a "Domain live" chip in the editor header.
- After a reseller first publishes a page, show a small "Use your own domain" prompt linking to the modal.

### Step 8: admin control (G8)
- `GET/POST /api/control/domains` (admin only; `/api/control` is already an agency-only prefix in `proxy.ts`): list all connected domains with reseller, page, DNS status, SSL status, last check, and actions **Suspend / Resume**, **Remove**, **Re-check now**, **Mark SSL active** (manual option), **Change cap**.
- New Control page `app/(console)/control/domains` in the same style as the Portals screen, plus a nav entry.
- `recordAudit` for connect, verify, remove, suspend, lapse; notify the reseller (in-app and email through the existing notification and mail helpers) when the domain goes live, lapses or is suspended.

### Step 9: documentation
- Short reseller help text in the modal; an admin runbook in `deploy/custom-domains.md` (chosen provisioner, environment variables, Caddy/Cloudflare setup, how to rebuild the host index, how to suspend a domain).

## 6. Tests (Vitest)

- Host index: stays in sync on connect, verify, publish, unpublish, slug change and delete; a lookup does not read other workspaces; unknown and platform hosts return nothing quickly.
- Claims: two pages can hold the same pending hostname; the first to verify wins; the second gets 409; verifying clears the others.
- Reserved hosts include the app host and the shop base domain.
- Serving: the custom host allows only the whitelisted paths; another reseller's `/bio/<slug>` returns 404 on it; a blocked reseller gets 503; a suspended or SSL-pending domain is not served.
- Lifecycle with a fake resolver and fake provisioner: DNS removed three times then lapsed then grace ends then not served; DNS restored then served again; `issuing` then `active`.
- TLS "ask" endpoint answers 200 only for allowed hosts and requires the secret.
- Caps and rate limits; old records without `ssl` keep serving.
- Then `npx tsc --noEmit -p .`, `npx vitest run lib/link-in-bio lib/client-portals`, and a manual run with a real test domain: connect, add records, verify, open over https, remove a record, confirm it lapses.

## 7. Rollout

1. Ship Steps 1–3 first (they change data only and fix the squatting and performance problems, with manual HTTPS still working).
2. Ship Steps 5–6 next (serving rules, re-checks).
3. Ship Step 4 with the chosen provisioner behind `DOMAIN_PROVISIONER`, then Steps 7–9.

**Effort:** about 4–6 days. Steps 1–3 and 5–6: about 2.5 days; Step 4 depends on the option (Caddy or Cloudflare about 1 day, manual 0.5); Steps 7–9 about 1.5 days; tests and a real-domain run about 1 day.

## 8. Open questions (my default if unanswered)

1. **Where is cluvex.in hosted, and who terminates HTTPS?** This picks the automatic option in section 4. *Default: manual option now, automatic option once you tell me.*
2. **Who may connect a domain?** All resellers including free-trial ones, or paid plans only? *Default: every reseller.*
3. **How many per reseller?** *Default: 3, admin-adjustable.*
4. **When a reseller's trial or membership has expired, should their domain page keep serving?** Blocked accounts are taken down either way. *Default: keep serving until an admin blocks them, so existing links do not break.*
5. **Bare domains (`brand.com`)?** They need a static platform IP (`BIO_PLATFORM_IPV4`) or an ALIAS-capable DNS provider. *Default: supported when an IP is set; otherwise the modal recommends `www.` or a subdomain.*
6. **Free platform address for resellers who do not own a domain** (for example `name.links.cluvex.in`, like the per-store sub-domains)? *Default: not in this plan; can follow.*
