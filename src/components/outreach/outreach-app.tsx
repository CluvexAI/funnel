"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Campaign, Step } from "@/lib/outreach/model";
import { Campaigns } from "./campaigns";
import { ProspectsHome } from "./prospects-home";
import { LiNetwork } from "./li-network";
import { LiRequests } from "./li-requests";
import { LiSearch } from "./li-search";
import { IcpList } from "./icp-list";
import { Menu, MenuItem } from "./menu";
import { Mailboxes, Replies, Suppressions } from "./panels";
import { CRM_ITEMS, DealsView, ImportDealsView, StatsView, TasksView, TeamView, type CrmView } from "./crm";
import { BulkVerify } from "./bulk-verify";
import { LiAccounts } from "./li-accounts";
import { post, type Snap } from "./api";

const TABS = [["prospects", "Prospects"], ["verify", "Verify emails"], ["campaigns", "Campaigns"], ["accounts", "LinkedIn accounts"], ["mailboxes", "Mailboxes"], ["replies", "Replies"], ["crm", "CRM"], ["dnc", "Do not contact"]] as const;
type Tab = (typeof TABS)[number][0];

export type { Campaign, Step };

export function OutreachApp() {
  const [mounted, setMounted] = useState(false);
  const [tab, setTab] = useState<Tab>("prospects");
  const [crm, setCrm] = useState<CrmView>("deals");
  const [crmMenu, setCrmMenu] = useState(false);
  const [li, setLi] = useState<"accounts" | "network" | "requests" | "search" | "icp">("accounts"); // the LinkedIn menu: accounts, My network, Connection requests, LinkedIn Search
  const [startView, setStartView] = useState<"search" | "lists">("search");
  const [list, setList] = useState<string>("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [snap, setSnap] = useState<Snap | null>(null);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    try {
      const params = new URLSearchParams({ q, page: String(page) });
      if (list) params.set("list", list);
      const r = await fetch(`/api/outreach?${params}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) setError(j.error ?? "Could not load Outreach."); else { setSnap(j); setError(""); }
    } catch { setError("Could not reach the server."); }
  }, [list, q, page]);

  useEffect(() => { setMounted(true); }, []);
  useEffect(() => { if (mounted) void reload(); }, [mounted, reload]);

  const act = async (body: Record<string, unknown>) => { const r = await post(body); if (!r.ok) setError(r.error); else setError(""); await reload(); return r; };

  if (!mounted) return null;
  return (
    <div>
      <div className="page-header" style={{ display: "flex", alignItems: "center", gap: "0.9rem" }}>
        <Link href="/apps" aria-label="Back to Apps Dashboard" title="Back to Apps Dashboard" style={{ width: 42, height: 42, borderRadius: 14, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--accent-light)", display: "inline-flex", alignItems: "center", justifyContent: "center", textDecoration: "none", flexShrink: 0 }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M19 12H5 M12 19l-7-7 7-7" /></svg>
        </Link>
        <div>
          <h1 className="page-title" style={{ margin: 0 }}>Outreach</h1>
          <p className="page-subtitle" style={{ margin: 0 }}>Build prospect lists, check their emails, and run email and LinkedIn sequences. You choose who to contact and why; people who unsubscribe are never mailed again.</p>
        </div>
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "12px 0" }}>
        {TABS.map(([k, label]) => k === "crm" ? (
          <div key={k} style={{ position: "relative" }}>
            <button className={tab === k ? "btn btn-primary" : "btn btn-secondary"} aria-haspopup="menu" aria-expanded={crmMenu} onClick={() => setCrmMenu(!crmMenu)}>{label} {crmMenu ? "⌃" : "⌄"}</button>
            {crmMenu ? (
              <>
                <div onClick={() => setCrmMenu(false)} style={{ position: "fixed", inset: 0, zIndex: 40 }} aria-hidden />
                <div role="menu" className="card" style={{ position: "absolute", left: 0, top: "calc(100% + 6px)", zIndex: 41, minWidth: 190, padding: 6, boxShadow: "0 10px 30px rgba(0,0,0,.25)" }}>
                  {CRM_ITEMS.map(([v, text, d]) => (
                    <button key={v} role="menuitem" className="btn btn-ghost" onClick={() => { setTab("crm"); setCrm(v); setCrmMenu(false); }} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", fontWeight: tab === "crm" && crm === v ? 700 : 500 }}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>{text}
                    </button>
                  ))}
                </div>
              </>
            ) : null}
          </div>
        ) : k === "accounts" ? (
          <Menu key={k} primary={tab === k} label={<>LinkedIn {"\u2304"}</>} width={230}>{(close) => (
            <>
              {([["accounts", "LinkedIn accounts"], ["network", "My network"], ["requests", "Connection requests"], ["search", "LinkedIn Search"], ["icp", "Ideal customers (ICP)"]] as const).map(([v, text]) => (
                <MenuItem key={v} onClick={() => { setTab("accounts"); setLi(v); close(); }}>{li === v && tab === "accounts" ? "\u2713 " : ""}{text}</MenuItem>
              ))}
            </>
          )}</Menu>
        ) : (
          <button key={k} className={tab === k ? "btn btn-primary" : "btn btn-secondary"} onClick={() => { setTab(k); if (k === "prospects") setStartView("search"); }}>{label}</button>
        ))}
      </div>
      {error ? <div className="card" role="alert" style={{ borderColor: "#EF4444", marginBottom: 12 }}>{error}</div> : null}
      {!snap ? <p style={{ color: "var(--text-muted)" }}>Loading…</p> : null}
      {snap && tab === "prospects" ? <ProspectsHome startView={startView} snap={snap} list={list} setList={(l) => { setList(l); setPage(0); }} q={q} setQ={(v) => { setQ(v); setPage(0); }} page={page} setPage={setPage} act={act} goCampaigns={() => setTab("campaigns")} /> : null}
      {snap && tab === "accounts" && li === "accounts" ? <LiAccounts snap={snap} act={act} /> : null}
      {snap && tab === "accounts" && li === "network" ? <LiNetwork snap={snap} act={act} goAccounts={() => setLi("accounts")} /> : null}
      {snap && tab === "accounts" && li === "requests" ? <LiRequests goSearch={() => setLi("search")} /> : null}
      {snap && tab === "accounts" && li === "icp" ? <IcpList snap={snap} act={act} /> : null}
      {snap && tab === "accounts" && li === "search" ? <LiSearch snap={snap} act={act} goLists={(id) => { setList(id); setPage(0); setStartView("lists"); setTab("prospects"); }} /> : null}
      {snap && tab === "verify" ? <BulkVerify snap={snap} act={act} /> : null}
      {snap && tab === "campaigns" ? <Campaigns snap={snap} act={act} goMailboxes={() => setTab("mailboxes")} /> : null}
      {snap && tab === "mailboxes" ? <Mailboxes snap={snap} act={act} /> : null}
      {snap && tab === "replies" ? <Replies snap={snap} act={act} /> : null}
      {snap && tab === "crm" ? (
        <div>
          <h2 style={{ fontSize: "1.1rem", margin: "0 0 10px" }}>CRM <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>/ {CRM_ITEMS.find(([v]) => v === crm)?.[1]}</span></h2>
          {crm === "deals" ? <DealsView snap={snap} act={act} /> : null}
          {crm === "import" ? <ImportDealsView snap={snap} act={act} /> : null}
          {crm === "tasks" ? <TasksView snap={snap} act={act} goDeals={() => setCrm("deals")} /> : null}
          {crm === "stats" ? <StatsView snap={snap} /> : null}
          {crm === "team" ? <TeamView snap={snap} act={act} /> : null}
        </div>
      ) : null}
      {snap && tab === "dnc" ? <Suppressions act={act} /> : null}
    </div>
  );
}
