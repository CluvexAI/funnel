"use client";

import { useState } from "react";

export default function InboxPage() {
  const [activeView, setActiveView] = useState("mine");
  const views = ["Mine", "Unassigned", "All"];

  return (
    <>
      <div className="page-header animate-fade-up">
        <h1 className="page-title">Inbox</h1>
        <p className="page-subtitle">Unified messaging — WhatsApp, email, SMS, webchat</p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "280px 1fr", gap: "1rem", height: "calc(100vh - 200px)" }}>
        {/* Conversation list */}
        <div className="card animate-fade-up" style={{ padding: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
          <div style={{ padding: "0.875rem", borderBottom: "1px solid var(--border)" }}>
            <div className="cat-tabs" role="tablist">
              {views.map((v) => (
                <button
                  key={v}
                  className={`cat-tab${activeView === v.toLowerCase() ? " active" : ""}`}
                  onClick={() => setActiveView(v.toLowerCase())}
                  id={`inbox-view-${v.toLowerCase()}`}
                  style={{ fontSize: "0.72rem", padding: "0.3rem 0.625rem" }}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
          <div style={{ flex: 1, overflow: "auto", padding: "0.5rem" }}>
            <div
              style={{
                padding: "3rem 1rem",
                textAlign: "center",
                color: "var(--text-muted)",
                fontSize: "0.8rem",
              }}
            >
              <div style={{ fontSize: "2rem", marginBottom: "0.5rem" }}>💬</div>
              No conversations yet
            </div>
          </div>
        </div>

        {/* Compose area */}
        <div className="card animate-fade-up animate-delay-100" style={{ display: "flex", flexDirection: "column", padding: 0, overflow: "hidden" }}>
          <div style={{ padding: "1rem 1.25rem", borderBottom: "1px solid var(--border)", flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div style={{ textAlign: "center", color: "var(--text-muted)" }}>
              <div style={{ fontSize: "2.5rem", marginBottom: "0.75rem" }}>💬</div>
              <p style={{ fontSize: "0.875rem" }}>Select a conversation to reply, or</p>
              <button className="btn-primary" style={{ marginTop: "0.75rem", fontSize: "0.8rem" }} id="send-new-message-btn">
                Send a new message
              </button>
            </div>
          </div>
          <div style={{ padding: "0.875rem 1rem", borderTop: "1px solid var(--border)" }}>
            <div className="input" style={{ display: "flex", alignItems: "center", gap: "0.5rem", minHeight: "44px" }}>
              <span style={{ color: "var(--text-muted)", fontSize: "0.8rem", flex: 1 }}>Type a message…</span>
              <button className="btn-primary" style={{ fontSize: "0.75rem", padding: "0.375rem 0.75rem" }} id="send-message-btn">Send</button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
