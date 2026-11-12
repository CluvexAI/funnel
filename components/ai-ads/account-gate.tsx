// AI Ads — Ad Portal account gate: Sign up (Account Setup) and Sign in. The portal (and any campaign launch) only
// opens once someone is signed in. The profile is stored per console user (see lib/sync/remote-key.ts, "ai-ads-account").
// The profile is also stored server-side (POST /api/ai-ads/account, lib/ai-ads/accounts.ts); this browser copy is the session.
// This is a profile + sign-in for the Ad Portal, not a password account: signing in confirms the email and phone
// that were used at sign-up.

"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, ReactNode } from "react";
import { remoteKey } from "@/lib/sync/remote-key";
import { COUNTRIES, DEFAULT_COUNTRY, countryByIso, flagUrl } from "./countries";
import { BUSINESS_NICHES } from "./business-niches";

const ACCOUNT_KEY = "cluvex:ai-ads-account";
const EVENT = "cluvex:ai-ads-account-updated";
const accountKey = remoteKey("ai-ads-account", ACCOUNT_KEY);

export interface BusinessProfile {
  name: string;
  niche: string;
  /** ISO code of the business location. */
  location: string;
  street: string;
  suite: string;
  city: string;
  zip: string;
  state: string;
  phoneCountry: string;
  phone: string;
}

export interface AdsAccount {
  business?: BusinessProfile;
  firstName: string;
  lastName: string;
  email: string;
  /** Digits only, without the country code. */
  phone: string;
  /** ISO code of the phone's country (dial code comes from it). Missing on older accounts = India. */
  country: string;
  createdAt: number;
  signedIn: boolean;
}

function parse(raw: string | null): AdsAccount | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<AdsAccount>;
    if (!v || typeof v.email !== "string") return null;
    return {
      firstName: String(v.firstName ?? ""),
      lastName: String(v.lastName ?? ""),
      email: v.email,
      phone: String(v.phone ?? ""),
      country: typeof v.country === "string" && v.country ? v.country : DEFAULT_COUNTRY,
      createdAt: Number(v.createdAt) || 0,
      signedIn: v.signedIn === true,
      business: v.business && typeof v.business.name === "string" ? (v.business as BusinessProfile) : undefined,
    };
  } catch {
    return null;
  }
}

interface ServerAccount {
  firstName: string; lastName: string; email: string; phone: string; country: string; business: BusinessProfile; createdAt: number;
}

const fromServer = (a: ServerAccount, signedIn: boolean): AdsAccount => ({
  firstName: a.firstName, lastName: a.lastName, email: a.email, phone: a.phone, country: a.country, business: a.business, createdAt: a.createdAt, signedIn,
});

async function api(body?: Record<string, unknown>): Promise<{ ok: boolean; error?: string; account?: ServerAccount | null; exists?: boolean }> {
  try {
    const res = await fetch("/api/ai-ads/account", body
      ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }
      : { cache: "no-store" });
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; account?: ServerAccount | null; exists?: boolean };
    return { ok: res.ok && j.ok !== false, error: j.error, account: j.account, exists: j.exists };
  } catch {
    return { ok: false, error: "Could not reach the server. Check your connection and try again." };
  }
}

/** Make sure the signed-in profile exists in the database (accounts made before that was stored only in this browser). */
export async function ensureServerAccount(local: AdsAccount): Promise<void> {
  const got = await api();
  if (got.ok && got.account) return;
  await api({ action: "adopt", firstName: local.firstName, lastName: local.lastName, email: local.email, phone: local.phone, country: local.country, business: local.business });
}

function subscribe(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  const off = accountKey.subscribe(cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    off();
  };
}

/** undefined = still loading (server / first paint); null = no account yet. */
export function useAdsAccount(): AdsAccount | null | undefined {
  const raw = useSyncExternalStore(
    subscribe,
    () => accountKey.get() ?? "",
    () => undefined as unknown as string,
  );
  if (raw === undefined) return undefined;
  return parse(raw || null);
}

function save(a: AdsAccount | null): void {
  accountKey.set(a ? JSON.stringify(a) : null);
  window.dispatchEvent(new Event(EVENT));
}

export function signOutAds(account: AdsAccount): void {
  save({ ...account, signedIn: false });
}

// ─── UI ───────────────────────────────────────────────────────────────────────

