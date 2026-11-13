"use client";

/**
 * Ad Portal sign-up / log-in gate shown inside the Paid Ads window.
 *
 * Device-local for now: the account (name, email, phone, salted password hash) is kept in
 * localStorage per portal slug. All browser-only reads happen after mount so the first
 * client render matches the server render (no hydration mismatch).
 */

import { useCallback, useEffect, useRef, useState } from "react";

export interface AdPortalBusiness {
  name: string;
  niche: string;
  country: string;
  street: string;
  suite: string;
  city: string;
  zip: string;
  state: string;
  phone: string;
}

export interface AdPortalAccount {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  business?: AdPortalBusiness;
  salt: string;
  hash: string;
}

const COUNTRIES = [
  { code: "IN", dial: "+91" },
  { code: "US", dial: "+1" },
  { code: "GB", dial: "+44" },
  { code: "AE", dial: "+971" },
  { code: "AU", dial: "+61" },
  { code: "CA", dial: "+1" },
  { code: "SG", dial: "+65" },
];

export const NICHE_GROUPS: { label: string; items: string[] }[] = [
  { label: "Automotive", items: ["Auto Cleaning", "Auto Dealers", "Auto Repair / Maintenance", "Auto Wraps / Coating", "Boating Sales", "Yacht Broker", "Yacht Charter", "Yacht Sales"] },
  { label: "Beauty & Spas", items: ["Barbershops", "Body Sculpting", "Brows & Lashes", "Cosmetic Procedures", "Day Spa", "Fashion", "Massage", "Medical spas", "Nail Salon", "Permanent Makeup", "Salons", "Tanning", "Tattoo"] },
  { label: "Building / Repairs", items: ["Backyard / Landscaping Construction", "Bathroom Remodel", "Custom Home Builder", "Epoxy Flooring", "Home Remodeling", "Roofing"] },
  { label: "Fitness", items: ["Fitness Classes", "Gyms", "Martial Arts", "Med Spa", "Physical Therapist", "Sports", "Weight Loss / GLP-1", "Yoga"] },
  { label: "Home Services", items: ["Carpet / Upholstery Cleaning", "Concrete Services", "Custom Closets", "Electrician", "Exterior Screens", "Fencing Company", "Flooring", "Gutter Cleaning", "Home Inspectors", "Home Repairs", "House Cleaning", "HVAC", "HVAC commercial", "HVAC residential", "Landscaping", "Mattress", "Pergalas", "Pest Control", "Plumbing", "Pressure Washing", "Restoration Services", "Security", "Specialty Services", "Tiny Home Builder", "Window Cleaning", "Window Installations", "Window Treatments"] },
  { label: "Local Services", items: ["Adult Day Care", "Axe Throwing", "Child Care", "Churches", "Classes", "Funeral Homes", "Laundry", "Movers", "Paintball Center", "Pet Services", "Pharmacy", "Private Schools", "Real Estate Appraisers", "Senior Assisted Living", "Sporting Goods Retail", "Trucking & Apparel"] },
  { label: "Medical", items: ["Imaging Centers", "Massage Therapists", "Mental Health", "Neuropathy", "Ophthalmologists / Optometrist", "Otolaryngology / Audiology", "Physical Therapy", "Podiatrist", "Regenerative Medicine", "Vision", "Weight Loss"] },
  { label: "Professional Services", items: ["Accounting", "Authors", "Coaches", "Commercial Insurance", "Digital Marketing Agency", "Direct Primary Care", "Electronics Repair", "Entertainment Services", "Event Rental", "Final Expenses", "Finance", "Financial Services", "Franchise Marketing", "Health Insurance", "Home Improvement Campaign Templates", "Home Insurance", "Hospice Agency", "Income Tax Course", "Investing", "IUL Life Insurance", "Lawyers", "Life Insurance", "Limo Services", "Marketing Agency", "Mortgage Brokers", "Music Lessons", "Parent Offer Campaign Templates", "Photography", "Power Dialer", "Retirement Planners", "Saas Agency", "Service Campaign Templates", "Shipping Logistics", "Small Business Lending", "Software Development", "Softwave Therapy", "Speakers", "Tax Preparation Services", "Tax Software", "TRT Clinic", "Wedding Planning Services", "Wellness Campaign Templates"] },
  { label: "Real Estate", items: ["Property Management", "Real Estate Agents", "Real Estate Investing", "Real Estate Wholesalers"] },
  { label: "Events & Entertainment", items: ["Fishing Charters", "Fun & Leisure", "Sightseeing & Tours", "Sports & Outdoors", "Wedding Florist", "Wedding Hair & Makeup", "Wedding Photography", "Wedding Videography"] },
  { label: "Therapy", items: ["Therapy / Counseling"] },
  { label: "Artificial Intelligence", items: ["AI Agents", "AI Marketing"] },
  { label: "Food & Dining", items: ["Pizzeria", "Family Restaurant", "Cafe & Bakery", "Chinese Restaurant", "North Indian Restaurant", "Sweet Shop", "Cloud Kitchen"] },
  { label: "Other", items: ["Other"] },
];
const COUNTRY_NAMES = [
  "Afghanistan", "Albania", "Algeria", "Andorra", "Angola", "Antigua and Barbuda", "Argentina", "Armenia", "Australia", "Austria", "Azerbaijan",
  "Bahamas", "Bahrain", "Bangladesh", "Barbados", "Belarus", "Belgium", "Belize", "Benin", "Bhutan", "Bolivia", "Bosnia and Herzegovina", "Botswana", "Brazil",
  "British Indian Ocean Territory", "Brunei", "Bulgaria", "Burkina Faso", "Burundi",
  "Cabo Verde", "Cambodia", "Cameroon", "Canada", "Central African Republic", "Chad", "Chile", "China", "Colombia", "Comoros", "Congo", "Costa Rica", "Croatia", "Cuba", "Cyprus", "Czechia",
  "Denmark", "Djibouti", "Dominica", "Dominican Republic", "DR Congo",
  "Ecuador", "Egypt", "El Salvador", "Equatorial Guinea", "Eritrea", "Estonia", "Eswatini", "Ethiopia",
  "Fiji", "Finland", "France", "Gabon", "Gambia", "Georgia", "Germany", "Ghana", "Greece", "Grenada", "Guatemala", "Guinea", "Guinea-Bissau", "Guyana",
  "Haiti", "Honduras", "Hong Kong", "Hungary", "Iceland", "India", "Indonesia", "Iran", "Iraq", "Ireland", "Israel", "Italy", "Ivory Coast",
  "Jamaica", "Japan", "Jordan", "Kazakhstan", "Kenya", "Kiribati", "Kosovo", "Kuwait", "Kyrgyzstan",
  "Laos", "Latvia", "Lebanon", "Lesotho", "Liberia", "Libya", "Liechtenstein", "Lithuania", "Luxembourg",
  "Macao", "Madagascar", "Malawi", "Malaysia", "Maldives", "Mali", "Malta", "Marshall Islands", "Mauritania", "Mauritius", "Mexico", "Micronesia", "Moldova", "Monaco", "Mongolia", "Montenegro", "Morocco", "Mozambique", "Myanmar",
  "Namibia", "Nauru", "Nepal", "Netherlands", "New Zealand", "Nicaragua", "Niger", "Nigeria", "North Korea", "North Macedonia", "Norway",
  "Oman", "Pakistan", "Palau", "Palestine", "Panama", "Papua New Guinea", "Paraguay", "Peru", "Philippines", "Poland", "Portugal", "Puerto Rico",
  "Qatar", "Romania", "Russia", "Rwanda",
  "Saint Kitts and Nevis", "Saint Lucia", "Saint Vincent and the Grenadines", "Samoa", "San Marino", "Sao Tome and Principe", "Saudi Arabia", "Senegal", "Serbia", "Seychelles", "Sierra Leone", "Singapore", "Slovakia", "Slovenia", "Solomon Islands", "Somalia", "South Africa", "South Korea", "South Sudan", "Spain", "Sri Lanka", "Sudan", "Suriname", "Sweden", "Switzerland", "Syria",
  "Taiwan", "Tajikistan", "Tanzania", "Thailand", "Timor-Leste", "Togo", "Tonga", "Trinidad and Tobago", "Tunisia", "Turkey", "Turkmenistan", "Tuvalu",
  "Uganda", "Ukraine", "United Arab Emirates", "United Kingdom", "United States", "Uruguay", "Uzbekistan",
  "Vanuatu", "Vatican City", "Venezuela", "Vietnam", "Yemen", "Zambia", "Zimbabwe",
];

