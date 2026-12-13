"use client";

import { useCallback, useEffect, useState } from "react";
import { useMe } from "@/components/auth/use-me";
import { api as controlApi, askNumber, askReason } from "@/components/control/ui";
import { MembershipCard } from "@/components/reselling/membership-card";
import {
  confirmDialog,
  Field,
  fmtMoney,
  Modal,
  toast,
} from "@/components/pipeline/ui";
import {
  addClient,
  addReseller,
  adoptResellingSnapshot,
  downlineOf,
  effectiveResellerStatus,
  findReseller,
  grantFreeTrial,
  previewSplit,
  reactivateReseller,
  recordSale,
  RESELLER_STATUS_LABEL,
  RESELLER_STATUSES,
  resellerCan,
  ROOT_RESELLER_ID,
  removeClient,
  removeReseller,
  resellerTree,
  resellingMetrics,
  setResellerStatus,
  setSignupOfferEndsAt,
  setSponsor,
  settleEntry,
  signupLink,
  updateReseller,
  useNow,
  useReselling,
  type ClientStatus,
  type CommissionEntry,
  type Reseller,
  type ResellerStatus,
} from "@/components/reselling/store";

// Reselling Dashboard — Phase 5 implementation.
// Every figure is computed from the reselling store (clients + commission
// ledger); the store starts empty, so the dashboard shows real zeros until
// sales and free trials are actually recorded.

/** Reseller lifecycle badges (distinct from the client statuses below). */
const RESELLER_BADGE: Record<ResellerStatus, string> = {
  pending: "badge badge-neutral",
  trial: "badge badge-accent",
  active: "badge badge-success",
  trial_expired: "badge badge-warning",
  expired: "badge badge-warning",
  suspended: "badge badge-danger",
};

const toDateInput = (at: number | null): string => (at ? new Date(at).toISOString().slice(0, 10) : "");

