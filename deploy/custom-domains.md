# Link in Bio custom domains: admin runbook

A reseller connects a domain (for example `links.theirbrand.com`) in **Link in Bio → Custom domain**. The page is served there only when **all** of these are true: DNS is proven, HTTPS is active, the page is published, and the domain is not paused.

## How a domain goes live

1. **Waiting for DNS.** The reseller adds a TXT record (`_cluvex-verify`, proves ownership) and a CNAME to the platform (or an A record for a bare domain when `BIO_PLATFORM_IPV4` is set). Pending claims never block anyone: each has its own proof, and the first page to prove a host owns it.
2. **DNS verified** (a real DNS lookup), then **Securing (HTTPS)**. The provisioner starts the certificate.
3. **Live.** The cron step polls until HTTPS is active, then tells the reseller (in the app and by email).

After going live the cron re-checks DNS daily. Three misses in a row mark the domain **lapsed**: it is still served for 7 days, then stops. If the records come back it returns by itself.


## Two ways to connect

| | Main domain with **name servers** | Subdomain with **DNS records** |
|---|---|---|
| Example | `brand.com` (and `www.brand.com`) | `links.brand.com` |
| The reseller does | Changes the domain's name servers at the registrar, once | Adds a TXT and a CNAME record at the registrar |
| Proof of ownership | Setting the assigned name servers (only the owner can) | The TXT record |
| HTTPS | Issued by the DNS provider (Cloudflare) automatically | The provisioner below |
| Needs | `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` | Nothing extra |

### Name servers (Cloudflare)

1. In Cloudflare create an **API token** with these permissions: Zone: Edit (or DNS: Edit), DNS: Edit and Zone Settings: Edit, scoped to the account. Put it in `CLOUDFLARE_API_TOKEN`, and the account id in `CLOUDFLARE_ACCOUNT_ID`. Without both, the option is hidden for resellers (they can still use DNS records).
2. `BIO_NS_TARGET` (optional) is the hostname the domain's records point at. It defaults to the shop CNAME target, which must be a hostname Cloudflare proxies to your server.
3. When a reseller connects `brand.com` the app creates a Cloudflare zone, adds proxied CNAME records for `brand.com` and `www.brand.com`, and shows the two assigned name servers. When the registrar publishes them (checked with a real name-server lookup) the domain is verified. It goes live once the zone is active and the host answers HTTPS.
4. **Warning shown to the reseller:** this hands the whole domain's DNS to the platform. Their email and other records stop working unless they re-create them, so a domain already in use should connect as a subdomain instead.
5. Removing the domain, deleting the page, or an admin removing it deletes the zone at Cloudflare.
6. A domain that stops using the assigned name servers lapses the same way as the records method: 3 daily misses, 7-day grace.

The Cloudflare calls used: create zone, get zone, create DNS record, edit zone setting (`ssl` = full, `always_use_https` = on, best effort) and delete zone. The exact setting values and a CNAME at the bare domain were not shown in the docs read at build time, so check them on your first real domain.

## Choose how HTTPS is issued (records method) (`DOMAIN_PROVISIONER`)

| Value | What happens | Use when |
|---|---|---|
| `manual` (default) | The domain waits at "Securing". You bind the hostname on your host, then press **Mark HTTPS active** in Control → Domains | Any host, low volume |
| `caddy` | Caddy issues the certificate on the first request. The app confirms with a real HTTPS handshake | You run your own server with Caddy |

Cloudflare for SaaS and hosting-platform domain APIs are not built yet because the host isn't chosen. Setting `DOMAIN_PROVISIONER` to one of them behaves like `manual`. Tell the developer the host and it is added in `lib/link-in-bio/provision.ts`.

### Caddy

Set `TLS_ALLOW_SECRET` (16+ random characters) in the app, then in the Caddyfile:

```
{
  on_demand_tls {
    ask http://127.0.0.1:3000/api/internal/tls-allow
  }
}

https:// {
  tls {
    on_demand
  }
  reverse_proxy 127.0.0.1:3000
}
```

Caddy's `ask` request carries no custom header, so call the app through a small reverse-proxy rule on a private port that adds `X-TLS-Secret: <TLS_ALLOW_SECRET>` and point `ask` at that. The endpoint answers 200 only for a host that is verified, published and not paused, and 403 for everything else, so nobody can make the server request certificates for names it doesn't own.

## Everyday admin tasks (Control → Domains)

- **Re-check** runs the DNS check now. **Mark HTTPS active** is for the manual option.
- **Pause / Resume** stops or restores serving at once. **Remove** detaches the domain. **Limit** changes how many domains that reseller may connect (default 3).
- A **blocked** reseller's domain shows "This page is unavailable" (503). Expired trials keep serving until an admin blocks them.
- Every connect, verify, remove, pause, lapse and limit change is in the audit log.

## Maintenance

- The host index (`link-in-bio-hosts`) keeps itself in step and builds itself when missing. To rebuild it after restoring a backup: stop the app, run `npm run bio:hosts`.
- Settings: `DOMAIN_PROVISIONER`, `TLS_ALLOW_SECRET`, `BIO_PLATFORM_IPV4` (see `production.env.example`).
