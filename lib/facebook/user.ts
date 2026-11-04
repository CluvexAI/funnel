// Facebook re-auth — the acting user. This console has no auth layer yet; wire this to
// the real session/user once auth exists. Never trusted from the client.

export const DEMO_USER_ID = "u_admin";

export function currentUserId(): string {
  return DEMO_USER_ID;
}