/** ms -> value for <input type="datetime-local"> in the admin's own time zone. */
const toLocalInput = (at: number | null): string => {
  if (!at) return "";
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

interface SignupApp {
  id: string; createdAt: number; refCode: string; name: string; phone: string; email: string;
  status: "new" | "contacted" | "approved" | "rejected"; resellerId: string | null;
}

const APP_BADGE: Record<SignupApp["status"], string> = { new: "badge badge-accent", contacted: "badge badge-warning", approved: "badge badge-success", rejected: "badge badge-danger" };

const STATUS_BADGE: Record<ClientStatus, string> = {
  lead: "badge badge-neutral",
  trial: "badge badge-accent",
  active: "badge badge-success",
  churned: "badge badge-danger",
};

function fmtDate(at: number): string {
  return new Date(at).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default function ResellingPage() {
  const [activeTab, setActiveTab] = useState("overview");
  const [modal, setModal] = useState<null | "trial" | "client">(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [offerDraft, setOfferDraft] = useState<string | null>(null);
  const [apps, setApps] = useState<SignupApp[] | null>(null);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [status, setStatus] = useState<ClientStatus>("lead");
  // "" = whole program; otherwise one reseller's view (their clients, sales, earnings).
  const [scope, setScope] = useState("");
  const [rsModal, setRsModal] = useState<null | { editing: Reseller | null }>(null);
  const [rsForm, setRsForm] = useState({ name: "", contact: "", sponsorId: "", keep: "", o1: "", o2: "", status: "active" as ResellerStatus, trialDays: "14", expiresOn: "" });
  const [rsSaving, setRsSaving] = useState(false);
  const [clientReseller, setClientReseller] = useState("");

  const me = useMe();
  const ownResellerId = me?.kind === "reseller" ? me.resellerId ?? null : null;
  const db = useReselling();
  // Deferred clock: current-time reads during render block the prerender under
  // Cache Components, so `now` arrives from an effect (null on first paint).
  const now = useNow();
  const scopeId = scope && findReseller(db, scope) ? scope : null;
  const m = resellingMetrics(db, now, scopeId);
  const plan = m.plan;
  const scopedClients = scopeId ? db.clients.filter((c) => c.resellerId === scopeId) : db.clients;
  const scopedLedger = scopeId
    ? db.ledger.filter((e) => e.resellerId === scopeId || e.overrides.some((o) => o.resellerId === scopeId))
    : db.ledger;
  const nameOf = (id: string) => findReseller(db, id)?.name ?? "Unknown reseller";

  const tabs = ["Overview", "Resellers", "Applications", "Hot", "My Clients", "Account Pipeline", "Dues"];

  // Applications from the public signup funnel (/signup), kept on the server.
  const loadApps = useCallback(async () => {
    const r = await fetch("/api/reselling/applications", { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    setApps(r?.ok ? (r.applications as SignupApp[]) : []);
  }, []);
  useEffect(() => { void loadApps(); }, [loadApps]);
  const newApps = (apps ?? []).filter((a) => a.status === "new").length;

  const metrics = [
    { label: "Total Earned", value: fmtMoney(m.totalEarned), sub: "All time" },
    { label: "Total Clients", value: String(m.totalClients), sub: "All accounts" },
    { label: "Pending Dues", value: fmtMoney(m.pendingDues), sub: "Owed to admin" },
    { label: "Paid Commission", value: fmtMoney(m.paidCommission), sub: "Settled" },
  ];

  // Circular progress ring helpers
  const RADIUS = 40;
  const CIRC = 2 * Math.PI * RADIUS;
  const freeTrial = { used: m.trialsUsed, limit: m.trialLimit };
  const salesGoal = { achieved: m.salesThisMonth, goal: m.salesGoal };
  const freeRatio = freeTrial.limit > 0 ? freeTrial.used / freeTrial.limit : 0;
  const salesRatio = salesGoal.goal > 0 ? salesGoal.achieved / salesGoal.goal : 0;
  const freeOffset = CIRC - Math.min(1, freeRatio) * CIRC;
  const salesOffset = CIRC - Math.min(1, salesRatio) * CIRC;
  const monthLabel = now
    ? new Date(now).toLocaleString("en-IN", { month: "long", year: "numeric" })
    : null;

  const closeAndReset = () => {
    setModal(null);
    setName("");
    setContact("");
    setStatus("lead");
    setClientReseller("");
  };

  const openResellerModal = (editing: Reseller | null) => {
    const defaultSponsor = ownResellerId
      ? (scopeId && scopeId !== ownResellerId ? scopeId : ownResellerId)
      : (scopeId ?? "");
    setRsForm(
      editing
        ? {
            name: editing.name,
            contact: editing.contact,
            sponsorId: editing.sponsorId ?? "",
            keep: editing.terms.resellerKeep == null ? "" : String(editing.terms.resellerKeep),
            o1: String(editing.terms.sponsorOverrides[0] || ""),
            o2: String(editing.terms.sponsorOverrides[1] || ""),
            status: editing.status,
            trialDays: "14",
            expiresOn: toDateInput(editing.expiresAt),
          }
        : { name: "", contact: "", sponsorId: defaultSponsor, keep: "", o1: "", o2: "", status: ownResellerId ? "trial" : "active", trialDays: ownResellerId ? "15" : "14", expiresOn: "" },
    );
    setRsModal({ editing });
  };

  const submitReseller = async () => {
    if (ownResellerId) {
      if (rsModal?.editing || rsSaving) return;
      if (!rsForm.name.trim()) {
        toast("Enter a reseller name.", "error");
        return;
      }
      setRsSaving(true);
      try {
        const res = await fetch("/api/reselling/resellers", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: rsForm.name,
            contact: rsForm.contact,
            sponsorId: rsForm.sponsorId || ownResellerId,
          }),
        });
        const data = await res.json().catch(() => null) as { ok?: boolean; error?: string; reseller?: { name?: string }; value?: string; rev?: number } | null;
        if (!res.ok || !data?.ok) {
          toast(data?.error || "Could not add reseller.", "error");
          return;
        }
        if (typeof data.value === "string") {
          adoptResellingSnapshot(data.value, typeof data.rev === "number" ? data.rev : undefined);
        }
        toast(`${data.reseller?.name ?? rsForm.name.trim()} appointed under your network.`, "success");
        setRsModal(null);
      } catch {
        toast("Could not reach the server. Please try again.", "error");
      } finally {
        setRsSaving(false);
      }
      return;
    }

    const num = (v: string) => (v.trim() === "" ? 0 : Number(v));
    const keep = rsForm.keep.trim() === "" ? null : Number(rsForm.keep);
    const overrides: [number, number] = [num(rsForm.o1), num(rsForm.o2)];
    if ((keep !== null && !Number.isFinite(keep)) || overrides.some((n) => !Number.isFinite(n))) {
      toast("Enter valid rupee amounts.", "error");
      return;
    }
    const terms = { resellerKeep: keep, sponsorOverrides: overrides };
    const editing = rsModal?.editing ?? null;
    const days = Number(rsForm.trialDays);
    const statusOptions = {
      trialDays: Number.isFinite(days) && days > 0 ? days : 14,
      expiresAt: rsForm.expiresOn ? new Date(`${rsForm.expiresOn}T23:59:59`).getTime() : null,
    };
    if (editing) {
      // Re-applying "trial" would restart the trial clock, so only send a status that actually changed.
      const statusChanged = rsForm.status !== editing.status;
      const res = updateReseller(editing.id, {
        name: rsForm.name,
        contact: rsForm.contact,
        terms,
        ...(statusChanged || (rsForm.status === "active" && rsForm.expiresOn !== toDateInput(editing.expiresAt))
          ? { status: rsForm.status, statusOptions }
          : {}),
      });
      if (!res.ok) {
        toast(`Keep plus overrides can't exceed the ${fmtMoney(plan.saleAmount)} sale.`, "error");
        return;
      }
      const sponsor = rsForm.sponsorId || null;
      if (sponsor !== editing.sponsorId) {
        const moved = setSponsor(editing.id, sponsor);
        if (!moved.ok) {
          toast("A reseller can't be placed under their own downline.", "error");
          return;
        }
      }
      toast(`${rsForm.name.trim() || editing.name} updated. New terms apply to future sales only.`, "success");
    } else {
      const res = addReseller({
        name: rsForm.name,
        contact: rsForm.contact,
        sponsorId: rsForm.sponsorId || null,
        terms,
        status: rsForm.status,
        statusOptions,
      });
      if (!res.ok) {
        toast(
          res.reason === "terms"
            ? `Keep plus overrides can't exceed the ${fmtMoney(plan.saleAmount)} sale.`
            : res.reason === "sponsor"
              ? "Pick a valid sponsor."
              : "Enter a reseller name.",
          "error",
        );
        return;
      }
      toast(`${res.reseller.name} added to the program.`, "success");
    }
    setRsModal(null);
  };

  const copyResellerLink = async (r: Reseller) => {
    const link = signupLink(db, r.id);
    try {
      await navigator.clipboard.writeText(link);
      toast(`Signup link copied for ${r.name} - ${link}`, "success");
    } catch {
      toast(`Signup link: ${link}`, "info");
    }
  };

  const toggleSuspend = async (r: Reseller) => {
    if (r.status === "suspended") {
      reactivateReseller(r.id);
      toast(`${r.name} reactivated.`, "info");
      return;
    }
    const ok = await confirmDialog(`Suspend ${r.name}? They cannot record new sales or grant trials; existing history is kept.`, {
      title: "Suspend reseller",
      confirmLabel: "Suspend",
      danger: true,
    });
    if (!ok) return;
    setResellerStatus(r.id, "suspended");
    toast(`${r.name} suspended.`, "info");
  };

  /** Pending -> Active (approve), expired/trial-expired -> Active (renew). */
  const approve = (r: Reseller) => {
    setResellerStatus(r.id, "active", { expiresAt: null });
    toast(`${r.name} is now active.`, "success");
  };

  /**
   * Admin: give a reseller more trial days, or mark them paid. The server updates the login (so they can sign in again) and the
   * reseller record together; a reseller who has not signed in yet has no login, so only the record changes.
   */
  const adminTerm = async (r: Reseller, kind: "extend" | "paid") => {
    let days = 365;
    if (kind === "extend") {
      const d = await askNumber("Extend trial", `Extend ${r.name}'s trial by how many days? An ended trial is unblocked at once.`, 7);
      if (!d || d <= 0) return;
      days = d;
    }
    const reason = await askReason(kind === "extend" ? `Extend ${r.name}'s trial by ${days} days` : `Mark ${r.name} as paid (1 year)`);
    if (reason === null) return;
    const out = await controlApi(`/api/control/accounts/${r.id}`, { action: kind === "extend" ? "extend-trial" : "mark-paid", days, reason });
    const acc = out.account as { trialEndsAt?: number | null; paidUntil?: number | null } | undefined;
    if (out.ok) {
      if (kind === "extend") setResellerStatus(r.id, "trial", { trialEndsAt: acc?.trialEndsAt ?? Date.now() + days * 86_400_000 });
      else setResellerStatus(r.id, "active", { expiresAt: acc?.paidUntil ?? Date.now() + days * 86_400_000 });
      toast(kind === "extend" ? `${r.name}'s trial extended by ${days} days. They can sign in again.` : `${r.name} marked as paid.`, "success");
      return;
    }
    if (String(out.error ?? "").includes("no login yet")) {
      if (kind === "extend") setResellerStatus(r.id, "trial", { trialDays: days });
      else setResellerStatus(r.id, "active", { expiresAt: Date.now() + days * 86_400_000 });
      toast(kind === "extend" ? `${r.name}'s trial extended by ${days} days.` : `${r.name} marked as paid.`, "success");
      return;
    }
    toast(String(out.error ?? "Could not update this reseller."), "error");
  };

  const handleRemoveReseller = async (r: Reseller) => {
    const ok = await confirmDialog(`Delete ${r.name}?`, { title: "Delete reseller", confirmLabel: "Delete", danger: true });
    if (!ok) return;
    const res = removeReseller(r.id);
    toast(
      res.ok ? `${r.name} deleted.` : "This reseller has clients, sales or a downline - suspend them instead.",
      res.ok ? "info" : "error",
    );
  };

  const submitTrial = () => {
    const res = grantFreeTrial({ name, contact, resellerId: scopeId ?? undefined });
    if (!res.ok) {
      toast(
        res.reason === "quota"
          ? "Monthly free-trial quota used up — it resets next month."
          : res.reason === "status"
            ? "This reseller's status doesn't allow granting free trials."
            : "Enter a client name to grant the trial.",
        "error",
      );
      return;
    }
    toast(`Free trial granted to ${res.client.name}. ${freeTrial.limit - freeTrial.used - 1} left this month.`, "success");
    closeAndReset();
  };

  const submitClient = () => {
    const client = addClient({ name, contact, status, resellerId: clientReseller || scopeId || undefined });
    if (!client) {
      toast("Enter a client name to add the account.", "error");
      return;
    }
    toast(`${client.name} added to ${nameOf(client.resellerId)} clients.`, "success");
    closeAndReset();
  };

  // A reseller signed in here always gets THEIR OWN link (new signups, and the commission on them, go to them). An admin
  // gets the link of the reseller picked in the dropdown, otherwise the built-in main reseller's.
  const linkOwnerId = ownResellerId ?? scopeId ?? ROOT_RESELLER_ID;
  const inviteLink = signupLink(db, linkOwnerId);
  const linkReseller = findReseller(db, linkOwnerId);
  const recordName = linkReseller?.name.trim() ?? "";
  const hostName = ownResellerId && me?.name?.trim() ? me.name.trim() : recordName && !/^main reseller$/i.test(recordName) ? recordName : "The Company (main reseller)";
  const offerEnd = db.signupOfferEndsAt;
  const saveOffer = () => {
    const value = (offerDraft ?? toLocalInput(offerEnd)).trim();
    if (!value) return toast("Pick the date and time the offer ends.", "error");
    const res = setSignupOfferEndsAt(new Date(value).getTime());
    if (!res.ok) return toast(res.reason === "past" ? "The deadline must be in the future." : "That date isn't valid.", "error");
    setOfferDraft(null);
    toast("Countdown is live on your signup page. Applications close when it ends.", "success");
  };
  const clearOffer = () => {
    setSignupOfferEndsAt(null);
    setOfferDraft(null);
    toast("Countdown removed. The signup page has no deadline now.", "info");
  };
  const quickOffer = (ms: number) => setOfferDraft(toLocalInput(Date.now() + ms));
  const copySignupLink = () => setLinkOpen(true);
  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink);
      toast("Signup link copied.", "success");
    } catch {
      toast(inviteLink, "info");
    }
  };
  const shareInvite = async () => {
    const text = "I'm inviting you to a free 15-day program to launch your own digital agency. Check if you qualify:";
    // Phones: the native share sheet. Desktop browsers either lack it or fail silently, so they go to WhatsApp.
    const phone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (phone && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Launch Your Own Digital Agency", text, url: inviteLink });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return; // the person closed the share sheet
      }
    }
    const w = window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${inviteLink}`)}`, "_blank");
    if (w) { w.opener = null; return; }
    // Pop-up blocked or no window available: copy the message so it can be pasted anywhere.
    try {
      await navigator.clipboard.writeText(`${text} ${inviteLink}`);
      toast("Couldn't open WhatsApp, so the invite message was copied. Paste it into any chat.", "info");
    } catch {
      toast(inviteLink, "info");
    }
  };

  const setAppStatus = async (a: SignupApp, status: SignupApp["status"], extra?: { resellerId?: string; trialEndsAt?: number | null; sponsorId?: string | null }) => {
    const r = await fetch(`/api/reselling/applications/${a.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status, ...extra }) }).then((x) => x.json()).catch(() => null);
    if (!r?.ok) { toast("Could not update that application.", "error"); return null; }
    await loadApps();
    return r as { ok: true; login: { ok: boolean; created?: boolean; emailed?: boolean; reason?: string } | null };
  };

  /** Approve = create the reseller (trial, 15 days) under whoever invited them. */
  const approveApp = async (a: SignupApp) => {
    const sponsor = db.resellers.find((r) => r.code.toLowerCase() === a.refCode) ?? null;
    const ok = await confirmDialog(
      `Approve ${a.name}? They become a reseller on a 15-day trial${sponsor ? ` under ${sponsor.name}` : " (no sponsor: top level)"}.`,
      { title: "Approve application", confirmLabel: "Approve" },
    );
    if (!ok) return;
    const res = addReseller({ name: a.name, contact: `${a.phone} · ${a.email}`, sponsorId: sponsor?.id ?? null, status: "trial", statusOptions: { trialDays: 15 } });
    if (!res.ok) return toast("Could not create the reseller.", "error");
    const out = await setAppStatus(a, "approved", { resellerId: res.reseller.id, trialEndsAt: res.reseller.trialEndsAt, sponsorId: sponsor?.id ?? null });
    if (!out) return;
    const l = out.login;
    if (!l) toast(`${a.name} is now a reseller (trial).`, "success");
    else if (!l.ok) toast(`${a.name} is a reseller, but no login was created: ${l.reason === "admin_email" ? "that email belongs to an admin account" : l.reason === "client_email" ? "that email belongs to a client account" : "invalid email"}.`, "error");
    else if (l.emailed) toast(`${a.name} is now a reseller (trial). We emailed them how to sign in.`, "success");
    else toast(`${a.name} is a reseller and can sign in with their email, but the welcome email failed. They can still request a code at /reseller/login.`, "info");
  };
  const removeApp = async (a: SignupApp) => {
    if (!(await confirmDialog(`Delete ${a.name}'s application and contact details?`, { title: "Delete application", confirmLabel: "Delete", danger: true }))) return;
    await fetch(`/api/reselling/applications/${a.id}`, { method: "DELETE" });
    await loadApps();
  };

  const handleRecordSale = async (client: { id: string; name: string; resellerId: string }) => {
    const split = previewSplit(db, client.resellerId, now);
    const upline = split.overrides.map((o) => `${nameOf(o.resellerId)} ${fmtMoney(o.amount)}`).join(", ");
    const ok = await confirmDialog(
      `Record a ${fmtMoney(split.plan.saleAmount)} plan sale for ${client.name}? ${nameOf(client.resellerId)} keeps ${fmtMoney(split.keep)}${upline ? `; sponsors: ${upline}` : ""}; ${fmtMoney(split.adminShare)} goes to admin.`,
      { title: "Record Sale", confirmLabel: "Record Sale" },
    );
    if (!ok) return;
    const entry = recordSale(client.id);
    if (!entry) {
      toast("Could not record the sale.", "error");
      return;
    }
    const toSponsors = entry.overrides.reduce((a, o) => a + o.amount, 0);
    toast(
      `Sale recorded - ${fmtMoney(entry.resellerKeep)} kept${toSponsors ? `, ${fmtMoney(toSponsors)} to sponsors` : ""}, ${fmtMoney(entry.adminShare)} due to admin.`,
      "success",
    );
  };

  const handleSettle = async (entry: CommissionEntry) => {
    const ok = await confirmDialog(
      `Mark ${entry.clientName}'s commission as settled? ${fmtMoney(entry.resellerKeep)} to ${nameOf(entry.resellerId)}${entry.overrides.length ? ` plus ${fmtMoney(entry.overrides.reduce((a, o) => a + o.amount, 0))} in sponsor overrides` : ""}.`,
      { title: "Mark Settled", confirmLabel: "Mark Settled" },
    );
    if (!ok) return;
    settleEntry(entry.id);
    toast("Commission marked as settled.", "success");
  };

  const handleRemove = async (client: { id: string; name: string }) => {
    const ok = await confirmDialog(
      `Remove ${client.name} from your client list? Recorded sales stay in the ledger.`,
      { title: "Remove Client", confirmLabel: "Remove", danger: true },
    );
    if (!ok) return;
    removeClient(client.id);
    toast(`${client.name} removed.`, "info");
  };

  const pending = scopedLedger.filter((e) => e.status === "pending");
  const settled = scopedLedger.filter((e) => e.status === "paid");

  return (
    <>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "2rem", flexWrap: "wrap", gap: "1rem" }}>
        <div className="animate-fade-up">
          <h1 className="page-title">Reselling Program</h1>
          <p className="page-subtitle">Commission economics, client pipeline, and monthly goals</p>
        </div>
        <div className="animate-fade-up" style={{ display: "flex", gap: "0.625rem", flexWrap: "wrap", alignItems: "center" }}>
          <select
            id="reseller-scope"
            className="input"
            style={{ fontSize: "0.8rem", width: "auto" }}
            value={scopeId ?? ""}
            onChange={(e) => setScope(e.target.value)}
            aria-label="Reseller view"
          >
            <option value="">{ownResellerId ? "All (my network)" : "All resellers"}</option>
            {ownResellerId ? (
              <>
                <option value={ownResellerId}>{`${findReseller(db, ownResellerId)?.name ?? "My account"} (only me)`}</option>
                {resellerTree(db, ownResellerId).map(({ reseller, depth }) => (
                  <option key={reseller.id} value={reseller.id}>{`${"- ".repeat(depth)}${reseller.name}`}</option>
                ))}
              </>
            ) : (
              resellerTree(db).map(({ reseller, depth }) => (
                <option key={reseller.id} value={reseller.id}>{`${"- ".repeat(depth)}${reseller.name}`}</option>
              ))
            )}
          </select>
          <button className="btn-secondary" style={{ fontSize: "0.8rem" }} id="free-trial-btn" onClick={() => setModal("trial")}>🎁 Free Trial</button>
          <button className="btn-secondary" style={{ fontSize: "0.8rem" }} id="add-client-btn" onClick={() => setModal("client")}>+ Add Client</button>
          <button className="btn-primary" style={{ fontSize: "0.8rem" }} id="signup-link-btn" onClick={copySignupLink}>🔗 {scopeId ? "Reseller Link" : "Signup Link"}</button>
        </div>
      </div>

      <MembershipCard />

      {/* Metrics */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "1rem", marginBottom: "2rem" }}>
        {metrics.map((metric, i) => (
          <div key={metric.label} className={`metric-card animate-fade-up animate-delay-${(i + 1) * 100}`}>
            <div className="metric-value" style={{ fontSize: "1.5rem" }}>{metric.value}</div>
            <div className="metric-label">{metric.label}</div>
            <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>{metric.sub}</div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="cat-tabs animate-fade-up" style={{ marginBottom: "1.5rem" }} role="tablist">
        {tabs.map((t) => (
          <button
            key={t}
            className={`cat-tab${activeTab === t.toLowerCase().replace(" ", "-") ? " active" : ""}`}
            onClick={() => setActiveTab(t.toLowerCase().replace(" ", "-"))}
            id={`reselling-tab-${t.toLowerCase().replace(" ", "-")}`}
            role="tab"
          >
            {t}{t === "Applications" && newApps > 0 ? ` (${newApps})` : ""}
          </button>
        ))}
      </div>

      {/* Overview Tab */}
      {activeTab === "overview" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1.25rem" }}>
          {/* Free Trials Ring */}
          <div className="card animate-fade-up">
            <h3 style={{ fontSize: "0.875rem", fontWeight: 700, marginBottom: "1rem" }}>
              {monthLabel ? `Free Trials — ${monthLabel}` : "Free Trials"}
            </h3>
            <div style={{ display: "flex", alignItems: "center", gap: "1.5rem" }}>
              <svg width="100" height="100" viewBox="0 0 100 100" style={{ flexShrink: 0 }} aria-label={`${freeTrial.used} of ${freeTrial.limit} free trials used`}>
                <circle cx="50" cy="50" r={RADIUS} fill="none" stroke="var(--bg-hover)" strokeWidth="10" />
                <circle
                  cx="50" cy="50" r={RADIUS}
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="10"
                  strokeDasharray={CIRC}
                  strokeDashoffset={freeOffset}
                  strokeLinecap="round"
                  transform="rotate(-90 50 50)"
                  style={{ transition: "stroke-dashoffset 0.6s ease-in-out" }}
                />
                <text x="50" y="45" textAnchor="middle" fill="var(--white)" fontSize="16" fontWeight="700">{freeTrial.used}</text>
                <text x="50" y="62" textAnchor="middle" fill="var(--gray-500)" fontSize="10">of {freeTrial.limit}</text>
              </svg>
              <div>
                <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-primary)", marginBottom: "0.25rem" }}>
                  {freeTrial.limit - freeTrial.used} trials remaining
                </div>
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Resets monthly</div>
                <div className="badge badge-neutral" style={{ marginTop: "0.5rem", fontSize: "0.65rem" }}>30% may convert to {fmtMoney(plan.saleAmount)}</div>
              </div>
            </div>
          </div>

          {/* Sales Goal Progress */}
          <div className="card animate-fade-up animate-delay-100">
            <h3 style={{ fontSize: "0.875rem", fontWeight: 700, marginBottom: "0.5rem" }}>Monthly Sales Goal</h3>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: "1rem" }}>{fmtMoney(plan.saleAmount)} Plan Sales</div>
            <div style={{ display: "flex", alignItems: "center", gap: "1.5rem" }}>
              <svg width="100" height="100" viewBox="0 0 100 100" style={{ flexShrink: 0 }} aria-label={`${salesGoal.achieved} of ${salesGoal.goal} sales achieved`}>
                <circle cx="50" cy="50" r={RADIUS} fill="none" stroke="var(--bg-hover)" strokeWidth="10" />
                <circle
                  cx="50" cy="50" r={RADIUS}
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="10"
                  strokeDasharray={CIRC}
                  strokeDashoffset={salesOffset}
                  strokeLinecap="round"
                  transform="rotate(-90 50 50)"
                  style={{ transition: "stroke-dashoffset 0.6s ease-in-out" }}
                />
                <text x="50" y="45" textAnchor="middle" fill="var(--white)" fontSize="16" fontWeight="700">{salesGoal.achieved}</text>
                <text x="50" y="62" textAnchor="middle" fill="var(--gray-500)" fontSize="10">of {salesGoal.goal}</text>
              </svg>
              <div>
                {salesGoal.achieved === 0 ? (
                  <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-primary)", marginBottom: "0.375rem" }}>
                    Kick off the month — record your first {fmtMoney(plan.saleAmount)} sale.
                  </div>
                ) : (
                  <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-primary)", marginBottom: "0.375rem" }}>
                    {Math.max(0, salesGoal.goal - salesGoal.achieved)} more to hit goal
                  </div>
                )}
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginBottom: "0.5rem" }}>
                  Collect {fmtMoney(plan.saleAmount)} · Pay {fmtMoney(plan.adminShare)} to admin
                </div>
                <div style={{ background: "var(--accent-glow)", border: "1px solid var(--border-accent)", borderRadius: "var(--radius-md)", padding: "0.5rem", fontSize: "0.7rem" }}>
                  <div style={{ color: "var(--accent-light)", fontWeight: 700 }}>{fmtMoney(plan.resellerKeep)} × sale (you keep)</div>
                  <div style={{ color: "var(--text-muted)" }}>Commission per {fmtMoney(plan.saleAmount)} plan</div>
                </div>
              </div>
            </div>
          </div>

          {/* 3 sub-cards */}
          {[
            { icon: "🎁", label: "Free Trials", value: `${m.trialsUsed} created`, hint: "30% may convert to " + fmtMoney(plan.saleAmount) },
            { icon: "💰", label: `${fmtMoney(plan.saleAmount)} Plan Sales`, value: `${m.salesThisMonth} sales · ${fmtMoney(m.salesRevenueThisMonth)}`, hint: `${fmtMoney(plan.resellerKeep)} kept per sale` },
            { icon: "📊", label: "Total Earnings", value: fmtMoney(m.totalEarned), hint: `${m.totalClients} total accounts lifetime` },
          ].map((s, i) => (
            <div key={s.label} className={`card animate-fade-up animate-delay-${(i + 2) * 100}`} style={{ gridColumn: i === 2 ? "span 2" : "span 1" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                <span style={{ fontSize: "1.5rem" }}>{s.icon}</span>
                <div>
                  <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-primary)" }}>{s.label}</div>
                  <div className="metric-value" style={{ fontSize: "1.25rem" }}>{s.value}</div>
                  <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{s.hint}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Applications Tab - people who applied through an invite link (/signup?ref=...) */}
      {activeTab === "applications" && (
        <div className="card animate-fade-up">
          <div style={{ marginBottom: "1rem" }}>
            <h3 style={{ fontSize: "0.875rem", fontWeight: 700 }}>Applications</h3>
            <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>People who qualified and applied through an invite link. Call them, then approve to create their reseller account under whoever invited them.</div>
          </div>
          {apps === null ? <p style={{ color: "var(--text-muted)" }}>Loading…</p> : apps.length === 0 ? (
            <div style={{ textAlign: "center", padding: "2.5rem" }}>
              <div style={{ fontSize: "2rem", marginBottom: "0.75rem" }}>📨</div>
              <h2 style={{ fontSize: "1rem", fontWeight: 700 }}>No applications yet</h2>
              <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", margin: "0.4rem 0 1rem" }}>Share your signup link. Each person who completes the steps appears here.</p>
              <button className="btn-primary" style={{ fontSize: "0.8rem" }} onClick={() => setLinkOpen(true)}>🔗 Get signup link</button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
              {apps.map((a) => {
                const sponsor = db.resellers.find((r) => r.code.toLowerCase() === a.refCode);
                const digits = a.phone.replace(/\D/g, "");
                return (
                  <div key={a.id} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.75rem 0.9rem", display: "grid", gap: "0.35rem" }}>
                    <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                      <b style={{ fontSize: "0.88rem" }}>{a.name}</b>
                      <span className={APP_BADGE[a.status]} style={{ fontSize: "0.62rem" }}>{a.status}</span>
                      <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{fmtDate(a.createdAt)} · invited by {sponsor ? sponsor.name : a.refCode ? `unknown code (${a.refCode})` : "no one (direct)"}</span>
                    </div>
                    <div style={{ fontSize: "0.78rem", display: "flex", gap: "0.9rem", flexWrap: "wrap" }}>
                      <a href={`tel:${a.phone}`} style={{ color: "var(--accent-light)" }}>{a.phone}</a>
                      <a href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent-light)" }}>WhatsApp</a>
                      <a href={`mailto:${a.email}`} style={{ color: "var(--accent-light)" }}>{a.email}</a>
                    </div>
                    <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                      {a.status === "new" ? <button className="btn-secondary" style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem" }} onClick={() => setAppStatus(a, "contacted")}>Mark contacted</button> : null}
                      {a.status === "new" || a.status === "contacted" ? (
                        <>
                          <button className="btn-primary" style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem" }} onClick={() => approveApp(a)}>Approve</button>
                          <button className="btn-ghost" style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem" }} onClick={() => setAppStatus(a, "rejected")}>Reject</button>
                        </>
                      ) : null}
                      <button className="btn-ghost" style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem", color: "var(--text-muted)" }} onClick={() => removeApp(a)}>Delete</button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Resellers Tab - sponsor tree, admin-defined terms per reseller */}
      {activeTab === "resellers" && (() => {
        const visibleResellers = me === undefined ? [] : ownResellerId ? resellerTree(db, ownResellerId) : resellerTree(db);
        return (
        <div className="card animate-fade-up">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", gap: "1rem", flexWrap: "wrap" }}>
            <div>
              <h3 style={{ fontSize: "0.875rem", fontWeight: 700 }}>Reseller network</h3>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                {ownResellerId
                  ? `Resellers you appointed under your network. Each reseller has their own keep and the override their sponsors earn (up to ${db.payoutLevels} levels).`
                  : `Sponsor tree. Each reseller has their own keep and the override their sponsors earn (up to ${db.payoutLevels} levels). Terms apply to future sales only.`}
              </div>
            </div>
            <button className="btn-primary" style={{ fontSize: "0.8rem" }} id="add-reseller-btn" onClick={() => openResellerModal(null)}>+ Add Reseller</button>
          </div>
          {me === undefined ? (
            <p style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>Loading…</p>
          ) : visibleResellers.length === 0 ? (
            <div style={{ textAlign: "center", padding: "2.5rem" }}>
              <div style={{ fontSize: "2rem", marginBottom: "0.75rem" }}>🤝</div>
              <h2 style={{ fontSize: "1rem", fontWeight: 700, marginBottom: "0.4rem" }}>No resellers appointed yet</h2>
              <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "1rem" }}>
                {ownResellerId
                  ? "Resellers you appoint with + Add Reseller (or who join via your signup link) appear here under you."
                  : "Add your first reseller to start building the sponsor tree."}
              </p>
              <button className="btn-primary" style={{ fontSize: "0.8rem" }} onClick={() => openResellerModal(null)}>+ Add Reseller</button>
            </div>
          ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.78rem" }}>
              <thead>
                <tr style={{ textAlign: "left", color: "var(--text-muted)", fontSize: "0.68rem", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                  <th style={{ padding: "0.5rem 0.75rem" }}>Reseller</th>
                  <th style={{ padding: "0.5rem 0.75rem" }}>Sponsor</th>
                  <th style={{ padding: "0.5rem 0.75rem" }}>Keep / L1 / L2</th>
                  <th style={{ padding: "0.5rem 0.75rem" }}>Downline</th>
                  <th style={{ padding: "0.5rem 0.75rem" }}>Clients</th>
                  <th style={{ padding: "0.5rem 0.75rem" }}>Earned</th>
                  <th style={{ padding: "0.5rem 0.75rem" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleResellers.map(({ reseller: r, depth }) => {
                  const rm = resellingMetrics(db, now, r.id);
                  return (
                    <tr key={r.id} style={{ borderTop: "1px solid var(--border)" }}>
                      <td style={{ padding: "0.65rem 0.75rem", paddingLeft: `${0.75 + depth * 1.25}rem` }}>
                        <div style={{ fontWeight: 600, color: "var(--text-primary)" }}>
                          {depth > 0 ? "└ " : ""}{r.name}{" "}
                          <span className={RESELLER_BADGE[effectiveResellerStatus(r, now)]} style={{ fontSize: "0.6rem" }}>
                            {RESELLER_STATUS_LABEL[effectiveResellerStatus(r, now)]}
                          </span>
                        </div>
                        <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
                          {r.contact || `ref ${r.code}`}
                          {r.status === "trial" && r.trialEndsAt ? ` · trial ends ${fmtDate(r.trialEndsAt)}` : ""}
                          {r.status === "active" && r.expiresAt ? ` · until ${fmtDate(r.expiresAt)}` : ""}
                        </div>
                      </td>
                      <td style={{ padding: "0.65rem 0.75rem", color: "var(--text-secondary)" }}>{r.sponsorId ? nameOf(r.sponsorId) : "Admin (top level)"}</td>
                      <td style={{ padding: "0.65rem 0.75rem", color: "var(--text-secondary)" }}>
                        {r.terms.resellerKeep == null ? `${fmtMoney(plan.resellerKeep)} (plan)` : fmtMoney(r.terms.resellerKeep)} / {fmtMoney(r.terms.sponsorOverrides[0])} / {fmtMoney(r.terms.sponsorOverrides[1])}
                      </td>
                      <td style={{ padding: "0.65rem 0.75rem", color: "var(--text-secondary)" }}>{downlineOf(db, r.id).length}</td>
                      <td style={{ padding: "0.65rem 0.75rem", color: "var(--text-secondary)" }}>{rm.totalClients}</td>
                      <td style={{ padding: "0.65rem 0.75rem", color: "var(--text-secondary)" }}>{fmtMoney(rm.totalEarned)}</td>
                      <td style={{ padding: "0.65rem 0.75rem" }}>
                        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                          <button className="btn-secondary" style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem" }} onClick={() => setScope(r.id)}>View</button>
                          {!ownResellerId ? (
                            <button className="btn-secondary" style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem" }} onClick={() => openResellerModal(r)}>Edit</button>
                          ) : null}
                          <button className="btn-ghost" style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem" }} onClick={() => copyResellerLink(r)}>Link</button>
                          {!ownResellerId && ["pending", "trial_expired", "expired"].includes(effectiveResellerStatus(r, now)) ? (
                            <button className="btn-secondary" style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem" }} onClick={() => approve(r)}>
                              {effectiveResellerStatus(r, now) === "pending" ? "Approve" : "Renew"}
                            </button>
                          ) : null}
                          {!ownResellerId && r.id !== "rs-root" ? (
                            <>
                              <button className="btn-secondary" style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem" }} onClick={() => void adminTerm(r, "extend")}>Extend trial</button>
                              <button className="btn-secondary" style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem" }} onClick={() => void adminTerm(r, "paid")}>Mark paid</button>
                            </>
                          ) : null}
                          {!ownResellerId && r.id !== "rs-root" ? (
                            <button className="btn-ghost" style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem", color: "var(--text-muted)" }} onClick={() => toggleSuspend(r)}>
                              {r.status === "suspended" ? "Reactivate" : "Suspend"}
                            </button>
                          ) : null}
                          {!ownResellerId && r.id !== "rs-root" ? (
                            <button className="btn-ghost" style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem", color: "var(--text-muted)" }} onClick={() => handleRemoveReseller(r)}>Delete</button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}
        </div>
        );
      })()}

      {/* My Clients Tab — the real client accounts behind Total Clients */}
      {activeTab === "my-clients" && (
        <div className="card animate-fade-up">
          {scopedClients.length === 0 ? (
            <div style={{ textAlign: "center", padding: "3rem" }}>
              <div style={{ fontSize: "2rem", marginBottom: "1rem" }}>👥</div>
              <h2 style={{ fontSize: "1rem", fontWeight: 700, marginBottom: "0.5rem" }}>No clients yet</h2>
              <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "1rem" }}>
                Add your first client account or grant a free trial to get started.
              </p>
              <button className="btn-primary" style={{ fontSize: "0.8rem" }} onClick={() => setModal("client")}>+ Add Client</button>
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.78rem" }}>
                <thead>
                  <tr style={{ textAlign: "left", color: "var(--text-muted)", fontSize: "0.68rem", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                    <th style={{ padding: "0.5rem 0.75rem" }}>Client</th>
                    <th style={{ padding: "0.5rem 0.75rem" }}>Reseller</th>
                    <th style={{ padding: "0.5rem 0.75rem" }}>Status</th>
                    <th style={{ padding: "0.5rem 0.75rem" }}>Source</th>
                    <th style={{ padding: "0.5rem 0.75rem" }}>Added</th>
                    <th style={{ padding: "0.5rem 0.75rem" }}>Sales</th>
                    <th style={{ padding: "0.5rem 0.75rem" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {scopedClients.map((c) => {
                    const sales = db.ledger.filter((e) => e.clientId === c.id);
                    return (
                      <tr key={c.id} style={{ borderTop: "1px solid var(--border)" }}>
                        <td style={{ padding: "0.65rem 0.75rem" }}>
                          <div style={{ fontWeight: 600, color: "var(--text-primary)" }}>{c.name}</div>
                          {c.contact ? <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{c.contact}</div> : null}
                        </td>
                        <td style={{ padding: "0.65rem 0.75rem", color: "var(--text-secondary)" }}>{nameOf(c.resellerId)}</td>
                        <td style={{ padding: "0.65rem 0.75rem" }}>
                          <span className={STATUS_BADGE[c.status]} style={{ fontSize: "0.65rem" }}>{c.status}</span>
                        </td>
                        <td style={{ padding: "0.65rem 0.75rem", color: "var(--text-secondary)" }}>
                          {c.source === "free_trial" ? "Free trial" : c.source === "signup_link" ? "Signup link" : "Manual"}
                        </td>
                        <td style={{ padding: "0.65rem 0.75rem", color: "var(--text-muted)" }}>{fmtDate(c.createdAt)}</td>
                        <td style={{ padding: "0.65rem 0.75rem", color: "var(--text-secondary)" }}>
                          {sales.length > 0
                            ? `${sales.length} · ${fmtMoney(sales.reduce((s, e) => s + e.saleAmount, 0))}`
                            : "—"}
                        </td>
                        <td style={{ padding: "0.65rem 0.75rem" }}>
                          <div style={{ display: "flex", gap: "0.5rem" }}>
                            <button className="btn-secondary" style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem" }} onClick={() => handleRecordSale(c)}>
                              Record Sale
                            </button>
                            <button className="btn-ghost" style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem", color: "var(--text-muted)" }} onClick={() => handleRemove(c)}>
                              Remove
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Dues Tab — commission ledger rows where settlement is outstanding */}
      {activeTab === "dues" && (
        <div className="animate-fade-up" style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <div className="card" style={{ display: "flex", gap: "2rem", flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Owed to admin</div>
              <div className="metric-value" style={{ fontSize: "1.35rem" }}>{fmtMoney(m.pendingDues)}</div>
            </div>
            <div>
              <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Settled to you</div>
              <div className="metric-value" style={{ fontSize: "1.35rem" }}>{fmtMoney(m.paidCommission)}</div>
            </div>
          </div>

          {scopedLedger.length === 0 ? (
            <div className="card" style={{ textAlign: "center", padding: "3rem" }}>
              <div style={{ fontSize: "2rem", marginBottom: "1rem" }}>💸</div>
              <h2 style={{ fontSize: "1rem", fontWeight: 700, marginBottom: "0.5rem" }}>No dues — no sales recorded yet</h2>
              <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                Record a sale from the My Clients tab to create your first commission entry.
              </p>
            </div>
          ) : (
            <>
              {pending.length > 0 && (
                <div className="card">
                  <h3 style={{ fontSize: "0.875rem", fontWeight: 700, marginBottom: "1rem" }}>Pending ({pending.length})</h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                    {pending.map((e) => (
                      <div key={e.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.75rem 1rem" }}>
                        <div>
                          <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-primary)" }}>{e.clientName}</div>
                          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
                            {fmtDate(e.createdAt)} · {nameOf(e.resellerId)} keeps {fmtMoney(e.resellerKeep)}{e.overrides.map((o) => ` · ${nameOf(o.resellerId)} L${o.level} ${fmtMoney(o.amount)}`).join("")} · Pay {fmtMoney(e.adminShare)} to admin
                          </div>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                          <span className="badge badge-warning" style={{ fontSize: "0.65rem" }}>pending</span>
                          <button className="btn-secondary" style={{ fontSize: "0.7rem", padding: "0.35rem 0.75rem" }} onClick={() => handleSettle(e)}>
                            Mark Settled
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {settled.length > 0 && (
                <div className="card">
                  <h3 style={{ fontSize: "0.875rem", fontWeight: 700, marginBottom: "1rem" }}>Settled ({settled.length})</h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                    {settled.map((e) => (
                      <div key={e.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.75rem 1rem" }}>
                        <div>
                          <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-primary)" }}>{e.clientName}</div>
                          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
                            {fmtDate(e.createdAt)} · {nameOf(e.resellerId)} kept {fmtMoney(e.resellerKeep)}{e.overrides.map((o) => ` · ${nameOf(o.resellerId)} L${o.level} ${fmtMoney(o.amount)}`).join("")} · Admin {fmtMoney(e.adminShare)}
                          </div>
                        </div>
                        <span className="badge badge-success" style={{ fontSize: "0.65rem" }}>paid</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Hot & Account Pipeline — need lead scoring / a dedicated board (Phase 5) */}
      {(activeTab === "hot" || activeTab === "account-pipeline") && (
        <div className="card animate-fade-up" style={{ textAlign: "center", padding: "3rem" }}>
          <div style={{ fontSize: "2rem", marginBottom: "1rem" }}>
            {activeTab === "hot" ? "🔥" : "📊"}
          </div>
          <h2 style={{ fontSize: "1rem", fontWeight: 700, marginBottom: "0.5rem" }}>
            {activeTab === "hot" ? "Hot client ranking" : "Account Pipeline"} coming in Phase 5
          </h2>
          <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
            {activeTab === "hot"
              ? "Near-conversion clients will be ranked here once lead-scoring rules are configured."
              : "A dedicated board for client account onboarding will be built here."}
          </p>
        </div>
      )}

      {/* Your signup link */}
      {linkOpen && (
        <Modal title="Your Signup Link" subtitle="New signups are added under you automatically" onClose={() => { setLinkOpen(false); setOfferDraft(null); }} id="signup-link-modal" width={460}>
          <input
            className="input"
            readOnly
            value={inviteLink}
            aria-label="Signup link"
            onFocus={(e) => e.currentTarget.select()}
            style={{ fontFamily: "monospace", fontSize: "0.82rem", marginBottom: "0.75rem" }}
          />
          <div style={{ marginBottom: "0.9rem" }}>
            <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.35rem" }}>Host reseller</div>
            <div className="input" id="host-reseller" style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "default" }}>
              <span aria-hidden="true">🤝</span>
              <strong>{hostName}</strong>
            </div>
            <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", margin: "0.4rem 0 0" }}>
              The signup page says “Personal invite from <b>{hostName}</b>”. Anyone can apply and join the 15-day free trial through this link; they are added under this reseller, and the commission on their sales is credited to this account.
            </p>
          </div>
          <div style={{ marginBottom: "0.9rem" }}>
            <label htmlFor="offer-end" style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.35rem" }}>Offer deadline (countdown)</label>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <input id="offer-end" className="input" type="datetime-local" value={offerDraft ?? toLocalInput(offerEnd)} onChange={(e) => setOfferDraft(e.target.value)} />
              <button className="btn-secondary" style={{ fontSize: "0.8rem" }} onClick={saveOffer} disabled={offerDraft === null || offerDraft === toLocalInput(offerEnd)}>Set</button>
            </div>
            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginTop: "0.45rem", alignItems: "center" }}>
              {([["+1 hour", 3_600_000], ["+24 hours", 86_400_000], ["+7 days", 7 * 86_400_000]] as const).map(([label, ms]) => (
                <button key={label} type="button" className="btn-ghost" style={{ fontSize: "0.7rem", padding: "0.2rem 0.55rem" }} onClick={() => quickOffer(ms)}>{label}</button>
              ))}
              {offerEnd ? <button type="button" className="btn-ghost" style={{ fontSize: "0.7rem", padding: "0.2rem 0.55rem", color: "var(--red-400)" }} onClick={clearOffer}>Remove</button> : null}
            </div>
            <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", margin: "0.4rem 0 0" }}>
              {offerEnd
                ? now !== null && now >= offerEnd
                  ? "The deadline has passed: the signup page shows “offer ended” and takes no new applications. Set a new one to reopen."
                  : `The signup page counts down to ${new Date(offerEnd).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}, then closes applications.`
                : "No deadline: the signup page shows no countdown and stays open. Set a real end time to show “Offer expires in …”; applications close when it ends."}
            </p>
          </div>
          <div style={{ display: "flex", gap: "0.625rem" }}>
            <button className="btn-secondary" style={{ flex: 1, fontSize: "0.85rem" }} onClick={copyInvite}>Copy</button>
            <button className="btn-primary" style={{ flex: 1, fontSize: "0.85rem" }} onClick={shareInvite}>Share</button>
          </div>
          <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.75rem" }}>{ownResellerId ? "This is your personal link." : scopeId ? "This is the link for the reseller you are viewing." : "This link is for the main reseller. Pick a reseller in the dropdown to get theirs."}</p>
        </Modal>
      )}

      {/* Free Trial modal */}
      {modal === "trial" && (
        <Modal title="Grant Free Trial" subtitle={`Monthly quota: ${m.trialsUsed} of ${m.trialLimit} used · resets monthly`} onClose={closeAndReset} id="free-trial-modal">
          <Field label="Client name" htmlFor="trial-name">
            <input
              id="trial-name"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Acme Dental"
              autoFocus
            />
          </Field>
          <Field label="Contact (phone or email)" htmlFor="trial-contact" hint="Optional — used to follow up before the trial ends.">
            <input
              id="trial-contact"
              className="input"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="e.g. 98765 43210"
            />
          </Field>
          <div style={{ display: "flex", gap: "0.625rem", justifyContent: "flex-end", marginTop: "1rem" }}>
            <button className="btn-secondary" style={{ fontSize: "0.8rem" }} onClick={closeAndReset}>Cancel</button>
            <button className="btn-primary" style={{ fontSize: "0.8rem" }} id="confirm-free-trial-btn" onClick={submitTrial}>
              🎁 Grant Free Trial
            </button>
          </div>
        </Modal>
      )}

      {/* Add Client modal */}
      {modal === "client" && (
        <Modal title="Add Client" subtitle="Create a client account in any status" onClose={closeAndReset} id="add-client-modal">
          <Field label="Client name" htmlFor="client-name">
            <input
              id="client-name"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Acme Dental"
              autoFocus
            />
          </Field>
          <Field label="Contact (phone or email)" htmlFor="client-contact">
            <input
              id="client-contact"
              className="input"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="e.g. 98765 43210"
            />
          </Field>
          <Field label="Reseller" htmlFor="client-reseller" hint="Who owns this client and earns the commission on its sales.">
            <select
              id="client-reseller"
              className="input"
              value={clientReseller || scopeId || ""}
              onChange={(e) => setClientReseller(e.target.value)}
            >
              {resellerTree(db)
                .filter((x) => resellerCan(db, x.reseller.id, "recordSales", now))
                .map(({ reseller, depth }) => (
                  <option key={reseller.id} value={reseller.id}>{`${"- ".repeat(depth)}${reseller.name}`}</option>
                ))}
            </select>
          </Field>
          <Field label="Status" htmlFor="client-status">
            <select
              id="client-status"
              className="input"
              value={status}
              onChange={(e) => setStatus(e.target.value as ClientStatus)}
            >
              <option value="lead">Lead</option>
              <option value="trial">Trial</option>
              <option value="active">Active</option>
              <option value="churned">Churned</option>
            </select>
          </Field>
          <div style={{ display: "flex", gap: "0.625rem", justifyContent: "flex-end", marginTop: "1rem" }}>
            <button className="btn-secondary" style={{ fontSize: "0.8rem" }} onClick={closeAndReset}>Cancel</button>
            <button className="btn-primary" style={{ fontSize: "0.8rem" }} id="confirm-add-client-btn" onClick={submitClient}>
              + Add Client
            </button>
          </div>
        </Modal>
      )}

      {/* Add / edit reseller modal */}
      {rsModal && (
        <Modal
          title={rsModal.editing ? "Edit Reseller" : "Add Reseller"}
          subtitle={
            ownResellerId
              ? "Appoint a reseller under your partner network (starts on a 15-day trial)."
              : `Per-reseller terms on a ${fmtMoney(plan.saleAmount)} sale. The rest goes to admin.`
          }
          onClose={() => setRsModal(null)}
          id="reseller-modal"
        >
          <Field label="Name" htmlFor="rs-name">
            <input id="rs-name" className="input" value={rsForm.name} onChange={(e) => setRsForm({ ...rsForm, name: e.target.value })} autoFocus />
          </Field>
          <Field label="Contact (phone or email)" htmlFor="rs-contact">
            <input id="rs-contact" className="input" value={rsForm.contact} onChange={(e) => setRsForm({ ...rsForm, contact: e.target.value })} />
          </Field>
          <Field
            label="Sponsor"
            htmlFor="rs-sponsor"
            hint={ownResellerId ? "Resellers you appoint are placed under your account (or your downline)." : "Who recruited them. Sponsors earn the override on this reseller's sales."}
          >
            <select id="rs-sponsor" className="input" value={rsForm.sponsorId} onChange={(e) => setRsForm({ ...rsForm, sponsorId: e.target.value })}>
              {ownResellerId ? (
                <>
                  <option value={ownResellerId}>{`${findReseller(db, ownResellerId)?.name ?? "You"} (directly under you)`}</option>
                  {resellerTree(db, ownResellerId).map(({ reseller, depth }) => (
                    <option key={reseller.id} value={reseller.id}>{`${"- ".repeat(depth + 1)}${reseller.name}`}</option>
                  ))}
                </>
              ) : (
                <>
                  <option value="">None - top level (sponsored by admin)</option>
                  {resellerTree(db)
                    .filter(({ reseller }) => !rsModal.editing || (reseller.id !== rsModal.editing.id && !downlineOf(db, rsModal.editing.id).some((d) => d.id === reseller.id)))
                    .map(({ reseller, depth }) => (
                      <option key={reseller.id} value={reseller.id}>{`${"- ".repeat(depth)}${reseller.name}`}</option>
                    ))}
                </>
              )}
            </select>
          </Field>
          {ownResellerId ? (
            <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", margin: "0.25rem 0 0" }}>
              Commission follows the active plan ({fmtMoney(plan.resellerKeep)} keep on {fmtMoney(plan.saleAmount)} sales). Admin can adjust custom rates later.
            </p>
          ) : (
            <>
              {rsModal.editing?.id !== "rs-root" ? (
                <>
                  <Field label="Status" htmlFor="rs-status" hint="Pending and expired resellers can't record sales or grant trials. Suspend/reactivate are in the table.">
                    <select
                      id="rs-status"
                      className="input"
                      value={rsForm.status}
                      onChange={(e) => setRsForm({ ...rsForm, status: e.target.value as ResellerStatus })}
                    >
                      {RESELLER_STATUSES.map((st) => (
                        <option key={st} value={st}>{RESELLER_STATUS_LABEL[st]}</option>
                      ))}
                    </select>
                  </Field>
                  {rsForm.status === "trial" && rsForm.status !== rsModal.editing?.status ? (
                    <Field label="Trial length (days)" htmlFor="rs-trial-days">
                      <input id="rs-trial-days" className="input" inputMode="numeric" value={rsForm.trialDays} onChange={(e) => setRsForm({ ...rsForm, trialDays: e.target.value })} />
                    </Field>
                  ) : null}
                  {rsForm.status === "active" ? (
                    <Field label="Membership ends on" htmlFor="rs-expires" hint="Leave empty for no end date.">
                      <input id="rs-expires" className="input" type="date" value={rsForm.expiresOn} onChange={(e) => setRsForm({ ...rsForm, expiresOn: e.target.value })} />
                    </Field>
                  ) : null}
                </>
              ) : null}
              <Field label="Keeps per sale (INR)" htmlFor="rs-keep" hint={`Leave empty to follow the plan (${fmtMoney(plan.resellerKeep)}).`}>
                <input id="rs-keep" className="input" inputMode="numeric" value={rsForm.keep} onChange={(e) => setRsForm({ ...rsForm, keep: e.target.value })} />
              </Field>
              <Field label="Direct sponsor earns per sale (L1, INR)" htmlFor="rs-o1">
                <input id="rs-o1" className="input" inputMode="numeric" value={rsForm.o1} onChange={(e) => setRsForm({ ...rsForm, o1: e.target.value })} />
              </Field>
              <Field label="Sponsor's sponsor earns per sale (L2, INR)" htmlFor="rs-o2">
                <input id="rs-o2" className="input" inputMode="numeric" value={rsForm.o2} onChange={(e) => setRsForm({ ...rsForm, o2: e.target.value })} />
              </Field>
            </>
          )}
          <div style={{ display: "flex", gap: "0.625rem", justifyContent: "flex-end", marginTop: "1rem" }}>
            <button className="btn-secondary" style={{ fontSize: "0.8rem" }} onClick={() => setRsModal(null)}>Cancel</button>
            <button className="btn-primary" style={{ fontSize: "0.8rem" }} id="confirm-reseller-btn" disabled={rsSaving} onClick={() => void submitReseller()}>
              {rsSaving ? "Saving…" : rsModal.editing ? "Save" : "+ Add Reseller"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
