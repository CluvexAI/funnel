"use client";

import { useEffect, useState } from "react";
import { AdsPortal } from "@/components/ai-ads/portal";
import { AdsAccountGate, ensureServerAccount, useAdsAccount } from "@/components/ai-ads/account-gate";
import { AdsAccountMenu } from "@/components/ai-ads/account-menu";
import { AccountSettings } from "@/components/ai-ads/account-settings";

export default function AiAdsPage() {
  // Nothing in the Ad Portal (accounts, launching campaigns) opens until someone has signed up / signed in.
  const account = useAdsAccount();
  const [view, setView] = useState<"portal" | "settings">("portal");
  const signedInEmail = account?.signedIn ? account.email : null;

  // An account that so far lives only in this browser is saved to the database once, so Inserts / Account Settings work.
  useEffect(() => {
    if (account?.signedIn) void ensureServerAccount(account);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `account` is re-parsed every render; its email identifies it
  }, [signedInEmail]);

  return (
    <>
      <div className="page-header animate-fade-up" style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">AI Ads Portal</h1>
          <p className="page-subtitle">
            Connect Facebook &amp; Google Ads — launch, manage and analyze campaigns in a few clicks
          </p>
        </div>
        {account?.signedIn ? <AdsAccountMenu account={account} onSettings={() => setView("settings")} /> : null}
      </div>
      <div className="animate-fade-up animate-delay-100">
        {account === undefined ? (
          <div style={{ minHeight: "40vh" }} />
        ) : account?.signedIn ? (
          view === "settings" ? <AccountSettings onBack={() => setView("portal")} /> : <AdsPortal />
        ) : (
          <AdsAccountGate existing={account} />
        )}
      </div>
    </>
  );
}
