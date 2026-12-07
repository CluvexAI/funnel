"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMe } from "@/components/auth/use-me";
import { addMagnetRecord, deleteMagnet, getMagnetSlug, readMagnetList, setMagnetSlug } from "@/components/funnel/storage";
import { STARTERS, STARTER_TABS, type Starter, type StarterIcon, type StarterTab } from "@/components/builder/starters";

const STARTER_PATHS: Record<StarterIcon, string> = {
  file: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5",
  ticket: "M3 9V7a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v2a3 3 0 0 0 0 6v2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-2a3 3 0 0 0 0-6z M10 9l4 6 M10 15h.01 M14 9h.01",
  "calendar-check": "M7 3v4 M17 3v4 M4 8h16 M5 5h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M9 15l2 2 4-4",
  store: "M4 9l1.5-5h13L20 9 M4 9v11h16V9 M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9 M10 20v-6h4v6",
  "calendar-clock": "M7 3v4 M17 3v4 M4 8h16 M12 21H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6 M17 21a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M17 15.5V17l1 1",
  calculator: "M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z M8 7h8 M8 12h.01 M12 12h.01 M16 12h.01 M8 16h.01 M12 16h.01 M16 16h.01",
  utensils: "M6 3v7a2 2 0 0 0 2 2v9 M10 3v7 M6 3v7 M17 3c-2 2-3 4-3 7 0 1.5 1 2 3 2v9",
  dumbbell: "M6.5 6.5l11 11 M3 10l3-3 M7 14l-3 3 M17 4l3 3 M14 7l3-3 M20 14l-3 3 M10 20l-3-3 M21 21l-1-1 M3 3l1 1",
  book: "M12 6.5C10.5 5 8 4.5 4 4.5v13c4 0 6.5.5 8 2 1.5-1.5 4-2 8-2v-13c-4 0-6.5.5-8 2z M12 6.5v13",
  checklist: "M10 6h10 M10 12h10 M10 18h10 M3.5 6l1.5 1.5L8 4.5 M3.5 12l1.5 1.5L8 10.5 M3.5 18l1.5 1.5L8 16.5",
  video: "M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z M16 10l6-3v10l-6-3",
  mail: "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M3 7l9 6 9-6",
  trophy: "M8 4h8v6a4 4 0 0 1-8 0z M8 6H4v2a4 4 0 0 0 4 4 M16 6h4v2a4 4 0 0 1-4 4 M12 14v4 M8 21h8 M9 18h6",
};

function StarterGlyph({ icon }: { icon: StarterIcon }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={STARTER_PATHS[icon]} />
    </svg>
  );
}

// ─── Mock Data ────────────────────────────────────────────────────────────────

interface LeadMagnet {
  id: string;
  title: string;
  slug: string;
  status: "published" | "draft" | "unpublished";
  views: number;
  leads: number;
  conversionRate: string;
  templateKey: string;
  createdAt: string;
}

const PAGES: LeadMagnet[] = [
  {
    id: "lm1",
    title: "New customer offer",
    slug: "new-customer-offer",
    status: "published",
    views: 1240,
    leads: 423,
    conversionRate: "34.1%",
    templateKey: "gradient-navy-violet",
    createdAt: "Sep 5, 2026",
  },
  {
    id: "lm2",
    title: "Free download",
    slug: "free-download",
    status: "published",
    views: 890,
    leads: 312,
    conversionRate: "35.1%",
    templateKey: "solid-dark",
    createdAt: "Sep 12, 2026",
  },
  {
    id: "lm3",
    title: "Live webinar — Oct 21",
    slug: "live-webinar-oct",
    status: "draft",
    views: 0,
    leads: 0,
    conversionRate: "—",
    templateKey: "gradient-pink-blush",
    createdAt: "Oct 18, 2026",
  },
];

// ─── Template preview colors ───────────────────────────────────────────────────

const TEMPLATE_PREVIEW: Record<string, { bg: string; label: string }> = {
  "gradient-navy-violet": { bg: "linear-gradient(135deg, var(--c-1e1b4b), var(--violet-900))", label: "Navy → Violet" },
  "solid-dark": { bg: "var(--bg-base)", label: "Solid Dark" },
  "gradient-pink-blush": { bg: "linear-gradient(135deg, var(--accent-dark), var(--pink-300))", label: "Pink → Blush" },
};

