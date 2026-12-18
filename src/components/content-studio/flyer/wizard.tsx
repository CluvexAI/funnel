// New flyer, in four steps: what it is for, the business, the campaign (with the Offer Generator), and the look. Nothing is made until the last button.

"use client";

import { useState } from "react";
import { toast } from "@/components/pipeline/ui";
import { CAMPAIGN_LABEL, CAMPAIGN_TYPES, FONT_KEYS, MAX_VARIATIONS, MIN_VARIATIONS, SCHEME_KEYS, STYLE_KEYS, type FlyerCampaign, type FlyerDesign, type FlyerProfile, type SavedOffer } from "@/lib/content-studio/flyer/types";
import { GOAL_LABEL, OFFER_GOALS, type OfferGoal } from "@/lib/content-studio/flyer/goals";
import type { OfferIdea } from "@/lib/content-studio/flyer/offers";
import { offerIdeas, removeOffer, saveOffer, type Defaults } from "./api";
import type { MediaAsset } from "@/lib/content-studio/types";

const STEPS = ["Purpose", "Business", "Campaign", "Design"] as const;
const SCHEME_LABEL: Record<string, string> = { brand: "My brand colours", contrast: "High contrast", warm: "Warm", cool: "Cool", dark: "Dark", light: "Light" };
const addDays = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

