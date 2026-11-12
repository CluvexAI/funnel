// AI Ads Portal — Facebook connect setup panel (production): shown after the real
// facebook.com Login dialog succeeds. Collects the Meta ad account, which campaigns to
// sync, and the Facebook Page to connect. Every list is live Graph data fetched from our
// /api/facebook/connect-data and /api/facebook/campaigns routes — no fixtures, no mocks.

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { connectPlatform } from "./store";
import {
  fetchConnectData,
  type FbAdAccount,
  type FbAuthSession,
  type FbPageInfo,
  type FbSyncCampaign,
} from "./fb-auth";
import { metaObjectiveToGoal, pickDefaultAccount, toSyncCampaign } from "./fb-sync";
import { Modal, toast } from "@/components/pipeline/ui";

const CREATE_ACCOUNT_HELP = "https://business.facebook.com/business/help/407323696966570";

// Shared pure mappers live in ./fb-sync (single source of truth).
export { metaObjectiveToGoal, pickDefaultAccount };

export interface FbConnectSummary {
  name: string;
  /** Graph id of the chosen Meta ad account (act_…). */
  adAccountId: string;
  accountName: string;
  /** Store account ids created by the commit — exact, no positional mapping. */
  storeAccountIds: string[];
  pageName: string | null;
  syncedCampaigns: number;
}

