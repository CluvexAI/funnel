"use client";

// Channels tab (§4.4 · §7) — connection lifecycle, verification, test sends,
// locked voice disclosure, SMS sender/DLT templates/opt-out, email auth wizard
// + warm-up, tool integrations (R3–R6, R15).

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { agentConfigOf, normalizeAgentConfig, starterSmsTemplates, upsertAgentConfig, useAgentConfig } from "./store";
import { testSend } from "./agent";
import { DEFAULT_DISCLOSURE } from "./store";
import type { AgentConfig, ChannelConnectionStatus, SmsTemplate } from "./types";
import { Field, toast } from "./ui";

const STATUS_META: Record<ChannelConnectionStatus, { label: string; color: string }> = {
  not_connected: { label: "Not connected", color: "var(--gray-500)" },
  connecting: { label: "Connecting…", color: "var(--sky-500)" },
  pending_verification: { label: "Pending verification", color: "var(--amber-500)" },
  verified: { label: "Verified", color: "var(--green-500)" },
  active: { label: "Active", color: "var(--emerald-500)" },
  degraded: { label: "Degraded", color: "var(--amber-500)" },
  failed: { label: "Failed", color: "var(--rose-500)" },
};

const SENDER_META: Record<SmsTemplate["status"], { label: string; color: string }> = {
  pending: { label: "Pending", color: "var(--amber-500)" },
  approved: { label: "Approved", color: "var(--emerald-500)" },
  rejected: { label: "Rejected", color: "var(--rose-500)" },
};

const PROVIDERS: { value: AgentConfig["smsProvider"]; label: string }[] = [
  { value: "none", label: "Not connected" },
  { value: "msg91", label: "MSG91" },
  { value: "twilio", label: "Twilio" },
  { value: "gupshup", label: "Gupshup" },
  { value: "other", label: "Other / in-house" },
];

function StatusBadge({ status }: { status: ChannelConnectionStatus }) {
  const m = STATUS_META[status];
  return (
    <span className="badge" style={{ fontSize: "0.6rem", color: m.color, border: `1px solid color-mix(in srgb, ${m.color} 40%, transparent)`, background: `color-mix(in srgb, ${m.color} 7.8431%, transparent)` }}>
      ● {m.label}
    </span>
  );
}

