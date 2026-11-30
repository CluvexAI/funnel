// AI Ads Portal — "Launch Ad" menu. A campaign can be started three ways:
//   Create New Ad            → the 3-step Instant Ad Builder
//   Select Existing Template → pick a saved campaign template or a quick-start template, then finish in the launch wizard
//   Import Campaign          → pick an ad account, then bring its existing campaigns under management

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PRESETS, PLATFORM_META } from "./catalog";
import { adoptCampaign, connectPlatform, getAdsState, useAdsState } from "./store";
import { fetchAccountCampaigns, fetchConnectData, fetchFacebookStatus, type FbAdAccount, type FbSyncCampaign } from "./fb-auth";
import { toSyncCampaign } from "./fb-sync";
import { fetchGoogleAccounts, fetchGoogleStatus } from "./google-auth";
import { formatCustomerId } from "@/lib/google/logic";
import type { PlanSeed } from "./niches";
import { Modal, toast } from "@/components/pipeline/ui";

const searchBox: React.CSSProperties = { width: "100%", background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 10, padding: "0.6rem 0.8rem", color: "var(--text-primary)", fontSize: "0.86rem", outline: "none" };

// ─── Select an ad template ───────────────────────────────────────────────────

function TemplatePicker({ onClose, onPreset, onSaved }: { onClose: () => void; onPreset: (presetId: string) => void; onSaved: (seed: PlanSeed) => void }) {
  const state = useAdsState();
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const match = (...parts: string[]) => !needle || parts.some((p) => p.toLowerCase().includes(needle));

  const saved = state.templates.filter((t) => match(t.name, t.objective, t.platform));
  const presets = PRESETS.filter((p) => match(p.name, p.description));

  const folder = (title: string, count: number, children: React.ReactNode) => (
    <div style={{ marginBottom: "1.1rem" }}>
      <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--accent-light)", margin: "0 0 0.5rem" }}>{title} <span style={{ color: "var(--text-muted)", fontWeight: 500 }}>({count})</span></div>
      <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>{children}</div>
    </div>
  );
  const row = (key: string, glyph: string, name: string, sub: string, onPick: () => void) => (
    <button key={key} type="button" onClick={onPick} className="card" style={{ display: "flex", alignItems: "center", gap: "0.8rem", textAlign: "left", cursor: "pointer", padding: "0.7rem 0.9rem", width: "100%" }}>
      <span aria-hidden="true" style={{ fontSize: "1.2rem", width: 34, textAlign: "center" }}>{glyph}</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: "0.86rem", fontWeight: 600, color: "var(--text-primary)" }}>{name}</span>
        <span style={{ display: "block", fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 2 }}>{sub}</span>
      </span>
      <span style={{ fontSize: "0.72rem", color: "var(--accent-light)", fontWeight: 700 }}>Use →</span>
    </button>
  );

  return (
    <Modal title="Select An Ad Template" subtitle="Launch Ad" onClose={onClose} width={620} id="ads-template-picker">
      <input autoFocus style={{ ...searchBox, marginBottom: "1rem" }} placeholder="Search your folders" aria-label="Search templates" value={q} onChange={(e) => setQ(e.target.value)} />
      {saved.length || !needle ? folder("My templates", saved.length, saved.length ? saved.map((t) =>
        row(t.id, PLATFORM_META[t.platform].glyph, t.name, `${t.objective} · ₹${t.dailyBudget.toLocaleString("en-IN")}/day · ${PLATFORM_META[t.platform].short}`, () => onSaved({ goal: t.objective, budget: { daily: t.dailyBudget } })),
      ) : <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>No saved templates yet. Use “Upload to template library” on any campaign to save one.</div>) : null}
      {presets.length ? folder("Quick-start templates", presets.length, presets.map((p) => row(p.id, p.glyph, p.name, p.description, () => onPreset(p.id)))) : null}
      {needle && !saved.length && !presets.length ? <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>No templates match “{q}”.</div> : null}
    </Modal>
  );
}

// ─── Import existing campaigns ───────────────────────────────────────────────
// Everything here is LIVE: ad accounts and campaigns come from the connected Meta / Google grant (Graph API and Google Ads
// API through our server routes), never from the portal's stored or sample data.

interface LiveAccount {
  key: string;
  platform: "meta" | "google";
  group: string;
  name: string;
  idLabel: string;
  meta?: FbAdAccount;
}

type Phase = "loading" | "ready";
interface LiveState {
  phase: Phase;
  accounts: LiveAccount[];
  /** Campaigns per Meta ad account (Graph id) that came with the connect data. */
  campaigns: Record<string, FbSyncCampaign[]>;
  profileName: string;
  notes: string[];
  needsConnect: boolean;
}