const boxStyle: CSSProperties = {
  display: "block",
  background: "var(--bg-elevated)",
  border: "1px solid var(--border)",
  borderRadius: 12,
  padding: "0.55rem 0.9rem 0.6rem",
};
const labelStyle: CSSProperties = { display: "block", fontSize: "0.68rem", fontWeight: 600, color: "var(--accent-light)", marginBottom: 2 };
export const bareInput: CSSProperties = {
  width: "100%",
  background: "transparent",
  border: "none",
  outline: "none",
  color: "var(--text-primary)",
  fontSize: "0.95rem",
  padding: 0,
};

export function Box({ label, children, id }: { label: string; children: ReactNode; id: string }) {
  return (
    <label htmlFor={id} style={boxStyle}>
      <span style={labelStyle}>{label}</span>
      {children}
    </label>
  );
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const IN_STATES = ["Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal", "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry"];
const US_STATES = ["Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "District of Columbia", "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire", "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming"];
const statesFor = (iso: string): string[] | null => (iso === "in" ? IN_STATES : iso === "us" ? US_STATES : null);

const selectStyle: CSSProperties = { ...{ width: "100%", background: "transparent", border: "none", outline: "none", color: "var(--text-primary)", fontSize: "0.95rem", padding: 0, cursor: "pointer" } };
const optionStyle: CSSProperties = { color: "#111", background: "#fff" };

/** Flag + country-code picker + number input. */
export function PhoneField({ id, country, phone, onCountry, onPhone }: { id: string; country: string; phone: string; onCountry: (iso: string) => void; onPhone: (v: string) => void }) {
  const [flagOk, setFlagOk] = useState(true);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
      {flagOk ? (
        // eslint-disable-next-line @next/next/no-img-element -- tiny external flag, hidden if it can't load
        <img src={flagUrl(country)} alt="" width={22} height={16} onError={() => setFlagOk(false)} style={{ borderRadius: 2, objectFit: "cover" }} />
      ) : (
        <span aria-hidden="true" style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--text-muted)" }}>{country.toUpperCase()}</span>
      )}
      <CountryPicker value={country} onChange={(iso) => { onCountry(iso); setFlagOk(true); }} />
      <span style={{ color: "var(--text-muted)", fontSize: "0.95rem" }}>+{countryByIso(country).dial}</span>
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        style={bareInput}
        placeholder={country === "in" ? "10-digit mobile number" : "Phone number"}
        value={phone}
        onChange={(e) => onPhone(e.target.value.replace(/\D/g, "").slice(0, 15))}
        autoComplete="tel-national"
      />
    </div>
  );
}

const phoneValid = (country: string, phone: string) => (country === "in" ? phone.length === 10 : phone.length >= 6);