export function Wizard({ portalId, defaults, saved, media, busy, onCreate, onCancel, onSavedChange }: {
  portalId: string; defaults: Defaults; saved: SavedOffer[]; media: MediaAsset[]; busy: boolean;
  onCreate: (v: { profile: FlyerProfile; campaign: FlyerCampaign; design: FlyerDesign }) => void; onCancel: () => void; onSavedChange: () => void;
}) {
  const [step, setStep] = useState(0);
  const [profile, setProfile] = useState<FlyerProfile>(defaults.profile);
  const [campaign, setCampaign] = useState<FlyerCampaign>(defaults.campaign);
  const [design, setDesign] = useState<FlyerDesign>(defaults.design);
  const [goal, setGoal] = useState<OfferGoal>("new-customers");
  const [ideas, setIdeas] = useState<OfferIdea[]>([]);
  const [thinking, setThinking] = useState(false);
  const pr = (k: keyof FlyerProfile) => (e: { target: { value: string } }) => setProfile((p) => ({ ...p, [k]: e.target.value }));
  const ca = (k: keyof FlyerCampaign) => (e: { target: { value: string } }) => setCampaign((c) => ({ ...c, [k]: e.target.value }));
  const photos = media.filter((m) => m.type === "image" && m.source === "upload");

  const problem = step === 1 && !profile.businessName.trim() ? "Add the business name." : step === 2 && !campaign.title.trim() && !campaign.mainOffer.trim() ? "Add a campaign title or the main offer." : step === 2 && campaign.startDate && campaign.endDate && campaign.endDate < campaign.startDate ? "The end date is before the start date." : "";

  async function suggest() {
    setThinking(true);
    try { setIdeas((await offerIdeas(portalId, { profile, campaign, goal })).ideas); } catch (e) { toast(e instanceof Error ? e.message : "Could not make offer ideas.", "error"); } finally { setThinking(false); }
  }
  const use = (i: OfferIdea | SavedOffer) => setCampaign((c) => ({ ...c, title: i.headline, mainOffer: i.offerLine, discount: i.discount, cta: i.cta, terms: i.terms, endDate: addDays(i.validDays), startDate: c.startDate || addDays(0) }));

  return (
    <div className="card" style={{ padding: 16, display: "grid", gap: 14 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {STEPS.map((s, i) => <span key={s} className={`badge ${i === step ? "" : "badge-neutral"}`}>{i + 1}. {s}</span>)}
      </div>

      {step === 0 && (
        <div style={{ display: "grid", gap: 8 }}>
          <b>What is this flyer for?</b>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(210px,1fr))", gap: 8 }}>
            {CAMPAIGN_TYPES.map((t) => <button key={t} className={campaign.type === t ? "btn-primary" : "btn-secondary"} onClick={() => setCampaign((c) => ({ ...c, type: t }))}>{CAMPAIGN_LABEL[t]}</button>)}
          </div>
        </div>
      )}

      {step === 1 && (
        <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))" }}>
          <label>Business name<input className="input" value={profile.businessName} onChange={pr("businessName")} maxLength={80} /></label>
          <label>Category<input className="input" value={profile.category} onChange={pr("category")} maxLength={80} /></label>
          <label>Phone<input className="input" value={profile.phone} onChange={pr("phone")} maxLength={40} /></label>
          <label>Website<input className="input" value={profile.website} onChange={pr("website")} maxLength={120} /></label>
          <label>Address<input className="input" value={profile.address} onChange={pr("address")} maxLength={140} /></label>
          <label>Brand colour<input className="input" value={profile.primary} onChange={pr("primary")} placeholder="#C2185B" maxLength={7} /></label>
          <div style={{ gridColumn: "1 / -1", fontSize: 12, opacity: 0.75 }}>{profile.logo ? "The saved logo will be placed on every flyer." : "No logo is saved for this client, so the flyers will carry the business name only."}</div>
        </div>
      )}

      {step === 2 && (
        <div style={{ display: "grid", gap: 10 }}>
          <div className="card" style={{ padding: 10, display: "grid", gap: 8 }}>
            <b>Offer ideas</b>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <select className="input" style={{ width: "auto" }} value={goal} onChange={(e) => setGoal(e.target.value as OfferGoal)}>{OFFER_GOALS.map((g) => <option key={g} value={g}>{GOAL_LABEL[g]}</option>)}</select>
              <button className="btn-secondary" onClick={suggest} disabled={thinking || !profile.businessName.trim()}>{thinking ? "Thinking…" : "Suggest 3 offers"}</button>
              <span style={{ fontSize: 12, opacity: 0.7 }}>Ideas only use what this business sells. Check them before you use one.</span>
            </div>
            {ideas.map((i) => (
              <div key={i.headline + i.offerLine} style={{ display: "flex", gap: 8, alignItems: "center", borderTop: "1px solid var(--border, #ddd)", paddingTop: 6 }}>
                <div style={{ flex: 1, fontSize: 13 }}><b>{i.headline}</b> {i.discount && <span className="badge">{i.discount}</span>}<div style={{ opacity: 0.8 }}>{i.offerLine}. {i.subheadline}</div></div>
                <button className="btn-primary" onClick={() => use(i)}>Use</button>
                <button className="btn-ghost" onClick={() => saveOffer(portalId, i).then(() => { toast("Saved.", "success"); onSavedChange(); }).catch((e) => toast(e.message, "error"))}>Save</button>
              </div>
            ))}
            {saved.length > 0 && <div style={{ fontSize: 12 }}>Saved: {saved.slice(0, 6).map((s) => <span key={s.id} style={{ marginRight: 8 }}><button className="btn-ghost" onClick={() => use(s)}>{s.headline}</button><button className="btn-ghost" aria-label="Remove saved offer" onClick={() => removeOffer(portalId, s.id).then(onSavedChange).catch(() => undefined)}>×</button></span>)}</div>}
          </div>
          <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))" }}>
            <label>Title<input className="input" value={campaign.title} onChange={ca("title")} maxLength={80} /></label>
            <label>Main offer<input className="input" value={campaign.mainOffer} onChange={ca("mainOffer")} maxLength={120} /></label>
            <label>Price (copied exactly)<input className="input" value={campaign.price} onChange={ca("price")} placeholder="₹499" maxLength={30} /></label>
            <label>Discount (copied exactly)<input className="input" value={campaign.discount} onChange={ca("discount")} placeholder="20%" maxLength={40} /></label>
            <label>Starts<input className="input" type="date" value={campaign.startDate} onChange={ca("startDate")} /></label>
            <label>Ends<input className="input" type="date" value={campaign.endDate} onChange={ca("endDate")} /></label>
            <label>Button text<input className="input" value={campaign.cta} onChange={ca("cta")} placeholder="Book today" maxLength={40} /></label>
            <label>Who is it for?<input className="input" value={campaign.audience} onChange={ca("audience")} maxLength={80} /></label>
            <label style={{ gridColumn: "1 / -1" }}>Terms (shown as written)<input className="input" value={campaign.terms} onChange={ca("terms")} maxLength={240} /></label>
            <label style={{ gridColumn: "1 / -1" }}>Anything else the flyer should say<textarea className="input" value={campaign.description} onChange={ca("description")} maxLength={300} rows={2} /></label>
          </div>
        </div>
      )}

      {step === 3 && (
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))" }}>
          <label>Style<select className="input" value={design.style} onChange={(e) => setDesign((d) => ({ ...d, style: e.target.value as FlyerDesign["style"] }))}>{STYLE_KEYS.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}</select></label>
          <label>Colours<select className="input" value={design.scheme} onChange={(e) => setDesign((d) => ({ ...d, scheme: e.target.value as FlyerDesign["scheme"] }))}>{SCHEME_KEYS.map((s) => <option key={s} value={s}>{SCHEME_LABEL[s] ?? s}</option>)}</select></label>
          <label>Font<select className="input" value={design.font} onChange={(e) => setDesign((d) => ({ ...d, font: e.target.value as FlyerDesign["font"] }))}>{FONT_KEYS.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}</select></label>
          <label>How many designs ({MIN_VARIATIONS} to {MAX_VARIATIONS})<input className="input" type="number" min={MIN_VARIATIONS} max={MAX_VARIATIONS} value={design.variations} onChange={(e) => setDesign((d) => ({ ...d, variations: Math.max(MIN_VARIATIONS, Math.min(MAX_VARIATIONS, Number(e.target.value) || MIN_VARIATIONS)) }))} /></label>
          <label style={{ gridColumn: "1 / -1" }}>Picture
            <select className="input" value={design.mode === "photo" ? design.photoUrl : "ai"} onChange={(e) => setDesign((d) => e.target.value === "ai" ? { ...d, mode: "promotional", photoUrl: "" } : { ...d, mode: "photo", photoUrl: e.target.value })}>
              <option value="ai">Make an illustration for me (uses 1 credit per design when AI pictures are set up)</option>
              {photos.map((m) => <option key={m.id} value={m.storageUrl}>My photo: {m.fileName}</option>)}
            </select>
          </label>
          <div style={{ gridColumn: "1 / -1", fontSize: 12, opacity: 0.75 }}>An AI picture is always shown as an illustration, never as a photo of the business. If AI pictures are not set up, designed artwork is used and nothing is charged.</div>
        </div>
      )}

      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button className="btn-ghost" onClick={step === 0 ? onCancel : () => setStep(step - 1)}>{step === 0 ? "Cancel" : "Back"}</button>
        <div style={{ flex: 1, fontSize: 12, color: "#dc2626" }}>{problem}</div>
        {step < 3 ? <button className="btn-primary" disabled={!!problem} onClick={() => setStep(step + 1)}>Next</button>
          : <button className="btn-primary" disabled={busy || !!problem} onClick={() => onCreate({ profile, campaign, design })}>{busy ? "Starting…" : `Make ${design.variations} flyers`}</button>}
      </div>
    </div>
  );
}