async function loadLive(): Promise<Omit<LiveState, "phase">> {
  const out: Omit<LiveState, "phase"> = { accounts: [], campaigns: {}, profileName: "", notes: [], needsConnect: false };
  const [fb, g] = await Promise.all([fetchFacebookStatus(), fetchGoogleStatus()]);

  if (!fb.configured) out.notes.push("Facebook isn't configured on this server (FB_APP_ID / FB_APP_SECRET).");
  else if (fb.status !== "ready" && fb.status !== "needs_reauth") { out.needsConnect = true; out.notes.push(fb.status === "disconnected" ? "Facebook isn't connected for your account — connect it to see your ad accounts." : "Your Facebook sign-in expired — reconnect it."); }
  else {
    const data = await fetchConnectData();
    if (data.ok) {
      out.profileName = data.data.profile.name;
      out.campaigns = data.data.campaigns;
      for (const a of data.data.adAccounts) out.accounts.push({ key: `meta:${a.id}`, platform: "meta", group: data.data.profile.name || "Facebook", name: a.name, idLabel: a.accountId || a.id, meta: a });
    } else {
      if (data.code === "token_expired" || data.code === "disconnected") out.needsConnect = true;
      out.notes.push(data.reason);
    }
  }

  if (!g.configured) out.notes.push("Google isn't configured on this server (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).");
  else if (g.status === "ready") {
    for (const c of await fetchGoogleAccounts()) out.accounts.push({ key: `google:${c.customerId}`, platform: "google", group: g.email || "Google Ads", name: c.descriptiveName || `Google Ads ${formatCustomerId(c.customerId)}`, idLabel: formatCustomerId(c.customerId) });
    if (!out.accounts.some((x) => x.platform === "google") && g.customerIds.length) for (const id of g.customerIds) out.accounts.push({ key: `google:${id}`, platform: "google", group: g.email || "Google Ads", name: `Google Ads ${formatCustomerId(id)}`, idLabel: formatCustomerId(id) });
  } else if (g.status === "token_expired") { out.needsConnect = true; out.notes.push("Your Google sign-in expired — reconnect it."); }

  return out;
}