/** Country-code dropdown with a scrollable, searchable list (visible scrollbar on the right). */
function CountryPicker({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const needle = q.trim().toLowerCase().replace(/^\+/, "");
  const list = needle ? COUNTRIES.filter((c) => c.name.toLowerCase().includes(needle) || c.dial.startsWith(needle)) : COUNTRIES;

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        type="button"
        id="ads-country"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Country code: ${countryByIso(value).name}`}
        onClick={() => { setOpen((o) => !o); setQ(""); }}
        style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", padding: "0 0.1rem", fontSize: "0.7rem" }}
      >
        ▾
      </button>
      {open ? (
        <div
          style={{
            position: "absolute", top: "calc(100% + 10px)", left: -48, width: 300, zIndex: 50,
            background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 12,
            boxShadow: "0 16px 40px rgba(0,0,0,0.5)", padding: "0.5rem",
          }}
        >
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search country or code"
            aria-label="Search countries"
            style={{ width: "100%", background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 8, padding: "0.45rem 0.6rem", color: "var(--text-primary)", fontSize: "0.82rem", outline: "none", marginBottom: "0.4rem" }}
          />
          <div role="listbox" className="country-list" style={{ maxHeight: 240, overflowY: "scroll" }}>
            {list.map((c) => (
              <button
                key={c.iso}
                type="button"
                role="option"
                aria-selected={c.iso === value}
                onClick={() => { onChange(c.iso); setOpen(false); }}
                style={{
                  display: "flex", width: "100%", justifyContent: "space-between", gap: "0.5rem", textAlign: "left", cursor: "pointer",
                  padding: "0.45rem 0.6rem", borderRadius: 8, border: "none", fontSize: "0.85rem",
                  color: "var(--text-primary)", background: c.iso === value ? "color-mix(in srgb, var(--accent) 22%, transparent)" : "transparent",
                }}
              >
                <span>{c.name}</span>
                <span style={{ color: "var(--text-muted)" }}>+{c.dial}</span>
              </button>
            ))}
            {list.length === 0 ? <div style={{ padding: "0.6rem", fontSize: "0.8rem", color: "var(--text-muted)" }}>No matches</div> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Business-niche dropdown: search box + grouped radio list with a visible scrollbar. */
export function NichePicker({ value, onChange, label = "Business Niche", placeholder = "Select Business Niche", id, clearable = false }: { value: string; onChange: (niche: string) => void; label?: string; placeholder?: string; id?: string; clearable?: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const needle = q.trim().toLowerCase();
  const groups = BUSINESS_NICHES
    .map((g) => ({
      category: g.category,
      niches: !needle || g.category.toLowerCase().includes(needle) ? g.niches : g.niches.filter((n) => n.toLowerCase().includes(needle)),
    }))
    .filter((g) => g.niches.length > 0);

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <div style={{ position: "relative" }}>
        <button
          type="button"
          id={id}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => { setOpen((o) => !o); setQ(""); }}
          style={{ ...boxStyle, width: "100%", textAlign: "left", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", paddingRight: clearable && value ? "3rem" : undefined }}
        >
          <span>
            <span style={labelStyle}>{label}</span>
            <span style={{ fontSize: "0.95rem", color: value ? "var(--text-primary)" : "var(--text-muted)" }}>{value || placeholder}</span>
          </span>
          {clearable && value ? null : <span aria-hidden="true" style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>{open ? "▴" : "▾"}</span>}
        </button>
        {clearable && value ? (
          <button
            type="button"
            aria-label={`Clear ${label}`}
            onClick={() => { onChange(""); setOpen(false); }}
            style={{ position: "absolute", right: 14, top: "50%", transform: "translateY(-50%)", width: 26, height: 26, borderRadius: "50%", border: "none", cursor: "pointer", background: "var(--accent)", color: "var(--on-accent, #fff)", fontSize: "0.85rem", lineHeight: 1 }}
          >
            ✕
          </button>
        ) : null}
      </div>
      {open ? (
        <div
          style={{
            position: "absolute", top: "calc(100% + 6px)", left: 0, right: 0, zIndex: 60,
            background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 12,
            boxShadow: "0 16px 40px rgba(0,0,0,0.5)", padding: "0.75rem",
          }}
        >
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search Categories & Niches"
            aria-label="Search categories and niches"
            style={{ width: "100%", background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 10, padding: "0.6rem 0.8rem", color: "var(--text-primary)", fontSize: "0.88rem", outline: "none", marginBottom: "0.6rem" }}
          />
          <div role="listbox" className="country-list" style={{ maxHeight: 300, overflowY: "scroll", paddingRight: 4 }}>
            {groups.map((g) => (
              <div key={g.category}>
                <div style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--accent-light)", margin: "0.7rem 0 0.35rem" }}>{g.category}</div>
                {g.niches.map((n) => {
                  const on = n === value;
                  return (
                    <button
                      key={n}
                      type="button"
                      role="option"
                      aria-selected={on}
                      onClick={() => { onChange(n); setOpen(false); }}
                      style={{ display: "flex", alignItems: "center", gap: "0.75rem", width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: "0.4rem 0.3rem", color: "var(--text-primary)", fontSize: "0.88rem", borderRadius: 8 }}
                    >
                      <span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: "50%", border: `1.5px solid ${on ? "var(--accent)" : "var(--text-muted)"}`, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        {on ? <span style={{ width: 10, height: 10, borderRadius: "50%", background: "var(--accent)" }} /> : null}
                      </span>
                      {n}
                    </button>
                  );
                })}
              </div>
            ))}
            {groups.length === 0 ? <div style={{ padding: "0.8rem 0.3rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>No niches match “{q}”. Try “Other / Not listed”.</div> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AdsAccountGate({ existing }: { existing: AdsAccount | null }) {
  // With an account on file the gate opens on Sign in; otherwise on Sign up.
  const [mode, setMode] = useState<"signup" | "signin" | "forgot">(existing ? "signin" : "signup");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [resetSent, setResetSent] = useState<string | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState(existing?.email ?? "");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState(existing?.country ?? DEFAULT_COUNTRY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Set when the server says this email already has an Ad Portal account.
  const [emailTaken, setEmailTaken] = useState(false);
  // Sign-up has two steps: 1 = Account Setup, 2 = Your Business Profile.
  const [step, setStep] = useState<1 | 2>(1);
  const [biz, setBiz] = useState<BusinessProfile>({ name: "", niche: "", location: "in", street: "", suite: "", city: "", zip: "", state: "", phoneCountry: existing?.country ?? DEFAULT_COUNTRY, phone: "" });
  const patchBiz = (p: Partial<BusinessProfile>) => setBiz((b) => ({ ...b, ...p }));

  // A browser with no local copy may still have an account on the server (made on another device / earlier).
  useEffect(() => {
    if (existing) return;
    let alive = true;
    void api().then((r) => {
      if (!alive || !r.ok || !r.account) return;
      save(fromServer(r.account, false)); // known account, not signed in here yet → the gate switches to Sign in
    });
    return () => { alive = false; };
  }, [existing]);
  useEffect(() => {
    if (existing && step === 1 && !firstName && !lastName) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to the account arriving from the server
      setMode("signin");
      setEmail((e) => e || existing.email);
      setCountry(existing.country);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing?.email]);

  async function signUp(e: React.FormEvent) {
    e.preventDefault();
    if (!firstName.trim()) return setError("Please enter your first name.");
    if (!EMAIL_RE.test(email.trim())) return setError("Please enter a valid email address.");
    // India numbers are exactly 10 digits; other countries vary (6–15).
    if (!phoneValid(country, phone)) return setError(country === "in" ? "Please enter your 10-digit phone number." : "Please enter a valid phone number.");
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    setError(null);
    // Duplicate check before asking for the business profile.
    setBusy(true);
    const dup = await api({ action: "exists", email: email.trim() });
    setBusy(false);
    if (dup.ok && dup.exists) { setEmailTaken(true); return setError("An Ad Portal account with this email already exists."); }
    setEmailTaken(false);
    // Business phone starts as the account phone.
    setBiz((b) => ({ ...b, phoneCountry: country, phone: b.phone || phone }));
    setStep(2);
  }

  async function finishSignUp(e: React.FormEvent) {
    e.preventDefault();
    if (!biz.name.trim()) return setError("Please enter your business name.");
    if (!biz.niche) return setError("Please select your business niche.");
    if (!biz.location) return setError("Please select your business location.");
    if (!biz.street.trim()) return setError("Please enter your street address.");
    if (!biz.city.trim()) return setError("Please enter your city.");
    if (!biz.zip.trim()) return setError("Please enter your zip / postal code.");
    if (!phoneValid(biz.phoneCountry, biz.phone)) return setError("Please enter a valid business phone number.");
    setError(null);
    setBusy(true);
    const r = await api({ action: "signup", firstName: firstName.trim(), lastName: lastName.trim(), email: email.trim(), phone, country, password, business: biz });
    setBusy(false);
    if (!r.ok || !r.account) {
      if (/already exists/i.test(r.error ?? "")) { setEmailTaken(true); setStep(1); }
      return setError(r.error ?? "Could not create your account.");
    }
    save(fromServer(r.account, true));
  }

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    if (!EMAIL_RE.test(email.trim())) return setError("Please enter your email address.");
    if (!password) return setError("Please enter your password.");
    setError(null);
    setBusy(true);
    const r = await api({ action: "signin", email: email.trim(), password });
    setBusy(false);
    if (!r.ok || !r.account) return setError(r.error ?? "Could not sign in.");
    setPassword("");
    save(fromServer(r.account, true));
  }

  async function forgot(e: React.FormEvent) {
    e.preventDefault();
    if (!EMAIL_RE.test(email.trim())) return setError("Please enter a valid email address.");
    setError(null);
    setBusy(true);
    const r = await api({ action: "forgot", email: email.trim() });
    setBusy(false);
    if (!r.ok) return setError(r.error ?? "Could not send the reset email.");
    setResetSent(email.trim());
  }

  const signup = mode === "signup";

  if (signup && step === 2) {
    const states = statesFor(biz.location);
    return (
      <div style={{ maxWidth: 440, margin: "2rem auto 3rem" }}>
        <div style={{ textAlign: "center", marginBottom: "0.6rem" }}>
          <button type="button" id="ads-biz-back" onClick={() => { setStep(1); setError(null); }} style={{ background: "none", border: "none", color: "var(--accent-light)", cursor: "pointer", fontSize: "0.82rem" }}>
            ← Back
          </button>
        </div>
        <h2 style={{ textAlign: "center", fontSize: "1.6rem", fontWeight: 600, marginBottom: "1.5rem", color: "var(--text-primary)" }}>Your Business Profile</h2>
        <form onSubmit={finishSignUp} style={{ display: "flex", flexDirection: "column", gap: "0.8rem" }} noValidate>
          <Box id="ads-biz-name" label="Business Name">
            <input id="ads-biz-name" style={bareInput} placeholder="Enter business name" value={biz.name} onChange={(e) => patchBiz({ name: e.target.value })} autoComplete="organization" />
          </Box>
          <div id="ads-biz-niche" style={{ position: "relative" }}>
            <NichePicker value={biz.niche} onChange={(v) => patchBiz({ niche: v })} />
          </div>
          <Box id="ads-biz-location" label="Business Location">
            <select id="ads-biz-location" style={selectStyle} value={biz.location} onChange={(e) => patchBiz({ location: e.target.value, state: "" })}>
              <option value="" style={optionStyle}>Select a country location</option>
              {COUNTRIES.map((c) => <option key={c.iso} value={c.iso} style={optionStyle}>{c.name}</option>)}
            </select>
          </Box>
          <Box id="ads-biz-street" label="Business Street Address">
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <input id="ads-biz-street" style={bareInput} placeholder="Enter Street Address" value={biz.street} onChange={(e) => patchBiz({ street: e.target.value })} autoComplete="street-address" />
              <input aria-label="Suite number" style={{ ...bareInput, width: 110, textAlign: "right", fontSize: "0.8rem" }} placeholder="Suite Number" value={biz.suite} onChange={(e) => patchBiz({ suite: e.target.value })} />
            </div>
          </Box>
          <Box id="ads-biz-city" label="City">
            <input id="ads-biz-city" style={bareInput} placeholder="Enter city" value={biz.city} onChange={(e) => patchBiz({ city: e.target.value })} autoComplete="address-level2" />
          </Box>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.8rem" }}>
            <Box id="ads-biz-zip" label="Zipcode">
              <input id="ads-biz-zip" style={bareInput} placeholder="Enter zip code" value={biz.zip} onChange={(e) => patchBiz({ zip: e.target.value })} autoComplete="postal-code" />
            </Box>
            <Box id="ads-biz-state" label="State">
              {states ? (
                <select id="ads-biz-state" style={{ ...selectStyle, color: biz.state ? "var(--text-primary)" : "var(--text-muted)" }} value={biz.state} onChange={(e) => patchBiz({ state: e.target.value })}>
                  <option value="" style={optionStyle}>Select State</option>
                  {states.map((st) => <option key={st} value={st} style={optionStyle}>{st}</option>)}
                </select>
              ) : (
                <input id="ads-biz-state" style={bareInput} placeholder="State / region" value={biz.state} onChange={(e) => patchBiz({ state: e.target.value })} autoComplete="address-level1" />
              )}
            </Box>
          </div>
          <Box id="ads-biz-phone" label="Business phone number">
            <PhoneField id="ads-biz-phone" country={biz.phoneCountry} phone={biz.phone} onCountry={(iso) => patchBiz({ phoneCountry: iso })} onPhone={(v) => patchBiz({ phone: v })} />
          </Box>

          {error ? (
            <div role="alert" style={{ fontSize: "0.78rem", color: "#EF4444", background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", borderRadius: 10, padding: "0.5rem 0.75rem" }}>
              {error}
            </div>
          ) : null}
          <button type="submit" id="ads-biz-continue" disabled={busy} className="btn-primary" style={{ padding: "0.95rem", fontSize: "1rem", justifyContent: "center", marginTop: "0.4rem" }}>
            {busy ? "Saving…" : "Continue"}
          </button>
        </form>
        <p style={{ textAlign: "center", fontSize: "0.85rem", color: "var(--text-muted)", marginTop: "1.4rem" }}>
          Already have an account?{" "}
          <button type="button" onClick={() => { setMode("signin"); setStep(1); setError(null); }} style={{ background: "none", border: "none", color: "var(--accent-light)", cursor: "pointer", fontWeight: 600, padding: 0, fontSize: "inherit" }}>
            Login
          </button>
        </p>
      </div>
    );
  }

  const linkBtn: React.CSSProperties = { background: "none", border: "none", color: "var(--accent-light)", cursor: "pointer", fontWeight: 600, padding: 0, fontSize: "inherit" };
  const errorBox = error ? (
    <div role="alert" style={{ fontSize: "0.78rem", color: "#EF4444", background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", borderRadius: 10, padding: "0.5rem 0.75rem" }}>
      {error}
      {signup && emailTaken ? (
        <>
          {" "}
          <button type="button" onClick={() => { setMode("signin"); setError(null); setEmailTaken(false); }} style={{ ...linkBtn, fontWeight: 700, textDecoration: "underline" }}>
            Log in instead
          </button>
        </>
      ) : null}
    </div>
  ) : null;

  const passwordBox = (id: string, label: string, placeholder: string, autoComplete: string) => (
    <Box id={id} label={label}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <input id={id} type={showPw ? "text" : "password"} style={bareInput} placeholder={placeholder} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={autoComplete} />
        <button type="button" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? "Hide password" : "Show password"} style={{ ...linkBtn, fontSize: "0.72rem", fontWeight: 600 }}>
          {showPw ? "Hide" : "Show"}
        </button>
      </div>
    </Box>
  );

  // ── Forgot password
  if (mode === "forgot") {
    if (resetSent) {
      return (
        <div style={{ maxWidth: 440, margin: "2.5rem auto 3rem", textAlign: "center" }}>
          <div aria-hidden="true" style={{ width: 64, height: 64, borderRadius: "50%", margin: "0 auto 1rem", display: "flex", alignItems: "center", justifyContent: "center", background: "color-mix(in srgb, var(--accent) 16%, transparent)", color: "var(--accent-light)", fontSize: "1.8rem" }}>✉</div>
          <h2 style={{ fontSize: "1.4rem", fontWeight: 600, marginBottom: "0.6rem", color: "var(--text-primary)" }}>Check your email</h2>
          <p style={{ fontSize: "0.88rem", color: "var(--text-muted)", lineHeight: 1.6, marginBottom: "1.5rem" }}>
            If an Ad Portal account exists for <strong style={{ color: "var(--text-secondary)" }}>{resetSent}</strong>, we&apos;ve emailed it a new temporary password. Use it to log in.
          </p>
          <button type="button" className="btn-primary" id="ads-forgot-back-login" style={{ padding: "0.95rem 2rem", fontSize: "1rem" }} onClick={() => { setMode("signin"); setResetSent(null); setPassword(""); setError(null); }}>
            Back to Login
          </button>
        </div>
      );
    }
    return (
      <div style={{ maxWidth: 440, margin: "2.5rem auto 3rem" }}>
        <h2 style={{ textAlign: "center", fontSize: "1.6rem", fontWeight: 600, marginBottom: "0.6rem", color: "var(--text-primary)" }}>Forgot Password</h2>
        <p style={{ textAlign: "center", fontSize: "0.88rem", color: "var(--text-muted)", marginBottom: "1.5rem", lineHeight: 1.6 }}>
          Enter your email, and we will send you an email with a new password.
        </p>
        <form onSubmit={forgot} style={{ display: "flex", flexDirection: "column", gap: "0.8rem" }} noValidate>
          <Box id="ads-forgot-email" label="Email Address">
            <input id="ads-forgot-email" type="email" style={bareInput} placeholder="Enter your email address" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus />
          </Box>
          {errorBox}
          <button type="submit" id="ads-forgot-submit" disabled={busy} className="btn-primary" style={{ padding: "0.95rem", fontSize: "1rem", justifyContent: "center", marginTop: "0.4rem" }}>
            {busy ? "Sending…" : "Submit"}
          </button>
        </form>
        <p style={{ textAlign: "center", fontSize: "0.85rem", marginTop: "1.4rem" }}>
          <button type="button" id="ads-forgot-back" onClick={() => { setMode("signin"); setError(null); }} style={linkBtn}>Back to Login</button>
        </p>
      </div>
    );
  }

  // ── Sign in
  if (!signup) {
    return (
      <div style={{ maxWidth: 440, margin: "2.5rem auto 3rem" }}>
        <h2 style={{ textAlign: "center", fontSize: "1.6rem", fontWeight: 600, marginBottom: "1.5rem", color: "var(--text-primary)" }}>Login To Your Account</h2>
        <form onSubmit={signIn} style={{ display: "flex", flexDirection: "column", gap: "0.8rem" }} noValidate>
          <Box id="ads-email" label="Email">
            <input id="ads-email" type="email" style={bareInput} placeholder="Enter your email address" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          </Box>
          {passwordBox("ads-password", "Password", "Enter your password", "current-password")}
          <div style={{ textAlign: "right", marginTop: "-0.2rem" }}>
            <button type="button" id="ads-forgot-link" onClick={() => { setMode("forgot"); setError(null); }} style={{ ...linkBtn, fontSize: "0.82rem" }}>Forgot password?</button>
          </div>
          {errorBox}
          <button type="submit" id="ads-account-continue" disabled={busy} className="btn-primary" style={{ padding: "0.95rem", fontSize: "1rem", justifyContent: "center", marginTop: "0.4rem" }}>
            {busy ? "Please wait…" : "Log in"}
          </button>
        </form>
        <p style={{ textAlign: "center", fontSize: "0.85rem", color: "var(--text-muted)", marginTop: "1.4rem" }}>
          Don&apos;t have an account?{" "}
          <button type="button" id="ads-account-switch" onClick={() => { setMode("signup"); setError(null); }} style={linkBtn}>New Account Setup</button>
        </p>
      </div>
    );
  }

  // ── Sign up, step 1
  return (
    <div style={{ maxWidth: 440, margin: "2.5rem auto 3rem" }}>
      <h2 style={{ textAlign: "center", fontSize: "1.6rem", fontWeight: 600, marginBottom: "1.5rem", color: "var(--text-primary)" }}>Account Setup</h2>
      <form onSubmit={signUp} style={{ display: "flex", flexDirection: "column", gap: "0.8rem" }} noValidate>
        <Box id="ads-first-name" label="First Name">
          <input id="ads-first-name" style={bareInput} placeholder="Enter first name" value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" />
        </Box>
        <Box id="ads-last-name" label="Last Name">
          <input id="ads-last-name" style={bareInput} placeholder="Enter last name" value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="family-name" />
        </Box>
        <Box id="ads-email" label="Email">
          <input
            id="ads-email"
            type="email"
            style={bareInput}
            placeholder="Enter your email address"
            value={email}
            onChange={(e) => { setEmail(e.target.value); setEmailTaken(false); }}
            onBlur={() => {
              const v = email.trim();
              if (!EMAIL_RE.test(v)) return;
              void api({ action: "exists", email: v }).then((r) => {
                if (r.ok && r.exists) { setEmailTaken(true); setError("An Ad Portal account with this email already exists."); }
              });
            }}
            autoComplete="email"
            aria-invalid={emailTaken}
          />
        </Box>
        {passwordBox("ads-new-password", "Password", "Create a password (8+ characters)", "new-password")}
        <Box id="ads-phone" label="Phone Number">
          <PhoneField id="ads-phone" country={country} phone={phone} onCountry={setCountry} onPhone={setPhone} />
        </Box>
        {errorBox}
        <button type="submit" id="ads-account-continue" disabled={busy} className="btn-primary" style={{ padding: "0.95rem", fontSize: "1rem", justifyContent: "center", marginTop: "0.4rem" }}>
          {busy ? "Please wait…" : "Continue"}
        </button>
      </form>
      <p style={{ textAlign: "center", fontSize: "0.85rem", color: "var(--text-muted)", marginTop: "1.4rem" }}>
        Already have an account?{" "}
        <button type="button" id="ads-account-switch" onClick={() => { setMode("signin"); setError(null); }} style={linkBtn}>Login</button>
      </p>
    </div>
  );
}
