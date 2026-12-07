"use client";

import { useEffect, useState } from "react";
import { readThankYou } from "@/lib/tracking/client";

/** Name / email for the thank-you page: read from this tab's session after hydration (so the first render matches the server),
 *  falling back to the old `?name=&email=` link parameters for bookmarks made before they were taken out of the URL. */
export function useThankYouData(urlName: string, urlEmail: string): { name: string; email: string } {
  const [v, setV] = useState({ name: urlName, email: urlEmail });
  useEffect(() => {
    const s = readThankYou();
    if (s && (s.name || s.email)) setV({ name: s.name || urlName, email: s.email || urlEmail });
  }, [urlName, urlEmail]);
  return v;
}