// ─── Icons ────────────────────────────────────────────────────────────────────

const PlusIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: "0.9rem", height: "0.9rem" }}>
    <line x1="10" y1="4" x2="10" y2="16" strokeLinecap="round" />
    <line x1="4" y1="10" x2="16" y2="10" strokeLinecap="round" />
  </svg>
);

const ZapIcon = () => (
  <svg viewBox="0 0 20 20" fill="currentColor" style={{ width: "0.85rem", height: "0.85rem" }}>
    <path d="M11 2L3 12h7l-1 6 8-10h-7l1-6z" />
  </svg>
);

const TrashIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" style={{ width: "0.85rem", height: "0.85rem" }}>
    <path d="M4 6h12M7 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m2 0v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6h12Z" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const CheckIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: "0.9rem", height: "0.9rem" }}>
    <path d="M4 10l4 4 8-8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const EyeIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" style={{ width: "0.9rem", height: "0.9rem" }}>
    <path d="M1 10S4 4 10 4s9 6 9 6-3 6-9 6-9-6-9-6Z" />
    <circle cx="10" cy="10" r="2.5" />
  </svg>
);

const EditIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" style={{ width: "0.9rem", height: "0.9rem" }}>
    <path d="M13.5 3.5a2.12 2.12 0 0 1 3 3L6 17l-4 1 1-4L13.5 3.5Z" />
  </svg>
);

const ChevronRightIcon = () => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" style={{ width: "0.8rem", height: "0.8rem" }}>
    <path d="M7 5l5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// ─── Status Badge ─────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: LeadMagnet["status"] }) {
  const map = {
    published: "badge-success",
    draft: "badge-neutral",
    unpublished: "badge-warning",
  } as const;
  return <span className={`badge ${map[status]}`}>{status}</span>;
}

// ─── Increase Quota Modal ─────────────────────────────────────────────────────

