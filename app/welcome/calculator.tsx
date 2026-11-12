"use client";

import { useState } from "react";
import Link from "next/link";

const PER_CLIENT = 30000;
const PRESETS: { clients: number; label: string }[] = [
  { clients: 3, label: "[03] Starter" },
  { clients: 7, label: "[07] Part-Time" },
  { clients: 10, label: "[10] Scale Target (₹3L/yr)" },
  { clients: 25, label: "[25] Mega Agency" },
];
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** Yield simulator: ₹30,000 a year per active retainer, shown yearly and monthly. */
export default function Calculator() {
  const [clients, setClients] = useState(10);
  const yearly = clients * PER_CLIENT;
  const monthly = Math.round(yearly / 12);
  return (
    <section className="lp-glow rounded-xl p-6 sm:p-10 border border-terminal-border shadow-2xl" id="calculator">
      <div className="text-center max-w-xl mx-auto space-y-2 mb-8">
        <div className="inline-block px-3 py-0.5 rounded bg-cyber-green/10 border border-cyber-green/30 font-mono text-[10px] text-cyber-green tracking-widest uppercase">YIELD_SIMULATION_ENGINE</div>
        <h2 className="font-display text-2xl sm:text-3xl font-black uppercase text-white tracking-tight">CALCULATE PREDICTABLE AGENCY APY</h2>
        <p className="font-jakarta text-xs sm:text-sm text-slate-400">Based on standard partner baseline retainer of ₹30,000/year per client.</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2 mb-8 font-mono text-xs">
        {PRESETS.map((p) => {
          const on = clients === p.clients;
          return (
            <button
              key={p.clients}
              type="button"
              onClick={() => setClients(p.clients)}
              className={`px-3 py-1.5 rounded border transition-all ${on ? "border-cyber-green bg-cyber-green/10 text-cyber-green font-bold shadow-neon-green" : "border-slate-700 bg-slate-900/60 text-slate-300 hover:border-cyber-cyan"}`}
            >
              {p.label}
            </button>
          );
        })}
      </div>
      <div className="bg-black/60 border border-slate-800 p-5 rounded-lg mb-8 max-w-2xl mx-auto">
        <div className="flex justify-between items-center mb-3 font-mono text-xs">
          <span className="text-slate-400 uppercase">ACTIVE CLOSED RETAINERS:</span>
          <span className="text-cyber-green font-bold text-base px-2 py-0.5 rounded bg-cyber-green/10 border border-cyber-green/30">{clients} {clients === 1 ? "Client" : "Clients"}</span>
        </div>
        <input
          className="w-full h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyber-green"
          type="range"
          min={1}
          max={40}
          value={clients}
          onChange={(e) => setClients(Number(e.target.value))}
          aria-label="Number of active closed retainers"
        />
        <div className="flex justify-between font-mono text-[10px] text-slate-500 mt-2">
          <span>01 CLIENT (BREAK-EVEN)</span>
          <span>20 CLIENTS</span>
          <span>40 CLIENTS (MAX NODE)</span>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-3xl mx-auto font-mono text-center mb-8">
        <div className="bg-black/50 border border-slate-800 p-4 rounded-lg">
          <div className="text-[10px] uppercase text-slate-400 mb-1">ANNUAL GROSS ANNUITY</div>
          <div className="text-2xl sm:text-3xl font-display font-black text-cyber-cyan">{inr(yearly)}</div>
          <div className="text-[10px] text-slate-500 mt-1 font-jakarta">Retained YoY Without Re-pitching</div>
        </div>
        <div className="bg-black/70 border border-cyber-green/40 p-4 rounded-lg shadow-neon-green">
          <div className="text-[10px] uppercase text-cyber-green mb-1 font-bold">MONTHLY PASSIVE STREAM</div>
          <div className="text-2xl sm:text-3xl font-display font-black text-white">{inr(monthly)}</div>
          <div className="text-[10px] text-cyber-green/80 mt-1 font-jakarta">Direct Automatic Bank Deposit</div>
        </div>
        <div className="bg-black/50 border border-slate-800 p-4 rounded-lg flex flex-col justify-center">
          <div className="text-[10px] uppercase text-slate-400 mb-1">PROFIT COEFFICIENT</div>
          <div className="text-base font-bold text-cyber-green flex items-center justify-center gap-1">
            <span className="material-symbols-outlined text-[16px]">verified</span>
            <span>96.7% NET MARGIN</span>
          </div>
          <div className="text-[10px] text-slate-500 mt-1 font-jakarta">1 Client Recovers Entire Yearly Cost</div>
        </div>
      </div>
      <div className="text-center">
        <Link className="inline-flex items-center gap-2 px-8 py-3.5 rounded font-mono text-xs uppercase tracking-widest font-extrabold bg-cyber-green text-black hover:bg-emerald-300 shadow-neon-green transition-all" href="/signup">
          <span>Lock In Pin-Code &amp; Claim Nodes →</span>
        </Link>
      </div>
    </section>
  );
}
