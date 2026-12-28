// AI Audit: reads a rival's public homepage for presence.ts. Server only (it fetches).

import { safeFetchText } from "@/lib/net/safe-fetch";
import { presenceOf, type Presence } from "./presence";

const NONE: Presence = { social: [], adTags: [], analytics: false, whatsapp: false, read: false };

/** Reads one public homepage (public hosts only, size and time capped). Never throws. */
export async function readPresence(website: string): Promise<Presence> {
  if (!website) return NONE;
  try {
    const url = /^https?:\/\//i.test(website) ? website : `https://${website}`;
    const res = await safeFetchText(url, { timeoutMs: 8_000, maxBytes: 600_000 });
    return res.body ? presenceOf(res.body, res.finalUrl || url) : NONE;
  } catch { return NONE; }
}
