"use client";

// Channels tab (§4.4 · §7) — connection lifecycle, verification, test sends,
// locked voice disclosure, email auth/footer, tool integrations (R3–R6, R15).

import { useRef, type ReactNode } from "react";
import { agentConfigOf, upsertAgentConfig, useAgentConfig } from "./store";
import { testSend } from "./agent";
import { DEFAULT_DISCLOSURE } from "./store";
import type { AgentConfig, ChannelConnectionStatus } from "./types";
import { Field, toast } from "./ui";

const STATUS_META: Record<ChannelConnectionStatus, { label: string; color: string }> = {
  not_connected: { label: "Not connected", color: "#6B7280" },
  connecting: { label: "Connecting…", color: "#0EA5E9" },
  pending_verification: { label: "Pending verification", color: "#F59E0B" },
  verified: { label: "Verified", color: "#22C55E" },
  active: { label: "Active", color: "#10B981" },
  degraded: { label: "Degraded", color: "#F59E0B" },
  failed: { label: "Failed", color: "#F43F5E" },
};

function StatusBadge({ status }: { status: ChannelConnectionStatus }) {
  const m = STATUS_META[status];
  return (
    <span className="badge" style={{ fontSize: "0.6rem", color: m.color, border: `1px solid ${m.color}66`, background: `${m.color}14` }}>
      ● {m.label}
    </span>
  );
}

export function ChannelsTab({ config, pipelineId }: { config: AgentConfig; pipelineId: string }) {
  const live = useAgentConfig(pipelineId);
  const cfg = live ?? config;
  const timers = useRef<number[]>([]);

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
      ...(key === "sms" ? { smsTemplatesApproved: false } : {}),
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
    toast(`Test ${key.toUpperCase()} sent to you only (sandbox)`, "success");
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
          border: `1px solid ${enabled ? "rgba(16,185,129,0.35)" : "var(--border)"}`,
          background: enabled ? "rgba(16,185,129,0.05)" : "var(--bg-elevated)",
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
            onClick={() =>
              set({
                channels: { ...cfg.channels, [key]: { ...cfg.channels[key], enabled: !enabled } },
                channelStatus: { ...cfg.channelStatus, [key]: !enabled ? (status === "not_connected" ? "not_connected" : status) : "not_connected" },
              })
            }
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
              <button type="button" className="btn-ghost" id={`channel-${key}-disconnect`} style={{ fontSize: "0.7rem", padding: "0.35rem 0.6rem", color: "#F43F5E" }} onClick={() => disconnect(key)}>
                Disconnect
              </button>
            </>
          )}
          <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>{identityLabel}</span>
        </div>
        {extra}
      </div>
    );
  };

  return (
    <div>
      <div style={{ fontWeight: 800, color: "var(--text-primary)", marginBottom: "0.3rem" }}>Channels</div>
      <div style={{ fontSize: "0.76rem", color: "var(--text-muted)", marginBottom: "0.9rem" }}>
        Connection lifecycle per §7.4 — connect → verify → active. The gate only sends on enabled, verified channels (R3).
      </div>

      {card("SMS", "sms", "A2P sender", cfg.channels.sms.senderId, (v) => set({ channels: { ...cfg.channels, sms: { ...cfg.channels.sms, senderId: v } } }), "Sender ID e.g. CLUVEX",
        <div style={{ display: "flex", gap: "0.45rem", alignItems: "center", marginTop: "0.55rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn-secondary"
            id="channel-sms-approve-templates"
            style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem", opacity: cfg.smsTemplatesApproved ? 0.55 : 1 }}
            disabled={cfg.smsTemplatesApproved}
            onClick={() => {
              if (!cfg.channels.sms.senderId.trim()) {
                toast("Set a sender ID first", "warn");
                return;
              }
              set({ smsTemplatesApproved: true });
              toast("A2P/DLT templates approved (simulated)", "success");
            }}
          >
            {cfg.smsTemplatesApproved ? "✓ Templates approved" : "Approve templates (A2P)"}
          </button>
          <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>R5 · required to launch with SMS on</span>
        </div>,
      )}

      {card("Voice", "voice", "Calling number", cfg.channels.voice.number, (v) => set({ channels: { ...cfg.channels, voice: { ...cfg.channels.voice, number: v } } }), "e.g. +91 80 4000 1111",
        <div style={{ marginTop: "0.6rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", marginBottom: "0.3rem" }}>
            <span style={{ fontSize: "0.66rem", fontWeight: 800, color: "var(--text-label)", textTransform: "uppercase" }}>Voice disclosure (R4 — locked template)</span>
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
        </div>,
      )}

      {card("Email", "email", "From address", cfg.channels.email.from, (v) => set({ channels: { ...cfg.channels, email: { ...cfg.channels.email, from: v } } }), "sales@yourdomain.com",
        <div style={{ marginTop: "0.55rem", display: "flex", flexDirection: "column", gap: "0.45rem" }}>
          <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className="btn-secondary"
              id="channel-email-dns-check"
              style={{ fontSize: "0.7rem", padding: "0.3rem 0.65rem" }}
              onClick={() => {
                if (!/^\S+@\S+\.\S+$/.test(cfg.channels.email.from.trim())) {
                  toast("Enter a valid from-address first", "warn");
                  return;
                }
                set({ emailAuth: { spf: true, dkim: true, dmarc: true } });
                toast("SPF · DKIM · DMARC found (simulated DNS check)", "success");
              }}
            >
              Run DNS check
            </button>
            <span style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
              SPF {cfg.emailAuth.spf ? "✓" : "✗"} · DKIM {cfg.emailAuth.dkim ? "✓" : "✗"} · DMARC {cfg.emailAuth.dmarc ? "✓" : "✗"} (R6)
            </span>
          </div>
          <Field label="Footer address (R6)" htmlFor="channel-email-footer">
            <input
              id="channel-email-footer"
              className="input"
              value={cfg.emailFooter.address}
              placeholder="Business postal address for the email footer"
              onChange={(e) => set({ emailFooter: { ...cfg.emailFooter, address: e.target.value } })}
              style={{ fontSize: "0.74rem" }}
            />
          </Field>
          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.74rem", color: "var(--text-secondary)", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={cfg.emailFooter.unsubscribe}
              onChange={(e) => set({ emailFooter: { ...cfg.emailFooter, unsubscribe: e.target.checked } })}
            />
            Append an unsubscribe link to every commercial email
          </label>
        </div>,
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
