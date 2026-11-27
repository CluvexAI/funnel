// Social Media app: who may start a platform sign-in for a brand. The Facebook, Instagram, LinkedIn and Google start routes (app/api/auth/*/start) already open the platform's own
// consent screen in a popup and leave the tokens on the server as a short-lived "grant" keyed by a string. For Social Media that string is "sm|<workspace>|<brand>", and this check
// says whether the signed-in account really owns that workspace and brand, so one reseller can never start (or later pick from) a grant for another's brand.

import type { NextRequest } from "next/server";
import { guard } from "@/lib/auth/session";
import { workspaceOf, type WorkspaceId } from "@/lib/workspace";
import { runInWorkspace } from "@/lib/workspace-context";
import { getBrand } from "./store";
import { inviteIsActive } from "./store-content";
import { findWorkspace } from "@/lib/workspace-context";

const clean = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "_");

/** The grant key of one brand in one workspace (the agency workspace is "agency"). */
export const smGrantKey = (ws: WorkspaceId, brandId: string, product = ""): string => `sm|${ws ? clean(ws) : "agency"}|${clean(brandId)}${product ? `|${clean(product)}` : ""}`;

/** The product a key was made for ("youtube" for a YouTube sign-in, "" otherwise). */
export const smKeyProduct = (key: string): string => (key.startsWith("smi|") ? key.split("|")[2] : key.split("|")[3]) ?? "";

export const isSmKey = (key: string): boolean => key.startsWith("sm|") || key.startsWith("smi|");

/** The grant key of a client's sign-in through an invite link (the invite id, not its secret). */
export const smInviteKey = (inviteId: string, product = ""): string => `smi|${clean(inviteId)}${product ? `|${clean(product)}` : ""}`;
export const isInviteKey = (key: string): boolean => key.startsWith("smi|");
export const inviteIdOfKey = (key: string): string => key.split("|")[1] ?? "";

/** True when the signed-in admin or reseller owns the brand named in the key. */
export function allowSmStart(request: NextRequest, key: string): boolean {
  if (!isSmKey(key)) return false;
  // A client with an invite link has no Cluvex login: the link's id is enough to START a sign-in (the secret part of the link is needed to finish it).
  if (isInviteKey(key)) { const id = inviteIdOfKey(key); return !!id && findWorkspace(() => inviteIsActive(id)) !== undefined; }
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return false;
  const ws = workspaceOf(g.user);
  const [, wsPart, brandPart] = key.split("|");
  if ((ws ? clean(ws) : "agency") !== wsPart) return false;
  return runInWorkspace(ws, () => getBrand(brandPart) !== null);
}
