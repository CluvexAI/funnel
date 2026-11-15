"use client";

import { useState } from "react";

interface IncomeCalculatorProps {
  heading?: string;
  defaultClients?: number;
  avgPricePerClient?: number;
  subtext?: string;
}

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export function OfferIncomeCalculator({
  heading = "How Fast Do You Get Your Money Back?",
  defaultClients = 4,
  avgPricePerClient = 25000,
  subtext,
}: IncomeCalculatorProps) {
  const [clients, setClients] = useState(defaultClients);

  const monthlyRevenue = clients * avgPricePerClient;
  const annualGross = monthlyRevenue * 12;

  return (
    <div
      style={{
        width: "100%",
        maxWidth: 620,
        margin: "2.5rem auto 1.5rem",
        padding: "1.75rem",
        background: "rgba(13, 20, 36, 0.75)",
        border: "1px solid rgba(59, 130, 246, 0.25)",
        borderRadius: 16,
        boxShadow: "0 20px 40px rgba(0, 0, 0, 0.4)",
        backdropFilter: "blur(12px)",
      }}
    >
      <div style={{ textAlign: "center", marginBottom: "1.5rem" }}>
        <span
          style={{
            fontSize: "0.68rem",
            fontWeight: 800,
            letterSpacing: "0.15em",
            color: "var(--blue-400, #60a5fa)",
            textTransform: "uppercase",
            display: "inline-block",
            marginBottom: 4,
          }}
        >
          FOR THE PLANNERS
        </span>
        <h3
          style={{
            fontSize: "1.25rem",
            fontWeight: 800,
            color: "#f8fafc",
            margin: 0,
            letterSpacing: "-0.01em",
          }}
        >
          How Fast Do You <span style={{ color: "#a3e635" }}>Get Your Money Back?</span>
        </h3>
      </div>

      <div style={{ marginBottom: "1.5rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
          <span style={{ fontSize: "0.78rem", fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", letterSpacing: "0.05em" }}>
            Clients / Month
          </span>
          <span style={{ fontSize: "1.1rem", fontWeight: 900, color: "#a3e635" }}>
            {clients} {clients === 1 ? "Client" : "Clients"}
          </span>
        </div>

        <input
          type="range"
          min={1}
          max={10}
          step={1}
          value={clients}
          onChange={(e) => setClients(Number(e.target.value))}
          style={{
            width: "100%",
            height: 6,
            borderRadius: 3,
            accentColor: "#a3e635",
            cursor: "pointer",
            background: "rgba(148, 163, 184, 0.2)",
          }}
        />
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.68rem", color: "#64748b", marginTop: 4 }}>
          <span>1 client</span>
          <span>5 clients</span>
          <span>10 clients</span>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.75rem", marginBottom: "1.25rem" }}>
        <div
          style={{
            background: "rgba(15, 23, 42, 0.8)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: 10,
            padding: "0.85rem 0.6rem",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: "1.15rem", fontWeight: 900, color: "#38bdf8" }}>{inr(monthlyRevenue)}</div>
          <div style={{ fontSize: "0.68rem", fontWeight: 600, color: "#94a3b8", marginTop: 2 }}>Monthly Revenue</div>
        </div>

        <div
          style={{
            background: "rgba(15, 23, 42, 0.8)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: 10,
            padding: "0.85rem 0.6rem",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: "1.15rem", fontWeight: 900, color: "#a3e635" }}>{inr(annualGross)}</div>
          <div style={{ fontSize: "0.68rem", fontWeight: 600, color: "#94a3b8", marginTop: 2 }}>12-Month Gross</div>
        </div>

        <div
          style={{
            background: "rgba(15, 23, 42, 0.8)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: 10,
            padding: "0.85rem 0.6rem",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: "1.15rem", fontWeight: 900, color: "#f87171" }}>Month 1</div>
          <div style={{ fontSize: "0.68rem", fontWeight: 600, color: "#94a3b8", marginTop: 2 }}>Break-Even</div>
        </div>
      </div>

      <p
        style={{
          fontSize: "0.8rem",
          color: "#cbd5e1",
          lineHeight: 1.5,
          textAlign: "center",
          margin: 0,
          background: "rgba(255, 255, 255, 0.03)",
          padding: "0.75rem",
          borderRadius: 8,
          border: "1px solid rgba(255, 255, 255, 0.05)",
        }}
      >
        {subtext ||
          `At ${clients} clients/mo charging an average of ₹${avgPricePerClient.toLocaleString("en-IN")}/mo you break even in Month 1 itself. Everything after is 100% pure profit.`}
      </p>
    </div>
  );
}