const accountKey = (slug: string) => `adoll:ad-portal:${slug}:account`;
const sessionKey = (slug: string) => `adoll:ad-portal:${slug}:session`;
const onboardedKey = (slug: string) => `adoll:ad-portal:${slug}:onboarded`;

function readJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Auth state for one portal. `ready` is false until the browser storage has been read. */
export function useAdPortalAuth(slug: string) {
  const [ready, setReady] = useState(false);
  const [account, setAccount] = useState<AdPortalAccount | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [onboarded, setOnboarded] = useState(false);

  useEffect(() => {
    setAccount(readJson<AdPortalAccount>(accountKey(slug)));
    try {
      setSignedIn(window.localStorage.getItem(sessionKey(slug)) === "1");
    } catch {
      setSignedIn(false);
    }
    try {
      setOnboarded(window.localStorage.getItem(onboardedKey(slug)) === "1");
    } catch {
      setOnboarded(false);
    }
    setReady(true);
  }, [slug]);

  const finishOnboarding = useCallback(() => {
    setOnboarded(true);
    try {
      window.localStorage.setItem(onboardedKey(slug), "1");
    } catch {
      /* ignore */
    }
  }, [slug]);

  const persistSession = useCallback(
    (on: boolean) => {
      setSignedIn(on);
      try {
        if (on) window.localStorage.setItem(sessionKey(slug), "1");
        else window.localStorage.removeItem(sessionKey(slug));
      } catch {
        /* storage unavailable — session lasts until reload */
      }
    },
    [slug],
  );

  const signUp = useCallback(
    async (profile: Omit<AdPortalAccount, "salt" | "hash">, password: string) => {
      const salt = crypto.randomUUID();
      const next: AdPortalAccount = { ...profile, salt, hash: await sha256(salt + password) };
      try {
        window.localStorage.setItem(accountKey(slug), JSON.stringify(next));
      } catch {
        /* ignore */
      }
      setAccount(next);
      persistSession(true);
    },
    [slug, persistSession],
  );

  const logIn = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      if (!account || account.email.toLowerCase() !== email.trim().toLowerCase()) return false;
      if ((await sha256(account.salt + password)) !== account.hash) return false;
      persistSession(true);
      return true;
    },
    [account, persistSession],
  );

  const logOut = useCallback(() => persistSession(false), [persistSession]);

  return { ready, account, signedIn, onboarded, finishOnboarding, signUp, logIn, logOut };
}

