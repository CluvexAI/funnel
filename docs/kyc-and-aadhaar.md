# Reseller KYC: why PAN + bank account, and no Aadhaar

*Engineering notes, not legal advice. Have a lawyer and your CA confirm the open items at the bottom before you rely on this. Researched 6 Nov 2026; the sources are law-firm and press summaries, not the gazette text.*

## Decision

Collect **PAN + a verified bank account** from resellers. **Do not collect, store or image Aadhaar** (card photos, numbers, or e-Aadhaar PDFs). The app enforces this: the private file store has no "aadhaar" document type and rejects file names that look like Aadhaar documents (`lib/files/private-store.ts`).

## Why not Aadhaar

- **Private-sector use is narrow and contested.** The Supreme Court (2018) struck down section 57 of the Aadhaar Act, which had let private companies use Aadhaar to verify identity. The 2019 amendment allows *voluntary* Aadhaar authentication or offline verification by private entities, but only for entities that meet UIDAI's privacy and security standards, with the holder's consent, and with section 29(3) limiting use to the purpose told to the person in writing. A payout platform has no need for that route.
- **UIDAI's own position has wobbled.** In May 2022 UIDAI said unlicensed private entities may not collect or keep Aadhaar copies, and that this is an offence under the Aadhaar Act. The release was withdrawn within days as "misinterpretation-prone". An unsettled rule on a document that is both a legal liability and an identity-theft jackpot is a reason to stay clear, not a green light.
- **Penalties and breach exposure.** The 2019 amendment reportedly carries heavy penalties for private entities that store Aadhaar data outside the permitted routes. Separately, the DPDP Act and Rules (below) make a leaked identity document a reportable breach.

If you ever *must* verify via Aadhaar, use DigiLocker or Aadhaar offline e-KYC through a UIDAI-licensed provider and store only the provider's reference and result, never the image.

## Why PAN + bank is enough

- Commission paid to a reseller is subject to TDS (section 194H). If the payee does not give a PAN, section 206AA requires deduction at the higher of the prescribed rates (secondary sources quote 20% against 5% for 194H; check the current rate). You need the PAN anyway.
- The bank account is where the payout goes. Matching the account holder's name to the PAN name (a bank "penny drop" plus a PAN verification API from a licensed provider) is the usual way to confirm that the person being paid is the person who signed up. I found no authoritative source on penny drops; ask your provider.

## What the app does (mapped to DPDP safeguards)

| Control | Where |
|---|---|
| Purpose limited: payout / TDS only; consent ticked and recorded with notice version, time and IP | `lib/kyc/store.ts`, KYC form |
| PAN and account number encrypted at rest (AES-256-GCM, `KYC_ENC_KEY`); lists show last 4 only; full values only via an audited admin "reveal" for an approved record | `lib/kyc/store.ts` |
| Document copies (PAN card, cancelled cheque) are optional, encrypted per file with a wrapped key, stored in a private bucket, bound to owner/kind so swapped blobs fail | `lib/files/private-store.ts` |
| Never public: access needs a signed-in session allowed to see the file **and** a link that is single-use, user-bound and expires in about a minute (max 5) | `app/api/private-files/*` |
| Served with `no-store`, `nosniff`, a locked-down CSP and no referrer | `app/api/private-files/[id]/route.ts` |
| Access log of uploads, links, downloads, denials, deletes | `readAudit()` |
| Storage limitation: files deleted after `PRIVATE_FILE_RETENTION_DAYS` (default 365); PAN/bank erased after `KYC_RETENTION_DAYS` (default 2190); on-demand erasure | cron `retention` step |
| Same PAN on two accounts is flagged (keyed hash, no decryption) | `duplicatePan` |

**Not wired up:** automatic PAN-name and bank-name matching. Approval requires an admin to tick that they checked both. Connecting a licensed verification provider is a contract and credentials step; the data model already has `verification.method`.

## Timeline you should know (verify dates against the gazette)

DPDP Rules 2025 were notified on 13/14 Nov 2025. The Data Protection Board provisions started at once; consent-manager rules apply after about a year (around now); the main obligations on data fiduciaries (notice and consent, security safeguards, breach notification to the Board and affected people within 72 hours, retention and erasure) apply after 18 months, around **May 2027**. Reported penalties go up to ₹250 crore for failing to maintain security safeguards. Building these controls now is cheaper than retrofitting.

## Open items for your lawyer / CA

1. Retention periods: how long PAN and bank details must be kept for TDS and income-tax records (the 6-year default is a placeholder).
2. The privacy notice text shown at collection, a grievance contact, and whether you are the data fiduciary for resellers' own clients' leads (likely yes for your own CRM, processor for portal owners' data: get this stated in contracts).
3. A breach-response runbook (who tells the Board and the people affected, within 72 hours).
4. Current TDS rate and any threshold for 194H; GST registration and invoicing for resellers above the threshold.
5. Whether any reseller is a non-individual (company, firm): the PAN holder-type check accepts all types, but the documents differ.

## Sources

- [UIDAI advisory against sharing Aadhaar photocopies (The Week, May 2022)](https://www.theweek.in/news/biz-tech/2022/05/29/dont-share-aadhaar-photocopy-use-masked-version-uidai.html) and [its withdrawal (Free Press Journal)](https://www.freepressjournal.in/amp/india/exercise-normal-prudence-centre-withdraws-advisory-against-sharing-photocopy-of-aadhaar-with-immediate-effect)
- [Aadhaar and Other Laws (Amendment) Act 2019: voluntary private use (BloombergQuint)](https://www.bloombergquint.com/law-and-policy/aadhaar-amendment-bill-passed-in-parliament-makes-aadhaar-use-voluntary)
- [DPDP Rules 2025 notified, staggered rollout (Storyboard18)](https://www.storyboard18.com/digital/breaking-govt-notifies-final-dpdp-rules-sets-staggered-rollout-with-key-obligations-for-data-fiduciaries-84201.htm) and [Khaitan & Co note, 15 Nov 2025](https://www.khaitanco.com/sites/default/files/2025-11/ERGO%20-%20Digital%20Personal%20%20Data%20Protection%20Rules%20-%2015%20November%202025.pdf)
- [Section 206AA and PAN for TDS (Income Tax Department tutorial)](https://incometaxindia.gov.in/Tutorials/60.Section-206AA-r.w.s-206AB.pdf)
