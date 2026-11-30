"use client";

// Owner dashboard → Offer. A hub of four offer plugins — VIP Membership, Pay
// What You Want, Daily Giveaway, Refer & Earn (LeadFlow) — each with its own
// setup page. State lives on the server (/api/p/:slug/offers).

import { useCallback, useEffect, useState } from "react";
import { confirmDialog, toast } from "@/components/pipeline/ui";
import { IMAGE_ACCEPT, uploadMedia } from "@/components/builder/media";
import { fetchOffers, offersAction, type OffersState } from "./api";
import { GIVEAWAY_ACTION_KINDS, LEAD_FIELDS, leadflowStats, referrerBalances } from "@/lib/client-portals/offers";
import type { GiveawayAction, GiveawayOffer, LeadRecord, PortalOffers, PwywOffer, VipOffer } from "@/lib/client-portals/types";

type View = "hub" | "vip" | "pwyw" | "giveaway" | "leadflow";
type Act = (body: Record<string, unknown>, quiet?: boolean) => Promise<boolean>;

const INK = "#0F172A";
const SUB = "#64748B";
const THEME = {
  vip: { main: "#F5C518", dark: "#B8860B", soft: "#FFFBE6", border: "#FBF0B8", grad: "linear-gradient(90deg,#F5C518,#C9960C)" },
  pwyw: { main: "#14B8A6", dark: "#0F766E", soft: "#EDFAF7", border: "#C6EFE8", grad: "linear-gradient(90deg,#14B8A6,#0D9488)" },
  giveaway: { main: "#F97316", dark: "#C2410C", soft: "#FFF4EC", border: "#FCDCC4", grad: "linear-gradient(90deg,#F97316,#EA580C)" },
  leadflow: { main: "#8B5CF6", dark: "#6D28D9", soft: "#F4F0FF", border: "#DDD2FB", grad: "linear-gradient(90deg,#8B5CF6,#7C3AED)" },
} as const;

const card: React.CSSProperties = { background: "#fff", border: `1px solid ${INK}`, borderRadius: 20, boxShadow: "0 10px 26px rgba(15,23,42,0.18)" };
const input: React.CSSProperties = { width: "100%", boxSizing: "border-box", background: "#fff", border: `1px solid ${INK}`, borderRadius: 14, padding: "0.65rem 0.85rem", fontSize: "0.9rem", color: INK, fontFamily: "inherit", fontWeight: 600 };
const label: React.CSSProperties = { display: "block", fontSize: "0.72rem", fontWeight: 700, color: "#475569", marginBottom: 6 };
const outlineBtn: React.CSSProperties = { background: "#fff", color: INK, border: `1px solid ${INK}`, borderRadius: 14, padding: "0.7rem 1.1rem", fontWeight: 700, fontSize: "0.85rem", cursor: "pointer", fontFamily: "inherit" };

