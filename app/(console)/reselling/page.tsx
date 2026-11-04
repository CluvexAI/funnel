"use client";

import { useState } from "react";
import {
  confirmDialog,
  Field,
  fmtMoney,
  Modal,
  toast,
} from "@/components/pipeline/ui";
import {
  addClient,
  grantFreeTrial,
  recordSale,
  removeClient,
  resellingMetrics,
  settleEntry,
  signupLink,
  useNow,
  useReselling,
  type ClientStatus,
  type CommissionEntry,
} from "@/components/reselling/store";

// Reselling Dashboard — Phase 5 implementation.
// Every figure is computed from the reselling store (clients + commission
// ledger); the store starts empty, so the dashboard shows real zeros until
// sales and free trials are actually recorded.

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
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [status, setStatus] = useState<ClientStatus>("lead");

  const db = useReselling();
  // Deferred clock: current-time reads during render block the prerender under
  // Cache Components, so `now` arrives from an effect (null on first paint).
  const now = useNow();
  const m = resellingMetrics(db, now);
  const plan = m.plan;

  const tabs = ["Overview", "Hot", "My Clients", "Account Pipeline", "Dues"];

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
  };

  const submitTrial = () => {
    const res = grantFreeTrial({ name, contact });
    if (!res.ok) {
      toast(
        res.reason === "quota"
          ? "Monthly free-trial quota used up — it resets next month."
          : "Enter a client name to grant the trial.",
        "error",
      );
      return;
    }
    toast(`Free trial granted to ${res.client.name}. ${freeTrial.limit - freeTrial.used - 1} left this month.`, "success");
    closeAndReset();
  };

  const submitClient = () => {
    const client = addClient({ name, contact, status });
    if (!client) {
      toast("Enter a client name to add the account.", "error");
      return;
    }
    toast(`${client.name} added to your client accounts.`, "success");
    closeAndReset();
  };

  const copySignupLink = async () => {
    const link = signupLink(db);
    try {
      await navigator.clipboard.writeText(link);
      toast(`Signup link copied — ${link}`, "success");
    } catch {
      toast(`Signup link: ${link}`, "info");
    }
  };

  const handleRecordSale = async (client: { id: string; name: string }) => {
    const ok = await confirmDialog(
      `Record a ${fmtMoney(plan.saleAmount)} plan sale for ${client.name}? You keep ${fmtMoney(plan.resellerKeep)}; ${fmtMoney(plan.adminShare)} goes to admin.`,
      { title: "Record Sale", confirmLabel: "Record Sale" },
    );
    if (!ok) return;
    const entry = recordSale(client.id);
    if (!entry) {
      toast("Could not record the sale.", "error");
      return;
    }
    toast(`Sale recorded — ${fmtMoney(entry.resellerKeep)} kept, ${fmtMoney(entry.adminShare)} due to admin.`, "success");
  };

  const handleSettle = async (entry: CommissionEntry) => {
    const ok = await confirmDialog(
      `Mark ${entry.clientName}'s commission as settled? ${fmtMoney(entry.resellerKeep)} paid out to you.`,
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

  const pending = db.ledger.filter((e) => e.status === "pending");
  const settled = db.ledger.filter((e) => e.status === "paid");

  return (
    <>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "2rem", flexWrap: "wrap", gap: "1rem" }}>
        <div className="animate-fade-up">
          <h1 className="page-title">Reselling Program</h1>
          <p className="page-subtitle">Commission economics, client pipeline, and monthly goals</p>
        </div>
        <div className="animate-fade-up" style={{ display: "flex", gap: "0.625rem" }}>
          <button className="btn-secondary" style={{ fontSize: "0.8rem" }} id="free-trial-btn" onClick={() => setModal("trial")}>🎁 Free Trial</button>
          <button className="btn-secondary" style={{ fontSize: "0.8rem" }} id="add-client-btn" onClick={() => setModal("client")}>+ Add Client</button>
          <button className="btn-primary" style={{ fontSize: "0.8rem" }} id="signup-link-btn" onClick={copySignupLink}>🔗 Signup Link</button>
        </div>
      </div>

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
            {t}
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
                <text x="50" y="45" textAnchor="middle" fill="#fff" fontSize="16" fontWeight="700">{freeTrial.used}</text>
                <text x="50" y="62" textAnchor="middle" fill="#6B7280" fontSize="10">of {freeTrial.limit}</text>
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
                <text x="50" y="45" textAnchor="middle" fill="#fff" fontSize="16" fontWeight="700">{salesGoal.achieved}</text>
                <text x="50" y="62" textAnchor="middle" fill="#6B7280" fontSize="10">of {salesGoal.goal}</text>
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

      {/* My Clients Tab — the real client accounts behind Total Clients */}
      {activeTab === "my-clients" && (
        <div className="card animate-fade-up">
          {db.clients.length === 0 ? (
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
                    <th style={{ padding: "0.5rem 0.75rem" }}>Status</th>
                    <th style={{ padding: "0.5rem 0.75rem" }}>Source</th>
                    <th style={{ padding: "0.5rem 0.75rem" }}>Added</th>
                    <th style={{ padding: "0.5rem 0.75rem" }}>Sales</th>
                    <th style={{ padding: "0.5rem 0.75rem" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {db.clients.map((c) => {
                    const sales = db.ledger.filter((e) => e.clientId === c.id);
                    return (
                      <tr key={c.id} style={{ borderTop: "1px solid var(--border)" }}>
                        <td style={{ padding: "0.65rem 0.75rem" }}>
                          <div style={{ fontWeight: 600, color: "var(--text-primary)" }}>{c.name}</div>
                          {c.contact ? <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{c.contact}</div> : null}
                        </td>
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

          {db.ledger.length === 0 ? (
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
                            {fmtDate(e.createdAt)} · You keep {fmtMoney(e.resellerKeep)} · Pay {fmtMoney(e.adminShare)} to admin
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
                            {fmtDate(e.createdAt)} · Kept {fmtMoney(e.resellerKeep)} · Admin {fmtMoney(e.adminShare)}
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
    </>
  );
}
