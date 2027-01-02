# Website Builder: Domain tab and "Add domain"

Goal: the editor's **Domain** tab works like the reference (Connector AI, `?tab=domain`): a full page with **Add domain**, the domain list, site info and site switches, and a domain that is added really goes live.

## 1. Why adding a domain fails today

The add/verify code exists (`lib/websites/domain.ts`, `/api/websites/:id/domain`, `DomainModal`). It fails on setup around it. Seen on the local server on 1 January 2027, for the site "cluvex":

| # | Finding | Effect |
|---|---|---|
| 1 | The records method tells the owner to point a CNAME at `shops.cluvex.in`. That name does not exist in DNS. | Nobody can finish: the domain never resolves to us. **Main blocker.** |
| 2 | No Cloudflare token is set. | "Main domain: change name servers" is greyed out. |
| 3 | `BIO_PLATFORM_IPV4` is not set. | A bare domain (`brand.com`) gets a CNAME at `@`, which most registrars refuse. |
| 4 | `DOMAIN_PROVISIONER` is `manual`. | After DNS is proven it stays at "Securing" until an admin presses **Mark HTTPS active**. |
| 5 | The site "cluvex" has `cluvex.in` saved as its domain, waiting. `cluvex.in` is the platform's own address. | It can never go live. Production refuses it (`APP_ORIGIN`); local dev accepted it because `APP_ORIGIN` is localhost, and dev shares the production data. |
| 6 | The site is a draft. | Even a verified domain shows nothing until **Publish**. |

Production server settings were not inspected; check findings 1 to 4 there.

## 2. Server setup (no code, do first)

1. Create the DNS record `shops.cluvex.in` pointing at the app server (or set `SHOPS_CNAME_TARGET` to a name that already does).
2. Set `BIO_PLATFORM_IPV4` to the server's public IPv4, so bare domains get an A record.
3. Set `DOMAIN_PROVISIONER=caddy` with `TLS_ALLOW_SECRET` and the Caddy block in `deploy/custom-domains.md`, if the server runs Caddy. Otherwise keep `manual` and watch Control → Domains.
4. Optional, for main domains by name server: add the Cloudflare token in Control → Domains.
5. Remove the `cluvex.in` claim from the site "cluvex" and connect a domain you want the website on, such as `www.yourbrand.com`.

Check: a test subdomain goes Waiting → DNS verified → Securing → Live with nothing done by hand (except Mark HTTPS active when `manual`).

## 3. Code

### Phase 1: Domain tab and Add domain
- New `components/websites/domain/domain-settings.tsx`, shown inside the editor as a full view when **Domain** is picked (the top bar stays). Left menu with **Domain Settings** only at first.
- **Domains** block: "Add domain" button opens an inline card: one input (`yourbusiness.com`), "Add domain" button, hint "Type your domain with or without www. Leave out https://". Strip `https://`, paths and spaces.
- The method is chosen for the owner: bare domain → name servers when available, else A record; anything else → CNAME. A small "use DNS records instead" link stays.
- Below: the domain row with status, the records with copy buttons, **Check now**, **Remove**, and "Publish your site to put it live" when it is a draft.
- Move the progress, records and polling logic out of `link-in-bio/domain-modal.tsx` into a shared `DomainStatus` component, so Link in Bio and the website list keep working unchanged.
- **Site Info** block: Name with Rename (existing `PATCH /api/websites/:id`), free address `/site/<slug>` with copy, status, last published, created.

### Phase 2: make it hard to fail
- `GET /api/websites/:id/domain` also returns `setup: { targetResolves, platformIp, provisioner, nameservers }`. Admins see what is missing; resellers see "Custom domains are being set up" instead of records that cannot work.
- Refuse the platform's own domains even when `APP_ORIGIN` is local (reserve `SHOPS_BASE_DOMAIN` and `cluvex.in` in `isReservedHostname`). This also affects stores and Link in Bio.
- `www` pairing for the records method: accept `brand.com` and `www.brand.com` as one domain and show both records. Today only name-server domains answer on both (`hostKeysOf`).

### Phase 3: site switches from the reference
- **Sitemap** on/off. Sitemaps are already generated (`/api/site/[slug]/seo/[file]`); the switch only hides it.
- **Page views** on/off, with a daily count per site. Website visits are not counted today, so this needs a small public beacon (`publicRoute`, rate limited, no cookies).

### Not copied from the reference
| Reference item | Why not now |
|---|---|
| CDN hostname, storage zone, region, storage password, FTP & API | Cluvex serves sites from the app, not a CDN storage zone. |
| Purge All Cache, Caching, Acceleration, Edge Rules | No CDN cache to control. |
| Backups, Error Pages, Security, GitHub | Each is its own feature; plan separately if wanted. |

## 4. Files

| File | Change |
|---|---|
| `components/websites/domain/domain-settings.tsx`, `domain-status.tsx` | new |
| `components/link-in-bio/domain-modal.tsx` | use `DomainStatus` |
| `components/builder/editor-shell.tsx`, `site-header.tsx` | Domain is a view, not a popup |
| `app/api/websites/[id]/domain/route.ts`, `lib/websites/domain.ts` | `setup` block, `www` pairing, input cleanup |
| `lib/client-portals/domains.ts` | reserve the platform's domains |
| `lib/websites/store.ts`, `seo` route, new views route | Phase 3 |

## 5. Tests and checks
- `lib/websites/__tests__/domain.test.ts`: input cleanup, platform domain refused with a local origin, `www` pairing, `setup` flags.
- Component test: Add domain posts the right method for `brand.com` and `www.brand.com`.
- `route-coverage.test.ts`, `npx tsc --noEmit -p .`.
- One real subdomain on production, end to end.

## 6. Order
Server setup (section 2) → Phase 1 → Phase 2 → Phase 3.
