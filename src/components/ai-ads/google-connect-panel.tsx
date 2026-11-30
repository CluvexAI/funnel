// AI Ads Portal — Google connect setup panel: shown after Google's own "Choose an
// account" dialog succeeds. Matches the product spec: a "Select a Google ads
// account" popup with a single dropdown of the Google Ads accounts discovered live
// via ListAccessibleCustomers (posted back by the OAuth callback) and a "How to
// create a Google Ads account?" help link. Picking an account and confirming
// commits the connection to the console store. No fixtures, no mocks.

"use client";

import { useEffect, useRef, useState } from "react";
import { connectPlatform } from "./store";
import { formatCustomerId } from "@/lib/google/logic";
import type { GoogleAuthSession, GoogleCustomer } from "./google-auth";
import { Modal } from "@/components/pipeline/ui";

const CREATE_ACCOUNT_HELP = "https://support.google.com/google-ads/answer/6365055";

/** The official multicolour Google "G" logo (brand guidelines). */
export function GoogleGLogo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path fill="var(--brand-google-red)" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="var(--brand-google-blue)" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="var(--brand-google-yellow)" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="var(--brand-google-green)" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export interface GoogleConnectSummary {
  /** The connected Gmail address. */
  email: string;
  name: string;
  /** Names of the chosen Google Ads accounts. */
  accountNames: string[];
  /** Store account ids created by the commit — exact, no positional mapping. */
  storeAccountIds: string[];
}

function customerLabel(c: GoogleCustomer, email: string): string {
  return c.descriptiveName || email || `Google Ads ${formatCustomerId(c.customerId)}`;
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
      style={{ flexShrink: 0, transform: open ? "rotate(180deg)" : "none", transition: "transform 0.15s ease" }}
    >
      <path d="M5 8l5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function GoogleConnectPanel({
  session,
  onClose,
  onConnected,
}: {
  session: GoogleAuthSession;
  onClose: () => void;
  onConnected: (summary: GoogleConnectSummary) => void;
}) {
  const { googleUser, customers } = session;
  const [selectedId, setSelectedId] = useState<string>(customers[0]?.customerId ?? "");
  const [open, setOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  // Close the account dropdown on outside click (Escape is handled on the
  // container below so it only dismisses the list, not the whole popup).
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  const chosen = customers.find((c) => c.customerId === selectedId) ?? null;

  const commit = () => {
    if (!chosen) return;
    const storeAccountIds = connectPlatform({
      platform: "google",
      authType: "user_oauth",
      readOnly: false,
      displayName: googleUser.email,
      selected: [
        {
          externalId: chosen.customerId,
          name: customerLabel(chosen, googleUser.email),
          currency: chosen.currencyCode,
        },
      ],
    });
    onConnected({
      email: googleUser.email,
      name: googleUser.name,
      accountNames: [customerLabel(chosen, googleUser.email)],
      storeAccountIds,
    });
  };

  return (
    <Modal
      id="ads-google-connect-panel"
      title="Select a Google ads account"
      subtitle="Choose the Google Ads account this portal may access"
      onClose={onClose}
      width={520}
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>Cancel</button>
          <button
            className="btn-primary"
            id="ads-google-connect-confirm"
            disabled={!chosen}
            onClick={commit}
          >
            Connect
          </button>
        </>
      }
    >
      <div style={{ display: "grid", gap: "1rem" }}>
        {/* heading row — spec copy + the Google help link */}
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "0.75rem" }}>
          <div style={{ fontSize: "0.82rem", fontWeight: 800, color: "var(--text-primary)" }}>
            Select a Google ads account
          </div>
          <a
            href={CREATE_ACCOUNT_HELP}
            target="_blank"
            rel="noopener noreferrer"
            style={{ fontSize: "0.74rem", fontWeight: 700, color: "var(--blue-600)", whiteSpace: "nowrap" }}
          >
            How to create a Google ads account?
          </a>
        </div>

        {/* account dropdown */}
        <div
          ref={dropdownRef}
          style={{ position: "relative" }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && open) {
              e.stopPropagation();
              setOpen(false);
            }
          }}
        >
          <button
            type="button"
            id="ads-google-account-select"
            className="input"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-label="Select a Google ads account"
            onClick={() => setOpen((o) => !o)}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.5rem",
              padding: "0.6rem 0.85rem",
              fontSize: "0.85rem",
              cursor: "pointer",
              color: "var(--text-primary)",
            }}
          >
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {chosen ? customerLabel(chosen, googleUser.email) : "No Google Ads account found"}
            </span>
            <Chevron open={open} />
          </button>

          {open ? (
            <ul
              role="listbox"
              id="ads-google-account-listbox"
              aria-label="Google Ads accounts"
              style={{
                position: "absolute",
                zIndex: 40,
                top: "calc(100% + 4px)",
                left: 0,
                right: 0,
                margin: 0,
                padding: "0.3rem",
                listStyle: "none",
                background: "var(--bg-elevated)",
                border: "1px solid var(--border)",
                borderRadius: 12,
                boxShadow: "0 16px 40px color-mix(in srgb, var(--black) 45%, transparent)",
                maxHeight: 280,
                overflowY: "auto",
              }}
            >
              {customers.length === 0 ? (
                <li
                  id="ads-google-account-empty"
                  style={{ padding: "0.75rem 0.75rem", fontSize: "0.76rem", color: "var(--text-muted)", lineHeight: 1.6 }}
                >
                  No Google Ads account is accessible to {googleUser.email} yet. Create one (or ask a
                  manager for access) with the link above, then reconnect.
                </li>
              ) : null}
              {customers.map((c) => {
                const active = c.customerId === selectedId;
                return (
                  <li key={c.customerId} role="option" aria-selected={active}>
                    <button
                      type="button"
                      id={`ads-google-account-option-${c.customerId}`}
                      onClick={() => {
                        setSelectedId(c.customerId);
                        setOpen(false);
                      }}
                      style={{
                        width: "100%",
                        textAlign: "left",
                        display: "flex",
                        flexDirection: "column",
                        gap: "0.15rem",
                        padding: "0.6rem 0.75rem",
                        borderRadius: 8,
                        border: "none",
                        background: active ? "var(--accent-glow)" : "transparent",
                        cursor: "pointer",
                      }}
                    >
                      <span style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--text-primary)" }}>
                        {customerLabel(c, googleUser.email)}
                      </span>
                      <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
                        {formatCustomerId(c.customerId)}
                        {c.currencyCode ? ` · ${c.currencyCode}` : ""}
                        {c.timeZone ? ` · ${c.timeZone}` : ""}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>

        {/* selected account + identity caption */}
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", color: "var(--text-muted)", fontSize: "0.72rem", lineHeight: 1.6 }}>
          <GoogleGLogo size={16} />
          <div>
            Connected as <strong style={{ color: "var(--text-secondary)" }}>{googleUser.email}</strong>
            {chosen ? ` · ${formatCustomerId(chosen.customerId)}` : ""}
            {chosen?.currencyCode ? ` · ${chosen.currencyCode}` : ""}
            {chosen?.timeZone ? ` · ${chosen.timeZone}` : ""}
            {" — "}discovered live via ListAccessibleCustomers. Manage access anytime in your Google account settings.
            {session.customersError ? (
              <div style={{ color: "var(--red-400)", marginTop: "0.25rem" }}>
                Account discovery failed: {session.customersError}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </Modal>
  );
}
