// Client Portals — the signed-in agency. No auth layer exists yet (same as the
// Facebook/Google modules); wire this to the real session/user once auth lands.
// Never trusted from the client.

export const DEMO_AGENCY_ID = "agency_demo";
export const DEMO_USER_ID = "u_admin";
/** Permission gate for the code reveal control (CP-4). */
export const DEMO_CAN_REVEAL_CODE = true;

export function currentAgencyId(): string {
  return DEMO_AGENCY_ID;
}

export function currentUserId(): string {
  return DEMO_USER_ID;
}
