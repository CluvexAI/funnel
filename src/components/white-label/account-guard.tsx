"use client";

import { useEffect } from "react";
import { useMe } from "@/components/auth/use-me";
import { ownerOf, purgeBrowserData, setOwner } from "@/lib/browser-reset";

/**
 * Keeps one account's browser-side leftovers out of another's. When the signed-in account is not the one this browser last held,
 * and either a different account was there before or this is a white-label client, the old data is cleared and the page reloads
 * once, so a new client starts completely fresh. A reseller opening their own first session keeps what they have.
 */
export function AccountGuard() {
  const me = useMe();
  useEffect(() => {
    if (!me) return;
    const prev = ownerOf();
    if (prev === me.id) return;
    const wasSomeoneElse = prev !== null;
    setOwner(me.id);
    // Never reload unless the stamp really stuck, and never twice in one tab session: if storage is blocked or the stamp
    // keeps differing, reloading would repeat forever (the "page keeps reloading after login" bug).
    if (ownerOf() !== me.id) return;
    if (wasSomeoneElse || me.clientOf) {
      purgeBrowserData();
      try {
        if (window.sessionStorage.getItem("acct-guard-reloaded") === me.id) return;
        window.sessionStorage.setItem("acct-guard-reloaded", me.id);
      } catch { return; }
      window.location.reload();
    }
  }, [me]);
  return null;
}