// ─── UI ──────────────────────────────────────────────────────────────────────

const ACCENT = "#506BFF";

function Field({
  label,
  type = "text",
  value,
  onChange,
  placeholder,
  autoComplete,
}: {
  label: string;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  autoComplete?: string;
}) {
  return (
    <label
      style={{
        display: "block",
        background: "#FFFFFF",
        border: "1px solid #E3E9EF",
        borderRadius: 4,
        padding: "0.55rem 0.9rem 0.5rem",
        cursor: "text",
      }}
    >
      <span style={{ display: "block", fontSize: "0.72rem", color: "#3F4DA8", marginBottom: 2 }}>{label}</span>
      <input
        type={type}
        value={value}
        autoComplete={autoComplete}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        style={{ width: "100%", border: "none", outline: "none", background: "transparent", fontSize: "0.9rem", color: "#1F2937", padding: 0 }}
      />
    </label>
  );
}

/** Searchable country picker (dropdown panel with a search box). */
function CountrySelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const q = query.trim().toLowerCase();
  const list = COUNTRY_NAMES.filter((c) => !q || c.toLowerCase().includes(q));

  return (
    <div ref={rootRef} style={{ position: "relative" }}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={{ width: "100%", textAlign: "left", display: "block", position: "relative", background: "#FFFFFF", border: "1px solid #E3E9EF", borderRadius: 4, padding: "0.55rem 2.4rem 0.5rem 0.9rem", cursor: "pointer" }}
      >
        <span style={{ display: "block", fontSize: "0.72rem", color: "#3F4DA8", marginBottom: 2 }}>Business Location</span>
        <span style={{ display: "block", fontSize: "0.9rem", color: value ? "#1F2937" : "#9CA3AF" }}>{value || "Select a country location"}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#3F4DA8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ position: "absolute", right: 14, top: "50%", transform: `translateY(-50%) rotate(${open ? 180 : 0}deg)` }}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open ? (
        <div
          role="listbox"
          style={{ position: "absolute", left: 0, right: 0, top: "calc(100% + 6px)", zIndex: 20, background: "#FFFFFF", borderRadius: 10, boxShadow: "0 12px 32px rgba(15,23,42,0.18)", padding: "0.7rem 0.7rem 0.4rem", maxHeight: 300, overflowY: "auto" }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid #CBD5E1", borderRadius: 6, padding: "0.5rem 0.7rem", marginBottom: 8 }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#6B7280" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search..."
              style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", fontSize: "0.85rem", color: "#1F2937", padding: 0 }}
            />
          </div>
          {list.length === 0 ? (
            <div style={{ padding: "0.6rem 0.5rem 0.9rem", fontSize: "0.85rem", color: "#6B7280" }}>No countries match &ldquo;{query}&rdquo;.</div>
          ) : null}
          {list.map((c) => (
            <button
              key={c}
              type="button"
              role="option"
              aria-selected={c === value}
              onClick={() => {
                onChange(c);
                setOpen(false);
                setQuery("");
              }}
              style={{ display: "block", width: "100%", background: c === value ? "#EEF2FF" : "none", border: "none", cursor: "pointer", padding: "0.5rem 0.6rem", fontSize: "0.88rem", color: "#4B5563", textAlign: "left", borderRadius: 6 }}
            >
              {c}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Searchable, grouped niche picker (radio list in a dropdown panel). */
export function NicheSelect({
  value,
  onChange,
  label = "Business Niche",
  placeholder = "Select Business Niche",
  clearable = false,
  inline = false,
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  placeholder?: string;
  /** Show a round clear (×) button while a niche is chosen (Instant Ad Builder). */
  clearable?: boolean;
  /** Open the list in the page flow (pushes content down) instead of floating over it. */
  inline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !inline) return;
    const id = window.requestAnimationFrame(() => rootRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    return () => window.cancelAnimationFrame(id);
  }, [open, inline]);

  const q = query.trim().toLowerCase();
  const groups = NICHE_GROUPS.map((g) => ({
    label: g.label,
    items: g.items.filter((i) => !q || i.toLowerCase().includes(q) || g.label.toLowerCase().includes(q)),
  })).filter((g) => g.items.length > 0);

  return (
    <div ref={rootRef} style={{ position: "relative" }}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={{ width: "100%", textAlign: "left", display: "block", position: "relative", background: "#FFFFFF", border: "1px solid #E3E9EF", borderRadius: 8, padding: "0.55rem 2.4rem 0.5rem 0.9rem", cursor: "pointer" }}
      >
        <span style={{ display: "block", fontSize: "0.72rem", color: "#3F4DA8", marginBottom: 2 }}>{label}</span>
        <span style={{ display: "block", fontSize: "0.9rem", color: value ? "#1F2937" : "#9CA3AF" }}>{value || placeholder}</span>
        {!(clearable && value) ? (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#3F4DA8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ position: "absolute", right: 14, top: "50%", transform: `translateY(-50%) rotate(${open ? 180 : 0}deg)` }}>
            <path d="m6 9 6 6 6-6" />
          </svg>
        ) : null}
      </button>
      {clearable && value ? (
        <button
          type="button"
          aria-label="Clear niche"
          onClick={() => {
            onChange("");
            setOpen(true);
          }}
          style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", width: 22, height: 22, borderRadius: 9999, border: "none", background: "#2A4DA8", color: "#FFFFFF", display: "grid", placeItems: "center", cursor: "pointer" }}
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      ) : null}

      {open ? (
        <div
          style={{
            ...(inline ? { position: "relative", marginTop: 6, border: "1px solid #E3E9EF" } : { position: "absolute", left: 0, right: 0, top: "calc(100% + 6px)", zIndex: 20 }),
            background: "#FFFFFF", borderRadius: 10, boxShadow: "0 12px 32px rgba(15,23,42,0.14)",
            display: "flex", flexDirection: "column", maxHeight: inline ? 232 : 340, overflow: "hidden",
          }}
        >
          {/* search stays put while the list scrolls under it */}
          <div style={{ padding: "0.7rem 0.7rem 0.5rem", flexShrink: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid #CBD5E1", borderRadius: 6, padding: "0.5rem 0.7rem" }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#6B7280" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search Categories & Niches"
                style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", fontSize: "0.85rem", color: "#1F2937", padding: 0 }}
              />
            </div>
          </div>
          <div role="listbox" style={{ overflowY: "scroll", scrollbarWidth: "thin", scrollbarColor: "#9AA7BF #E8EDF3", padding: "0 0.5rem 0.4rem", minHeight: 0, flex: 1 }}>
            {groups.length === 0 ? (
              <div style={{ padding: "0.8rem 0.4rem 1rem", fontSize: "0.85rem", color: "#6B7280" }}>No niches match &ldquo;{query}&rdquo;.</div>
            ) : null}
            {groups.map((g) => (
              <div key={g.label} style={{ marginBottom: 6 }}>
                <div style={{ padding: "0.4rem 0.5rem 0.4rem", fontSize: "0.88rem", color: "#3F4DA8" }}>{g.label}</div>
                {g.items.map((item) => {
                  const selected = item === value;
                  return (
                    <button
                      key={item}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        onChange(item);
                        setOpen(false);
                        setQuery("");
                      }}
                      style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", background: "none", border: "none", cursor: "pointer", padding: "0.4rem 0.5rem", fontSize: "0.85rem", color: "#4B5563", textAlign: "left" }}
                    >
                      <span style={{ width: 20, height: 20, borderRadius: 9999, border: `1.5px solid ${selected ? ACCENT : "#9CA3AF"}`, display: "grid", placeItems: "center", flexShrink: 0 }}>
                        {selected ? <span style={{ width: 10, height: 10, borderRadius: 9999, background: ACCENT }} /> : null}
                      </span>
                      {item}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PrimaryButton({ children, disabled }: { children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      type="submit"
      disabled={disabled}
      style={{
        width: "100%",
        background: ACCENT,
        color: "#FFFFFF",
        border: "none",
        borderRadius: 6,
        padding: "0.95rem 1rem",
        fontSize: "1rem",
        fontWeight: 600,
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.7 : 1,
      }}
    >
      {children}
    </button>
  );
}

type Mode = "login" | "signup" | "business" | "verify" | "password" | "forgot";

export function AdPortalAuthScreen({
  slug,
  auth,
}: {
  slug: string;
  auth: Pick<ReturnType<typeof useAdPortalAuth>, "account" | "signUp" | "logIn">;
}) {
  const [mode, setMode] = useState<Mode>(auth.account ? "login" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [dial, setDial] = useState("+91");
  const [phone, setPhone] = useState("");
  const [biz, setBiz] = useState<AdPortalBusiness>({ name: "", niche: "", country: "", street: "", suite: "", city: "", zip: "", state: "", phone: "" });
  const setBizField = (k: keyof AdPortalBusiness) => (v: string) => setBiz((b) => ({ ...b, [k]: v }));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [verifiedEmail, setVerifiedEmail] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const go = (m: Mode) => {
    setMode(m);
    setError(null);
  };

  async function submitLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) return setError("Enter your email and password.");
    setBusy(true);
    const ok = await auth.logIn(email, password);
    setBusy(false);
    if (!ok) setError("Incorrect email or password.");
  }

  function submitProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim()) return setError("Enter your first and last name.");
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Enter a valid email address.");
    if (phone.replace(/\D/g, "").length < 6) return setError("Enter a valid phone number.");
    go("business");
  }

  /** Emails a 6-digit code to the sign-up address. Returns true when it was sent. */
  async function sendCode(): Promise<boolean> {
    try {
      const res = await fetch(`/api/p/${encodeURIComponent(slug)}/ad-portal/verify`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "send", email: email.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; token?: string; error?: string };
      if (!res.ok || !data.ok || !data.token) {
        setError(data.error || "We couldn't send the code. Try again.");
        return false;
      }
      setToken(data.token);
      return true;
    } catch {
      setError("Network error. Check your connection and try again.");
      return false;
    }
  }

  async function resendCode() {
    setError(null);
    setNotice(null);
    setBusy(true);
    const ok = await sendCode();
    setBusy(false);
    if (ok) setNotice("A new code is on its way.");
  }

  async function submitVerify(e: React.FormEvent) {
    e.preventDefault();
    if (code.trim().length !== 6) return setError("Enter the 6-digit code.");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/p/${encodeURIComponent(slug)}/ad-portal/verify`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "check", email: email.trim(), code: code.trim(), token }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || "Incorrect verification code.");
      } else {
        setVerifiedEmail(email.trim().toLowerCase());
        setCode("");
        go("password");
      }
    } catch {
      setError("Network error. Check your connection and try again.");
    }
    setBusy(false);
  }

  async function submitBusiness(e: React.FormEvent) {
    e.preventDefault();
    if (!biz.name.trim()) return setError("Enter your business name.");
    if (!biz.niche) return setError("Select your business niche.");
    if (!biz.country) return setError("Select your business location.");
    if (!biz.street.trim() || !biz.city.trim() || !biz.zip.trim() || !biz.state.trim()) return setError("Complete your business address.");
    if (biz.phone.replace(/\D/g, "").length < 6) return setError("Enter a valid business phone number.");
    if (verifiedEmail === email.trim().toLowerCase()) return go("password");
    setBusy(true);
    setError(null);
    setNotice(null);
    const ok = await sendCode();
    setBusy(false);
    if (ok) {
      setCode("");
      go("verify");
    }
  }

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) return setError("Use at least 8 characters.");
    if (password !== confirm) return setError("Passwords don't match.");
    setBusy(true);
    await auth.signUp(
      { firstName: firstName.trim(), lastName: lastName.trim(), email: email.trim(), phone: `${dial} ${phone.trim()}`, business: biz },
      password,
    );
    setBusy(false);
  }

  const title = mode === "login" ? "Login To Your Account" : mode === "forgot" ? "Reset Password" : mode === "business" ? "Your Business Profile" : mode === "verify" ? "Email Verification" : mode === "password" ? "Create Password" : "Account Setup";

  return (
    <div>
      {/* Breadcrumb header */}
      <div style={{ background: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", gap: 14, padding: "0.5rem 1rem", fontSize: "1.45rem", color: "#222B36" }}>
        <span>Dashboard</span>
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#2E4FBF" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 4h8l6 8-6 8H5l6-8-6-8Z" />
        </svg>
        <span>Ad Portal</span>
      </div>

      <div style={{ background: "#F4F7F9", minHeight: 470, display: "grid", alignContent: "center", justifyItems: "center", padding: "2rem 1rem" }}>
        {mode === "business" || mode === "password" ? (
          <button
            type="button"
            onClick={() => go(mode === "business" ? "signup" : "business")}
            style={{ ...linkStyle, color: "#3F4DA8", display: "flex", alignItems: "center", gap: 6, marginBottom: 14, fontSize: "0.78rem" }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5m6-6-6 6 6 6" /></svg>
            Back
          </button>
        ) : null}
        <h2 style={{ margin: "0 0 1.6rem", fontSize: "1.45rem", fontWeight: 400, color: "#222B36", textAlign: "center" }}>{title}</h2>

        <div style={{ width: "100%", maxWidth: 348 }}>
          {mode === "login" ? (
            <form onSubmit={submitLogin} style={{ display: "grid", gap: 10 }}>
              <Field label="Email" type="email" value={email} onChange={setEmail} placeholder="Enter your email address" autoComplete="email" />
              <Field label="Password" type="password" value={password} onChange={setPassword} placeholder="Enter your password" autoComplete="current-password" />
              <div style={{ textAlign: "right", marginBottom: 14 }}>
                <button type="button" onClick={() => go("forgot")} style={{ background: "none", border: "none", color: ACCENT, fontSize: "0.85rem", cursor: "pointer", padding: 0 }}>
                  Forgot password?
                </button>
              </div>
              {error ? <div style={errStyle}>{error}</div> : null}
              <PrimaryButton disabled={busy}>Log in</PrimaryButton>
              <p style={{ textAlign: "center", fontSize: "0.85rem", color: "#374151", margin: "14px 0 0" }}>
                Don&apos;t have an account?{" "}
                <button type="button" onClick={() => go("signup")} style={linkStyle}>New Account Setup</button>
              </p>
            </form>
          ) : null}

          {mode === "signup" ? (
            <form onSubmit={submitProfile} style={{ display: "grid", gap: 10 }}>
              <Field label="First Name" value={firstName} onChange={setFirstName} placeholder="Enter first name" autoComplete="given-name" />
              <Field label="Last Name" value={lastName} onChange={setLastName} placeholder="Enter last name" autoComplete="family-name" />
              <Field label="Email" type="email" value={email} onChange={setEmail} placeholder="Enter your email address" autoComplete="email" />
              <div style={{ background: "#FFFFFF", border: "1px solid #E3E9EF", borderRadius: 4, padding: "0.5rem 0.9rem 0.45rem" }}>
                <span style={{ display: "block", fontSize: "0.72rem", color: "#3F4DA8", marginBottom: 3 }}>Phone Number</span>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <select
                    aria-label="Country code"
                    value={dial}
                    onChange={(e) => setDial(e.target.value)}
                    style={{ border: "none", background: "transparent", fontSize: "0.85rem", color: "#374151", outline: "none", cursor: "pointer" }}
                  >
                    {COUNTRIES.map((c) => (
                      <option key={c.code} value={c.dial}>{c.code} {c.dial}</option>
                    ))}
                  </select>
                  <span style={{ width: 1, height: 18, background: "#CBD5E1" }} />
                  <span style={{ fontSize: "0.9rem", color: "#6B7280" }}>{dial}</span>
                  <input
                    type="tel"
                    value={phone}
                    autoComplete="tel-national"
                    onChange={(e) => setPhone(e.target.value)}
                    style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", fontSize: "0.9rem", color: "#1F2937", padding: 0 }}
                  />
                </div>
              </div>
              {error ? <div style={errStyle}>{error}</div> : null}
              <div style={{ marginTop: 4 }}><PrimaryButton>Continue</PrimaryButton></div>
              <p style={{ textAlign: "center", fontSize: "0.85rem", color: "#374151", margin: "10px 0 0" }}>
                Already have an account?{" "}
                <button type="button" onClick={() => go("login")} style={linkStyle}>Log in</button>
              </p>
            </form>
          ) : null}

          {mode === "business" ? (
            <form onSubmit={submitBusiness} style={{ display: "grid", gap: 10 }}>
              <Field label="Business Name" value={biz.name} onChange={setBizField("name")} placeholder="Enter business name" autoComplete="organization" />
              <NicheSelect value={biz.niche} onChange={setBizField("niche")} />
              <CountrySelect value={biz.country} onChange={setBizField("country")} />
              <div style={{ display: "flex", gap: 10, alignItems: "stretch" }}>
                <div style={{ flex: 1 }}><Field label="Business Street Address" value={biz.street} onChange={setBizField("street")} placeholder="Enter Street Address" autoComplete="address-line1" /></div>
                <div style={{ width: 110 }}><Field label="Suite" value={biz.suite} onChange={setBizField("suite")} placeholder="Suite Number" autoComplete="address-line2" /></div>
              </div>
              <Field label="City" value={biz.city} onChange={setBizField("city")} placeholder="Enter city" autoComplete="address-level2" />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <Field label="Zipcode" value={biz.zip} onChange={setBizField("zip")} placeholder="Enter zip code" autoComplete="postal-code" />
                <Field label="State" value={biz.state} onChange={setBizField("state")} placeholder="Enter state" autoComplete="address-level1" />
              </div>
              <Field label="Business phone number" type="tel" value={biz.phone} onChange={setBizField("phone")} placeholder="Enter business phone" autoComplete="tel" />
              {error ? <div style={errStyle}>{error}</div> : null}
              <div style={{ marginTop: 4 }}><PrimaryButton disabled={busy}>Continue</PrimaryButton></div>
              <p style={{ textAlign: "center", fontSize: "0.85rem", color: "#374151", margin: "10px 0 0" }}>
                Already have an account?{" "}
                <button type="button" onClick={() => go("login")} style={linkStyle}>Login</button>
              </p>
            </form>
          ) : null}

          {mode === "verify" ? (
            <form onSubmit={submitVerify} style={{ display: "grid", gap: 10 }}>
              <Field label="Verify Code" value={code} onChange={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))} placeholder="Enter Your Email Verification Code" autoComplete="one-time-code" />
              {error ? <div style={errStyle}>{error}</div> : null}
              {notice ? <div style={{ ...errStyle, color: "#047857" }}>{notice}</div> : null}
              <div style={{ marginTop: 14 }}>
                <PrimaryButton disabled={busy || code.length !== 6}>Continue</PrimaryButton>
              </div>
              <p style={{ textAlign: "center", fontSize: "0.85rem", color: "#111827", margin: "4px 0 0" }}>
                Didn&apos;t receive your code?{" "}
                <button type="button" onClick={resendCode} disabled={busy} style={linkStyle}>Resend Code</button>
              </p>
              <div style={{ display: "flex", gap: 10, alignItems: "flex-start", justifyContent: "center", fontSize: "0.95rem", color: "#111827", textAlign: "center", marginTop: 6 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#3F4DA8" strokeWidth="2" strokeLinecap="round" aria-hidden="true" style={{ flexShrink: 0, marginTop: 5 }}><circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-8v.01" /></svg>
                <span>If the email isn&apos;t in your inbox, please check your spam folder.</span>
              </div>
            </form>
          ) : null}

          {mode === "password" ? (
            <form onSubmit={submitPassword} style={{ display: "grid", gap: 10 }}>
              <Field label="Password" type="password" value={password} onChange={setPassword} placeholder="At least 8 characters" autoComplete="new-password" />
              <Field label="Confirm Password" type="password" value={confirm} onChange={setConfirm} placeholder="Re-enter your password" autoComplete="new-password" />
              {error ? <div style={errStyle}>{error}</div> : null}
              <div style={{ marginTop: 4 }}><PrimaryButton disabled={busy}>Create account</PrimaryButton></div>
            </form>
          ) : null}

          {mode === "forgot" ? (
            <div style={{ display: "grid", gap: 14, textAlign: "center", fontSize: "0.88rem", color: "#374151" }}>
              <p style={{ margin: 0 }}>
                Password resets aren&apos;t automated yet. Ask your agency to reset your Ad Portal access.
              </p>
              <button type="button" onClick={() => go("login")} style={linkStyle}>Back to login</button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

const linkStyle: React.CSSProperties = { background: "none", border: "none", color: ACCENT, fontSize: "0.85rem", cursor: "pointer", padding: 0 };
const errStyle: React.CSSProperties = { color: "#B91C1C", fontSize: "0.8rem", textAlign: "center" };
