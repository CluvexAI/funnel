// Finds the workspace's connected YouTube channels (from Social Media) and gives a fresh access token for one of them. Tokens never leave the server.

import { accountToken } from "@/lib/social/connect";
import { ensureFresh } from "@/lib/social/publish";
import { readDb } from "@/lib/social/store";
import { YouTubeError } from "./youtube";

export interface ChannelChoice { id: string; name: string; needsReconnect: boolean }

/** Real (signed-in) YouTube channels only: a test account can't change a real video. */
export function listChannels(): ChannelChoice[] {
  return readDb().accounts
    .filter((a) => a.platform === "youtube" && a.mode === "oauth")
    .map((a) => ({ id: a.id, name: a.name || a.handle || "YouTube channel", needsReconnect: a.status === "error" || !accountToken(a) }));
}

export async function tokenFor(accountId: string, now = Date.now()): Promise<string> {
  const a = readDb().accounts.find((x) => x.id === accountId && x.platform === "youtube" && x.mode === "oauth");
  if (!a) throw new YouTubeError("That YouTube channel is not connected. Connect it in Social Media first.", "reconnect", 404);
  let fresh = a;
  try { fresh = await ensureFresh(a, now); } catch { throw new YouTubeError("The YouTube sign-in has expired. Reconnect the channel in Social Media.", "reconnect", 401); }
  const token = accountToken(fresh);
  if (!token) throw new YouTubeError("The YouTube sign-in is missing. Reconnect the channel in Social Media.", "reconnect", 401);
  return token;
}
