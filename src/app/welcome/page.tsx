/* eslint-disable @next/next/no-img-element -- remote partner portraits, no next/image domain config */
// Public front page of the reselling program. Signed-out visitors see it at "/" (proxy.ts rewrites there) and it is
// reachable directly at /welcome. "Login" opens the reseller sign-in (/reseller/login); every "apply" call to action
// goes to the signup funnel (/signup). The earnings calculator is the only interactive part (./calculator.tsx).

import type { Metadata } from "next";
import Link from "next/link";
import Calculator from "./calculator";
import "./landing.css";

export const metadata: Metadata = {
  title: "CLUVEX OS | Turnkey AI Agency Platform",
  description: "Launch your AI digital agency in India. Zero code, zero infrastructure. Retain ₹30,000 to ₹1,00,000 a year per active retainer.",
};

const FONTS = "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@300;400;500;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700;800;900&display=swap";
const ICONS = "https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=swap";

export default function WelcomePage() {
  return (
    <div className="lp-root text-slate-200 font-jakarta antialiased min-h-screen selection:bg-cyber-cyan selection:text-black">
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link rel="stylesheet" href={FONTS} precedence="default" />
      <link rel="stylesheet" href={ICONS} precedence="default" />
<aside className="bg-black/90 border-b border-terminal-border/80 px-4 py-1.5 text-xs font-mono tracking-wider backdrop-blur-md sticky top-0 z-50">
<div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
<div className="flex items-center gap-2 overflow-hidden text-ellipsis whitespace-nowrap">
<span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-cyber-green/10 text-cyber-green text-[10px] font-bold border border-cyber-green/30 tracking-widest">
<span className="w-1.5 h-1.5 rounded-full bg-cyber-green animate-ping"></span>
        LIVE FEED
      </span>
<span className="text-slate-400 text-[11px] sm:text-xs">
<span className="text-cyber-cyan">SYS_ALERT:</span> BATCH 04 ADMISSIONS ACTIVE // 14 AGENCY PROTOCOL LICENSES REMAINING IN TERRITORY POOL
      </span>
</div>
<div className="hidden sm:flex items-center gap-4 text-[11px] text-slate-400 shrink-0">
<span>SERVER: <span className="text-cyber-green">ONLINE [99.98%]</span></span>
<Link className="text-cyber-cyan hover:text-white transition-colors underline font-mono flex items-center gap-1" href="#calculator">
<span>RUN_CALC</span>
<span className="material-symbols-outlined text-[13px]">arrow_outward</span>
</Link>
</div>
</div>
</aside>

<header className="sticky top-7 z-40 px-3 sm:px-6 py-2.5 max-w-6xl mx-auto">
<div className="lp-glow backdrop-blur-xl px-4 py-2 flex items-center justify-between rounded-lg border border-terminal-border/90">

<Link className="flex items-center gap-2.5 group" href="#">
<div className="w-7 h-7 bg-cyber-cyan/10 border border-cyber-cyan text-cyber-cyan flex items-center justify-center font-mono font-black text-sm rounded shadow-[0_0_12px_rgba(0,240,255,0.4)] group-hover:bg-cyber-cyan group-hover:text-black transition-all">
        C
      </div>
<div className="flex flex-col">
<span className="font-display font-black tracking-widest uppercase text-sm text-white flex items-center gap-1.5">
          CLUVEX<span className="text-cyber-cyan text-xs font-mono font-normal">//OS</span>
</span>
</div>
</Link>

<nav className="hidden md:flex items-center space-x-1 lg:space-x-2 font-mono text-[11px] tracking-widest uppercase text-slate-400">
<Link className="px-2.5 py-1 rounded hover:text-cyber-cyan hover:bg-slate-800/50 transition-colors" href="#why-cluvex">System</Link>
<Link className="px-2.5 py-1 rounded hover:text-cyber-cyan hover:bg-slate-800/50 transition-colors" href="#how-it-works">Flow</Link>
<Link className="px-2.5 py-1 rounded hover:text-cyber-cyan hover:bg-slate-800/50 transition-colors" href="#calculator">Yield</Link>
<Link className="px-2.5 py-1 rounded hover:text-cyber-cyan hover:bg-slate-800/50 transition-colors" href="#toolkit">Stack</Link>
<Link className="px-2.5 py-1 rounded hover:text-cyber-cyan hover:bg-slate-800/50 transition-colors" href="#dossiers">Logs</Link>
<Link className="px-2.5 py-1 rounded hover:text-cyber-cyan hover:bg-slate-800/50 transition-colors" href="#faq">Docs</Link>
</nav>

<div className="flex items-center gap-2">
<Link className="hidden sm:inline-flex px-3 py-1 font-mono text-[11px] tracking-wider uppercase text-slate-300 hover:text-white border border-slate-700/80 hover:border-slate-500 rounded transition-colors" href="/reseller/login">
        Login
      </Link>
<Link className="relative group overflow-hidden px-3.5 py-1.5 font-mono text-[11px] tracking-widest uppercase font-bold text-black bg-cyber-green hover:bg-emerald-300 rounded shadow-neon-green transition-all flex items-center gap-1.5" href="/signup">
<span>Deploy</span>
<span className="material-symbols-outlined text-[14px]">terminal</span>
</Link>
</div>
</div>
</header>
<main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-20 space-y-24">

<section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center pt-4">
<div className="lg:col-span-7 flex flex-col items-start text-left">

<div className="inline-flex items-center gap-2 px-2.5 py-1 rounded border border-cyber-cyan/30 bg-cyber-cyan/5 font-mono text-[11px] tracking-widest text-cyber-cyan uppercase mb-5">
<span className="w-1.5 h-1.5 rounded-full bg-cyber-cyan animate-pulse"></span>
<span>PROTOCOL: INDIA TURNKEY AI AGENCY SUITE</span>
</div>

<h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-black uppercase text-white tracking-tight leading-none mb-6">
        LAUNCH YOUR <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyber-cyan via-white to-cyber-green">AI DIGITAL AGENCY.</span> ZERO CODE. ZERO INFRA.
      </h1>

<p className="font-jakarta text-slate-300 text-base sm:text-lg mb-8 max-w-xl leading-relaxed">
        Distribute India's premier AI enterprise automation suite to local businesses. Retain <span className="text-cyber-green font-mono font-bold">₹30,000 to ₹1,00,000/yr</span> per active retainer. We supply the deployed software, objection scripts, and qualified business pipelines.
      </p>

<div className="flex flex-wrap items-center gap-4 w-full sm:w-auto mb-10">
<Link className="px-6 py-3.5 rounded font-mono text-xs tracking-wider uppercase font-extrabold bg-cyber-green text-black hover:bg-emerald-300 shadow-neon-green flex items-center justify-center gap-2 transition-all transform hover:-translate-y-0.5" href="/signup">
<span className="material-symbols-outlined text-[18px]">key</span>
<span>Claim Agency License [₹999/mo]</span>
</Link>
<Link className="px-6 py-3.5 rounded font-mono text-xs tracking-wider uppercase font-bold text-cyber-cyan bg-terminal-card border border-cyber-cyan/40 hover:border-cyber-cyan hover:bg-slate-800/80 flex items-center justify-center gap-2 transition-all" href="#how-it-works">
<span className="material-symbols-outlined text-[18px]">play_arrow</span>
<span>Run 3-Min Protocol Demo</span>
</Link>
</div>

<div className="w-full lp-glow p-3.5 rounded-lg border border-terminal-border flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
<div className="flex items-center gap-2">
<span className="text-cyber-green">●</span>
<span className="text-slate-400">PARTNERS:</span>
<span className="text-white font-bold">200+ Nodes Live</span>
</div>
<div className="flex items-center gap-2">
<span className="text-cyber-cyan">●</span>
<span className="text-slate-400">TERRITORIES:</span>
<span className="text-white font-bold">45+ Indian Cities</span>
</div>
<div className="flex items-center gap-2">
<span className="text-cyber-amber">●</span>
<span className="text-slate-400">VOLUME:</span>
<span className="text-cyber-green font-bold">₹2.4 Cr+ Payouts</span>
</div>
</div>
</div>

<div className="lg:col-span-5 relative">
<div className="lp-glow rounded-xl p-5 border border-cyber-cyan/30 shadow-hud-glow lp-scanline">

<div className="flex items-center justify-between border-b border-terminal-border pb-3 mb-4 font-mono text-[11px]">
<div className="flex items-center gap-1.5">
<span className="w-2.5 h-2.5 rounded-full bg-cyber-danger/80"></span>
<span className="w-2.5 h-2.5 rounded-full bg-cyber-amber/80"></span>
<span className="w-2.5 h-2.5 rounded-full bg-cyber-green/80"></span>
<span className="ml-2 text-slate-400">NODE_SESSION://CLV-PARTNER-4.2</span>
</div>
<span className="text-cyber-green font-bold flex items-center gap-1">
<span className="w-1.5 h-1.5 rounded-full bg-cyber-green animate-ping"></span>
            SYNCED
          </span>
</div>

<div className="space-y-3 font-mono">

<div className="bg-black/60 border border-terminal-border p-3.5 rounded">
<div className="flex justify-between items-center text-[10px] uppercase text-slate-400 mb-1">
<span>ACTIVE MONTHLY RETAINERS</span>
<span className="text-cyber-green font-bold">+34.8% MOM</span>
</div>
<div className="text-3xl font-display font-black text-white tracking-tight flex items-baseline gap-1">
              ₹1,45,000 <span className="text-xs text-slate-400 font-mono font-normal">/month</span>
</div>
</div>

<div className="grid grid-cols-2 gap-2.5">
<div className="bg-black/40 border border-slate-800 p-2.5 rounded">
<span className="text-[9px] uppercase tracking-wider text-slate-400 block mb-1">NEW_RETAINER</span>
<div className="text-cyber-cyan font-bold text-sm">₹35,000/yr</div>
<div className="text-[10px] text-slate-400 truncate">Dr. Sharma Dental</div>
</div>
<div className="bg-black/40 border border-slate-800 p-2.5 rounded">
<span className="text-[9px] uppercase tracking-wider text-slate-400 block mb-1">AUTOMATION_SYS</span>
<div className="text-cyber-green font-bold text-sm">WhatsApp + Voice</div>
<div className="text-[10px] text-slate-400 truncate">Bot Dispatch 100%</div>
</div>
</div>

<div className="bg-slate-950/80 border border-cyber-cyan/20 p-3 rounded flex items-center justify-between">
<div>
<div className="text-[9px] uppercase tracking-wider text-slate-400">INSTANT UPI LIQUIDITY</div>
<div className="text-xl font-bold font-mono text-cyber-green">₹87,500.00</div>
<div className="text-[9px] text-slate-500">ID: #CLV-782 • HDFC AUTO_ROUTER</div>
</div>
<button className="px-3 py-1 bg-cyber-cyan/10 hover:bg-cyber-cyan text-cyber-cyan hover:text-black border border-cyber-cyan/50 text-[10px] font-bold uppercase tracking-widest rounded transition-all">
              Withdraw
            </button>
</div>

<div className="bg-cyber-green/10 border border-cyber-green/30 px-3 py-2 rounded flex items-center justify-between text-[11px]">
<div className="flex items-center gap-2 text-cyber-green">
<span className="material-symbols-outlined text-[16px] animate-bounce">radar</span>
<span>INBOUND MSME LEAD: PUNE_HUB</span>
</div>
<Link className="text-cyber-green font-bold underline hover:text-white text-[10px] uppercase tracking-widest" href="/signup">Accept Lead</Link>
</div>
</div>
</div>
</div>
</section>

<section className="space-y-8" id="why-cluvex">
<div className="text-center max-w-xl mx-auto space-y-2">
<div className="inline-block px-3 py-1 rounded bg-slate-900 border border-slate-700 font-mono text-[11px] text-cyber-cyan tracking-widest uppercase">
        ARCHITECTED FOR HUMANS
      </div>
<h2 className="font-display text-2xl sm:text-3xl font-black uppercase text-white tracking-tight">
        SYSTEM SPECS // ZERO OPERATIONAL DRAG
      </h2>
<p className="font-jakarta text-xs sm:text-sm text-slate-400">
        Run an autonomous enterprise service without engineering overhead or capital expenditures.
      </p>
</div>

<div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 font-mono text-xs">
<div className="lp-glow p-4 rounded border border-terminal-border hover:border-cyber-cyan transition-colors flex items-center gap-2.5">
<span className="w-1.5 h-1.5 rounded-full bg-cyber-green shrink-0"></span>
<span className="font-bold text-slate-200 tracking-wider">100% WORK FROM HOME</span>
</div>
<div className="lp-glow p-4 rounded border border-terminal-border hover:border-cyber-cyan transition-colors flex items-center gap-2.5">
<span className="w-1.5 h-1.5 rounded-full bg-cyber-green shrink-0"></span>
<span className="font-bold text-slate-200 tracking-wider">NO PRODUCT TO BUILD</span>
</div>
<div className="lp-glow p-4 rounded border border-terminal-border hover:border-cyber-cyan transition-colors flex items-center gap-2.5">
<span className="w-1.5 h-1.5 rounded-full bg-cyber-green shrink-0"></span>
<span className="font-bold text-slate-200 tracking-wider">NO CODING REQUIRED</span>
</div>
<div className="lp-glow p-4 rounded border border-terminal-border hover:border-cyber-cyan transition-colors flex items-center gap-2.5">
<span className="w-1.5 h-1.5 rounded-full bg-cyber-green shrink-0"></span>
<span className="font-bold text-slate-200 tracking-wider">ZERO OFFICE OR TEAM</span>
</div>
<div className="lp-glow p-4 rounded border border-terminal-border hover:border-cyber-cyan transition-colors flex items-center gap-2.5">
<span className="w-1.5 h-1.5 rounded-full bg-cyber-cyan shrink-0"></span>
<span className="font-bold text-slate-200 tracking-wider">RECURRING ANNUITY</span>
</div>
<div className="lp-glow p-4 rounded border border-terminal-border hover:border-cyber-cyan transition-colors flex items-center gap-2.5">
<span className="w-1.5 h-1.5 rounded-full bg-cyber-cyan shrink-0"></span>
<span className="font-bold text-slate-200 tracking-wider">PRE-RECORDED SCRIPTS</span>
</div>
<div className="lp-glow p-4 rounded border border-terminal-border hover:border-cyber-cyan transition-colors flex items-center gap-2.5">
<span className="w-1.5 h-1.5 rounded-full bg-cyber-cyan shrink-0"></span>
<span className="font-bold text-slate-200 tracking-wider">MASTERY ACADEMY</span>
</div>
<div className="lp-glow p-4 rounded border border-terminal-border hover:border-cyber-cyan transition-colors flex items-center gap-2.5">
<span className="w-1.5 h-1.5 rounded-full bg-cyber-cyan shrink-0"></span>
<span className="font-bold text-slate-200 tracking-wider">200+ NODES VERIFIED</span>
</div>
</div>
</section>

<section className="space-y-6">
<div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch font-mono">

<div className="bg-black/60 border border-cyber-danger/30 rounded-xl p-6 sm:p-8 flex flex-col justify-between relative overflow-hidden">
<div className="absolute -right-8 -top-8 w-32 h-32 bg-cyber-danger/5 rounded-full blur-2xl pointer-events-none"></div>
<div>
<div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-cyber-danger/10 border border-cyber-danger/30 text-cyber-danger text-[10px] tracking-widest uppercase mb-4">
<span>ERR_STACK_LEGACY</span>
</div>
<h3 className="font-display text-xl sm:text-2xl font-black text-white uppercase mb-6 tracking-tight">
            WHY MOST FREELANCERS FAIL ONLINE
          </h3>
<div className="space-y-3 font-jakarta text-sm">
<div className="bg-slate-900/60 border border-slate-800 p-3.5 rounded flex items-center gap-3">
<span className="font-mono text-cyber-danger font-black shrink-0">[✕]</span>
<span className="text-slate-300">Zero playbook on starting an online business from scratch</span>
</div>
<div className="bg-slate-900/60 border border-slate-800 p-3.5 rounded flex items-center gap-3">
<span className="font-mono text-cyber-danger font-black shrink-0">[✕]</span>
<span className="text-slate-300">Volatile gig income that crashes back to zero every month</span>
</div>
<div className="bg-slate-900/60 border border-slate-800 p-3.5 rounded flex items-center gap-3">
<span className="font-mono text-cyber-danger font-black shrink-0">[✕]</span>
<span className="text-slate-300">Requires complex dev stacks and continuous software maintenance</span>
</div>
<div className="bg-slate-900/60 border border-slate-800 p-3.5 rounded flex items-center gap-3">
<span className="font-mono text-cyber-danger font-black shrink-0">[✕]</span>
<span className="text-slate-300">Zero capital to fund multi-lakh engineering builds</span>
</div>
<div className="bg-slate-900/60 border border-slate-800 p-3.5 rounded flex items-center gap-3">
<span className="font-mono text-cyber-danger font-black shrink-0">[✕]</span>
<span className="text-slate-300">Locked in 9-to-5 job without spare bandwidth for full delivery</span>
</div>
</div>
</div>
<div className="mt-6 pt-4 border-t border-slate-800/80 font-mono text-[11px] text-slate-500">
          STATUS: 93% abandonment rate recorded within 60 days on legacy agency models.
        </div>
</div>

<div className="lp-green-box rounded-xl p-6 sm:p-8 flex flex-col justify-between relative overflow-hidden">
<div className="absolute -right-8 -top-8 w-32 h-32 bg-cyber-green/10 rounded-full blur-2xl pointer-events-none"></div>
<div>
<div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-cyber-green/20 border border-cyber-green/40 text-cyber-green text-[10px] tracking-widest uppercase mb-4">
<span>SYS_PATCH_RESOLVED</span>
</div>
<h3 className="font-display text-xl sm:text-2xl font-black text-white uppercase mb-6 tracking-tight">
            CLUVEX AUTOMATES THE ENTIRE STACK
          </h3>
<div className="space-y-3 font-jakarta text-sm">
<div className="bg-black/70 border border-cyber-green/30 p-3.5 rounded flex items-center gap-3">
<span className="font-mono text-cyber-green font-black shrink-0">[✓]</span>
<span className="text-white font-medium">Turnkey, ready-to-sell enterprise AI automation platform</span>
</div>
<div className="bg-black/70 border border-cyber-green/30 p-3.5 rounded flex items-center gap-3">
<span className="font-mono text-cyber-green font-black shrink-0">[✓]</span>
<span className="text-white font-medium">No prior technical background or coding capabilities needed</span>
</div>
<div className="bg-black/70 border border-cyber-green/30 p-3.5 rounded flex items-center gap-3">
<span className="font-mono text-cyber-green font-black shrink-0">[✓]</span>
<span className="text-white font-medium">Collect ₹30,000 per client yearly — automatic recurring cashflow</span>
</div>
<div className="bg-black/70 border border-cyber-green/30 p-3.5 rounded flex items-center gap-3">
<span className="font-mono text-cyber-green font-black shrink-0">[✓]</span>
<span className="text-white font-medium">Complete closing scripts, WhatsApp decks &amp; live escalation team</span>
</div>
<div className="bg-black/70 border border-cyber-green/30 p-3.5 rounded flex items-center gap-3">
<span className="font-mono text-cyber-green font-black shrink-0">[✓]</span>
<span className="text-white font-medium">200+ nationwide partners operational from residential locations</span>
</div>
</div>
</div>
<div className="mt-6 pt-4 border-t border-cyber-green/20 flex items-center justify-between font-mono text-[11px]">
<span className="text-cyber-green uppercase tracking-wider">DEPLOYMENT: IMMEDIATE</span>
<Link className="text-white hover:text-cyber-cyan underline font-bold tracking-widest uppercase flex items-center gap-1" href="/signup">
            Claim Territory →
          </Link>
</div>
</div>
</div>
</section>

<section className="space-y-10" id="how-it-works">
<div className="text-center max-w-xl mx-auto space-y-2">
<div className="inline-block px-3 py-1 rounded bg-slate-900 border border-cyber-green/40 font-mono text-[11px] text-cyber-green tracking-widest uppercase">
        3-STEP SEQUENCE TO ₹1 LAKH/MO
      </div>
<h2 className="font-display text-2xl sm:text-3xl font-black uppercase text-white tracking-tight">
        EARNING PROTOCOL FLOW
      </h2>
</div>
<div className="grid grid-cols-1 md:grid-cols-3 gap-6 font-mono">

<div className="lp-glow p-6 rounded-xl border border-terminal-border flex flex-col justify-between hover:border-cyber-cyan transition-all">
<div>
<div className="text-4xl font-display font-black text-slate-600 mb-4 tracking-tighter">01//</div>
<h3 className="font-display text-lg font-black uppercase text-cyber-cyan mb-2">INITIALIZE PARTNER NODE</h3>
<p className="font-jakarta text-xs text-slate-300 leading-relaxed">
            Gain immediate terminal credentials, branded platform instance, sales deck repository, and personalized lead console.
          </p>
</div>
<div className="mt-6 pt-3 border-t border-slate-800 text-[10px] text-slate-400 flex justify-between">
<span>LATENCY</span>
<span className="text-cyber-green font-bold">15 MIN SETUP</span>
</div>
</div>

<div className="lp-glow p-6 rounded-xl border-2 border-cyber-cyan shadow-hud-glow flex flex-col justify-between relative">
<div className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-cyber-cyan/20 border border-cyber-cyan text-cyber-cyan text-[9px] uppercase tracking-widest">
          PRIMARY ENGINE
        </div>
<div>
<div className="text-4xl font-display font-black text-cyber-cyan mb-4 tracking-tighter">02//</div>
<h3 className="font-display text-lg font-black uppercase text-white mb-2">ENGAGE LOCAL MSMES</h3>
<p className="font-jakarta text-xs text-slate-200 leading-relaxed">
            Execute word-for-word WhatsApp pitches and pre-configured automation templates to seal clinics, retail shops, and services.
          </p>
</div>
<div className="mt-6 pt-3 border-t border-cyber-cyan/30 text-[10px] text-slate-300 flex justify-between">
<span>TARGET SEGMENTS</span>
<span className="text-cyber-cyan font-bold">CLINICS, CA, REAL ESTATE</span>
</div>
</div>

<div className="lp-glow p-6 rounded-xl border border-terminal-border flex flex-col justify-between hover:border-cyber-green transition-all">
<div>
<div className="text-4xl font-display font-black text-slate-600 mb-4 tracking-tighter">03//</div>
<h3 className="font-display text-lg font-black uppercase text-cyber-green mb-2">RETAIN RECURRING YIELD</h3>
<p className="font-jakarta text-xs text-slate-300 leading-relaxed">
            Harvest ₹30,000 to ₹1,00,000/year per account. Continuous, passive renewal infrastructure operated by Cluvex backend nodes.
          </p>
</div>
<div className="mt-6 pt-3 border-t border-slate-800 text-[10px] text-slate-400 flex justify-between">
<span>DISBURSAL</span>
<span className="text-cyber-green font-bold">WEEKLY UPI STREAM</span>
</div>
</div>
</div>
</section>

<Calculator />

<section className="space-y-8" id="toolkit">
<div className="text-center max-w-xl mx-auto space-y-2">
<div className="inline-block px-3 py-1 rounded bg-slate-900 border border-cyber-cyan/30 font-mono text-[11px] text-cyber-cyan tracking-widest uppercase">
        FULL TURNKEY ARSENAL
      </div>
<h2 className="font-display text-2xl sm:text-3xl font-black uppercase text-white tracking-tight">
        ENTERPRISE PACKAGES INCLUDED
      </h2>
<p className="font-jakarta text-xs sm:text-sm text-slate-400">
        Pre-built and continuously updated on our cloud clusters. You touch zero servers.
      </p>
</div>
<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 font-mono">

<div className="lp-glow p-5 rounded-lg border border-terminal-border flex flex-col justify-between hover:border-cyber-cyan transition-colors">
<div>
<div className="w-10 h-10 rounded bg-cyber-cyan/10 border border-cyber-cyan/40 text-cyber-cyan flex items-center justify-center text-xl mb-3">
<span className="material-symbols-outlined text-[20px]">smart_toy</span>
</div>
<h3 className="font-display text-sm font-bold uppercase text-white mb-2">White-Label Cluvex AI Suite</h3>
<p className="font-jakarta text-xs text-slate-400 leading-relaxed">
            WhatsApp conversation engines, voice AI receptionists, and CRM leads dashboard custom-branded to your agency domain.
          </p>
</div>
<div className="mt-4 pt-2 border-t border-slate-800 text-[10px] text-cyber-green">VALUE: ₹1,50,000 / YR</div>
</div>

<div className="lp-glow p-5 rounded-lg border border-terminal-border flex flex-col justify-between hover:border-cyber-cyan transition-colors">
<div>
<div className="w-10 h-10 rounded bg-cyber-green/10 border border-cyber-green/40 text-cyber-green flex items-center justify-center text-xl mb-3">
<span className="material-symbols-outlined text-[20px]">description</span>
</div>
<h3 className="font-display text-sm font-bold uppercase text-white mb-2">Turnkey Closing Scripts</h3>
<p className="font-jakarta text-xs text-slate-400 leading-relaxed">
            Copy-paste WhatsApp outreach scripts, interactive pitch calculators, objection rebuttals, and localized proposal PDFs.
          </p>
</div>
<div className="mt-4 pt-2 border-t border-slate-800 text-[10px] text-cyber-green">VALUE: ₹45,000</div>
</div>

<div className="lp-glow p-5 rounded-lg border border-terminal-border flex flex-col justify-between hover:border-cyber-cyan transition-colors">
<div>
<div className="w-10 h-10 rounded bg-cyber-amber/10 border border-cyber-amber/40 text-cyber-amber flex items-center justify-center text-xl mb-3">
<span className="material-symbols-outlined text-[20px]">school</span>
</div>
<h3 className="font-display text-sm font-bold uppercase text-white mb-2">14-Day Mastery Academy</h3>
<p className="font-jakarta text-xs text-slate-400 leading-relaxed">
            Bite-sized video curriculum, weekly live command briefings, and private direct negotiation support via Slack channels.
          </p>
</div>
<div className="mt-4 pt-2 border-t border-slate-800 text-[10px] text-cyber-green">VALUE: ₹60,000</div>
</div>

<div className="lp-glow p-5 rounded-lg border border-terminal-border flex flex-col justify-between hover:border-cyber-cyan transition-colors">
<div>
<div className="w-10 h-10 rounded bg-slate-800 border border-slate-600 text-slate-200 flex items-center justify-center text-xl mb-3">
<span className="material-symbols-outlined text-[20px]">gavel</span>
</div>
<h3 className="font-display text-sm font-bold uppercase text-white mb-2">Legal Contracts &amp; GST Invoicing</h3>
<p className="font-jakarta text-xs text-slate-400 leading-relaxed">
            Pre-approved client contracts, automatic SLA generator, client onboarding checklist, and tax-ready GST billing templates.
          </p>
</div>
<div className="mt-4 pt-2 border-t border-slate-800 text-[10px] text-cyber-green">VALUE: ₹25,000</div>
</div>
</div>
</section>

<section className="space-y-8" id="dossiers">
<div className="text-center max-w-xl mx-auto space-y-2">
<div className="inline-block px-3 py-1 rounded bg-slate-900 border border-cyber-green/40 font-mono text-[11px] text-cyber-green tracking-widest uppercase">
        FIELD DOSSIERS // PROOF OF LOGS
      </div>
<h2 className="font-display text-2xl sm:text-3xl font-black uppercase text-white tracking-tight">
        LIVE PARTNER TELEMETRY
      </h2>
<p className="font-jakarta text-xs sm:text-sm text-slate-400">
        Reports logged across Tier 1, 2, and 3 Indian territories.
      </p>
</div>
<div className="grid grid-cols-1 md:grid-cols-3 gap-6 font-mono">

<div className="lp-glow p-5 rounded-xl border border-terminal-border flex flex-col justify-between">
<div>
<div className="flex items-center gap-3 mb-4">
<img className="w-12 h-12 rounded border border-cyber-cyan/50 object-cover" alt="Portrait photo of smiling Indian male partner Rajesh Deshmukh" src="https://lh3.googleusercontent.com/aida-public/AB6AXuADSZ6HshZpXGHF-RdsK46mfKefeeeAIhC_jBxXddQ4X46UPmaecM3Zj8Anz7hsbQqLKM31znivjJOGZkLjx7EV1viW0M7qw52weKuPQ_OePuvZQCX0EZNHeCN6y9hkeXN10MLW10GgFPYIYAe6pprkkTajNEHdfBU6oVhmkA_OPvNctjA7f_5R-D5v_xZxdFT7juAOYr2Xq8iZs-jn0cLiSFFrYyzxo3oq8y91iOnW" loading="lazy" />
<div>
<h4 className="font-display font-bold text-white text-sm">Rajesh Deshmukh</h4>
<p className="text-[10px] text-slate-400 uppercase">NODE: PUNE, MH • 6 MO LOG</p>
</div>
</div>
<div className="bg-black/60 border border-cyber-green/30 text-cyber-green text-[10px] px-2 py-1 rounded inline-block font-bold mb-3">
            ₹1,80,000 / YEAR YIELD (6 CLIENTS)
          </div>
<p className="font-jakarta text-xs text-slate-300 leading-relaxed">
            "Former IT support analyst. Used the dental clinic automation script to close 3 clinics in Kothrud within my first 3 weeks. They pay ₹30k/yr without hesitation."
          </p>
</div>
<div className="mt-4 pt-2 border-t border-slate-800 text-[10px] text-cyber-cyan">
          VERIFIED OPERATOR #PN-104
        </div>
</div>

<div className="lp-glow p-5 rounded-xl border border-terminal-border flex flex-col justify-between">
<div>
<div className="flex items-center gap-3 mb-4">
<img className="w-12 h-12 rounded border border-cyber-cyan/50 object-cover" alt="Portrait photo of businesswoman Neha Somani" src="https://lh3.googleusercontent.com/aida-public/AB6AXuDySwHcZvkraL_KiQRi996MFxNpfBGqFgXDK0s54wHcFEMCHpHguY_LFB4ZvP6ponOfOX_65H281lV9wETQlA8MET8vUw4ruThni2ORtznvfxkNEahOH4hc-aARfo4avpRii0rcXqFdGKztYqwO8eNlddYmm3WXNAdTRycBG2sWZS2POBDRnkJZAgMAQUgNT0c3S8NufTdDgL-QfI1mKl1mLMD1Zzzwp6b8GN_VRU6D" loading="lazy" />
<div>
<h4 className="font-display font-bold text-white text-sm">Neha Somani</h4>
<p className="text-[10px] text-slate-400 uppercase">NODE: BENGALURU, KA • 9 MO LOG</p>
</div>
</div>
<div className="bg-black/60 border border-cyber-green/30 text-cyber-green text-[10px] px-2 py-1 rounded inline-block font-bold mb-3">
            ₹4,20,000 / YEAR YIELD (14 CLIENTS)
          </div>
<p className="font-jakarta text-xs text-slate-300 leading-relaxed">
            "The retention loop is unbreakable. Since Cluvex handles all WhatsApp queries and captures incoming leads for retail shops, cancellation is practically zero."
          </p>
</div>
<div className="mt-4 pt-2 border-t border-slate-800 text-[10px] text-cyber-cyan">
          VERIFIED OPERATOR #BLR-219
        </div>
</div>

<div className="lp-glow p-5 rounded-xl border border-terminal-border flex flex-col justify-between">
<div>
<div className="flex items-center gap-3 mb-4">
<img className="w-12 h-12 rounded border border-cyber-cyan/50 object-cover" alt="Portrait photo of Indian digital agency owner Amit Khandelwal" src="https://lh3.googleusercontent.com/aida-public/AB6AXuDqZgX44NDg77fEDfwoupj_sRU2e-ZSe23THaskL0iktg1DgjZIEwiwIx7q75QBhTATVEnN3FjPK8l_XwHFyfnIbUN3WrEJs3FxHDMEXKWa2By5_d-7rSrVZL-TMGzxI2SCvMwzOyCHMwKICDLdmtsV85qUhAm6NdDqi4Pc9R6CX0WAhk4hC3eyI6iKm2xWkXpPVdAAgya13hoAqc7bcNJjqxJUGeGsFvYZaSnjzWf5" loading="lazy" />
<div>
<h4 className="font-display font-bold text-white text-sm">Amit Khandelwal</h4>
<p className="text-[10px] text-slate-400 uppercase">NODE: JAIPUR, RJ • 4 MO LOG</p>
</div>
</div>
<div className="bg-black/60 border border-cyber-green/30 text-cyber-green text-[10px] px-2 py-1 rounded inline-block font-bold mb-3">
            ₹2,10,000 / YEAR YIELD (7 CLIENTS)
          </div>
<p className="font-jakarta text-xs text-slate-300 leading-relaxed">
            "Zero outbound cold calling. Deployed the exact WhatsApp template to coaching academies and real estate agents. Closed 7 accounts fully from my apartment."
          </p>
</div>
<div className="mt-4 pt-2 border-t border-slate-800 text-[10px] text-cyber-cyan">
          VERIFIED OPERATOR #JPR-077
        </div>
</div>
</div>
</section>

<section className="space-y-6 max-w-3xl mx-auto" id="faq">
<div className="text-center space-y-2 mb-8">
<div className="inline-block px-3 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-[10px] text-cyber-cyan tracking-widest uppercase">
        KNOWLEDGE_BASE // PROTOCOL_DOCS
      </div>
<h2 className="font-display text-2xl sm:text-3xl font-black uppercase text-white tracking-tight">
        FREQUENTLY QUERIED COMMANDS
      </h2>
</div>
<div className="space-y-3 font-mono text-xs">
<details className="lp-glow p-4 rounded-lg border border-slate-800 open:border-cyber-cyan transition-colors" open>
<summary className="flex justify-between items-center text-white font-bold cursor-pointer list-none">
<span className="text-sm">What if I have never done sales or marketing before?</span>
<span className="material-symbols-outlined text-cyber-cyan transition-transform group-open:rotate-180">expand_more</span>
</summary>
<div className="mt-3 text-slate-400 font-jakarta text-xs border-t border-slate-800/80 pt-3 leading-relaxed">
          Zero prior experience required. You receive word-for-word conversation templates, video walkthroughs, and an automated presentation deck you can share on WhatsApp. If a prospect asks advanced questions, our partner engineering desk hops on live chat to assist you with closing.
        </div>
</details>
<details className="lp-glow p-4 rounded-lg border border-slate-800 open:border-cyber-cyan transition-colors">
<summary className="flex justify-between items-center text-white font-bold cursor-pointer list-none">
<span className="text-sm">How much time per week is required?</span>
<span className="material-symbols-outlined text-cyber-cyan transition-transform group-open:rotate-180">expand_more</span>
</summary>
<div className="mt-3 text-slate-400 font-jakarta text-xs border-t border-slate-800/80 pt-3 leading-relaxed">
          Most partners maintain their full-time jobs and commit 5 to 8 hours per week, typically during evenings or weekends. Because the Cluvex AI platform automatically executes client onboarding, zero software maintenance hours are demanded from you.
        </div>
</details>
<details className="lp-glow p-4 rounded-lg border border-slate-800 open:border-cyber-cyan transition-colors">
<summary className="flex justify-between items-center text-white font-bold cursor-pointer list-none">
<span className="text-sm">Are there territory restrictions?</span>
<span className="material-symbols-outlined text-cyber-cyan transition-transform group-open:rotate-180">expand_more</span>
</summary>
<div className="mt-3 text-slate-400 font-jakarta text-xs border-t border-slate-800/80 pt-3 leading-relaxed">
          Yes. To prevent market saturation, we cap licenses per pin-code and city tier. Tier 1 cities are limited to 15 partners; Tier 2 and Tier 3 cities are capped at 3–5 partners each. Once your area quota fills, admission is permanently closed for that calendar year.
        </div>
</details>
<details className="lp-glow p-4 rounded-lg border border-slate-800 open:border-cyber-cyan transition-colors">
<summary className="flex justify-between items-center text-white font-bold cursor-pointer list-none">
<span className="text-sm">How do client payments and commissions work?</span>
<span className="material-symbols-outlined text-cyber-cyan transition-transform group-open:rotate-180">expand_more</span>
</summary>
<div className="mt-3 text-slate-400 font-jakarta text-xs border-t border-slate-800/80 pt-3 leading-relaxed">
          Clients pay you directly into your bank or UPI account using our pre-built invoicing portal. You retain 100% of your retail margin above the low Cluvex wholesale license tier. Payouts are instant and hassle-free.
        </div>
</details>
</div>
</section>

<section className="lp-glow p-8 sm:p-14 rounded-2xl border-2 border-cyber-cyan shadow-hud-glow text-center relative overflow-hidden" id="apply">
<div className="absolute inset-0 lp-crt opacity-30 pointer-events-none"></div>
<div className="relative z-10 max-w-2xl mx-auto space-y-6">
<div className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-cyber-green/10 border border-cyber-green/40 text-cyber-green text-[10px] font-mono tracking-widest uppercase">
<span className="w-1.5 h-1.5 rounded-full bg-cyber-green animate-pulse"></span>
        FINAL TERRITORY INTAKE FOR CURRENT BATCH
      </div>
<h2 className="font-display text-3xl sm:text-4xl md:text-5xl font-black uppercase text-white tracking-tight leading-tight">
        BOOT YOUR RECURRING AI BUSINESS THIS WEEKEND
      </h2>
<p className="font-jakarta text-sm sm:text-base text-slate-300 leading-relaxed">
        Join 200+ partners who replaced their 9-to-5 anxieties with predictable, automated yearly client contracts.
      </p>
<div className="flex flex-col sm:flex-row items-center justify-center gap-4">
<Link className="w-full sm:w-auto px-8 py-4 rounded font-mono text-xs uppercase tracking-widest font-extrabold bg-cyber-green text-black hover:bg-emerald-300 shadow-neon-green flex items-center justify-center gap-2 transition-all transform hover:-translate-y-0.5" href="/signup">
<span>Authorize Partner Terminal [Instant Access] →</span>
</Link>
</div>
<div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6 font-mono text-[10px] text-slate-400 uppercase">
<span className="text-cyber-green">✓ INSTANT DASHBOARD ACCESS</span>
<span className="text-cyber-cyan">✓ 14-DAY REFUND GUARANTEE</span>
<span className="text-slate-300">✓ ZERO ROYALTIES</span>
</div>
</div>
</section>
</main>

<footer className="border-t border-terminal-border bg-black/90 py-12 px-6 lg:px-12 font-mono text-xs text-slate-400">
<div className="max-w-6xl mx-auto space-y-10">
<div className="grid grid-cols-1 md:grid-cols-12 gap-8 pb-8 border-b border-slate-900">

<div className="md:col-span-5 space-y-3">
<div className="flex items-center gap-2.5">
<div className="w-6 h-6 bg-cyber-cyan/20 border border-cyber-cyan text-cyber-cyan flex items-center justify-center font-bold text-xs rounded">C</div>
<span className="font-display font-black text-white text-base tracking-widest">CLUVEX // OS</span>
</div>
<p className="font-jakarta text-xs text-slate-400 max-w-sm leading-relaxed">
          Cluvex Technologies India is the premier turnkey AI business distribution infrastructure, powering independent agency owners across 45+ cities nationwide.
        </p>
<div className="inline-flex items-center gap-2 text-[10px] text-cyber-green bg-cyber-green/5 border border-cyber-green/20 px-2 py-0.5 rounded">
<span className="w-1.5 h-1.5 rounded-full bg-cyber-green animate-ping"></span>
          NETWORK ONLINE: 200+ ACTIVE NODES
        </div>
</div>

<div className="md:col-span-3 space-y-2">
<h5 className="text-white font-bold uppercase tracking-wider text-[11px]">System Route</h5>
<ul className="space-y-1 text-slate-400">
<li><Link className="hover:text-cyber-cyan transition-colors" href="#why-cluvex">System Specs</Link></li>
<li><Link className="hover:text-cyber-cyan transition-colors" href="#how-it-works">Flow Sequence</Link></li>
<li><Link className="hover:text-cyber-cyan transition-colors" href="#calculator">Yield Simulator</Link></li>
<li><Link className="hover:text-cyber-cyan transition-colors" href="#toolkit">Command Stack</Link></li>
<li><Link className="hover:text-cyber-cyan transition-colors" href="#faq">Docs &amp; FAQ</Link></li>
</ul>
</div>

<div className="md:col-span-4 space-y-2">
<h5 className="text-white font-bold uppercase tracking-wider text-[11px]">Protocol &amp; Legal</h5>
<ul className="space-y-1 text-slate-400">
<li><Link className="hover:text-cyber-cyan transition-colors" href="/terms">Partner Terms</Link></li>
<li><Link className="hover:text-cyber-cyan transition-colors" href="/privacy">Privacy Protocol</Link></li>
<li><Link className="hover:text-cyber-cyan transition-colors" href="/disclaimer">Earnings Disclaimer</Link></li>
<li><Link className="hover:text-cyber-cyan transition-colors" href="/refund">Refund Policy</Link></li>
<li><Link className="hover:text-cyber-cyan transition-colors" href="#">Command Desk</Link></li>
<li><Link className="text-cyber-green underline hover:text-white transition-colors" href="/signup">Schedule Node Briefing</Link></li>
</ul>
</div>
</div>
<div className="flex flex-col md:flex-row items-center justify-between text-[11px] text-slate-500 gap-2">
<p>© 2025 Cluvex Technologies India. All rights reserved. Deployed for ambitious digital agency founders.</p>
<p className="text-slate-400 uppercase">KOLKATA, WEST BENGAL, INDIA</p>
</div>
</div>
</footer>
    </div>
  );
}