export function FbConnectPanel({
  session,
  onClose,
  onConnected,
}: {
  session: FbAuthSession;
  onClose: () => void;
  onConnected: (summary: FbConnectSummary) => void;
}) {
  // ── data (live Graph) ───────────────────────────────────────────────────────
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [profile, setProfile] = useState<{ id: string; name: string; pictureUrl: string } | null>(null);
  const [pages, setPages] = useState<FbPageInfo[]>([]);
  const [accounts, setAccounts] = useState<FbAdAccount[]>(session.adAccounts);

  // ── selections ──────────────────────────────────────────────────────────────
  const [accountId, setAccountId] = useState<string | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountQuery, setAccountQuery] = useState("");
  const [syncOn, setSyncOn] = useState(true);
  /** Existing campaigns per ad account — fetched in the single connect-data request. */
  const [campaignsByAccount, setCampaignsByAccount] = useState<Record<string, FbSyncCampaign[]>>({});
  const [campaigns, setCampaigns] = useState<FbSyncCampaign[] | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  /** Per-account campaign counts — so the dropdown shows where campaigns live. */
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [pageQuery, setPageQuery] = useState("");
  const [pageId, setPageId] = useState<string | null>(null);
  const accountBoxRef = useRef<HTMLDivElement | null>(null);

  // One connect fetches all details: profile, Pages, ad accounts and existing campaigns.
  useEffect(() => {
    let alive = true;
    (async () => {
      const res = await fetchConnectData();
      if (!alive) return;
      if (!res.ok) {
        setLoadError(res.reason);
        setLoading(false);
        return;
      }
      setProfile(res.data.profile);
      setPages(res.data.pages);
      const accounts = res.data.adAccounts.length ? res.data.adAccounts : session.adAccounts;
      setAccounts(accounts);
      setCampaignsByAccount(res.data.campaigns);
      const nextCounts: Record<string, number> = {};
      for (const a of accounts) nextCounts[a.id] = res.data.campaigns[a.id]?.length ?? 0;
      setCounts(nextCounts);
      setLoading(false);
      // Auto-select the first account that actually has campaigns, so the sync picker
      // shows the already-running campaigns immediately.
      setAccountId((prev) => prev ?? pickDefaultAccount(accounts, nextCounts));
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Close the account dropdown on outside click / Escape.
  useEffect(() => {
    if (!accountOpen) return;
    const onDown = (e: MouseEvent) => {
      if (accountBoxRef.current && !accountBoxRef.current.contains(e.target as Node)) setAccountOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAccountOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [accountOpen]);

  // Show the picked account's campaigns (all pre-checked) when an account is selected.
  useEffect(() => {
    if (!accountId || !syncOn) {
      setCampaigns(null);
      return;
    }
    const list = campaignsByAccount[accountId] ?? [];
    setCampaigns(list);
    setChecked(new Set(list.map((c) => c.id))); // default: sync everything
  }, [accountId, syncOn, campaignsByAccount]);

  const filteredAccounts = useMemo(() => {
    const q = accountQuery.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter((a) => `${a.name} ${a.accountId} ${a.currency}`.toLowerCase().includes(q));
  }, [accounts, accountQuery]);

  const filteredPages = useMemo(() => {
    const q = pageQuery.trim().toLowerCase();
    if (!q) return pages;
    return pages.filter((p) => `${p.name} ${p.category}`.toLowerCase().includes(q));
  }, [pages, pageQuery]);

  const selectedAccount = accounts.find((a) => a.id === accountId) ?? null;
  const selectedPage = pages.find((p) => p.id === pageId) ?? null;

  const toggleCampaign = (id: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // ── commit ─────────────────────────────────────────────────────────────────
  const commit = () => {
    if (!selectedAccount) return;
    const chosen = (campaigns ?? []).filter((c) => checked.has(c.id));
    const storeAccountIds = connectPlatform({
      platform: "meta",
      authType: "user_oauth",
      readOnly: false,
      displayName: profile?.name || session.fbUser?.name || "Facebook (Ad Manager)",
      selected: [
        {
          externalId: selectedAccount.id,
          name: selectedAccount.name,
          currency: selectedAccount.currency,
        },
      ],
      page: selectedPage ? { externalId: selectedPage.id, name: selectedPage.name } : undefined,
      syncCampaigns: syncOn ? chosen.map(toSyncCampaign) : [],
    });
    onConnected({
      name: profile?.name || session.fbUser?.name || "Facebook",
      adAccountId: selectedAccount.id,
      accountName: selectedAccount.name,
      storeAccountIds,
      pageName: selectedPage?.name ?? null,
      syncedCampaigns: syncOn ? chosen.length : 0,
    });
  };

  const userName = profile?.name || session.fbUser?.name || "Facebook";

  return (
    <Modal
      id="ads-fb-connect-panel"
      title="Connect Facebook"
      subtitle="Choose the Meta ad account, campaigns and Page for this portal"
      onClose={onClose}
      width={620}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            className="btn-primary"
            id="ads-fb-connect-confirm"
            disabled={!selectedAccount || loading}
            onClick={commit}
          >
            Connect
          </button>
        </>
      }
    >
      {loading ? (
        <div style={{ padding: "1.5rem", textAlign: "center", fontSize: "0.8rem", color: "var(--text-muted)" }}>
          Loading your Facebook data…
        </div>
      ) : loadError ? (
        <div style={{ padding: "1.25rem" }}>
          <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--red-400)" }}>Could not load Facebook data</div>
          <div style={{ fontSize: "0.75rem", color: "var(--text-secondary)", margin: "0.4rem 0 0.9rem", lineHeight: 1.6 }}>{loadError}</div>
          <button className="btn-secondary" id="ads-fb-connect-retry" onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "1.15rem" }}>
          {/* identity row */}
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            {profile?.pictureUrl ? (
              <img
                src={profile.pictureUrl}
                alt=""
                width={38}
                height={38}
                style={{ borderRadius: "50%", objectFit: "cover" }}
              />
            ) : (
              <div
                aria-hidden="true"
                style={{
                  width: 38, height: 38, borderRadius: "50%", background: "var(--bg-elevated)",
                  display: "grid", placeItems: "center", fontWeight: 800, color: "var(--text-primary)",
                }}
              >
                {userName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div style={{ fontSize: "0.92rem", fontWeight: 800, color: "var(--text-primary)" }}>{userName}</div>
          </div>

          {/* ad account picker */}
          <div>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: "0.5rem" }}>
              <label htmlFor="ads-fb-account-input" style={{ fontSize: "0.82rem", fontWeight: 800, color: "var(--text-primary)" }}>
                Select a Meta ads account
              </label>
              <a
                href={CREATE_ACCOUNT_HELP}
                target="_blank"
                rel="noopener noreferrer"
                style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--blue-600)" }}
              >
                How to create a Meta ads account?
              </a>
            </div>
            <div ref={accountBoxRef} style={{ position: "relative" }}>
              <input
                id="ads-fb-account-input"
                role="combobox"
                aria-expanded={accountOpen}
                aria-controls="ads-fb-account-listbox"
                aria-autocomplete="list"
                placeholder="Search ad account"
                value={accountOpen ? accountQuery : (selectedAccount ? `${selectedAccount.name} · ${selectedAccount.accountId}` : "")}
                onFocus={() => {
                  setAccountOpen(true);
                  setAccountQuery("");
                }}
                onChange={(e) => {
                  setAccountQuery(e.target.value);
                  setAccountOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown" && !accountOpen) setAccountOpen(true);
                  if (e.key === "Enter" && accountOpen && filteredAccounts.length) {
                    e.preventDefault();
                    setAccountId(filteredAccounts[0].id);
                    setAccountOpen(false);
                  }
                }}
                style={{
                  width: "100%", padding: "0.7rem 0.9rem", borderRadius: 10,
                  background: "var(--bg-elevated)", border: "1px solid var(--border)",
                  color: "var(--text-primary)", fontSize: "0.82rem", outline: "none",
                }}
              />
              {accountOpen ? (
                <ul
                  id="ads-fb-account-listbox"
                  role="listbox"
                  style={{
                    position: "absolute", zIndex: 20, top: "calc(100% + 4px)", left: 0, right: 0,
                    maxHeight: 220, overflowY: "auto", margin: 0, padding: "0.3rem",
                    listStyle: "none", background: "var(--bg-panel)", borderRadius: 10,
                    border: "1px solid var(--border)",
                  }}
                >
                  {filteredAccounts.length ? (
                    filteredAccounts.map((a) => (
                      <li
                        key={a.id}
                        role="option"
                        aria-selected={a.id === accountId}
                        onClick={() => {
                          setAccountId(a.id);
                          setAccountOpen(false);
                          setAccountQuery("");
                        }}
                        style={{
                          padding: "0.6rem 0.75rem", borderRadius: 8, cursor: "pointer",
                          background: a.id === accountId ? "var(--accent-glow)" : "transparent",
                          fontSize: "0.8rem", color: "var(--text-primary)",
                          display: "flex", justifyContent: "space-between", gap: "0.75rem",
                        }}
                      >
                        <span style={{ fontWeight: 700 }}>{a.name}</span>
                        <span style={{ color: "var(--text-muted)", fontSize: "0.72rem", whiteSpace: "nowrap" }}>
                          {counts[a.id] != null ? `${counts[a.id]} campaign${counts[a.id] === 1 ? "" : "s"} · ` : ""}
                          act_{a.accountId} · {a.currency}
                        </span>
                      </li>
                    ))
                  ) : (
                    <li style={{ padding: "0.65rem 0.75rem", fontSize: "0.76rem", color: "var(--text-muted)" }}>
                      No ad accounts match “{accountQuery}”.
                    </li>
                  )}
                </ul>
              ) : null}
            </div>
          </div>

          {/* campaigns to sync */}
          <div style={{ padding: "1.05rem 1.15rem", borderRadius: 14, border: "1px solid var(--border)", background: "var(--bg-elevated)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
              <div style={{ flex: 1, fontSize: "0.88rem", fontWeight: 800, color: "var(--text-primary)" }}>
                Choose which campaigns to sync{" "}
                <span
                  title="Synced campaigns are imported read-only so reports and recommendations cover them."
                  style={{
                    display: "inline-grid", placeItems: "center", width: 15, height: 15, borderRadius: "50%",
                    border: "1px solid var(--text-muted)", color: "var(--text-muted)", fontSize: "0.6rem",
                    cursor: "help", verticalAlign: "middle",
                  }}
                >
                  ?
                </span>
              </div>
              <button
                id="ads-fb-sync-toggle"
                role="switch"
                aria-checked={syncOn}
                aria-label="Choose which campaigns to sync"
                onClick={() => setSyncOn((v) => !v)}
                style={{
                  width: 40, height: 22, borderRadius: 999, border: "none", cursor: "pointer", padding: 2,
                  background: syncOn ? "var(--blue-600)" : "var(--border)", display: "flex",
                  justifyContent: syncOn ? "flex-end" : "flex-start", transition: "background .15s",
                }}
              >
                <span style={{ width: 18, height: 18, borderRadius: "50%", background: "var(--white)" }} />
              </button>
            </div>

            {!accountId ? (
              <div style={{ fontSize: "0.74rem", color: "var(--text-muted)", marginTop: "0.55rem", lineHeight: 1.6 }}>
                Select a Meta ads account above to see which campaigns can sync.
              </div>
            ) : !syncOn ? (
              <div style={{ fontSize: "0.74rem", color: "var(--text-muted)", marginTop: "0.55rem", lineHeight: 1.6 }}>
                Campaign sync is off — nothing will be imported from this account.
              </div>
            ) : campaigns && campaigns.length ? (
              <>
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: "0.55rem" }}>
                  {campaigns.filter((c) => c.effectiveStatus.toUpperCase() === "ACTIVE").length} running · {campaigns.length} total
                </div>
                <div style={{ marginTop: "0.65rem", display: "grid", gap: "0.35rem", maxHeight: 190, overflowY: "auto" }}>
                  {[...campaigns]
                    .sort((a, b) => Number(b.effectiveStatus.toUpperCase() === "ACTIVE") - Number(a.effectiveStatus.toUpperCase() === "ACTIVE"))
                    .map((c) => (
                      <label
                        key={c.id}
                        style={{
                          display: "flex", alignItems: "center", gap: "0.65rem", padding: "0.55rem 0.7rem",
                          borderRadius: 8, background: "var(--bg-panel)", cursor: "pointer",
                        }}
                      >
                        <input type="checkbox" checked={checked.has(c.id)} onChange={() => toggleCampaign(c.id)} />
                        <span style={{ flex: 1, fontSize: "0.78rem", fontWeight: 700, color: "var(--text-primary)" }}>{c.name}</span>
                        <span
                          style={{
                            fontSize: "0.66rem", fontWeight: 700, padding: "0.15rem 0.5rem", borderRadius: 999,
                            color: c.effectiveStatus.toUpperCase() === "ACTIVE" ? "var(--green-500)" : "var(--text-muted)",
                            border: `1px solid ${c.effectiveStatus.toUpperCase() === "ACTIVE" ? "color-mix(in srgb, var(--green-500) 40%, transparent)" : "var(--border)"}`,
                          }}
                        >
                          {c.effectiveStatus || c.status}
                        </span>
                      </label>
                    ))}
                </div>
              </>
            ) : (
              <div style={{ fontSize: "0.74rem", color: "var(--text-muted)", marginTop: "0.55rem" }}>
                This account has no campaigns yet.
              </div>
            )}
          </div>

          {/* page picker */}
          <div style={{ padding: "1.05rem 1.15rem", borderRadius: 14, border: "1px solid var(--border)", background: "var(--bg-elevated)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", marginBottom: "0.85rem" }}>
              <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="12" fill="var(--brand-facebook)" />
                <path
                  fill="var(--white)"
                  d="M15.1 8.4h-1.6c-.3 0-.6.3-.6.8v1.3h2.2l-.3 2.2h-1.9v5.7h-2.3v-5.7H9.1v-2.2h1.5V8.9c0-1.7 1-2.9 2.8-2.9h1.7v2.4z"
                />
              </svg>
              <div style={{ fontSize: "0.88rem", fontWeight: 800, color: "var(--text-primary)" }}>
                Which Facebook page do you want to connect?
              </div>
            </div>

            <input
              id="ads-fb-page-search"
              type="search"
              placeholder="Search for a page"
              aria-label="Search for a page"
              value={pageQuery}
              onChange={(e) => setPageQuery(e.target.value)}
              style={{
                width: "100%", padding: "0.65rem 0.9rem", borderRadius: 10,
                background: "var(--bg-panel)", border: "1px solid var(--border)",
                color: "var(--text-primary)", fontSize: "0.8rem", outline: "none",
                marginBottom: "0.75rem",
              }}
            />

            {pages.length === 0 ? (
              <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", lineHeight: 1.6 }}>
                No Facebook Pages found for this account.{" "}
                <a
                  href="https://www.facebook.com/pages/create"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: "var(--blue-600)", fontWeight: 700 }}
                >
                  Create a Page →
                </a>
              </div>
            ) : filteredPages.length === 0 ? (
              <div style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>No pages match “{pageQuery}”.</div>
            ) : (
              <div style={{ display: "grid", gap: "0.45rem", maxHeight: 240, overflowY: "auto" }}>
                {filteredPages.map((p) => {
                  const on = p.id === pageId;
                  return (
                    <div
                      key={p.id}
                      style={{
                        display: "flex", alignItems: "center", gap: "0.75rem", padding: "0.65rem 0.85rem",
                        borderRadius: 10, background: "var(--bg-panel)",
                        border: `1px solid ${on ? "color-mix(in srgb, var(--blue-600) 50%, transparent)" : "transparent"}`,
                      }}
                    >
                      {p.pictureUrl ? (
                        <img src={p.pictureUrl} alt="" width={30} height={30} style={{ borderRadius: 6, objectFit: "cover" }} />
                      ) : (
                        <div
                          aria-hidden="true"
                          style={{
                            width: 30, height: 30, borderRadius: 6, background: "var(--bg-elevated)",
                            display: "grid", placeItems: "center", fontWeight: 800, fontSize: "0.75rem", color: "var(--text-primary)",
                          }}
                        >
                          {p.name.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {p.name}
                        </div>
                        {p.category ? (
                          <div style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>{p.category}</div>
                        ) : null}
                      </div>
                      <button
                        className={on ? "btn-secondary" : "btn-ghost"}
                        id={`ads-fb-page-connect-${p.id}`}
                        aria-pressed={on}
                        onClick={() => setPageId(on ? null : p.id)}
                        style={{
                          fontSize: "0.72rem", fontWeight: 700, padding: "0.4rem 0.95rem", borderRadius: 8,
                          border: on ? "1px solid var(--border-accent)" : "1px solid color-mix(in srgb, var(--blue-600) 35%, transparent)",
                          background: on ? "var(--accent-glow)" : "color-mix(in srgb, var(--blue-600) 8%, transparent)",
                          color: "var(--blue-600)", cursor: "pointer",
                        }}
                      >
                        {on ? "Connected" : "Connect"}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