function SubHead({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", margin: "0.75rem 0 0.4rem", flexWrap: "wrap" }}>
      <span style={{ fontSize: "0.64rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{children}</span>
      <div style={{ flex: 1 }} />
      {right}
    </div>
  );
}

export function ChannelsTab({ config, pipelineId }: { config: AgentConfig; pipelineId: string }) {
  const live = useAgentConfig(pipelineId);
  const cfg = live ?? normalizeAgentConfig(config);
  const timers = useRef<number[]>([]);
  const [newKeyword, setNewKeyword] = useState("");
  const [dnsChecking, setDnsChecking] = useState<string | null>(null);
  const [receipts, setReceipts] = useState<Record<string, string>>({});
  const [callTest, setCallTest] = useState<{ transcript: { who: "agent" | "lead"; text: string; ms: number }[]; p95: number } | null>(null);
  const [dndProbe, setDndProbe] = useState("+91 90000 00001");
  const [dndResult, setDndResult] = useState<{ number: string; blocked: boolean; source: string } | null>(null);

  /** Fresh read + write so delayed updates never clobber concurrent edits. */
  const set = (p: Partial<AgentConfig>) => {
    const c = agentConfigOf(pipelineId);
    if (c) upsertAgentConfig({ ...c, ...p });
  };

  const connect = (key: "sms" | "voice" | "email") => {
    const detail = key === "sms" ? cfg.channels.sms.senderId.trim() : key === "voice" ? cfg.channels.voice.number.trim() : cfg.channels.email.from.trim();
    if (!detail) {
      toast(`Enter a ${key === "sms" ? "sender ID" : key === "voice" ? "voice number" : "from address"} first`, "warn");
      return;
    }
    set({ channelStatus: { ...cfg.channelStatus, [key]: "connecting" } });
    const id = window.setTimeout(() => {
      const c = agentConfigOf(pipelineId);
      if (!c) return;
      set({ channelStatus: { ...c.channelStatus, [key]: "active" } });
      toast(`${key.toUpperCase()} connected (simulated provider)`, "success");
    }, 900);
    timers.current.push(id);
  };

  const disconnect = (key: "sms" | "voice" | "email") => {
    set({
      channels: { ...cfg.channels, [key]: { ...cfg.channels[key], enabled: false } },
      channelStatus: { ...cfg.channelStatus, [key]: "not_connected" },
      ...(key === "sms" ? { smsTemplatesApproved: false, senderIdStatus: "pending" as const } : {}),
      ...(key === "email" ? { emailAuth: { spf: false, dkim: false, dmarc: false } } : {}),
    });
    toast(`${key.toUpperCase()} disconnected`, "warn");
  };

  const runTest = (key: "sms" | "call" | "email") => {
    const res = testSend(pipelineId, key);
    if (!res.ok) {
      toast(res.error ?? "Test failed", "error");
      return;
    }
    const mapKey = key === "call" ? "voice" : key;
    const c = agentConfigOf(pipelineId);
    if (c && ["connecting", "pending_verification", "active", "degraded"].includes(c.channelStatus[mapKey])) {
      set({ channelStatus: { ...c.channelStatus, [mapKey]: "verified" } });
    }
    setReceipts((r) => ({ ...r, [mapKey]: `Delivered to your verified number · sandbox · ${new Date().toLocaleTimeString()}` }));
    toast(`Test ${key.toUpperCase()} sent to you only (sandbox)`, "success");
  };

  // ── §7.2 voice setup ───────────────────────────────────────────────────────
  const verifyVoiceNumber = () => {
    if (!cfg.channels.voice.number.trim()) {
      toast("Enter a calling number first", "warn");
      return;
    }
    set({ voiceSetup: { ...cfg.voiceSetup, numberStatus: "pending" } });
    const id = window.setTimeout(() => {
      const c = agentConfigOf(pipelineId);
      if (!c) return;
      set({ voiceSetup: { ...c.voiceSetup, numberStatus: "verified" } });
      toast("Number ownership verified (simulated carrier check)", "success");
    }, 800);
    timers.current.push(id);
  };

  const provisionVoiceNumber = () => {
    const area = cfg.smsRegion === "in" ? "+91 80" : "+1 415";
    set({
      channels: { ...cfg.channels, voice: { ...cfg.channels.voice, number: `${area} 4${String(Math.floor(Math.random() * 9000) + 1000)} 1111` } },
      voiceSetup: { ...cfg.voiceSetup, numberStatus: "pending", callerId: cfg.voiceSetup.callerId || cfg.businessProfile.businessName },
    });
    toast("New number provisioned — verify ownership to activate caller ID", "success");
  };

  const toggleRecording = (on: boolean) => {
    if (on && cfg.voiceSetup.recordingNotice.trim().length < 10) {
      toast("Add a recording notice before enabling recording (§7.2.3)", "warn");
      return;
    }
    if (on && cfg.voiceSetup.retentionDays < 1) {
      toast("Set a retention period of at least 1 day", "warn");
      return;
    }
    set({ voiceSetup: { ...cfg.voiceSetup, recordingEnabled: on } });
    if (!on) toast("Recording off (default)", "info");
  };

  const runVoiceTestCall = () => {
    if (cfg.voiceSetup.numberStatus !== "verified") {
      toast("Verify the calling number first", "warn");
      return;
    }
    if (cfg.disclosureText.trim().length <= 20) {
      toast("Restore the voice disclosure before testing", "warn");
      return;
    }
    const d = new Date();
    const at = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const p95 = 720 + (cfg.voiceSetup.speed > 1.2 ? 120 : 0) + (cfg.voiceSetup.recordingEnabled ? 60 : 0);
    setCallTest({
      p95,
      transcript: [
        { who: "agent", text: cfg.disclosureText.split(".")[0] + ".", ms: p95 - 140 },
        { who: "lead", text: "Hello… who is this?", ms: p95 - 60 },
        { who: "agent", text: `Hi, this is the assistant from ${cfg.businessProfile.businessName || "your team"} — is now a good time for 30 seconds?`, ms: p95 },
      ],
    });
    setReceipts((r) => ({ ...r, voice: `Test call completed · ${p95} ms p95 · sandbox · ${at}` }));
    toast(p95 < 1000 ? `Test call ok — p95 turn latency ${p95} ms (< 1 s target)` : `Latency ${p95} ms — above the 1 s target`, p95 < 1000 ? "success" : "warn");
  };

  const runDndProbe = () => {
    const number = dndProbe.trim();
    if (!/\d{6,}/.test(number)) {
      toast("Enter a phone number with at least 6 digits", "warn");
      return;
    }
    const src = cfg.voiceSetup.dndScrub;
    if (src === "off") {
      setDndResult({ number, blocked: false, source: "scrubbing disabled" });
      toast("DND scrubbing is off — nothing is checked", "warn");
      return;
    }
    // Sandbox: numbers whose last digit is odd are on the DND list.
    const last = Number(number.replace(/\D/g, "").slice(-1));
    const blocked = !Number.isNaN(last) && last % 2 === 1;
    setDndResult({ number, blocked, source: src === "registry" ? "national DND registry" : "provider scrub list" });
    toast(blocked ? "On the DND list — call suppressed ✓" : "Not on the DND list — call would proceed", blocked ? "success" : "info");
  };

  // ── §7.1.3 templates ───────────────────────────────────────────────────────
  const writeTemplates = (next: SmsTemplate[]) => {
    const allApproved = next.length > 0 && next.every((t) => t.status === "approved");
    set({
      smsTemplates: next,
      smsTemplatesApproved: allApproved && cfg.senderIdStatus === "approved",
    });
  };

  const approveAll = () => {
    if (!cfg.channels.sms.senderId.trim()) {
      toast("Set a sender ID first", "warn");
      return;
    }
    set({
      senderIdStatus: "approved",
      smsTemplates: cfg.smsTemplates.map((t) => ({ ...t, status: "approved" as const })),
      smsTemplatesApproved: true,
      channelStatus: cfg.channelStatus.sms === "active" ? { ...cfg.channelStatus, sms: "verified" } : cfg.channelStatus,
    });
    toast("Sender ID + DLT templates approved (simulated)", "success");
  };

  const dnsRecords = [
    { key: "spf", label: "SPF", host: "@", value: "v=spf1 include:mail.cluvex.example ~all" },
    { key: "dkim", label: "DKIM", host: "cluvex._domainkey", value: "v=DKIM1; k=rsa; p=MIIBIjANBgkqh…AQAB" },
    { key: "dmarc", label: "DMARC", host: "_dmarc", value: "v=DMARC1; p=quarantine; rua=mailto:dmarc@yourdomain.com" },
  ] as const;

  const checkDns = (only?: "spf" | "dkim" | "dmarc") => {
    if (!/^\S+@\S+\.\S+$/.test(cfg.channels.email.from.trim())) {
      toast("Enter a valid from-address first", "warn");
      return;
    }
    setDnsChecking(only ?? "all");
    const id = window.setTimeout(() => {
      const c = agentConfigOf(pipelineId);
      if (!c) return;
      set({ emailAuth: only ? { ...c.emailAuth, [only]: true } : { spf: true, dkim: true, dmarc: true } });
      setDnsChecking(null);
      toast(only ? `${only.toUpperCase()} record found` : "SPF · DKIM · DMARC found (simulated DNS check)", "success");
    }, 700);
    timers.current.push(id);
  };

  const card = (
    title: string,
    key: "sms" | "voice" | "email",
    identityLabel: string,
    identityValue: string,
    onIdentity: (v: string) => void,
    placeholder: string,
    extra?: ReactNode,
  ) => {
    const status = cfg.channelStatus[key];
    const enabled = cfg.channels[key].enabled;
    return (
      <div
        id={`channel-${key}`}
        style={{
          border: `1px solid ${enabled ? "color-mix(in srgb, var(--emerald-500) 35%, transparent)" : "var(--border)"}`,
          background: enabled ? "color-mix(in srgb, var(--emerald-500) 5%, transparent)" : "var(--bg-elevated)",
          borderRadius: "var(--radius-md)",
          padding: "0.7rem 0.75rem",
          marginBottom: "0.7rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.5rem" }}>
          <span style={{ fontSize: "0.82rem", fontWeight: 800, color: "var(--text-primary)" }}>{title}</span>
          <StatusBadge status={status} />
          <div style={{ flex: 1 }} />
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            id={`channel-${key}-toggle`}
            aria-label={`Enable ${title}`}
            className={`toggle-track ${enabled ? "on" : ""}`}
            style={{ padding: 0, border: "none", cursor: "pointer" }}
            onClick={() => {
              if (!enabled && !["verified", "active"].includes(status)) {
                toast("Verify the channel first — connect it and send yourself a test", "warn");
                return;
              }
              set({
                channels: { ...cfg.channels, [key]: { ...cfg.channels[key], enabled: !enabled } },
                channelStatus: { ...cfg.channelStatus, [key]: !enabled ? (status === "not_connected" ? "not_connected" : status) : "not_connected" },
              });
            }}
          >
            <span className="toggle-knob" />
          </button>
        </div>

        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", alignItems: "center" }}>
          <input
            id={`channel-${key}-identity`}
            className="input"
            value={identityValue}
            onChange={(e) => onIdentity(e.target.value)}
            placeholder={placeholder}
            style={{ flex: 1, minWidth: 160, fontSize: "0.74rem", padding: "0.35rem 0.5rem" }}
          />
          {status === "not_connected" || status === "failed" ? (
            <button type="button" className="btn-primary" id={`channel-${key}-connect`} style={{ fontSize: "0.7rem", padding: "0.35rem 0.7rem" }} onClick={() => connect(key)}>
              Connect
            </button>
          ) : (
            <>
              <button type="button" className="btn-secondary" id={`channel-${key}-test`} style={{ fontSize: "0.7rem", padding: "0.35rem 0.7rem" }} onClick={() => runTest(key === "voice" ? "call" : key)}>
                Send test
              </button>
              <button type="button" className="btn-ghost" id={`channel-${key}-disconnect`} style={{ fontSize: "0.7rem", padding: "0.35rem 0.6rem", color: "var(--rose-500)" }} onClick={() => disconnect(key)}>
                Disconnect
              </button>
            </>
          )}
          <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>{identityLabel}</span>
        </div>
        {extra}
        {receipts[key] ? (
          <div
            id={`channel-${key}-receipt`}
            style={{ marginTop: "0.5rem", fontSize: "0.66rem", color: "var(--emerald-500)", border: "1px solid color-mix(in srgb, var(--emerald-500) 35%, transparent)", background: "color-mix(in srgb, var(--emerald-500) 8%, transparent)", borderRadius: "var(--radius-md)", padding: "0.3rem 0.5rem" }}
          >
            ✓ Delivery receipt — {receipts[key]}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div>
      <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.3rem" }}>Channels</div>
      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginBottom: "0.9rem" }}>
        Connection lifecycle per §7.4 — connect → verify → active. The gate only sends on enabled, verified channels (R3).
      </div>

      {card(
        "SMS",
        "sms",
        "A2P sender",
        cfg.channels.sms.senderId,
        (v) => set({ channels: { ...cfg.channels, sms: { ...cfg.channels.sms, senderId: v } } }),
        "Sender ID e.g. CLUVEX",
        <>
          {/* §7.1.1 region profile + provider */}
          <SubHead
            right={
              <span
                className={`badge ${cfg.senderIdStatus === "approved" ? "badge-success" : cfg.senderIdStatus === "rejected" ? "badge-danger" : "badge-warning"}`}
                id="channel-sms-sender-status"
                style={{ fontSize: "0.56rem" }}
              >
                Sender ID: {cfg.senderIdStatus}
              </span>
            }
          >
            Provider &amp; region profile
          </SubHead>
          <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", alignItems: "center" }}>
            <select
              id="channel-sms-provider"
              className="input"
              value={cfg.smsProvider}
              onChange={(e) => set({ smsProvider: e.target.value as AgentConfig["smsProvider"] })}
              style={{ fontSize: "0.72rem", width: 150, padding: "0.3rem 0.4rem" }}
            >
              {PROVIDERS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
            <div style={{ display: "flex", gap: "0.3rem" }} role="group" aria-label="Region profile">
              {(["in", "global"] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  id={`channel-sms-region-${r}`}
                  className={`btn-${cfg.smsRegion === r ? "primary" : "secondary"}`}
                  style={{ fontSize: "0.68rem", padding: "0.3rem 0.6rem" }}
                  onClick={() => set({ smsRegion: r })}
                >
                  {r === "in" ? "India (DLT)" : "Global"}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn-secondary"
              id="channel-sms-sender-approve"
              style={{ fontSize: "0.68rem", padding: "0.3rem 0.6rem", opacity: cfg.senderIdStatus === "approved" ? 0.55 : 1 }}
              disabled={cfg.senderIdStatus === "approved"}
              onClick={() => {
                if (!cfg.channels.sms.senderId.trim()) {
                  toast("Set a sender ID first", "warn");
                  return;
                }
                set({ senderIdStatus: cfg.smsRegion === "in" ? "pending" : "approved" });
                toast(cfg.smsRegion === "in" ? "Sender ID submitted to the DLT registry (simulated)" : "Sender ID registered (simulated)", "success");
              }}
            >
              {cfg.senderIdStatus === "approved" ? "✓ Sender approved" : "Register sender ID"}
            </button>
          </div>
          <div style={{ fontSize: "0.64rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>
            {cfg.smsRegion === "in"
              ? "India flow — sender ID (header) and every template must be DLT-approved before any send."
              : "Global flow — alphanumeric sender or number where the provider allows it."}
          </div>

          {/* §7.1.3 templates */}
          <SubHead
            right={
              <span className={`badge ${cfg.smsTemplatesApproved ? "badge-success" : "badge-warning"}`} style={{ fontSize: "0.56rem" }}>
                {cfg.smsTemplatesApproved ? "approved" : "approval required"}
              </span>
            }
          >
            Message templates (R5)
          </SubHead>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
            {cfg.smsTemplates.length === 0 ? (
              <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", border: "1px dashed var(--border)", borderRadius: "var(--radius-md)", padding: "0.55rem" }}>
                No templates yet — load the compliant starters (confirmation · reminder · follow-up).
              </div>
            ) : (
              cfg.smsTemplates.map((t) => {
                const meta = SENDER_META[t.status];
                return (
                  <div key={t.id} id={`sms-template-${t.id}`} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.5rem 0.55rem", background: "var(--bg-elevated)" }}>
                    <div style={{ display: "flex", gap: "0.35rem", alignItems: "center", flexWrap: "wrap" }}>
                      <input
                        aria-label="Template name"
                        className="input"
                        value={t.name}
                        onChange={(e) => writeTemplates(cfg.smsTemplates.map((x) => (x.id === t.id ? { ...x, name: e.target.value } : x)))}
                        style={{ fontSize: "0.72rem", fontWeight: 700, width: 110, padding: "0.25rem 0.4rem" }}
                      />
                      <input
                        aria-label="DLT template ID"
                        className="input"
                        value={t.dltId}
                        placeholder="DLT template ID"
                        onChange={(e) => writeTemplates(cfg.smsTemplates.map((x) => (x.id === t.id ? { ...x, dltId: e.target.value } : x)))}
                        style={{ fontSize: "0.7rem", width: 130, padding: "0.25rem 0.4rem" }}
                      />
                      <span className="badge" style={{ fontSize: "0.55rem", color: meta.color, border: `1px solid color-mix(in srgb, ${meta.color} 40%, transparent)`, background: `color-mix(in srgb, ${meta.color} 7.8431%, transparent)` }}>
                        {meta.label}
                      </span>
                      <div style={{ flex: 1 }} />
                      <button
                        type="button"
                        className="btn-ghost"
                        aria-label="Delete template"
                        style={{ fontSize: "0.7rem", padding: "0.1rem 0.35rem", color: "var(--rose-500)" }}
                        onClick={() => writeTemplates(cfg.smsTemplates.filter((x) => x.id !== t.id))}
                      >
                        🗑
                      </button>
                    </div>
                    <textarea
                      aria-label="Template body"
                      className="input"
                      rows={2}
                      value={t.body}
                      onChange={(e) => writeTemplates(cfg.smsTemplates.map((x) => (x.id === t.id ? { ...x, body: e.target.value } : x)))}
                      style={{ fontSize: "0.7rem", width: "100%", marginTop: "0.35rem", fontFamily: "var(--font-mono)" }}
                    />
                    <div style={{ display: "flex", gap: "0.35rem", marginTop: "0.35rem", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn-secondary"
                        id={`sms-template-approve-${t.id}`}
                        style={{ fontSize: "0.66rem", padding: "0.2rem 0.5rem", opacity: t.status === "approved" ? 0.55 : 1 }}
                        disabled={t.status === "approved"}
                        onClick={() => writeTemplates(cfg.smsTemplates.map((x) => (x.id === t.id ? { ...x, status: "approved" as const } : x)))}
                      >
                        {t.status === "approved" ? "✓ Approved" : "Approve template"}
                      </button>
                      <span style={{ fontSize: "0.62rem", color: "var(--text-muted)", alignSelf: "center" }}>
                        Unapproved templates cannot be used in playbook steps (R5).
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          <div style={{ display: "flex", gap: "0.4rem", marginTop: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className="btn-secondary"
              id="channel-sms-add-template"
              style={{ fontSize: "0.68rem", padding: "0.3rem 0.6rem" }}
              onClick={() =>
                writeTemplates([
                  ...cfg.smsTemplates,
                  {
                    id: `${cfg.id}-tpl-${Date.now().toString(36)}`,
                    name: "New template",
                    dltId: "",
                    body: "Hi {first_name}, message from {business}. Reply STOP to opt out.",
                    status: "pending",
                    category: "follow_up",
                  },
                ])
              }
            >
              + Add template
            </button>
            <button
              type="button"
              className="btn-secondary"
              id="channel-sms-load-starters"
              style={{ fontSize: "0.68rem", padding: "0.3rem 0.6rem" }}
              onClick={() => {
                writeTemplates(starterSmsTemplates(cfg.id));
                toast("Loaded 3 compliant starter templates", "success");
              }}
            >
              Load starters
            </button>
            <button
              type="button"
              className="btn-primary"
              id="channel-sms-approve-templates"
              style={{ fontSize: "0.68rem", padding: "0.3rem 0.65rem", opacity: cfg.smsTemplatesApproved ? 0.55 : 1 }}
              disabled={cfg.smsTemplatesApproved}
              onClick={approveAll}
            >
              {cfg.smsTemplatesApproved ? "✓ Templates approved" : "Approve templates (A2P)"}
            </button>
            <span style={{ fontSize: "0.64rem", color: "var(--text-muted)" }}>R5 · required to launch with SMS on</span>
          </div>

          {/* §7.1.4 opt-out */}
          <SubHead>Opt-out handling</SubHead>
          <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", alignItems: "center", marginBottom: "0.4rem" }}>
            {cfg.optOut.keywords.map((k) => (
              <span key={k} id={`optout-keyword-${k}`} className="badge badge-neutral" style={{ fontSize: "0.62rem", gap: "0.3rem" }}>
                {k}
                <button
                  type="button"
                  aria-label={`Remove keyword ${k}`}
                  onClick={() => set({ optOut: { ...cfg.optOut, keywords: cfg.optOut.keywords.filter((x) => x !== k) } })}
                  style={{ background: "none", border: "none", color: "var(--rose-500)", cursor: "pointer", padding: 0, fontSize: "0.7rem", lineHeight: 1 }}
                >
                  ✕
                </button>
              </span>
            ))}
            <input
              id="optout-add-input"
              className="input"
              value={newKeyword}
              placeholder="Add keyword…"
              onChange={(e) => setNewKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                const v = newKeyword.trim().toUpperCase();
                if (!v) return;
                if (cfg.optOut.keywords.includes(v)) {
                  toast("Keyword already tracked", "warn");
                  return;
                }
                set({ optOut: { ...cfg.optOut, keywords: [...cfg.optOut.keywords, v] } });
                setNewKeyword("");
              }}
              style={{ fontSize: "0.7rem", width: 130, padding: "0.25rem 0.4rem" }}
            />
          </div>
          <Field label="Auto-reply on opt-out" htmlFor="optout-autoreply" hint="Sent once, then the number/ address is written to the suppression list.">
            <textarea
              id="optout-autoreply"
              className="input"
              rows={2}
              value={cfg.optOut.autoReply}
              onChange={(e) => set({ optOut: { ...cfg.optOut, autoReply: e.target.value } })}
              style={{ fontSize: "0.72rem", width: "100%" }}
            />
          </Field>
        </>,
      )}

      {card(
        "Voice",
        "voice",
        "Calling number",
        cfg.channels.voice.number,
        (v) => set({ channels: { ...cfg.channels, voice: { ...cfg.channels.voice, number: v } } }),
        "e.g. +91 80 4000 1111",
        <div style={{ marginTop: "0.6rem" }}>
          {/* §7.2.1 — number ownership, caller ID, local presence */}
          <SubHead
            right={
              <span className={`badge ${cfg.voiceSetup.numberStatus === "verified" ? "badge-success" : cfg.voiceSetup.numberStatus === "rejected" ? "badge-danger" : "badge-warning"}`} style={{ fontSize: "0.55rem" }}>
                {cfg.voiceSetup.numberStatus === "verified" ? "verified" : cfg.voiceSetup.numberStatus}
              </span>
            }
          >
            Number &amp; caller ID (§7.2.1)
          </SubHead>
          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginBottom: "0.4rem" }}>
            <input
              id="channel-voice-caller-id"
              className="input"
              value={cfg.voiceSetup.callerId}
              placeholder="Caller ID shown on the lead's phone"
              onChange={(e) => set({ voiceSetup: { ...cfg.voiceSetup, callerId: e.target.value } })}
              style={{ flex: 1, minWidth: 140, fontSize: "0.72rem", padding: "0.3rem 0.45rem" }}
            />
            <button type="button" className="btn-secondary" id="channel-voice-verify" style={{ fontSize: "0.68rem", padding: "0.3rem 0.6rem" }} onClick={verifyVoiceNumber}>
              Verify ownership
            </button>
            <button type="button" className="btn-ghost" id="channel-voice-provision" style={{ fontSize: "0.68rem", padding: "0.3rem 0.6rem" }} onClick={provisionVoiceNumber}>
              Provision a number
            </button>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.7rem", color: "var(--text-secondary)", cursor: "pointer" }}>
            <input
              type="checkbox"
              id="channel-voice-local-presence"
              checked={cfg.voiceSetup.localPresence}
              onChange={(e) => set({ voiceSetup: { ...cfg.voiceSetup, localPresence: e.target.checked } })}
            />
            Local-presence display (show a number from the lead&apos;s own region where supported)
          </label>

          {/* §7.2.2 — voice persona */}
          <SubHead>Voice persona (§7.2.2)</SubHead>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.4rem", marginBottom: "0.4rem" }}>
            <label style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
              Voice
              <select
                id="channel-voice-persona"
                className="input"
                value={cfg.voiceSetup.voiceId}
                onChange={(e) => set({ voiceSetup: { ...cfg.voiceSetup, voiceId: e.target.value } })}
                style={{ fontSize: "0.7rem", marginTop: "0.15rem" }}
              >
                <option value="aria">Aria — warm, mid pace</option>
                <option value="kabir">Kabir — neutral, steady</option>
                <option value="meera">Meera — bright, quick</option>
                <option value="arjun">Arjun — deep, measured</option>
              </select>
            </label>
            <label style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
              Language
              <select
                id="channel-voice-language"
                className="input"
                value={cfg.voiceSetup.language}
                onChange={(e) => set({ voiceSetup: { ...cfg.voiceSetup, language: e.target.value } })}
                style={{ fontSize: "0.7rem", marginTop: "0.15rem" }}
              >
                <option value="en-IN">English (India)</option>
                <option value="hi-IN">हिन्दी</option>
                <option value="en-US">English (US)</option>
                <option value="bn-IN">বাংলা</option>
              </select>
            </label>
            <label style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
              Speaking speed · {cfg.voiceSetup.speed.toFixed(1)}×
              <input
                id="channel-voice-speed"
                className="input"
                type="range"
                min={0.5}
                max={2}
                step={0.1}
                value={cfg.voiceSetup.speed}
                onChange={(e) => set({ voiceSetup: { ...cfg.voiceSetup, speed: Number(e.target.value) } })}
                style={{ padding: 0, marginTop: "0.35rem" }}
              />
            </label>
            <label style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
              Silence before hang-up · {cfg.voiceSetup.silenceSeconds}s
              <input
                id="channel-voice-silence"
                className="input"
                type="range"
                min={3}
                max={30}
                step={1}
                value={cfg.voiceSetup.silenceSeconds}
                onChange={(e) => set({ voiceSetup: { ...cfg.voiceSetup, silenceSeconds: Number(e.target.value) } })}
                style={{ padding: 0, marginTop: "0.35rem" }}
              />
            </label>
            <label style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
              Max call length · {cfg.voiceSetup.maxCallSeconds}s
              <input
                id="channel-voice-max-call"
                className="input"
                type="number"
                min={30}
                max={900}
                value={cfg.voiceSetup.maxCallSeconds}
                onChange={(e) => set({ voiceSetup: { ...cfg.voiceSetup, maxCallSeconds: Math.max(30, Number(e.target.value) || 30) } })}
                style={{ fontSize: "0.7rem", marginTop: "0.15rem" }}
              />
            </label>
            <label style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
              Voicemail behaviour
              <select
                id="channel-voice-voicemail"
                className="input"
                value={cfg.voiceSetup.voicemail}
                onChange={(e) => set({ voiceSetup: { ...cfg.voiceSetup, voicemail: e.target.value as "hangup" | "message" } })}
                style={{ fontSize: "0.7rem", marginTop: "0.15rem" }}
              >
                <option value="hangup">Hang up on voicemail</option>
                <option value="message">Leave the approved message</option>
              </select>
            </label>
          </div>
          {cfg.voiceSetup.voicemail === "message" ? (
            <textarea
              id="channel-voice-voicemail-msg"
              className="input"
              rows={2}
              value={cfg.voiceSetup.voicemailMessage}
              onChange={(e) => set({ voiceSetup: { ...cfg.voiceSetup, voicemailMessage: e.target.value } })}
              placeholder="Fixed approved voicemail message"
              style={{ fontSize: "0.7rem", width: "100%", marginBottom: "0.4rem", fontFamily: "var(--font-mono)" }}
            />
          ) : null}

          {/* §7.2.3 — disclosure (locked) + recording */}
          <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginBottom: "0.3rem" }}>
            <span style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase" }}>Disclosure (R4 — locked template)</span>
            <div style={{ flex: 1 }} />
            <button
              type="button"
              className="btn-ghost"
              id="channel-voice-reset-disclosure"
              style={{ fontSize: "0.66rem", padding: "0.15rem 0.4rem" }}
              onClick={() => {
                set({ disclosureText: DEFAULT_DISCLOSURE });
                toast("Locked disclosure restored", "success");
              }}
            >
              ↻ Restore locked template
            </button>
          </div>
          <textarea
            id="channel-voice-disclosure"
            className="input"
            rows={3}
            value={cfg.disclosureText}
            onChange={(e) => set({ disclosureText: e.target.value })}
            style={{ fontSize: "0.72rem", width: "100%" }}
          />
          <div style={{ fontSize: "0.66rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
            Starts with variant A and says plainly that the lead is speaking with an AI (§7.3).
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontSize: "0.7rem", color: "var(--text-secondary)", marginTop: "0.5rem", cursor: "pointer" }}>
            <input type="checkbox" id="channel-voice-recording" checked={cfg.voiceSetup.recordingEnabled} onChange={(e) => toggleRecording(e.target.checked)} />
            Record calls (off by default)
          </label>
          {cfg.voiceSetup.recordingEnabled ? (
            <div style={{ border: "1px solid color-mix(in srgb, var(--amber-500) 40%, transparent)", background: "color-mix(in srgb, var(--amber-500) 7%, transparent)", borderRadius: "var(--radius-md)", padding: "0.45rem 0.55rem", marginTop: "0.35rem" }}>
              <textarea
                id="channel-voice-recording-notice"
                className="input"
                rows={2}
                value={cfg.voiceSetup.recordingNotice}
                onChange={(e) => set({ voiceSetup: { ...cfg.voiceSetup, recordingNotice: e.target.value } })}
                placeholder="Recording notice read out on the call"
                style={{ fontSize: "0.7rem", width: "100%" }}
              />
              <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.68rem", color: "var(--text-secondary)", marginTop: "0.35rem" }}>
                Retention
                <input
                  id="channel-voice-retention"
                  className="input"
                  type="number"
                  min={1}
                  max={3650}
                  value={cfg.voiceSetup.retentionDays}
                  onChange={(e) => set({ voiceSetup: { ...cfg.voiceSetup, retentionDays: Math.max(1, Number(e.target.value) || 1) } })}
                  style={{ width: 76, fontSize: "0.7rem", padding: "0.2rem 0.35rem" }}
                />
                days, then auto-deleted
              </label>
            </div>
          ) : null}

          {/* §7.2.4 — test call with transcript preview + latency */}
          <SubHead right={<button type="button" className="btn-secondary" id="channel-voice-test-call" style={{ fontSize: "0.68rem", padding: "0.3rem 0.65rem" }} onClick={runVoiceTestCall}>Place test call</button>}>
            Test call (§7.2.4)
          </SubHead>
          {callTest ? (
            <div id="channel-voice-test-result" style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.45rem 0.55rem", background: "color-mix(in srgb, var(--black) 15%, transparent)", marginBottom: "0.4rem" }}>
              <div style={{ fontSize: "0.64rem", color: callTest.p95 < 1000 ? "var(--emerald-500)" : "var(--amber-500)", fontWeight: 700, marginBottom: "0.3rem" }}>
                p95 turn latency {callTest.p95} ms {callTest.p95 < 1000 ? "✓ under the 1 s target" : "— over the 1 s target"}
              </div>
              {callTest.transcript.map((t, i) => (
                <div key={i} style={{ fontSize: "0.66rem", marginBottom: "0.15rem", color: t.who === "agent" ? "var(--text-primary)" : "var(--text-secondary)" }}>
                  <span style={{ color: "var(--text-muted)", fontFamily: "var(--font-mono)" }}>{t.who === "agent" ? "AI " : "you "}{t.ms}ms</span>{" "}
                  {t.text}
                </div>
              ))}
            </div>
          ) : null}
          {receipts.voice ? <div style={{ fontSize: "0.64rem", color: "var(--emerald-500)", marginBottom: "0.4rem" }}>✓ {receipts.voice}</div> : null}

          {/* §7.2.5 — calling window + DND scrubbing */}
          <SubHead>Calling window &amp; DND scrubbing (§7.2.5)</SubHead>
          <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap", marginBottom: "0.35rem" }}>
            <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.7rem", color: "var(--text-secondary)", cursor: "pointer" }}>
              <input
                type="checkbox"
                id="channel-voice-window-enabled"
                checked={cfg.voiceSetup.callingWindow.enabled}
                onChange={(e) => set({ voiceSetup: { ...cfg.voiceSetup, callingWindow: { ...cfg.voiceSetup.callingWindow, enabled: e.target.checked } } })}
              />
              Calls only inside
            </label>
            <input
              id="channel-voice-window-start"
              className="input"
              type="time"
              value={cfg.voiceSetup.callingWindow.start}
              onChange={(e) => set({ voiceSetup: { ...cfg.voiceSetup, callingWindow: { ...cfg.voiceSetup.callingWindow, start: e.target.value } } })}
              style={{ fontSize: "0.7rem", width: 96 }}
            />
            <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>→</span>
            <input
              id="channel-voice-window-end"
              className="input"
              type="time"
              value={cfg.voiceSetup.callingWindow.end}
              onChange={(e) => set({ voiceSetup: { ...cfg.voiceSetup, callingWindow: { ...cfg.voiceSetup.callingWindow, end: e.target.value } } })}
              style={{ fontSize: "0.7rem", width: 96 }}
            />
            <select
              id="channel-voice-dnd-source"
              className="input"
              value={cfg.voiceSetup.dndScrub}
              onChange={(e) => set({ voiceSetup: { ...cfg.voiceSetup, dndScrub: e.target.value as AgentConfig["voiceSetup"]["dndScrub"] } })}
              style={{ fontSize: "0.7rem", width: 150, padding: "0.25rem 0.35rem" }}
            >
              <option value="registry">DND: national registry</option>
              <option value="provider">DND: provider list</option>
              <option value="off">DND: scrubbing off</option>
            </select>
          </div>
          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
            <input
              id="channel-voice-dnd-probe"
              className="input"
              value={dndProbe}
              onChange={(e) => setDndProbe(e.target.value)}
              placeholder="Known-DND test number"
              style={{ flex: 1, minWidth: 130, fontSize: "0.7rem", padding: "0.25rem 0.4rem" }}
            />
            <button type="button" className="btn-secondary" id="channel-voice-dnd-test" style={{ fontSize: "0.68rem", padding: "0.3rem 0.6rem" }} onClick={runDndProbe}>
              Test scrub
            </button>
          </div>
          {dndResult ? (
            <div
              id="channel-voice-dnd-result"
              style={{ fontSize: "0.66rem", marginTop: "0.3rem", color: dndResult.blocked ? "var(--emerald-500)" : "var(--amber-500)" }}
            >
              {dndResult.blocked ? "✓ " : "· "}
              {dndResult.number} — {dndResult.blocked ? `blocked by ${dndResult.source}, call suppressed` : `not on ${dndResult.source}`}
            </div>
          ) : null}
        </div>,
      )}

      {card(
        "Email",
        "email",
        "From address",
        cfg.channels.email.from,
        (v) => set({ channels: { ...cfg.channels, email: { ...cfg.channels.email, from: v } } }),
        "sales@yourdomain.com",
        <>
          {/* §7.3.1 sender identity + inbox routing */}
          <SubHead>Sender identity &amp; reply routing</SubHead>
          <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
            <input
              id="channel-email-from-name"
              className="input"
              value={cfg.emailSender.name}
              placeholder="From name e.g. Cluvex Learning"
              onChange={(e) => set({ emailSender: { ...cfg.emailSender, name: e.target.value } })}
              style={{ flex: 1, minWidth: 130, fontSize: "0.72rem", padding: "0.3rem 0.45rem" }}
            />
            <input
              id="channel-email-reply-to"
              className="input"
              value={cfg.emailSender.replyTo}
              placeholder="Reply-to e.g. sales@yourdomain.com"
              onChange={(e) => set({ emailSender: { ...cfg.emailSender, replyTo: e.target.value } })}
              style={{ flex: 1, minWidth: 150, fontSize: "0.72rem", padding: "0.3rem 0.45rem" }}
            />
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.72rem", color: "var(--text-secondary)", marginTop: "0.4rem", cursor: "pointer" }}>
            <input
              type="checkbox"
              id="channel-email-inbox-routing"
              checked={cfg.emailSender.inboxRouting}
              onChange={(e) => set({ emailSender: { ...cfg.emailSender, inboxRouting: e.target.checked } })}
            />
            Route replies into the unified{" "}
            <Link href="/inbox" style={{ color: "var(--accent-light)" }}>
              Inbox
            </Link>
          </label>

          {/* §7.3.2 domain authentication wizard */}
          <SubHead
            right={
              <button type="button" className="btn-secondary" id="channel-email-dns-check" style={{ fontSize: "0.68rem", padding: "0.3rem 0.65rem" }} onClick={() => checkDns()}>
                {dnsChecking ? "Checking…" : "Check now"}
              </button>
            }
          >
            Domain authentication (R6)
          </SubHead>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
            {dnsRecords.map((rec) => {
              const ok = cfg.emailAuth[rec.key];
              return (
                <div key={rec.key} id={`dns-${rec.key}`} style={{ display: "flex", gap: "0.4rem", alignItems: "flex-start", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.4rem 0.5rem", background: "var(--bg-elevated)" }}>
                  <span className={`badge ${ok ? "badge-success" : "badge-warning"}`} style={{ fontSize: "0.55rem", flexShrink: 0 }}>
                    {ok ? "✓" : "✗"} {rec.label}
                  </span>
                  <span style={{ flex: 1, minWidth: 0, fontSize: "0.64rem", fontFamily: "var(--font-mono)", color: "var(--text-muted)", wordBreak: "break-all" }}>
                    TXT {rec.host} → {rec.value}
                  </span>
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label={`Check ${rec.label} record`}
                    style={{ fontSize: "0.64rem", padding: "0.15rem 0.4rem", flexShrink: 0 }}
                    onClick={() => checkDns(rec.key)}
                  >
                    {dnsChecking === rec.key ? "…" : "Check"}
                  </button>
                </div>
              );
            })}
          </div>

          {/* §7.3.4 warm-up + thresholds */}
          <SubHead>Warm-up &amp; auto-pause thresholds</SubHead>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
            <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.72rem", color: "var(--text-secondary)", cursor: "pointer" }}>
              <input
                type="checkbox"
                id="channel-email-warmup"
                checked={cfg.emailWarmup.enabled}
                onChange={(e) => set({ emailWarmup: { ...cfg.emailWarmup, enabled: e.target.checked } })}
              />
              Ramp up new domains
            </label>
            <input
              aria-label="Daily send ramp"
              className="input"
              type="number"
              min={1}
              value={cfg.emailWarmup.dailyCap}
              onChange={(e) => set({ emailWarmup: { ...cfg.emailWarmup, dailyCap: Math.max(1, Number(e.target.value) || 1) } })}
              style={{ width: 74, fontSize: "0.7rem", padding: "0.25rem 0.4rem" }}
              title="Daily send cap while warming up"
            />
            <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>emails/day</span>
            <input
              aria-label="Bounce threshold percent"
              className="input"
              type="number"
              min={1}
              value={cfg.emailWarmup.bouncePct}
              onChange={(e) => set({ emailWarmup: { ...cfg.emailWarmup, bouncePct: Math.max(1, Number(e.target.value) || 1) } })}
              style={{ width: 64, fontSize: "0.7rem", padding: "0.25rem 0.4rem" }}
              title="Auto-pause above this bounce rate"
            />
            <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>% bounce · </span>
            <input
              aria-label="Complaint threshold percent"
              className="input"
              type="number"
              min={1}
              step={0.1}
              value={cfg.emailWarmup.complaintPct}
              onChange={(e) => set({ emailWarmup: { ...cfg.emailWarmup, complaintPct: Math.max(0.1, Number(e.target.value) || 0.1) } })}
              style={{ width: 64, fontSize: "0.7rem", padding: "0.25rem 0.4rem" }}
              title="Auto-pause above this complaint rate"
            />
            <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>% complaint</span>
          </div>

          {/* §7.3.3 footer */}
          <SubHead>Footer (R6)</SubHead>
          <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
            <input
              id="channel-email-footer-name"
              className="input"
              value={cfg.emailFooter.businessName}
              placeholder="Business name"
              onChange={(e) => set({ emailFooter: { ...cfg.emailFooter, businessName: e.target.value } })}
              style={{ flex: 1, minWidth: 120, fontSize: "0.72rem", padding: "0.3rem 0.45rem" }}
            />
            <input
              id="channel-email-footer"
              className="input"
              value={cfg.emailFooter.address}
              placeholder="Postal address"
              onChange={(e) => set({ emailFooter: { ...cfg.emailFooter, address: e.target.value } })}
              style={{ flex: 2, minWidth: 160, fontSize: "0.72rem", padding: "0.3rem 0.45rem" }}
            />
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.72rem", color: "var(--text-secondary)", marginTop: "0.4rem", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={cfg.emailFooter.unsubscribe}
              onChange={(e) => set({ emailFooter: { ...cfg.emailFooter, unsubscribe: e.target.checked } })}
            />
            One-click unsubscribe header + visible link on every commercial email
          </label>
          <div style={{ display: "flex", gap: "0.45rem", alignItems: "center", marginTop: "0.5rem", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn-secondary"
              id="channel-email-test"
              style={{ fontSize: "0.68rem", padding: "0.3rem 0.65rem" }}
              onClick={() => runTest("email")}
            >
              Send test email
            </button>
            <span style={{ fontSize: "0.64rem", color: "var(--text-muted)" }}>
              Goes to you only · spam-score hint: {cfg.emailAuth.spf && cfg.emailAuth.dkim && cfg.emailAuth.dmarc ? "low (records verified)" : "high (auth incomplete)"}
            </span>
          </div>
        </>,
      )}

      {/* tools (R15) */}
      <div style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.7rem 0.75rem", background: "var(--bg-elevated)" }}>
        <div style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase", marginBottom: "0.5rem" }}>
          Tool integrations (R15)
        </div>
        <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className={`btn-${cfg.tools.calendar ? "primary" : "secondary"}`}
            id="tool-calendar"
            style={{ fontSize: "0.72rem", padding: "0.4rem 0.8rem" }}
            onClick={() => set({ tools: { ...cfg.tools, calendar: !cfg.tools.calendar } })}
          >
            {cfg.tools.calendar ? "✓" : "＋"} Calendar {cfg.tools.calendar ? "connected" : "(book_meeting needs this)"}
          </button>
          <button
            type="button"
            className={`btn-${cfg.tools.payment ? "primary" : "secondary"}`}
            id="tool-payment"
            style={{ fontSize: "0.72rem", padding: "0.4rem 0.8rem" }}
            onClick={() => set({ tools: { ...cfg.tools, payment: !cfg.tools.payment } })}
          >
            {cfg.tools.payment ? "✓" : "＋"} Payments {cfg.tools.payment ? "connected" : "(steps using {link} need this)"}
          </button>
        </div>
      </div>
    </div>
  );
}