function ImportCampaign({ onClose, onImported, onConnect }: { onClose: () => void; onImported: () => void; onConnect: () => void }) {
  const state = useAdsState();
  const [live, setLive] = useState<LiveState>({ phase: "loading", accounts: [], campaigns: {}, profileName: "", notes: [], needsConnect: false });
  const [accountKey, setAccountKey] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState("");
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const [fetched, setFetched] = useState<Record<string, FbSyncCampaign[]>>({});
  const [loadingCampaigns, setLoadingCampaigns] = useState(false);
  const [campaignError, setCampaignError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    loadLive().then((r) => alive && setLive({ phase: "ready", ...r }));
    return () => { alive = false; };
  }, [nonce]);

  const account = live.accounts.find((a) => a.key === accountKey) ?? null;
  const needle = q.trim().toLowerCase();

  const groups = useMemo(() => {
    const m = new Map<string, LiveAccount[]>();
    for (const a of live.accounts) {
      if (needle && !a.name.toLowerCase().includes(needle) && !a.idLabel.toLowerCase().includes(needle)) continue;
      m.set(a.group, [...(m.get(a.group) ?? []), a]);
    }
    return [...m.entries()];
  }, [live.accounts, needle]);

  // Live campaigns of the chosen Meta account: the connect data first, else a fresh request for that account.
  const fromConnect = account?.meta ? live.campaigns[account.meta.id] : undefined;
  const campaigns: FbSyncCampaign[] = account?.meta ? fromConnect ?? fetched[account.key] ?? [] : [];

  useEffect(() => {
    if (!account?.meta || fromConnect || fetched[account.key]) return;
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetching the chosen account's campaigns
    setLoadingCampaigns(true);
    setCampaignError(null);
    fetchAccountCampaigns(account.meta.id).then((r) => {
      if (!alive) return;
      setLoadingCampaigns(false);
      if (r.ok) setFetched((f) => ({ ...f, [account.key]: r.campaigns }));
      else setCampaignError(r.reason);
    });
    return () => { alive = false; };
  }, [account, fromConnect, fetched]);

  const stored = (id: string) => state.campaigns.find((c) => c.externalId === id);
  const picked = campaigns.filter((c) => chosen[c.id]);

  function doImport() {
    if (!account?.meta) return;
    const ids = connectPlatform({
      platform: "meta",
      authType: "user_oauth",
      readOnly: false,
      displayName: live.profileName || "Facebook (Ad Manager)",
      selected: [{ externalId: account.meta.id, name: account.meta.name, currency: account.meta.currency }],
      syncCampaigns: picked.map(toSyncCampaign),
    });
    // The sync brings them in read-only; importing means they are managed from here.
    const after = getAdsState();
    for (const c of picked) {
      const row = after.campaigns.find((x) => x.externalId === c.id && ids.includes(x.accountId));
      if (row?.imported) adoptCampaign(row.id);
    }
    toast(`${picked.length} campaign${picked.length === 1 ? "" : "s"} imported from ${account.name}`, "success");
    onImported();
  }

  return (
    <Modal
      title="Import Existing Ads"
      subtitle="Ad Import"
      onClose={onClose}
      width={620}
      id="ads-import-campaign"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" id="ads-import-confirm" disabled={!picked.length} onClick={doImport}>
            Import {picked.length ? `${picked.length} campaign${picked.length === 1 ? "" : "s"}` : "campaigns"}
          </button>
        </>
      }
    >
      <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", margin: "0 0 0.7rem" }}>
        <h3 style={{ fontSize: "1rem", fontWeight: 600, margin: 0 }}>Select Ad Campaign</h3>
        <div style={{ flex: 1 }} />
        <button type="button" className="btn-ghost" id="ads-import-refresh" style={{ fontSize: "0.72rem" }} onClick={() => { setLive((l) => ({ ...l, phase: "loading" })); setFetched({}); setNonce((n) => n + 1); }}>↻ Refresh</button>
      </div>

      <button
        type="button"
        id="ads-import-account"
        onClick={() => setPicking((p) => !p)}
        aria-expanded={picking}
        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", textAlign: "left", cursor: "pointer", padding: "0.6rem 0.9rem", borderRadius: 12, background: "var(--bg-elevated)", border: "1px solid var(--border)", color: "var(--text-primary)" }}
      >
        <span>
          <span style={{ display: "block", fontSize: "0.68rem", fontWeight: 600, color: "var(--accent-light)" }}>Ad Account</span>
          <span style={{ fontSize: "0.9rem", color: account ? "var(--text-primary)" : "var(--text-muted)" }}>{live.phase === "loading" ? "Loading your connected ad accounts…" : account ? `${account.name} · ${account.idLabel}` : "Select your ad account"}</span>
        </span>
        <span style={{ fontSize: "0.72rem", padding: "0.25rem 0.7rem", borderRadius: 6, background: "color-mix(in srgb, var(--accent) 14%, transparent)", color: "var(--accent-light)" }}>select</span>
      </button>

      {live.phase === "ready" && live.notes.length ? (
        <div style={{ marginTop: "0.6rem", fontSize: "0.74rem", color: "var(--yellow-400)", lineHeight: 1.6 }}>
          {live.notes.map((n) => <div key={n}>{n}</div>)}
          {live.needsConnect ? <button type="button" className="btn-secondary" id="ads-import-connect" style={{ marginTop: "0.5rem", fontSize: "0.75rem" }} onClick={onConnect}>Connect accounts</button> : null}
        </div>
      ) : null}

      {picking ? (
        <div style={{ marginTop: "0.5rem", border: "1px solid var(--border)", borderRadius: 12, background: "var(--bg-panel)", padding: "0.7rem" }}>
          <input autoFocus style={{ ...searchBox, marginBottom: "0.5rem" }} placeholder="Search ad accounts by name or account id" aria-label="Search ad accounts" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="country-list" style={{ maxHeight: 260, overflowY: "scroll", paddingRight: 4 }}>
            {live.phase === "loading" ? <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", padding: "0.6rem" }}>Loading…</div> : null}
            {live.phase === "ready" && groups.length === 0 ? <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", padding: "0.6rem" }}>{needle ? `No ad accounts match “${q}”.` : "No ad accounts are connected."}</div> : null}
            {groups.map(([name, list]) => (
              <div key={name}>
                <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--accent-light)", margin: "0.6rem 0 0.3rem" }}>{name}</div>
                {list.map((a) => {
                  const on = a.key === accountKey;
                  return (
                    <button key={a.key} type="button" role="option" aria-selected={on} onClick={() => { setAccountKey(a.key); setChosen({}); setCampaignError(null); setPicking(false); }} style={{ display: "flex", alignItems: "center", gap: "0.7rem", width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: "0.45rem 0.3rem", color: "var(--text-primary)", borderRadius: 8 }}>
                      <span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: "50%", border: `1.5px solid ${on ? "var(--accent)" : "var(--text-muted)"}`, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        {on ? <span style={{ width: 10, height: 10, borderRadius: "50%", background: "var(--accent)" }} /> : null}
                      </span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: "block", fontSize: "0.86rem" }}>{a.name}</span>
                        <span style={{ display: "block", fontSize: "0.72rem", color: "var(--text-muted)" }}>Ad Account ID: {a.idLabel}</span>
                      </span>
                      <span className="badge badge-neutral" style={{ fontSize: "0.6rem" }}>{PLATFORM_META[a.platform].short}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {account && !picking ? (
        <div style={{ marginTop: "1rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", marginBottom: "0.5rem" }}>
            <strong style={{ fontSize: "0.82rem" }}>Campaigns in this account</strong>
            {account.meta ? <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{loadingCampaigns ? "loading…" : `${campaigns.length} found on Meta`}</span> : null}
          </div>
          {account.platform === "google" ? (
            <div style={{ fontSize: "0.78rem", color: "var(--text-muted)", lineHeight: 1.6 }}>
              This Google Ads account is connected. Importing its existing campaigns isn&apos;t available yet — campaigns you launch from this portal are managed automatically.
            </div>
          ) : null}
          {campaignError ? <div role="alert" style={{ fontSize: "0.78rem", color: "#EF4444" }}>{campaignError}</div> : null}
          {account.meta && !loadingCampaigns && !campaignError && campaigns.length === 0 ? <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>This ad account has no campaigns on Meta.</div> : null}
          <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
            {campaigns.map((c) => {
              const row = stored(c.id);
              const managed = !!row && !row.imported;
              return (
                <label key={c.id} style={{ display: "flex", alignItems: "center", gap: "0.7rem", padding: "0.5rem 0.75rem", borderRadius: 10, background: "var(--bg-elevated)", border: "1px solid var(--border)", opacity: managed ? 0.6 : 1, cursor: managed ? "default" : "pointer" }}>
                  <input type="checkbox" disabled={managed} checked={!!chosen[c.id]} onChange={(e) => setChosen((m) => ({ ...m, [c.id]: e.target.checked }))} style={{ accentColor: "var(--accent)" }} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: "0.84rem", fontWeight: 600 }}>{c.name}</span>
                    <span style={{ display: "block", fontSize: "0.7rem", color: "var(--text-muted)" }}>{c.effectiveStatus || c.status} · {c.objective.replace(/^OUTCOME_/, "").toLowerCase()}{c.dailyBudget ? ` · ₹${c.dailyBudget.toLocaleString("en-IN")}/day` : ""}</span>
                  </span>
                  <span className={`badge ${managed ? "badge-success" : row ? "badge-warning" : "badge-neutral"}`} style={{ fontSize: "0.6rem" }}>{managed ? "Already managed" : row ? "Read-only" : "Not imported"}</span>
                </label>
              );
            })}
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

// ─── The menu ────────────────────────────────────────────────────────────────

export function LaunchMenu({ onCreateNew, onPreset, onSavedTemplate, onImported, onConnect }: {
  onCreateNew: () => void;
  onPreset: (presetId: string) => void;
  onSavedTemplate: (seed: PlanSeed) => void;
  onImported: () => void;
  /** Open the Connect accounts screen (Facebook / Google sign-in). */
  onConnect: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<null | "template" | "import">(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const item: React.CSSProperties = { display: "flex", alignItems: "center", gap: "0.7rem", width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: "0.6rem 0.8rem", fontSize: "0.88rem", color: "var(--text-secondary)", borderRadius: 8 };

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button className="btn-primary" id="ads-portal-launch" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        + Launch campaign ▾
      </button>
      {open ? (
        <div role="menu" style={{ position: "absolute", right: 0, top: "calc(100% + 8px)", zIndex: 60, minWidth: 260, background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 12, boxShadow: "0 16px 40px rgba(0,0,0,0.5)", padding: "0.5rem" }}>
          <div style={{ padding: "0.4rem 0.8rem 0.5rem", fontSize: "0.82rem", fontWeight: 600, color: "var(--accent-light)" }}>Launch Ad</div>
          <button role="menuitem" id="ads-launch-new" style={item} onClick={() => { setOpen(false); onCreateNew(); }}><span aria-hidden="true">👁</span> Create New Ad</button>
          <button role="menuitem" id="ads-launch-template" style={item} onClick={() => { setOpen(false); setDialog("template"); }}><span aria-hidden="true">▦</span> Select Existing Template</button>
          <button role="menuitem" id="ads-launch-import" style={item} onClick={() => { setOpen(false); setDialog("import"); }}><span aria-hidden="true">⬇</span> Import Campaign</button>
        </div>
      ) : null}

      {dialog === "template" ? (
        <TemplatePicker
          onClose={() => setDialog(null)}
          onPreset={(id) => { setDialog(null); onPreset(id); }}
          onSaved={(seed) => { setDialog(null); onSavedTemplate(seed); }}
        />
      ) : null}
      {dialog === "import" ? <ImportCampaign onClose={() => setDialog(null)} onImported={() => { setDialog(null); onImported(); }} onConnect={() => { setDialog(null); onConnect(); }} /> : null}
    </div>
  );
}
