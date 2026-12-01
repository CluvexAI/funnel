// What a white-label client's console pages may be: only the always-open pages (Apps, Account, Support, Settings, ...) and the pages of the
// tools its provider gave it. Everything else is refused, so a page that was never listed anywhere is closed by default (the access switches in
// lib/admin/access.ts do the same for the data behind the pages). Server only.

import { CLIENT_ALWAYS_PAGES, hrefsFor } from "./tools";
import { loadWl } from "./store";

const under = (pathname: string, base: string): boolean => pathname === base || pathname.startsWith(`${base}/`);

/** May the client account `userId` open this console page? An unknown or deleted client may open only the always-open pages. */
export function clientMayOpenPage(userId: string, pathname: string): boolean {
  if (CLIENT_ALWAYS_PAGES.some((p) => under(pathname, p)) || under(pathname, "/account-paused")) return true;
  const c = loadWl().clients.find((x) => x.userId === userId && x.state !== "deleted");
  return !!c && hrefsFor(c.tools).some((h) => under(pathname, h));
}