function Svg({ children, size = 20 }: { children: React.ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
}
const ICONS = {
  vip: <path d="M3 8l4 4 5-7 5 7 4-4-2 11H5zM5 22h14" />,
  pwyw: <><path d="M3 15c3-1 5 0 7 1l6-2c1-.3 2 .8 1 1.600L12 20l-7-2z" /><path d="M16 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM8 5a2.200 2.200 0 1 1 0 4.400A2.200 2.200 0 0 1 8 5z" /></>,
  giveaway: <><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" /></>,
  leadflow: <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />,
  back: <path d="M19 12H5M11 6l-6 6 6 6" />,
  power: <><path d="M12 3v9" /><path d="M6.300 6.300a8 8 0 1 0 11.400 0" /></>,
  check: <path d="m5 12 5 5 9-10" />,
  plus: <path d="M12 5v14M5 12h14" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  users: <><circle cx="9" cy="8" r="3.500" /><path d="M2.500 20a6.500 6.500 0 0 1 13 0M16 4.500a3.500 3.500 0 0 1 0 7M21.500 20a6.500 6.500 0 0 0-4-6" /></>,
  gift: <><rect x="3" y="8" width="18" height="4" rx="1" /><path d="M5 12v9h14v-9M12 8v13M12 8c-3 0-5-1-5-3s3-2 5 3c2-5 5-5 5-3s-2 3-5 3z" /></>,
  image: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="1.800" /><path d="m21 16-5-5-8 9" /></>,
  heart: <path d="M12 20s-8-5-8-11a4.500 4.500 0 0 1 8-2.800A4.500 4.500 0 0 1 20 9c0 6-8 11-8 11z" />,
  bag: <><path d="M5 8h14l-1 12H6z" /><path d="M9 8a3 3 0 0 1 6 0" /></>,
  megaphone: <><path d="M3 11v3a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z" /><path d="M16 8a5 5 0 0 1 0 8" /></>,
  wallet: <><rect x="3" y="6" width="18" height="14" rx="2" /><path d="M16 13h2M3 10h18M6 6l9-3" /></>,
  chart: <path d="M6 20V10M12 20V4M18 20v-7" />,
  star: <path d="m12 3 2.800 5.800 6.200.9-4.500 4.400 1.100 6.200L12 17.300 6.400 20.300l1.100-6.200L3 9.700l6.200-.9z" />,
};

export function OffersHub({ slug, shopUrl }: { slug: string; shopUrl: string }) {
  const [state, setState] = useState<OffersState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("hub");

  const load = useCallback(() => {
    fetchOffers(slug)
      .then((s) => {
        setState(s);
        setError(null);
      })
      .catch((e: Error) => setError(e.message || "Could not load offers."));
  }, [slug]);
  useEffect(load, [load]);

  const act: Act = async (body, quiet) => {
    try {
      const res = await offersAction(slug, body);
      setState(res);
      if (!quiet && res.message) toast(res.message, "success");
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Something went wrong.", "error");
      return false;
    }
  };

  if (error) return <div style={{ color: "#B91C1C", fontSize: "0.9rem" }}>{error} <button type="button" style={outlineBtn} onClick={load}>Retry</button></div>;
  if (!state) return <div style={{ color: SUB, fontSize: "0.9rem" }}>Loading offers…</div>;
  const o = state.offers;
  const back = () => setView("hub");

  return (
    <div style={{ color: INK }}>
      {view === "hub" && <Hub offers={o} go={setView} />}
      {view === "vip" && <VipPage vip={o.vip} act={act} back={back} />}
      {view === "pwyw" && <PwywPage pwyw={o.pwyw} act={act} back={back} />}
      {view === "giveaway" && <GiveawayPage g={o.giveaway} act={act} back={back} shopUrl={shopUrl} />}
      {view === "leadflow" && <LeadflowPage offers={o} act={act} back={back} shopUrl={shopUrl} />}
    </div>
  );
}

// ── Hub ──────────────────────────────────────────────────────────────────────

function Hub({ offers, go }: { offers: PortalOffers; go: (v: View) => void }) {
  const items: { key: Exclude<View, "hub">; title: string; desc: string; best: string; live: boolean; cta: string }[] = [
    { key: "vip", title: "VIP Membership", desc: "Sell a golden members card with member-only prices.", best: "Best for repeat-visit shops (cafes, salons, gyms) that want loyal regulars paying a small fee for ongoing discounts.", live: offers.vip.active, cta: "Set up" },
    { key: "pwyw", title: "Pay What You Want", desc: "Let buyers choose their own price within a range you set.", best: "Best for donations, artists, digital goods, and ‘name your price’ promos that build goodwill and let fans pay generously.", live: offers.pwyw.active, cta: "Set up" },
    { key: "giveaway", title: "Daily Giveaway", desc: "Run a prize giveaway where people earn entries by following, sharing, referring & buying.", best: "Best for exploding your reach — turn one prize into a flood of leads, referrals, store visits and sales. Non-winners get a discount, so it sells too.", live: offers.giveaway.active, cta: "Set up" },
    { key: "leadflow", title: "Refer & Earn", desc: "Reward customers who bring their friends with a viral referral program.", best: "Best for turning happy customers into a growth engine — they share your store to earn rewards, and you get a steady stream of new referred buyers.", live: offers.leadflow.campaigns.some((c) => c.active), cta: "Open" },
  ];
  return (
    <>
      <style>{`.ofr-grid{display:grid;grid-template-columns:1fr 1fr;gap:24px}@media(max-width:900px){.ofr-grid{grid-template-columns:1fr}}`}</style>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ color: THEME.vip.main }}><Svg size={24}><path d="M12 3l1.800 4.700L18.500 9l-4.700 1.800L12 15.500l-1.800-4.700L5.500 9l4.700-1.300zM19 15l.8 2.200L22 18l-2.200.8L19 21l-.8-2.200L16 18l2.200-.8z" /></Svg></span>
        <h2 style={{ margin: 0, fontSize: "1.3rem", fontWeight: 800 }}>Offers</h2>
      </div>
      <p style={{ color: SUB, fontSize: "0.9rem", margin: "6px 0 22px" }}>Turn on offer plugins to bring more customers back. Each one shows on your store.</p>
      <div className="ofr-grid">
        {items.map((it) => {
          const t = THEME[it.key];
          return (
            <div key={it.key} style={{ ...card, padding: "1.2rem 1.3rem", display: "flex", flexDirection: "column", gap: 14 }}>
              <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
                <span style={{ width: 48, height: 48, borderRadius: 14, background: t.soft, border: `1px solid ${t.border}`, color: t.main, display: "grid", placeItems: "center", flexShrink: 0 }}>
                  <Svg size={24}>{ICONS[it.key]}</Svg>
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <div style={{ fontSize: "1.1rem", fontWeight: 800 }}>{it.title}</div>
                    {it.live ? <span style={{ background: "#DCFCE7", color: "#15803D", borderRadius: 999, padding: "0.1rem 0.6rem", fontSize: "0.66rem", fontWeight: 800 }}>● LIVE</span> : null}
                  </div>
                  <div style={{ fontSize: "0.84rem", color: SUB, marginTop: 2, lineHeight: 1.45 }}>{it.desc}</div>
                </div>
              </div>
              <div style={{ background: t.soft, border: `1px solid ${t.border}`, borderRadius: 12, padding: "0.75rem 0.9rem", fontSize: "0.8rem", color: "#475569", lineHeight: 1.5, display: "flex", gap: 8 }}>
                <span style={{ color: t.main, flexShrink: 0 }}><Svg size={14}>{ICONS.check}</Svg></span>
                <span>{it.best}</span>
              </div>
              <button type="button" onClick={() => go(it.key)} style={{ background: t.main, color: INK, border: "none", borderRadius: 14, padding: "0.85rem", fontWeight: 800, fontSize: "0.9rem", cursor: "pointer", fontFamily: "inherit", marginTop: "auto" }}>
                {it.live && it.key !== "leadflow" ? "Manage" : it.cta}
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}

function PageHead({ kind, title, back }: { kind: Exclude<View, "hub">; title: string; back: () => void }) {
  const t = THEME[kind];
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
      <button type="button" onClick={back} style={{ ...outlineBtn, display: "inline-flex", alignItems: "center", gap: 8, padding: "0.5rem 0.9rem", borderRadius: 12 }}><Svg size={16}>{ICONS.back}</Svg> Offers</button>
      <div style={{ display: "flex", alignItems: "center", gap: 8, color: kind === "vip" ? "#EAB308" : t.main, fontWeight: 800, fontSize: "1.05rem" }}>
        <Svg size={20}>{ICONS[kind]}</Svg>
        {title}
      </div>
    </div>
  );
}

function ActionRow({ kind, active, busy, onSave, onCancel, onDeactivate, saveLabel, disabled }: { kind: Exclude<View, "hub">; active: boolean; busy: boolean; onSave: () => void; onCancel: () => void; onDeactivate?: () => void; saveLabel: string; disabled?: boolean }) {
  const t = THEME[kind];
  return (
    <div style={{ marginTop: 20 }}>
      <div style={{ display: "flex", gap: 10 }}>
        <button type="button" disabled={busy || disabled} onClick={onSave} style={{ flex: 1, background: t.grad, color: kind === "vip" ? INK : "#fff", border: "none", borderRadius: 14, padding: "0.95rem", fontWeight: 800, fontSize: "0.92rem", cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.5 : 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 8, fontFamily: "inherit" }}>
          <Svg size={16}>{ICONS.power}</Svg> {busy ? "Saving…" : active ? "Save changes" : saveLabel}
        </button>
        <button type="button" onClick={onCancel} style={{ ...outlineBtn, borderRadius: 14, padding: "0.95rem 1.2rem" }}>{active ? "Close" : "Cancel"}</button>
      </div>
      {active && onDeactivate ? (
        <button type="button" onClick={onDeactivate} style={{ background: "none", border: "none", color: "#B91C1C", fontWeight: 700, fontSize: "0.8rem", cursor: "pointer", marginTop: 10, fontFamily: "inherit" }}>Turn off and hide from my store</button>
      ) : null}
    </div>
  );
}

const col: React.CSSProperties = { maxWidth: 640, margin: "0 auto" };

// ── VIP ──────────────────────────────────────────────────────────────────────

function VipPage({ vip, act, back }: { vip: VipOffer; act: Act; back: () => void }) {
  const [f, setF] = useState({ price: String(vip.price), discountPct: String(vip.discountPct), cardTitle: vip.cardTitle, cardSubtitle: vip.cardSubtitle, validThru: vip.validThru, note: vip.note });
  const [perks, setPerks] = useState(vip.perks);
  const [rewards, setRewards] = useState(vip.rewards);
  const [newPerk, setNewPerk] = useState("");
  const [newReward, setNewReward] = useState("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [mName, setMName] = useState("");
  const [mPhone, setMPhone] = useState("");
  const t = THEME.vip;
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  const payload = { price: Number(f.price) || 0, discountPct: Number(f.discountPct) || 0, cardTitle: f.cardTitle, cardSubtitle: f.cardSubtitle, validThru: f.validThru, note: f.note, perks, rewards };
  const field = (title: string, k: keyof typeof f, o: { numeric?: boolean; placeholder?: string } = {}) => (
    <div><label style={label}>{title}</label><input style={input} value={f[k]} inputMode={o.numeric ? "decimal" : undefined} placeholder={o.placeholder} onChange={(e) => set(k, o.numeric ? e.target.value.replace(/[^\d.]/g, "") : e.target.value)} /></div>
  );
  const claimed = (memberId: string, reward: string) => vip.claims.some((c) => c.memberId === memberId && c.reward === reward);

  return (
    <div style={col}>
      <PageHead kind="vip" title="VIP Membership" back={back} />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        {field("Membership price (₹)", "price", { numeric: true })}
        {field("Member discount (%)", "discountPct", { numeric: true })}
        {field("Card title", "cardTitle")}
        {field("Card subtitle", "cardSubtitle")}
        {field("Valid thru", "validThru", { placeholder: "12/28" })}
        {field("Note under button (optional)", "note", { placeholder: "Save more with member prices" })}
      </div>

      <label style={{ ...label, marginTop: 18 }}>Member perks</label>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {perks.map((p, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 24, height: 24, borderRadius: "50%", background: t.soft, color: t.main, display: "grid", placeItems: "center", flexShrink: 0 }}><Svg size={13}>{ICONS.check}</Svg></span>
            <input style={input} value={p} onChange={(e) => setPerks((l) => l.map((x, j) => (j === i ? e.target.value : x)))} aria-label={`Perk ${i + 1}`} />
            <button type="button" aria-label="Remove perk" onClick={() => setPerks((l) => l.filter((_, j) => j !== i))} style={{ ...outlineBtn, padding: "0.6rem 0.7rem", borderRadius: 12 }}><Svg size={14}>{ICONS.x}</Svg></button>
          </div>
        ))}
        <div style={{ display: "flex", gap: 8 }}>
          <input style={input} value={newPerk} placeholder="Add a perk…" onChange={(e) => setNewPerk(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && newPerk.trim()) { setPerks((l) => [...l, newPerk.trim()]); setNewPerk(""); } }} />
          <button type="button" aria-label="Add perk" disabled={!newPerk.trim()} onClick={() => { setPerks((l) => [...l, newPerk.trim()]); setNewPerk(""); }} style={{ background: t.main, border: "none", borderRadius: 12, padding: "0 0.9rem", cursor: "pointer", color: INK, opacity: newPerk.trim() ? 1 : 0.6 }}><Svg size={16}>{ICONS.plus}</Svg></button>
        </div>
      </div>

      <label style={{ ...label, marginTop: 18, marginBottom: 2 }}>Member journey (claimable rewards)</label>
      <div style={{ fontSize: "0.72rem", color: SUB, marginBottom: 8 }}>Rewards a member can claim once from their VIP pass, e.g. “Free dessert on next visit”.</div>
      {rewards.map((r, i) => (
        <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <input style={input} value={r} onChange={(e) => setRewards((l) => l.map((x, j) => (j === i ? e.target.value : x)))} aria-label={`Reward ${i + 1}`} />
          <button type="button" aria-label="Remove reward" onClick={() => setRewards((l) => l.filter((_, j) => j !== i))} style={{ ...outlineBtn, padding: "0.6rem 0.7rem", borderRadius: 12 }}><Svg size={14}>{ICONS.x}</Svg></button>
        </div>
      ))}
      <div style={{ display: "flex", gap: 8 }}>
        <input style={input} value={newReward} placeholder="Add a claimable reward…" onChange={(e) => setNewReward(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && newReward.trim()) { setRewards((l) => [...l, newReward.trim()]); setNewReward(""); } }} />
        <button type="button" aria-label="Add reward" disabled={!newReward.trim()} onClick={() => { setRewards((l) => [...l, newReward.trim()]); setNewReward(""); }} style={{ background: t.main, border: "none", borderRadius: 12, padding: "0 0.9rem", cursor: "pointer", color: INK, opacity: newReward.trim() ? 1 : 0.6 }}><Svg size={16}>{ICONS.plus}</Svg></button>
      </div>

      <ActionRow
        kind="vip"
        active={vip.active}
        busy={busy}
        saveLabel="Activate on my store"
        onSave={async () => { setBusy(true); await act({ action: "saveVip", vip: payload, active: true }); setBusy(false); }}
        onCancel={back}
        onDeactivate={() => void act({ action: "saveVip", vip: payload, active: false })}
      />

      {/* Members */}
      <div style={{ borderTop: `1px solid ${INK}`, marginTop: 26, paddingTop: 22 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 800 }}><span style={{ color: t.main }}><Svg size={16}>{ICONS.users}</Svg></span> Members</div>
            <div style={{ fontSize: "0.78rem", color: SUB, marginTop: 4 }}>Give each paying member their unlock code. They enter it on your store to see member prices.</div>
          </div>
          <button type="button" onClick={() => setAdding((a) => !a)} style={{ background: t.main, color: INK, border: "none", borderRadius: 12, padding: "0.55rem 1rem", fontWeight: 800, fontSize: "0.85rem", cursor: "pointer", flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 6 }}><Svg size={14}>{ICONS.plus}</Svg> Add</button>
        </div>
        {adding ? (
          <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
            <input style={{ ...input, flex: "1 1 160px", width: "auto" }} placeholder="Member name" value={mName} onChange={(e) => setMName(e.target.value)} maxLength={80} />
            <input style={{ ...input, flex: "1 1 140px", width: "auto" }} placeholder="Phone (optional)" inputMode="tel" value={mPhone} onChange={(e) => setMPhone(e.target.value)} maxLength={30} />
            <button type="button" disabled={!mName.trim()} onClick={async () => { if (await act({ action: "addMember", name: mName, phone: mPhone })) { setMName(""); setMPhone(""); setAdding(false); } }} style={{ background: INK, color: "#fff", border: "none", borderRadius: 12, padding: "0 1.1rem", fontWeight: 800, cursor: "pointer", opacity: mName.trim() ? 1 : 0.5 }}>Save</button>
          </div>
        ) : null}
        <div style={{ ...card, boxShadow: "none", marginTop: 14, padding: vip.members.length ? "0.4rem 1rem" : "2.2rem 1rem", textAlign: vip.members.length ? "left" : "center" }}>
          {vip.members.length === 0 ? (
            <>
              <span style={{ width: 48, height: 48, borderRadius: 14, background: t.soft, color: t.main, display: "inline-grid", placeItems: "center" }}><Svg size={24}>{ICONS.users}</Svg></span>
              <div style={{ fontWeight: 800, marginTop: 10 }}>No members yet</div>
              <div style={{ fontSize: "0.8rem", color: SUB, marginTop: 4 }}>Add your first member and share their unlock code.</div>
            </>
          ) : (
            vip.members.map((m) => (
              <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "0.75rem 0", borderBottom: "1px solid #F1F5F9", flexWrap: "wrap" }}>
                <div style={{ flex: "1 1 160px", minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>{m.name}</div>
                  <div style={{ fontSize: "0.72rem", color: SUB }}>{m.phone || "No phone"} · joined {new Date(m.joinedAt).toLocaleDateString("en-IN")}</div>
                </div>
                <button type="button" title="Copy unlock code" onClick={() => { void navigator.clipboard?.writeText(m.code); toast(`Code ${m.code} copied`, "success"); }} style={{ fontFamily: "monospace", fontWeight: 800, background: t.soft, border: `1px solid ${t.border}`, borderRadius: 10, padding: "0.3rem 0.6rem", cursor: "pointer", color: t.dark }}>{m.code}</button>
                {vip.rewards.length > 0 ? (
                  <select aria-label={`Log a reward claim for ${m.name}`} value="" onChange={(e) => e.target.value && void act({ action: "logClaim", memberId: m.id, reward: e.target.value })} style={{ border: `1px solid ${INK}`, borderRadius: 10, padding: "0.3rem 0.4rem", fontSize: "0.74rem", background: "#fff", maxWidth: 150 }}>
                    <option value="">Log a claim…</option>
                    {vip.rewards.filter((r) => !claimed(m.id, r)).map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                ) : null}
                <button type="button" aria-label={`Remove ${m.name}`} onClick={async () => { if (await confirmDialog(`Remove ${m.name} from VIP members?`, { title: "Remove member", confirmLabel: "Remove" })) void act({ action: "removeMember", id: m.id }); }} style={{ background: "none", border: "none", color: SUB, cursor: "pointer" }}><Svg size={14}>{ICONS.x}</Svg></button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Claims */}
      <div style={{ borderTop: `1px solid ${INK}`, marginTop: 26, paddingTop: 22 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 800 }}><span style={{ color: t.main }}><Svg size={16}>{ICONS.gift}</Svg></span> Reward claims</div>
        <div style={{ fontSize: "0.78rem", color: SUB, marginTop: 4 }}>See what your members have claimed from the member journey.</div>
        <div style={{ ...card, boxShadow: "none", marginTop: 14, padding: vip.claims.length ? "0.4rem 1rem" : "2.2rem 1rem", textAlign: vip.claims.length ? "left" : "center" }}>
          {vip.claims.length === 0 ? (
            <>
              <span style={{ width: 48, height: 48, borderRadius: 14, background: t.soft, color: t.main, display: "inline-grid", placeItems: "center" }}><Svg size={24}>{ICONS.gift}</Svg></span>
              <div style={{ fontWeight: 800, marginTop: 10 }}>No claims yet</div>
              <div style={{ fontSize: "0.8rem", color: SUB, marginTop: 4 }}>When members claim a reward, it shows up here.</div>
            </>
          ) : (
            [...vip.claims].reverse().map((c) => (
              <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "0.7rem 0", borderBottom: "1px solid #F1F5F9" }}>
                <div style={{ flex: 1, minWidth: 0 }}><b>{c.memberName}</b> claimed <b>{c.reward}</b><div style={{ fontSize: "0.7rem", color: SUB }}>{new Date(c.claimedAt).toLocaleString("en-IN")}</div></div>
                <button type="button" aria-label="Remove claim" onClick={() => void act({ action: "deleteClaim", id: c.id })} style={{ background: "none", border: "none", color: SUB, cursor: "pointer" }}><Svg size={14}>{ICONS.x}</Svg></button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

// ── Pay What You Want ────────────────────────────────────────────────────────

function PwywPage({ pwyw, act, back }: { pwyw: PwywOffer; act: Act; back: () => void }) {
  const [title, setTitle] = useState(pwyw.bannerTitle);
  const [msg, setMsg] = useState(pwyw.bannerMessage);
  const [busy, setBusy] = useState(false);
  const payload = { bannerTitle: title, bannerMessage: msg };
  return (
    <div style={col}>
      <PageHead kind="pwyw" title="Pay What You Want" back={back} />
      <div style={{ background: "#E8F6EC", border: "1px solid #C4E8CF", borderRadius: 16, padding: "1rem 1.1rem", marginBottom: 20 }}>
        <div style={{ fontWeight: 800, fontSize: "0.9rem" }}>How it works</div>
        <div style={{ fontSize: "0.82rem", color: "#475569", lineHeight: 1.6, marginTop: 4 }}>
          Turn this on, then open <b>Store → Products</b> and switch on “Pay what you want” for any product. Set a minimum and maximum price for each one (e.g. pay between ₹150 and ₹200). Buyers pick their own amount in that range before adding to cart.
        </div>
      </div>
      <label style={label}>Banner title</label>
      <input style={input} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} />
      <label style={{ ...label, marginTop: 16 }}>Banner message</label>
      <textarea style={{ ...input, minHeight: 64, resize: "vertical" }} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={200} />
      <div style={{ fontSize: "0.74rem", color: SUB, margin: "10px 0 6px" }}>This banner shows on your store whenever at least one product is set to pay-what-you-want.</div>
      <ActionRow
        kind="pwyw"
        active={pwyw.active}
        busy={busy}
        saveLabel="Activate on my store"
        onSave={async () => { setBusy(true); await act({ action: "savePwyw", pwyw: payload, active: true }); setBusy(false); }}
        onCancel={back}
        onDeactivate={() => void act({ action: "savePwyw", pwyw: payload, active: false })}
      />
    </div>
  );
}

// ── Giveaway ─────────────────────────────────────────────────────────────────

const kindIcon: Record<GiveawayAction["kind"], React.ReactNode> = { instagram: ICONS.heart, facebook: ICONS.heart, share: ICONS.heart, refer: ICONS.users, visit: ICONS.star, buy: ICONS.bag, feedback: ICONS.star };

function GiveawayPage({ g, act, back, shopUrl }: { g: GiveawayOffer; act: Act; back: () => void; shopUrl: string }) {
  const [prize, setPrize] = useState(g.prize);
  const [title, setTitle] = useState(g.title);
  const [photo, setPhoto] = useState(g.photoUrl);
  const [actions, setActions] = useState<GiveawayAction[]>(g.actions);
  const [questions, setQuestions] = useState(g.questions);
  const [cadence, setCadence] = useState(g.cadence);
  const [announce, setAnnounce] = useState(g.announceAt || defaultDateTime(20, 0));
  const [cons, setCons] = useState({ ...g.consolation, validUntil: g.consolation.validUntil || defaultDateTime(23, 59) });
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const t = THEME.giveaway;
  const link = `${shopUrl.replace(/\/+$/, "")}/giveaway`;

  const payload = () => ({ prize, title, photoUrl: photo, actions, questions, cadence, announceAt: announce, consolation: cons });
  const unused = GIVEAWAY_ACTION_KINDS.filter((k) => !actions.some((a) => a.kind === k.kind));

  async function upload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      const r = await uploadMedia("image", file);
      if (r.ok) setPhoto(r.url);
      else toast(r.error, "error");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div style={col}>
      <PageHead kind="giveaway" title="Daily Giveaway" back={back} />

      {g.active ? (
        <div style={{ ...card, boxShadow: "none", padding: "1rem 1.1rem", marginBottom: 20, background: t.soft, borderColor: t.main }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ fontWeight: 800 }}>🏆 Live: {g.title || g.prize} <span style={{ background: "#DCFCE7", color: "#15803D", borderRadius: 999, padding: "0.1rem 0.6rem", fontSize: "0.66rem", marginLeft: 6 }}>● LIVE</span></div>
            <div style={{ fontSize: "0.78rem", color: SUB }}>{g.entries.length} entr{g.entries.length === 1 ? "y" : "ies"}</div>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} style={{ ...input, fontSize: "0.78rem", fontWeight: 500 }} aria-label="Giveaway link" />
            <button type="button" onClick={() => { void navigator.clipboard?.writeText(link); toast("Giveaway link copied", "success"); }} style={{ background: INK, color: "#fff", border: "none", borderRadius: 12, padding: "0 1rem", fontWeight: 700, cursor: "pointer" }}>Copy</button>
          </div>
          {g.winner ? (
            <div style={{ marginTop: 12, background: "#fff", border: `1px solid ${t.border}`, borderRadius: 12, padding: "0.7rem 0.9rem", fontSize: "0.85rem" }}>🎉 Winner: <b>{g.winner.name}</b> ({g.winner.phone || "no phone"}) — {g.winner.points} points</div>
          ) : null}
          {g.entries.length > 0 ? (
            <div style={{ marginTop: 12, maxHeight: 220, overflowY: "auto", background: "#fff", borderRadius: 12, border: `1px solid ${t.border}` }}>
              {[...g.entries].sort((a, b) => b.points - a.points).map((e, i) => (
                <div key={e.id} style={{ display: "flex", gap: 10, padding: "0.5rem 0.8rem", borderBottom: "1px solid #F1F5F9", fontSize: "0.8rem" }}>
                  <span style={{ color: SUB, width: 20 }}>{i + 1}</span>
                  <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}><b>{e.name}</b> <span style={{ color: SUB }}>{e.phone}</span></span>
                  <b style={{ color: t.dark }}>{e.points} pts</b>
                </div>
              ))}
            </div>
          ) : null}
          <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
            <button type="button" onClick={() => void act({ action: "pickWinner" })} style={{ background: t.main, color: "#fff", border: "none", borderRadius: 12, padding: "0.55rem 1rem", fontWeight: 800, cursor: "pointer" }}>Pick winner (highest points)</button>
            <button type="button" onClick={async () => { if (await confirmDialog("Clear all entries and the winner for the next round?", { title: "Clear entries", confirmLabel: "Clear" })) void act({ action: "clearGiveaway" }); }} style={{ ...outlineBtn, padding: "0.55rem 1rem", borderRadius: 12 }}>Start next round</button>
            <button type="button" onClick={async () => { if (await confirmDialog("End this giveaway? It will stop taking entries.", { title: "End giveaway", confirmLabel: "End" })) void act({ action: "endGiveaway" }); }} style={{ background: "none", border: "none", color: "#B91C1C", fontWeight: 700, cursor: "pointer" }}>End giveaway</button>
          </div>
        </div>
      ) : (
        <div style={{ background: "#FCE9DC", border: `1px solid ${t.border}`, borderRadius: 16, padding: "1rem 1.1rem", marginBottom: 20 }}>
          <div style={{ fontWeight: 800, fontSize: "0.9rem" }}>Set up in 60 seconds</div>
          <div style={{ fontSize: "0.82rem", color: "#475569", lineHeight: 1.6, marginTop: 4 }}>Pick a prize, choose how people earn entries, then share one link on WhatsApp & social. The highest scorer wins. Everyone else unlocks a discount, so it drives real sales too.</div>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        <div><label style={label}>What’s the prize?</label><input style={input} value={prize} onChange={(e) => setPrize(e.target.value)} placeholder="A ₹1,000 Cake" maxLength={100} /></div>
        <div><label style={label}>Giveaway title</label><input style={input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Today’s Cake Giveaway 🍰" maxLength={80} /></div>
      </div>

      <label style={{ ...label, marginTop: 16 }}>Prize photo (optional)</label>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <label style={{ ...outlineBtn, display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
          <Svg size={16}>{ICONS.image}</Svg> {uploading ? "Uploading…" : photo ? "Replace photo" : "Upload photo"}
          <input type="file" accept={IMAGE_ACCEPT} hidden onChange={(e) => void upload(e.target.files?.[0])} />
        </label>
        {photo ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo} alt="Prize" width={52} height={52} style={{ borderRadius: 10, objectFit: "cover", border: `1px solid ${INK}` }} />
            <button type="button" onClick={() => setPhoto("")} style={{ background: "none", border: "none", color: SUB, cursor: "pointer", fontSize: "0.75rem" }}>Remove</button>
          </>
        ) : null}
      </div>

      <label style={{ ...label, marginTop: 18 }}>How people earn entries</label>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {actions.map((a, i) => {
          const meta = GIVEAWAY_ACTION_KINDS.find((k) => k.kind === a.kind);
          const patch = (p: Partial<GiveawayAction>) => setActions((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x)));
          return (
            <div key={a.id} style={{ ...card, boxShadow: "none", padding: "0.7rem 0.8rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ width: 34, height: 34, borderRadius: 10, background: t.soft, color: t.main, display: "grid", placeItems: "center", flexShrink: 0 }}><Svg size={16}>{kindIcon[a.kind]}</Svg></span>
                <input style={{ ...input, padding: "0.5rem 0.7rem" }} value={a.label} onChange={(e) => patch({ label: e.target.value })} aria-label="Action name" />
                <input style={{ ...input, width: 64, padding: "0.5rem 0.4rem", textAlign: "center", flexShrink: 0 }} inputMode="numeric" value={a.points} onChange={(e) => patch({ points: Number(e.target.value.replace(/\D/g, "")) || 0 })} aria-label="Points" />
                <span style={{ fontSize: "0.7rem", color: SUB }}>pts</span>
                <button type="button" aria-label={`Remove ${a.label}`} onClick={() => setActions((l) => l.filter((_, j) => j !== i))} style={{ ...outlineBtn, padding: "0.5rem 0.6rem", borderRadius: 12 }}><Svg size={14}>{ICONS.x}</Svg></button>
              </div>
              {meta?.hint === "link" ? (
                <input style={{ ...input, marginTop: 8, fontWeight: 500, padding: "0.5rem 0.7rem" }} value={a.link} onChange={(e) => patch({ link: e.target.value })} placeholder={meta.placeholder} aria-label="Link" />
              ) : (
                <div style={{ fontSize: "0.74rem", color: SUB, margin: "6px 0 0 42px" }}>{meta?.hint}</div>
              )}
            </div>
          );
        })}
      </div>
      {unused.length > 0 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
          {unused.map((k) => (
            <button key={k.kind} type="button" onClick={() => setActions((l) => [...l, { id: `a_${k.kind}_${Date.now().toString(36)}`, kind: k.kind, label: k.label, points: k.points, link: "" }])} style={{ background: t.soft, border: `1px solid ${t.border}`, color: "#475569", borderRadius: 999, padding: "0.4rem 0.8rem", fontSize: "0.76rem", fontWeight: 600, cursor: "pointer" }}>+ {k.label}</button>
          ))}
        </div>
      ) : null}

      <div style={{ ...card, boxShadow: "none", padding: "1rem 1.1rem", marginTop: 20 }}>
        <div style={{ fontWeight: 800 }}>Extra questions on the join form</div>
        <div style={{ fontSize: "0.76rem", color: SUB, margin: "4px 0 10px", lineHeight: 1.5 }}>Everyone gives their name & phone. Add more questions to learn about your entrants (email, city, favourite product…). Answers show up with each entry.</div>
        {questions.map((q, i) => (
          <div key={q.id} style={{ display: "flex", gap: 8, marginBottom: 8 }}>
            <input style={input} value={q.label} placeholder="e.g. Your email" onChange={(e) => setQuestions((l) => l.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} maxLength={100} />
            <button type="button" aria-label="Remove question" onClick={() => setQuestions((l) => l.filter((_, j) => j !== i))} style={{ ...outlineBtn, padding: "0.5rem 0.7rem", borderRadius: 12 }}><Svg size={14}>{ICONS.x}</Svg></button>
          </div>
        ))}
        {questions.length < 6 ? (
          <button type="button" onClick={() => setQuestions((l) => [...l, { id: `q_${Date.now().toString(36)}`, label: "" }])} style={{ background: t.soft, border: `1px solid ${t.border}`, color: "#475569", borderRadius: 999, padding: "0.4rem 0.9rem", fontSize: "0.78rem", fontWeight: 600, cursor: "pointer" }}>+ Add a question</button>
        ) : null}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginTop: 20, alignItems: "end" }}>
        <div>
          <label style={label}>Winner picked</label>
          <div style={{ display: "flex", gap: 8 }}>
            {(["daily", "weekly", "monthly"] as const).map((c) => (
              <button key={c} type="button" onClick={() => setCadence(c)} aria-pressed={cadence === c} style={{ flex: 1, background: cadence === c ? t.main : "#fff", color: cadence === c ? INK : INK, border: `1px solid ${INK}`, borderRadius: 14, padding: "0.65rem 0.3rem", fontWeight: 700, fontSize: "0.82rem", cursor: "pointer", textTransform: "capitalize", fontFamily: "inherit" }}>{c}</button>
            ))}
          </div>
        </div>
        <div><label style={label}>Winner announced at</label><input type="datetime-local" style={input} value={announce} onChange={(e) => setAnnounce(e.target.value)} /></div>
      </div>

      <div style={{ ...card, boxShadow: "none", padding: "1rem 1.1rem", marginTop: 20 }}>
        <div style={{ fontWeight: 800 }}>Consolation offer for non-winners</div>
        <div style={{ fontSize: "0.76rem", color: SUB, margin: "4px 0 10px" }}>Everyone who doesn’t win unlocks this — turning your giveaway into a sales campaign.</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {([["code", "Discount code"], ["auto", "Auto store discount"]] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setCons((c) => ({ ...c, mode: k }))} aria-pressed={cons.mode === k} style={{ background: cons.mode === k ? t.main : "#fff", color: INK, border: `1px solid ${INK}`, borderRadius: 10, padding: "0.55rem", fontWeight: 700, fontSize: "0.8rem", cursor: "pointer", fontFamily: "inherit" }}>{l}</button>
          ))}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 12 }}>
          <div><label style={label}>Offer label</label><input style={input} value={cons.label} onChange={(e) => setCons((c) => ({ ...c, label: e.target.value }))} placeholder="₹100 OFF" maxLength={40} /></div>
          {cons.mode === "code" ? <div><label style={label}>Code buyers use</label><input style={{ ...input, fontFamily: "monospace" }} value={cons.code} onChange={(e) => setCons((c) => ({ ...c, code: e.target.value.toUpperCase() }))} placeholder="SAVE100" maxLength={20} /></div> : <div />}
        </div>
        <div style={{ marginTop: 12 }}><label style={label}>Valid until</label><input type="datetime-local" style={input} value={cons.validUntil} onChange={(e) => setCons((c) => ({ ...c, validUntil: e.target.value }))} /></div>
      </div>

      <ActionRow
        kind="giveaway"
        active={g.active}
        busy={busy}
        saveLabel="Launch giveaway"
        disabled={!prize.trim()}
        onSave={async () => { setBusy(true); await act({ action: "launchGiveaway", giveaway: payload() }); setBusy(false); }}
        onCancel={back}
      />
    </div>
  );
}

function defaultDateTime(h: number, m: number): string {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(h)}:${p(m)}`;
}

// ── Refer & Earn (LeadFlow) ──────────────────────────────────────────────────

type LfTab = "Overview" | "Campaigns" | "Leads" | "Referrers" | "Payouts";

function LeadflowPage({ offers, act, back, shopUrl }: { offers: PortalOffers; act: Act; back: () => void; shopUrl: string }) {
  const lf = offers.leadflow;
  const [tab, setTab] = useState<LfTab>("Overview");
  const stats = leadflowStats(lf);
  const balances = referrerBalances(lf);
  const t = THEME.leadflow;
  const base = shopUrl.replace(/\/+$/, "");

  const tabs: { key: LfTab; icon: React.ReactNode }[] = [
    { key: "Overview", icon: ICONS.chart },
    { key: "Campaigns", icon: ICONS.megaphone },
    { key: "Leads", icon: ICONS.leadflow },
    { key: "Referrers", icon: ICONS.users },
    { key: "Payouts", icon: ICONS.wallet },
  ];
  const statCard = (icon: React.ReactNode, bg: string, fg: string, value: string, name: string) => (
    <div style={{ ...card, boxShadow: "none", padding: "1.1rem" }}>
      <span style={{ width: 40, height: 40, borderRadius: 12, background: bg, color: fg, display: "grid", placeItems: "center" }}><Svg size={20}>{icon}</Svg></span>
      <div style={{ fontSize: "1.6rem", fontWeight: 800, marginTop: 12 }}>{value}</div>
      <div style={{ fontSize: "0.8rem", color: SUB }}>{name}</div>
    </div>
  );

  return (
    <div>
      <style>{`.lf-4{display:grid;grid-template-columns:repeat(4,1fr);gap:16px}.lf-3{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}@media(max-width:900px){.lf-4{grid-template-columns:1fr 1fr}.lf-3{grid-template-columns:1fr}}`}</style>
      <PageHead kind="leadflow" title="Refer & Earn" back={back} />
      <div style={{ background: "#fff", border: `1px solid #E2E8F0`, borderRadius: 4, overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "1rem 1.4rem", borderBottom: `1px solid ${INK}` }}>
          <span style={{ width: 44, height: 44, borderRadius: 12, background: "#2563EB", color: "#fff", display: "grid", placeItems: "center" }}><Svg size={22}>{ICONS.leadflow}</Svg></span>
          <div><div style={{ fontWeight: 800, fontSize: "1rem" }}>LeadFlow</div><div style={{ fontSize: "0.78rem", color: SUB }}>Lead Generation & Referral Platform</div></div>
        </div>
        <div style={{ display: "flex", gap: 6, padding: "0 1.2rem", borderBottom: `1px solid ${INK}`, overflowX: "auto" }} role="tablist">
          {tabs.map((x) => (
            <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} onClick={() => setTab(x.key)} style={{ background: "none", border: "none", borderBottom: `2px solid ${tab === x.key ? "#2563EB" : "transparent"}`, color: tab === x.key ? "#2563EB" : "#475569", fontWeight: tab === x.key ? 700 : 500, padding: "0.9rem 0.8rem", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 7, fontSize: "0.88rem", whiteSpace: "nowrap", fontFamily: "inherit" }}>
              <Svg size={15}>{x.icon}</Svg> {x.key}
            </button>
          ))}
        </div>
        <div style={{ padding: "1.4rem", background: "#FFFDF3" }}>
          {tab === "Overview" && (
            <>
              <div className="lf-4">
                {statCard(ICONS.leadflow, "#DBEAFE", "#2563EB", String(stats.total), "Total Leads")}
                {statCard(ICONS.users, "#D1FAE5", "#059669", String(stats.qualified), "Qualified Leads")}
                {statCard(ICONS.chart, "#FEF3C7", "#D97706", `${stats.conversionRate}%`, "Conversion Rate")}
                {statCard(<path d="M7 5h10M7 9h10M9 5c5 0 6 8-3 8h-1l8 7" />, "#FCE7F3", "#DB2777", `₹${stats.paidOut.toLocaleString("en-IN")}`, "Total Paid Out")}
              </div>
              <div style={{ ...card, boxShadow: "none", padding: "1.2rem 1.4rem", marginTop: 18 }}>
                <div style={{ fontWeight: 800, fontSize: "0.9rem", marginBottom: 14 }}>How LeadFlow Works</div>
                <div className="lf-4">
                  {([
                    ["#2563EB", "Create Campaign", "Set your lead price & what info to collect from prospects"],
                    ["#2563EB", "Add Referrers", "Add people who’ll refer leads — they get unique tracking links"],
                    ["#10B981", "Leads Flow In", "Referrers share links → prospects fill your inquiry form"],
                    ["#F59E0B", "Pay for Results", "Qualify leads you like → referrer earns money. Fair for both!"],
                  ] as const).map(([c, h, d], i) => (
                    <div key={h} style={{ display: "flex", gap: 10 }}>
                      <span style={{ width: 26, height: 26, borderRadius: "50%", background: c, color: "#fff", display: "grid", placeItems: "center", fontSize: "0.72rem", fontWeight: 800, flexShrink: 0 }}>{i + 1}</span>
                      <div><div style={{ fontWeight: 800, fontSize: "0.88rem" }}>{h}</div><div style={{ fontSize: "0.74rem", color: SUB, marginTop: 2, lineHeight: 1.45 }}>{d}</div></div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="lf-3" style={{ marginTop: 18 }}>
                {([
                  ["Campaigns", ICONS.megaphone, "Create Campaign", "Set up a lead gen campaign with custom form", "#2563EB"],
                  ["Leads", ICONS.leadflow, "Manage Leads", "Qualify, contact & convert your leads", "#059669"],
                  ["Payouts", ICONS.wallet, "Process Payouts", "Pay referrers for qualified leads", "#2563EB"],
                ] as [LfTab, React.ReactNode, string, string, string][]).map(([k, ic, h, d, bg]) => (
                  <button key={k} type="button" onClick={() => setTab(k)} style={{ textAlign: "left", background: bg, color: "#fff", border: "none", borderRadius: 18, padding: "1.2rem 1.3rem", cursor: "pointer", fontFamily: "inherit" }}>
                    <Svg size={24}>{ic}</Svg>
                    <div style={{ fontWeight: 800, fontSize: "1.05rem", marginTop: 14 }}>{h}</div>
                    <div style={{ fontSize: "0.85rem", opacity: 0.9, marginTop: 4, lineHeight: 1.4 }}>{d}</div>
                  </button>
                ))}
              </div>
            </>
          )}
          {tab === "Campaigns" && <CampaignsTab lf={lf} act={act} />}
          {tab === "Leads" && <LeadsTab offers={offers} act={act} />}
          {tab === "Referrers" && <ReferrersTab offers={offers} act={act} base={base} />}
          {tab === "Payouts" && <PayoutsTab offers={offers} balances={balances} act={act} />}
        </div>
      </div>
      <span style={{ display: "none", color: t.main }} />
    </div>
  );
}

const sectionTitle = (t: string, right?: React.ReactNode) => (
  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
    <div style={{ fontWeight: 800, fontSize: "1rem" }}>{t}</div>
    {right}
  </div>
);
const emptyBox = (emoji: string, t: string, d: string) => (
  <div style={{ ...card, boxShadow: "none", padding: "2.2rem 1rem", textAlign: "center" }}>
    <div style={{ fontSize: "1.8rem" }}>{emoji}</div>
    <div style={{ fontWeight: 800, marginTop: 6 }}>{t}</div>
    <div style={{ fontSize: "0.8rem", color: SUB, marginTop: 4 }}>{d}</div>
  </div>
);
const blueBtn: React.CSSProperties = { background: "#2563EB", color: "#fff", border: "none", borderRadius: 12, padding: "0.55rem 1.1rem", fontWeight: 700, fontSize: "0.85rem", cursor: "pointer", fontFamily: "inherit" };

function CampaignsTab({ lf, act }: { lf: PortalOffers["leadflow"]; act: Act }) {
  const [open, setOpen] = useState(lf.campaigns.length === 0);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("100");
  const [fields, setFields] = useState<string[]>(["Name", "Phone"]);
  return (
    <>
      {sectionTitle("Campaigns", <button type="button" style={blueBtn} onClick={() => setOpen((o) => !o)}>{open ? "Close" : "+ New campaign"}</button>)}
      {open ? (
        <div style={{ ...card, boxShadow: "none", padding: "1.1rem", marginBottom: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12 }}>
            <div><label style={label}>Campaign name</label><input style={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Refer a friend — Diwali" maxLength={80} /></div>
            <div><label style={label}>Lead price (₹)</label><input style={input} inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} /></div>
          </div>
          <label style={{ ...label, marginTop: 14 }}>Info to collect from prospects</label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {LEAD_FIELDS.map((f) => {
              const on = fields.includes(f);
              return <button key={f} type="button" aria-pressed={on} onClick={() => setFields((l) => (on ? l.filter((x) => x !== f) : [...l, f]))} style={{ background: on ? "#DBEAFE" : "#fff", border: `1px solid ${on ? "#2563EB" : "#CBD5E1"}`, color: on ? "#1D4ED8" : "#475569", borderRadius: 999, padding: "0.35rem 0.85rem", fontSize: "0.78rem", fontWeight: 600, cursor: "pointer" }}>{on ? "✓ " : ""}{f}</button>;
            })}
          </div>
          <button type="button" disabled={!name.trim()} style={{ ...blueBtn, marginTop: 14, opacity: name.trim() ? 1 : 0.5 }} onClick={async () => { if (await act({ action: "createCampaign", name, leadPrice: Number(price) || 0, fields })) { setName(""); setOpen(false); } }}>Create campaign</button>
        </div>
      ) : null}
      {lf.campaigns.length === 0 ? emptyBox("📣", "No campaigns yet", "Create one to start collecting referred leads.") : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {lf.campaigns.map((c) => {
            const n = lf.leads.filter((l) => l.campaignId === c.id).length;
            return (
              <div key={c.id} style={{ ...card, boxShadow: "none", padding: "0.9rem 1.1rem", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <div style={{ flex: "1 1 200px", minWidth: 0 }}>
                  <div style={{ fontWeight: 800 }}>{c.name} <span style={{ background: c.active ? "#DCFCE7" : "#F1F5F9", color: c.active ? "#15803D" : SUB, borderRadius: 999, padding: "0.1rem 0.55rem", fontSize: "0.66rem", marginLeft: 6 }}>{c.active ? "Active" : "Paused"}</span></div>
                  <div style={{ fontSize: "0.75rem", color: SUB }}>₹{c.leadPrice} per qualified lead · collects {c.fields.join(", ")} · {n} lead{n === 1 ? "" : "s"}</div>
                </div>
                <button type="button" style={{ ...outlineBtn, padding: "0.4rem 0.8rem", borderRadius: 10, fontSize: "0.78rem" }} onClick={() => void act({ action: "toggleCampaign", id: c.id })}>{c.active ? "Pause" : "Resume"}</button>
                <button type="button" style={{ background: "none", border: "none", color: "#B91C1C", fontWeight: 700, cursor: "pointer" }} onClick={async () => { if (await confirmDialog(`Delete "${c.name}" and its ${n} lead(s)?`, { title: "Delete campaign", confirmLabel: "Delete" })) void act({ action: "deleteCampaign", id: c.id }); }}>Delete</button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

const STATUS: Record<LeadRecord["status"], { bg: string; fg: string; label: string }> = {
  new: { bg: "#DBEAFE", fg: "#1D4ED8", label: "New" },
  qualified: { bg: "#D1FAE5", fg: "#047857", label: "Qualified" },
  converted: { bg: "#EDE9FE", fg: "#6D28D9", label: "Converted" },
  rejected: { bg: "#FEE2E2", fg: "#B91C1C", label: "Rejected" },
};

function LeadsTab({ offers, act }: { offers: PortalOffers; act: Act }) {
  const lf = offers.leadflow;
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ campaignId: lf.campaigns[0]?.id ?? "", referrerId: "", name: "", phone: "", email: "", city: "", message: "" });
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  return (
    <>
      {sectionTitle("Leads", <button type="button" style={blueBtn} disabled={lf.campaigns.length === 0} onClick={() => setOpen((o) => !o)}>{open ? "Close" : "+ Add lead"}</button>)}
      {lf.campaigns.length === 0 ? <div style={{ fontSize: "0.8rem", color: SUB, marginBottom: 12 }}>Create a campaign first — leads belong to a campaign.</div> : null}
      {open ? (
        <div style={{ ...card, boxShadow: "none", padding: "1.1rem", marginBottom: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div><label style={label}>Campaign</label><select style={input} value={f.campaignId} onChange={(e) => set("campaignId", e.target.value)}>{lf.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div><label style={label}>Referred by</label><select style={input} value={f.referrerId} onChange={(e) => set("referrerId", e.target.value)}><option value="">— Direct / none —</option>{lf.referrers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
            <div><label style={label}>Name *</label><input style={input} value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={80} /></div>
            <div><label style={label}>Phone</label><input style={input} value={f.phone} onChange={(e) => set("phone", e.target.value)} inputMode="tel" maxLength={30} /></div>
            <div><label style={label}>Email</label><input style={input} value={f.email} onChange={(e) => set("email", e.target.value)} maxLength={120} /></div>
            <div><label style={label}>City</label><input style={input} value={f.city} onChange={(e) => set("city", e.target.value)} maxLength={60} /></div>
          </div>
          <label style={{ ...label, marginTop: 12 }}>Message</label>
          <input style={input} value={f.message} onChange={(e) => set("message", e.target.value)} maxLength={300} />
          <button type="button" disabled={!f.name.trim() || !f.campaignId} style={{ ...blueBtn, marginTop: 14, opacity: f.name.trim() ? 1 : 0.5 }} onClick={async () => { if (await act({ action: "addLead", ...f })) { setF((p) => ({ ...p, name: "", phone: "", email: "", city: "", message: "" })); setOpen(false); } }}>Save lead</button>
        </div>
      ) : null}
      {lf.leads.length === 0 ? emptyBox("🔗", "No leads yet", "Leads from referrers and manual entries appear here.") : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {[...lf.leads].reverse().map((l) => {
            const camp = lf.campaigns.find((c) => c.id === l.campaignId);
            const ref = lf.referrers.find((r) => r.id === l.referrerId);
            const st = STATUS[l.status];
            return (
              <div key={l.id} style={{ ...card, boxShadow: "none", padding: "0.8rem 1.1rem", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                  <div style={{ fontWeight: 800 }}>{l.name} <span style={{ background: st.bg, color: st.fg, borderRadius: 999, padding: "0.1rem 0.55rem", fontSize: "0.66rem", marginLeft: 6 }}>{st.label}</span></div>
                  <div style={{ fontSize: "0.74rem", color: SUB, overflowWrap: "anywhere" }}>{[l.phone, l.email, l.city].filter(Boolean).join(" · ") || "No contact details"}</div>
                  <div style={{ fontSize: "0.72rem", color: SUB }}>{camp?.name ?? "Deleted campaign"} · {ref ? `via ${ref.name}` : "direct"}{l.message ? ` · “${l.message}”` : ""}</div>
                </div>
                <select aria-label={`Status for ${l.name}`} value={l.status} onChange={(e) => void act({ action: "setLeadStatus", id: l.id, status: e.target.value }, true)} style={{ border: `1px solid ${INK}`, borderRadius: 10, padding: "0.4rem 0.5rem", fontWeight: 600, fontSize: "0.8rem", background: "#fff" }}>
                  {(Object.keys(STATUS) as LeadRecord["status"][]).map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
                </select>
                {l.phone ? <a href={`https://wa.me/${l.phone.replace(/\D/g, "").length === 10 ? "91" : ""}${l.phone.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer" style={{ color: "#16A34A", fontWeight: 700, fontSize: "0.8rem", textDecoration: "none" }}>WhatsApp</a> : null}
                <button type="button" aria-label={`Delete ${l.name}`} onClick={async () => { if (await confirmDialog(`Delete the lead "${l.name}"?`, { title: "Delete lead", confirmLabel: "Delete" })) void act({ action: "deleteLead", id: l.id }); }} style={{ background: "none", border: "none", color: SUB, cursor: "pointer" }}><Svg size={14}>{ICONS.x}</Svg></button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function ReferrersTab({ offers, act, base }: { offers: PortalOffers; act: Act; base: string }) {
  const lf = offers.leadflow;
  const [open, setOpen] = useState(lf.referrers.length === 0);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  return (
    <>
      {sectionTitle("Referrers", <button type="button" style={blueBtn} onClick={() => setOpen((o) => !o)}>{open ? "Close" : "+ Add referrer"}</button>)}
      {open ? (
        <div style={{ ...card, boxShadow: "none", padding: "1.1rem", marginBottom: 16, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div style={{ flex: "1 1 180px" }}><label style={label}>Name</label><input style={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></div>
          <div style={{ flex: "1 1 160px" }}><label style={label}>Phone</label><input style={input} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" maxLength={30} /></div>
          <button type="button" disabled={!name.trim()} style={{ ...blueBtn, padding: "0.8rem 1.2rem", opacity: name.trim() ? 1 : 0.5 }} onClick={async () => { if (await act({ action: "addReferrer", name, phone })) { setName(""); setPhone(""); setOpen(false); } }}>Add</button>
        </div>
      ) : null}
      {lf.referrers.length === 0 ? emptyBox("🤝", "No referrers yet", "Add the people who’ll refer leads — each gets a unique tracking link.") : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {lf.referrers.map((r) => {
            const link = `${base}/refer?ref=${r.code}`;
            const n = lf.leads.filter((l) => l.referrerId === r.id).length;
            return (
              <div key={r.id} style={{ ...card, boxShadow: "none", padding: "0.85rem 1.1rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <div style={{ flex: 1, minWidth: 0 }}><b>{r.name}</b> <span style={{ color: SUB, fontSize: "0.76rem" }}>{r.phone} · {n} lead{n === 1 ? "" : "s"}</span></div>
                  <button type="button" onClick={async () => { if (await confirmDialog(`Remove ${r.name}? Their leads stay, marked direct.`, { title: "Remove referrer", confirmLabel: "Remove" })) void act({ action: "removeReferrer", id: r.id }); }} style={{ background: "none", border: "none", color: "#B91C1C", fontWeight: 700, cursor: "pointer" }}>Remove</button>
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label={`Tracking link for ${r.name}`} style={{ ...input, fontSize: "0.76rem", fontWeight: 500, padding: "0.45rem 0.7rem" }} />
                  <button type="button" onClick={() => { void navigator.clipboard?.writeText(link); toast("Tracking link copied", "success"); }} style={{ ...blueBtn, padding: "0 1rem" }}>Copy</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function PayoutsTab({ offers, balances, act }: { offers: PortalOffers; balances: ReturnType<typeof referrerBalances>; act: Act }) {
  const lf = offers.leadflow;
  const [amount, setAmount] = useState<Record<string, string>>({});
  return (
    <>
      {sectionTitle("Payouts")}
      <div style={{ fontSize: "0.8rem", color: SUB, marginBottom: 12 }}>A referrer earns the campaign’s lead price for each lead you mark <b>Qualified</b> or <b>Converted</b>. Pay them outside the app (UPI / cash), then record it here.</div>
      {balances.length === 0 ? emptyBox("💸", "Nothing to pay yet", "Add referrers and qualify their leads to see what you owe.") : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {balances.map((b) => {
            const r = lf.referrers.find((x) => x.id === b.referrerId);
            if (!r) return null;
            return (
              <div key={b.referrerId} style={{ ...card, boxShadow: "none", padding: "0.9rem 1.1rem", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                <div style={{ flex: "1 1 180px", minWidth: 0 }}>
                  <div style={{ fontWeight: 800 }}>{r.name}</div>
                  <div style={{ fontSize: "0.74rem", color: SUB }}>{b.qualified} qualified of {b.leads} · earned ₹{b.earned.toLocaleString("en-IN")} · paid ₹{b.paid.toLocaleString("en-IN")}</div>
                </div>
                <div style={{ textAlign: "right" }}><div style={{ fontSize: "0.64rem", color: SUB, fontWeight: 700 }}>OWED</div><div style={{ fontWeight: 800, fontSize: "1.1rem", color: b.balance > 0 ? "#B45309" : "#047857" }}>₹{b.balance.toLocaleString("en-IN")}</div></div>
                {b.balance > 0 ? (
                  <>
                    <input aria-label={`Payout amount for ${r.name}`} inputMode="decimal" placeholder={String(b.balance)} value={amount[b.referrerId] ?? ""} onChange={(e) => setAmount((p) => ({ ...p, [b.referrerId]: e.target.value.replace(/[^\d.]/g, "") }))} style={{ ...input, width: 100, padding: "0.5rem 0.6rem" }} />
                    <button type="button" style={blueBtn} onClick={async () => { if (await act({ action: "recordPayout", referrerId: b.referrerId, amount: Number(amount[b.referrerId]) || b.balance })) setAmount((p) => ({ ...p, [b.referrerId]: "" })); }}>Mark paid</button>
                  </>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
      {lf.payouts.length > 0 ? (
        <>
          <div style={{ fontWeight: 800, margin: "20px 0 10px" }}>Payout history</div>
          <div style={{ ...card, boxShadow: "none", padding: "0.3rem 1rem" }}>
            {[...lf.payouts].reverse().map((p) => (
              <div key={p.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "0.6rem 0", borderBottom: "1px solid #F1F5F9", fontSize: "0.82rem" }}>
                <span>{lf.referrers.find((r) => r.id === p.referrerId)?.name ?? "Removed referrer"} · <span style={{ color: SUB }}>{new Date(p.paidAt).toLocaleDateString("en-IN")}</span></span>
                <b>₹{p.amount.toLocaleString("en-IN")}</b>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </>
  );
}
