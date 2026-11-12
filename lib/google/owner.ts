// Owner-portal Google connection — token scoping.
//
// The agency vault (lib/google/store.ts) stores ONE grant for the whole server
// under (await currentUserId()) ("u_admin") — used by the AI Ads console and the launch
// gate. A business owner connecting their own Google Ads account from their
// portal must NEVER overwrite that grant (it would replace the agency token for
// every portal), so owner grants are stored UNDER A DIFFERENT KEY in the same
// store: "portal:<portalId>", one owner grant per portal.

/** Stable storage key for a portal owner's own Google grant (portal id, not slug). */
export function ownerUserId(portalId: string): string {
  return `portal:${portalId}`;
}
