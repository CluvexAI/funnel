// Owner-portal Facebook connection — token scoping.
//
// The agency vault (lib/facebook/store.ts) stores ONE grant for the whole server
// under (await currentUserId()) ("u_admin") — used by the AI Ads console and the launch
// gate. A business owner connecting their own Facebook ad account from their
// portal must NEVER overwrite that grant (it would replace the agency token for
// every portal), so owner grants are stored UNDER A DIFFERENT KEY in the same
// store: "portal:<portalId>", one owner grant per portal.

/** Stable storage key for a portal owner's own Facebook grant (portal id, not slug). */
export function ownerUserId(portalId: string): string {
  return `portal:${portalId}`;
}