function IncreaseQuotaModal({
  isOpen,
  currentUsed,
  currentLimit,
  onClose,
  onApplyQuota,
}: {
  isOpen: boolean;
  currentUsed: number;
  currentLimit: number;
  onClose: () => void;
  onApplyQuota: (additionalSlots: number, packName: string) => void;
}) {
  const [selectedPack, setSelectedPack] = useState<number>(5);

  if (!isOpen) return null;

  const packs = [
    {
      slots: 5,
      name: "Starter Expansion",
      price: "₹1,499 / mo",
      credits: "400 Credits",
      description: "Add +5 published lead magnets. Perfect for running 2-3 extra campaigns.",
      badge: "Popular",
    },
    {
      slots: 15,
      name: "Agency Scale",
      price: "₹2,999 / mo",
      credits: "750 Credits",
      description: "Add +15 published lead magnets. Ideal for multi-client funnels.",
      badge: "Best Value",
    },
    {
      slots: 999,
      name: "Unlimited Enterprise",
      price: "₹5,999 / mo",
      credits: "1,500 Credits",
      description: "Never worry about quota limits. Unlimited opt-in pages, quizzes, and forms.",
      badge: "Unlimited",
    },
  ];

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "color-mix(in srgb, var(--black) 78%, transparent)",
        backdropFilter: "blur(6px)",
        zIndex: 1000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
      }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="increase-quota-title"
    >
      <div
        className="card animate-fade-up"
        style={{
          width: "100%",
          maxWidth: "520px",
          padding: "1.75rem",
          background: "var(--bg-card)",
          border: "1px solid var(--border-accent)",
          boxShadow: "0 25px 60px color-mix(in srgb, var(--black) 60%, transparent), 0 0 35px var(--accent-glow)",
          position: "relative",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="btn-ghost"
          style={{ position: "absolute", top: "1rem", right: "1rem", padding: "0.35rem", borderRadius: "50%" }}
          aria-label="Close modal"
        >
          ✕
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
          <div
            style={{
              width: "2rem",
              height: "2rem",
              borderRadius: "8px",
              background: "var(--accent-glow)",
              color: "var(--accent)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <ZapIcon />
          </div>
          <span className="badge badge-accent" style={{ fontSize: "0.65rem" }}>
            CAPACITY UPGRADE
          </span>
        </div>

        <h2 id="increase-quota-title" style={{ fontSize: "1.2rem", fontWeight: 700, marginBottom: "0.25rem" }}>
          Increase Lead Magnet Quota
        </h2>
        <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "1.25rem", lineHeight: 1.4 }}>
          Currently using <strong>{currentUsed} of {currentLimit >= 999 ? "Unlimited" : currentLimit}</strong> pages. Choose an expansion pack to publish more funnels without taking existing pages offline.
        </p>

        {/* Packs list */}
        <div style={{ display: "flex", flexDirection: "column", gap: "0.625rem", marginBottom: "1.25rem" }}>
          {packs.map((pack) => {
            const isSelected = selectedPack === pack.slots;
            return (
              <div
                key={pack.slots}
                onClick={() => setSelectedPack(pack.slots)}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "0.75rem",
                  padding: "0.875rem 1rem",
                  borderRadius: "var(--radius-md)",
                  border: isSelected ? "2px solid var(--accent)" : "1px solid var(--border)",
                  background: isSelected ? "var(--accent-glow)" : "var(--bg-elevated)",
                  cursor: "pointer",
                  transition: "all 0.15s ease",
                }}
              >
                <input
                  type="radio"
                  name="quota-pack"
                  checked={isSelected}
                  onChange={() => setSelectedPack(pack.slots)}
                  style={{ accentColor: "var(--accent)", marginTop: "0.2rem" }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.2rem" }}>
                    <span style={{ fontWeight: 700, fontSize: "0.875rem", color: "var(--text-primary)" }}>
                      {pack.name} ({pack.slots >= 999 ? "Unlimited" : `+${pack.slots} Pages`})
                    </span>
                    <span style={{ fontWeight: 700, fontSize: "0.85rem", color: "var(--accent-light)" }}>
                      {pack.price}
                    </span>
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                    {pack.description}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Action Buttons */}
        <div style={{ display: "flex", gap: "0.75rem" }}>
          <button className="btn-secondary" style={{ flex: 1 }} onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn-primary"
            style={{ flex: 2, justifyContent: "center" }}
            id="apply-quota-btn"
            onClick={() => {
              const pack = packs.find((p) => p.slots === selectedPack);
              onApplyQuota(selectedPack, pack?.name ?? "Custom Expansion");
              onClose();
            }}
          >
            Confirm &amp; Increase Quota
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Page Card ────────────────────────────────────────────────────────────────

function PageCard({
  page,
  delay,
  copiedId,
  onCopy,
  onPublish,
  onUnpublish,
  onDelete,
}: {
  page: LeadMagnet;
  delay: string;
  copiedId: string | null;
  onCopy: (slug: string, id: string) => void;
  onPublish: (id: string) => void;
  onUnpublish: (id: string) => void;
  onDelete?: (id: string) => void;
}) {
  const isPublished = page.status === "published";
  const host = useSyncExternalStore(
    () => () => {},
    () => window.location.host,
    () => "",
  );
  const icon = (d: string, size = 14) => (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <path d={d} />
    </svg>
  );
  const ICONS = {
    gift: "M20 12v9H4v-9 M2 7h20v5H2z M12 22V7 M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z",
    link: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6 M15 3h6v6 M10 14L21 3",
    copy: "M9 9h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2z M5 15H4a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1",
    eye: "M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    users: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M23 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75",
    edit: "M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
    trash: "M3 6h18 M8 6V4h8v2 M19 6l-1 14H6L5 6",
  };

  return (
    <div
      className={`animate-fade-up ${delay}`}
      style={{ background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 20, overflow: "hidden", display: "flex", flexDirection: "column" }}
    >
      {/* Thumbnail */}
      <div
        aria-hidden="true"
        style={{
          height: 112,
          background: "linear-gradient(135deg, color-mix(in srgb, var(--accent) 78%, #000) 0%, color-mix(in srgb, var(--accent) 34%, #1a0a1a) 100%)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#fff",
        }}
      >
        <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d={ICONS.gift} />
        </svg>
      </div>

      <div style={{ padding: "1rem 1rem 1.1rem", display: "flex", flexDirection: "column", gap: "0.7rem" }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "0.5rem" }}>
          <h3 style={{ fontSize: "1rem", fontWeight: 700, color: "var(--text-primary)", margin: 0, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {page.title}
          </h3>
          <span
            style={{
              fontSize: "0.65rem", fontWeight: 700, padding: "0.2rem 0.55rem", borderRadius: 999, flexShrink: 0,
              color: isPublished ? "var(--green-400)" : "var(--text-secondary)",
              background: isPublished ? "color-mix(in srgb, var(--green-500) 12%, transparent)" : "var(--bg-elevated)",
              border: `1px solid ${isPublished ? "color-mix(in srgb, var(--green-500) 30%, transparent)" : "var(--border)"}`,
            }}
          >
            {isPublished ? "Live" : "Draft"}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
          <a
            href={`/f/${page.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            id={`funnel-link-${page.id}`}
            style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.78rem", fontWeight: 600, color: "var(--accent-light)", textDecoration: "none", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            title="Open the page"
          >
            {icon(ICONS.link, 13)}
            <span suppressHydrationWarning style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{host}/f/{page.slug}</span>
          </a>
          <button
            onClick={() => onCopy(page.slug, page.id)}
            id={`copy-funnel-btn-${page.id}`}
            aria-label="Copy page link"
            title={copiedId === page.id ? "Copied" : "Copy link"}
            style={{
              width: 30, height: 30, borderRadius: 8, flexShrink: 0, cursor: "pointer",
              border: "1px solid var(--border)", background: "var(--bg-elevated)",
              color: copiedId === page.id ? "var(--green-400)" : "var(--text-muted)",
              display: "inline-flex", alignItems: "center", justifyContent: "center",
            }}
          >
            {copiedId === page.id ? "✓" : icon(ICONS.copy)}
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "1.25rem", fontSize: "0.78rem", color: "var(--text-muted)" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>{icon(ICONS.eye)} {page.views.toLocaleString()} unique views</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>{icon(ICONS.users)} {page.leads.toLocaleString()} leads</span>
        </div>

        <Link
          href={`/lead-magnets/${page.id}/editor`}
          id={`edit-${page.id}`}
          aria-label={`Edit ${page.title}`}
          style={{
            display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem", textDecoration: "none",
            padding: "0.65rem", borderRadius: 12, fontSize: "0.82rem", fontWeight: 700,
            color: "var(--accent-light)", background: "color-mix(in srgb, var(--accent) 10%, transparent)",
            border: "1px solid color-mix(in srgb, var(--accent) 35%, transparent)",
          }}
        >
          {icon(ICONS.edit)} Edit
        </Link>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", marginTop: "-0.15rem" }}>
          {!isPublished ? (
            <button className="btn-ghost" style={{ fontSize: "0.72rem", padding: "0.2rem 0.5rem", color: "var(--text-secondary)" }} onClick={() => onPublish(page.id)} id={`publish-btn-${page.id}`}>
              Publish
            </button>
          ) : (
            <button className="btn-ghost" style={{ fontSize: "0.72rem", padding: "0.2rem 0.5rem", color: "var(--text-muted)" }} onClick={() => onUnpublish(page.id)} id={`unpublish-btn-${page.id}`}>
              Unpublish
            </button>
          )}
          {onDelete && (
            <button className="btn-ghost" style={{ padding: "0.2rem 0.45rem", color: "var(--text-muted)" }} onClick={() => onDelete(page.id)} id={`delete-${page.id}`} aria-label={`Delete ${page.title}`} title="Delete to free up a quota slot">
              {icon(ICONS.trash)}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function LeadMagnetsPage() {
  const router = useRouter();
  const me = useMe();
  const [pages, setPages] = useState<LeadMagnet[]>([]);

  // Created magnets persist in this browser and deleted ones stay deleted. Read after mount (the server renders no list).
  // The three starter examples (PAGES) belong to the platform's own demo; a white-label client's account starts with no pages at all,
  // so nothing of its provider's work shows up in it. Nothing is shown until we know whose account this is.
  useEffect(() => {
    if (me === undefined) return;
    const { created, deleted } = readMagnetList();
    const createdPages: LeadMagnet[] = created.map((m) => ({ ...m, views: 0, leads: 0, conversionRate: "0.0%" }));
    /* eslint-disable react-hooks/set-state-in-effect -- localStorage is an external system */
    setPages([...createdPages, ...(me?.clientOf ? [] : PAGES)].filter((p) => !deleted.includes(p.id)).map((p) => ({ ...p, slug: getMagnetSlug(p.id) ?? p.slug }))); // a URL changed in the editor wins
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [me]);
  const [quotaLimit, setQuotaLimit] = useState(5);
  const [showNewDialog, setShowNewDialog] = useState(false);
  const [showQuotaDialog, setShowQuotaDialog] = useState(false);
  const [starterTab, setStarterTab] = useState<StarterTab>("popular");
  const [quotaToast, setQuotaToast] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const quotaUsed = pages.length;
  const isQuotaFull = quotaUsed >= quotaLimit;

  const handleCopyLink = (slug: string, id: string) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
    navigator.clipboard.writeText(`${origin}/f/${slug}`);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handlePublishPage = (id: string) => {
    setPages((prev) =>
      prev.map((p) => (p.id === id ? { ...p, status: "published" as const } : p))
    );
    const target = pages.find((p) => p.id === id);
    const slug = target?.slug ?? "new-customer-offer";
    setQuotaToast(`✓ "${target?.title ?? "Lead Magnet"}" is now published! Live funnel is active at /f/${slug}`);
  };

  const handleUnpublishPage = (id: string) => {
    setPages((prev) =>
      prev.map((p) => (p.id === id ? { ...p, status: "draft" as const } : p))
    );
    const target = pages.find((p) => p.id === id);
    setQuotaToast(`"${target?.title ?? "Lead Magnet"}" unpublished and reverted to draft.`);
  };

  const handleCreateMagnet = (starter: Starter) => {
    const title = starter.title;
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "custom-funnel";
    const newId = `lm${Date.now().toString().slice(-4)}`;
    setMagnetSlug(newId, slug);
    const newPage: LeadMagnet = {
      id: newId,
      title,
      slug,
      status: "published",
      views: 0,
      leads: 0,
      conversionRate: "0.0%",
      templateKey: "gradient-navy-violet",
      createdAt: "Today",
    };

    addMagnetRecord({ id: newPage.id, title: newPage.title, slug: newPage.slug, status: newPage.status, templateKey: newPage.templateKey, createdAt: newPage.createdAt });
    setPages([newPage, ...pages]);
    setShowNewDialog(false);
    // Every starter opens the guided editor (pre-built page, edit text / media / layout / benefits / boosters…).
    // The drag-and-drop page builder is only reachable from the editor's "Page Builder" button.
    router.push(`/lead-magnets/${newId}/editor?title=${encodeURIComponent(title)}${starter.blank ? "" : `&starter=${starter.key}`}`);
  };

  const handleApplyQuota = (additionalSlots: number, packName: string) => {
    if (additionalSlots >= 999) {
      setQuotaLimit(999);
      setQuotaToast(`Unlimited Enterprise Plan applied! You can now publish unlimited lead magnets.`);
    } else {
      setQuotaLimit((prev) => prev + additionalSlots);
      setQuotaToast(`${packName} applied! Quota increased by +${additionalSlots} pages.`);
    }
  };

  const handleDeletePage = (id: string) => {
    const target = pages.find((p) => p.id === id);
    deleteMagnet(id, target?.slug ?? "");
    setPages((prev) => prev.filter((p) => p.id !== id));
  };

  return (
    <>
      {/* Header */}
      <div className="animate-fade-up" style={{ display: "flex", alignItems: "center", gap: "0.9rem", marginBottom: "1.5rem" }}>
        <Link
          href="/apps"
          aria-label="Back to apps"
          style={{ width: 42, height: 42, borderRadius: 14, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--accent-light)", display: "inline-flex", alignItems: "center", justifyContent: "center", textDecoration: "none", flexShrink: 0 }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5 M12 19l-7-7 7-7" /></svg>
        </Link>
        <div>
          <h1 className="page-title" style={{ margin: 0 }}>Lead Magnets</h1>
          <p className="page-subtitle" style={{ margin: 0 }}>Build a freebie page, capture leads, and track them in your pipeline.</p>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: "flex", gap: "0.75rem", marginBottom: "1.5rem", flexWrap: "wrap" }}>
        <span
          style={{ display: "inline-flex", alignItems: "center", gap: "0.55rem", padding: "0.7rem 1.1rem", borderRadius: 14, fontWeight: 700, fontSize: "0.9rem", color: "#fff", background: "linear-gradient(135deg, var(--accent), color-mix(in srgb, var(--accent) 70%, #a855f7))", boxShadow: "0 8px 24px var(--accent-glow)" }}
        >
          <ZapIcon /> Lead Magnets
          <span style={{ fontSize: "0.7rem", padding: "0.1rem 0.5rem", borderRadius: 999, background: "rgba(255,255,255,0.25)" }}>{pages.length}</span>
        </span>
        <Link
          href="/pipeline"
          style={{ display: "inline-flex", alignItems: "center", gap: "0.55rem", padding: "0.7rem 1.1rem", borderRadius: 14, fontWeight: 700, fontSize: "0.9rem", color: "var(--text-secondary)", background: "var(--bg-elevated)", border: "1px solid var(--border)", textDecoration: "none" }}
        >
          Leads
          <span style={{ fontSize: "0.7rem", padding: "0.1rem 0.5rem", borderRadius: 999, background: "var(--bg-panel)" }}>{pages.reduce((n, p) => n + p.leads, 0)}</span>
        </Link>
      </div>

      {/* Quota + New magnet */}
      <div className="animate-fade-up" style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "0.75rem", marginBottom: "1.25rem", flexWrap: "wrap" }}>
        {isQuotaFull ? (
          <button className="btn-secondary" onClick={() => setShowQuotaDialog(true)} style={{ fontSize: "0.8rem", padding: "0.4rem 0.875rem", display: "inline-flex", alignItems: "center", gap: "0.375rem" }} id="increase-quota-btn" title="Increase your active lead magnet capacity">
            <ZapIcon /> Increase Quota
          </button>
        ) : null}
        <span
          style={{ fontSize: "0.75rem", fontWeight: 700, padding: "0.45rem 0.9rem", borderRadius: 999, color: isQuotaFull ? "var(--yellow-400)" : "var(--accent-light)", background: isQuotaFull ? "color-mix(in srgb, var(--yellow-500) 8%, transparent)" : "color-mix(in srgb, var(--accent) 12%, transparent)", border: `1px solid ${isQuotaFull ? "color-mix(in srgb, var(--yellow-500) 25%, transparent)" : "color-mix(in srgb, var(--accent) 30%, transparent)"}` }}
        >
          {quotaUsed} / {quotaLimit >= 999 ? "Unlimited" : quotaLimit} pages
        </span>
        <button
          onClick={() => (isQuotaFull ? setShowQuotaDialog(true) : setShowNewDialog(true))}
          id="new-lead-magnet-btn"
          title={isQuotaFull ? "Quota reached — click to increase quota" : "Create a new lead magnet"}
          style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", padding: "0.8rem 1.4rem", borderRadius: 14, border: "none", cursor: "pointer", fontWeight: 700, fontSize: "0.9rem", color: "#fff", background: "linear-gradient(135deg, var(--accent), color-mix(in srgb, var(--accent) 70%, #a855f7))", boxShadow: "0 10px 28px var(--accent-glow)" }}
        >
          <PlusIcon /> New magnet
        </button>
      </div>

      {/* Quota Toast Notification */}
      {quotaToast && (
        <div
          className="animate-fade-up"
          style={{
            background: "color-mix(in srgb, var(--green-500) 12%, transparent)",
            border: "1px solid color-mix(in srgb, var(--green-500) 30%, transparent)",
            color: "var(--green-400)",
            padding: "0.625rem 1rem",
            borderRadius: "var(--radius-md)",
            marginBottom: "1.25rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: "0.8rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <CheckIcon />
            <span>{quotaToast}</span>
          </div>
          <button
            onClick={() => setQuotaToast(null)}
            className="btn-ghost"
            style={{ padding: "0.2rem 0.4rem", color: "var(--green-400)", fontSize: "0.75rem" }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Empty state hint (when 0 pages) */}
      {pages.length === 0 && (
        <div
          className="card animate-fade-up"
          style={{ textAlign: "center", padding: "3rem 2rem" }}
        >
          <div style={{ fontSize: "2.5rem", marginBottom: "1rem" }}>🧲</div>
          <h2 style={{ fontSize: "1.125rem", fontWeight: 700, marginBottom: "0.5rem" }}>
            Create your first Lead Magnet
          </h2>
          <p style={{ color: "var(--text-muted)", marginBottom: "1.5rem", maxWidth: "360px", margin: "0 auto 1.5rem" }}>
            Build a high-converting opt-in page and start collecting leads in minutes.
          </p>
          <button className="btn-primary" id="empty-new-magnet-btn" onClick={() => setShowNewDialog(true)}>
            <PlusIcon /> Create Lead Magnet
          </button>
        </div>
      )}

      {/* Pages list */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: "1.25rem" }}>
        {pages.map((page, i) => (
          <PageCard
            key={page.id}
            page={page}
            delay={`animate-delay-${(i + 1) * 100}`}
            copiedId={copiedId}
            onCopy={handleCopyLink}
            onPublish={handlePublishPage}
            onUnpublish={handleUnpublishPage}
            onDelete={handleDeletePage}
          />
        ))}
      </div>

      {/* Breadcrumb hint */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "0.375rem",
          marginTop: "2rem",
          fontSize: "0.75rem",
          color: "var(--text-muted)",
        }}
      >
        <Link href="/apps" style={{ color: "var(--text-muted)", textDecoration: "none" }}>Apps</Link>
        <ChevronRightIcon />
        <span style={{ color: "var(--text-secondary)" }}>Lead Magnets</span>
      </div>

      {/* Increase Quota Modal */}
      <IncreaseQuotaModal
        isOpen={showQuotaDialog}
        currentUsed={quotaUsed}
        currentLimit={quotaLimit}
        onClose={() => setShowQuotaDialog(false)}
        onApplyQuota={handleApplyQuota}
      />

      {/* Choose a starter dialog */}
      {showNewDialog && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "color-mix(in srgb, var(--black) 75%, transparent)",
            backdropFilter: "blur(6px)",
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "1rem",
          }}
          onClick={() => setShowNewDialog(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Choose a starter"
        >
          <div
            className="card animate-fade-up"
            style={{
              width: "100%",
              maxWidth: "760px",
              maxHeight: "92vh",
              overflowY: "auto",
              padding: "2rem",
              background: "var(--bg-card)",
              border: "1px solid var(--border)",
              boxShadow: "0 25px 60px color-mix(in srgb, var(--black) 60%, transparent)",
              position: "relative",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setShowNewDialog(false)}
              aria-label="Close dialog"
              style={{
                position: "absolute", top: "1.25rem", right: "1.25rem", width: 36, height: 36, borderRadius: 10,
                border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-secondary)", cursor: "pointer",
              }}
            >
              ✕
            </button>

            <h2 style={{ fontSize: "1.4rem", fontWeight: 800, marginBottom: "0.35rem" }}>Choose a starter</h2>
            <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: "1.25rem", paddingRight: "2.5rem" }}>
              Pick your business type, then a goal. We&apos;ll pre-build a high-converting page you can edit.
            </p>

            <div style={{ display: "flex", gap: "0.625rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
              {STARTER_TABS.map((t) => {
                const active = starterTab === t.key;
                return (
                  <button
                    key={t.key}
                    onClick={() => setStarterTab(t.key)}
                    aria-pressed={active}
                    style={{
                      padding: "0.5rem 1.1rem",
                      borderRadius: 999,
                      fontSize: "0.82rem",
                      fontWeight: 700,
                      cursor: "pointer",
                      border: active ? "1px solid transparent" : "1px solid var(--border)",
                      background: active ? "linear-gradient(135deg, var(--accent), var(--pink-400, var(--accent)))" : "var(--bg-elevated)",
                      color: active ? "var(--white)" : "var(--text-secondary)",
                    }}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
            <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: "1rem" }}>
              {STARTER_TABS.find((t) => t.key === starterTab)?.hint}
            </p>

            <div className="starter-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: "0.875rem" }}>
              {STARTERS.filter((s) => s.tab === starterTab).map((s) => (
                <button
                  key={s.key}
                  id={`starter-${s.key}`}
                  onClick={() => handleCreateMagnet(s)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.875rem",
                    textAlign: "left",
                    padding: "1rem",
                    borderRadius: 14,
                    border: "1px solid var(--border)",
                    background: "var(--bg-elevated)",
                    color: "var(--text-primary)",
                    cursor: "pointer",
                    transition: "border-color 0.15s ease, transform 0.15s ease",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--accent)")}
                  onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--border)")}
                >
                  <span
                    style={{
                      flexShrink: 0, width: 44, height: 44, borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "center",
                      background: "color-mix(in srgb, var(--accent) 16%, transparent)", color: "var(--accent-light, var(--accent))",
                    }}
                  >
                    <StarterGlyph icon={s.icon} />
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: "0.95rem", fontWeight: 700 }}>{s.name}</span>
                    <span style={{ display: "block", fontSize: "0.78rem", color: "var(--text-muted)", marginTop: 2 }}>{s.description}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
