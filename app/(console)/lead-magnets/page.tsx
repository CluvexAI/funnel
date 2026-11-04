"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { setMagnetSlug } from "@/components/funnel/storage";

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
  "gradient-navy-violet": { bg: "linear-gradient(135deg, #1e1b4b, #4c1d95)", label: "Navy → Violet" },
  "solid-dark": { bg: "#0A0A0F", label: "Solid Dark" },
  "gradient-pink-blush": { bg: "linear-gradient(135deg, #be185d, #f9a8d4)", label: "Pink → Blush" },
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
        background: "rgba(0,0,0,0.78)",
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
          boxShadow: "0 25px 60px rgba(0, 0, 0, 0.6), 0 0 35px var(--accent-glow)",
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
  const preview = TEMPLATE_PREVIEW[page.templateKey] ?? { bg: "#111114", label: "Custom" };
  const isPublished = page.status === "published";

  return (
    <div className={`card animate-fade-up ${delay}`} style={{ display: "flex", gap: "1rem" }}>
      {/* Template preview thumbnail */}
      <div
        style={{
          width: "80px",
          height: "80px",
          borderRadius: "8px",
          background: preview.bg,
          flexShrink: 0,
          border: "1px solid var(--border)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          position: "relative",
          overflow: "hidden",
        }}
        aria-label={`Template: ${preview.label}`}
      >
        <div
          style={{
            position: "absolute",
            bottom: 0,
            left: 0,
            right: 0,
            height: "3px",
            background: "var(--accent)",
          }}
        />
        <span style={{ fontSize: "1.25rem" }}>🧲</span>
      </div>

      {/* Content */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}>
          <div>
            <h3 style={{ fontSize: "0.9375rem", fontWeight: 700, color: "var(--text-primary)", marginBottom: "0.25rem" }}>
              {page.title}
            </h3>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
              <StatusBadge status={page.status} />
              <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Created {page.createdAt}</span>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.375rem" }}>
            {/* Publish / Unpublish action button */}
            {!isPublished ? (
              <button
                className="btn-primary"
                style={{ padding: "0.35rem 0.75rem", fontSize: "0.75rem" }}
                onClick={() => onPublish(page.id)}
                id={`publish-btn-${page.id}`}
                title="Publish this lead magnet and activate public link"
              >
                Publish
              </button>
            ) : (
              <button
                className="btn-ghost"
                style={{ padding: "0.35rem 0.625rem", fontSize: "0.75rem", color: "var(--text-muted)", border: "1px solid var(--border)" }}
                onClick={() => onUnpublish(page.id)}
                id={`unpublish-btn-${page.id}`}
                title="Unpublish this page and revert to draft"
              >
                Unpublish
              </button>
            )}

            <a
              href={`/f/${page.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-ghost"
              style={{ padding: "0.375rem 0.625rem", fontSize: "0.75rem", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "0.25rem" }}
              id={`preview-${page.id}`}
              aria-label={`Preview ${page.title}`}
            >
              <EyeIcon /> Preview
            </a>
            <Link href={`/lead-magnets/${page.id}/editor`}>
              <button className="btn-secondary" style={{ padding: "0.375rem 0.75rem", fontSize: "0.75rem" }} id={`edit-${page.id}`} aria-label={`Edit ${page.title}`}>
                <EditIcon /> Edit
              </button>
            </Link>
            {onDelete && (
              <button
                className="btn-ghost"
                style={{ padding: "0.375rem 0.5rem", fontSize: "0.75rem", color: "var(--text-muted)" }}
                onClick={() => onDelete(page.id)}
                id={`delete-${page.id}`}
                aria-label={`Delete ${page.title}`}
                title="Delete to free up quota slot"
              >
                <TrashIcon />
              </button>
            )}
          </div>
        </div>

        {/* Funnel Link Display */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            marginTop: "0.625rem",
            padding: "0.35rem 0.625rem",
            background: isPublished ? "rgba(34, 197, 94, 0.08)" : "var(--bg-elevated)",
            borderRadius: "var(--radius-sm)",
            border: `1px solid ${isPublished ? "rgba(34, 197, 94, 0.25)" : "var(--border)"}`,
            fontSize: "0.75rem",
            width: "fit-content",
            maxWidth: "100%",
            flexWrap: "wrap",
          }}
        >
          <span style={{ color: isPublished ? "#4ADE80" : "var(--text-muted)", fontWeight: 600 }}>
            {isPublished ? "🔗 Live Funnel:" : "🔗 Funnel Link (Draft):"}
          </span>
          <a
            href={`/f/${page.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              color: isPublished ? "#4ADE80" : "var(--text-secondary)",
              textDecoration: "none",
              fontWeight: 600,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            id={`funnel-link-${page.id}`}
            title="Click to visit live funnel"
          >
            /f/{page.slug}
          </a>
          <button
            onClick={() => onCopy(page.slug, page.id)}
            className="btn-ghost"
            style={{
              padding: "0.15rem 0.45rem",
              fontSize: "0.7rem",
              color: copiedId === page.id ? "#4ADE80" : "var(--text-muted)",
              borderRadius: "4px",
              background: "rgba(255, 255, 255, 0.05)",
            }}
            id={`copy-funnel-btn-${page.id}`}
            title="Copy live funnel URL"
          >
            {copiedId === page.id ? "✓ Copied" : "📋 Copy"}
          </button>
          <a
            href={`/f/${page.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-ghost"
            style={{
              padding: "0.15rem 0.45rem",
              fontSize: "0.7rem",
              color: isPublished ? "#4ADE80" : "var(--text-muted)",
              borderRadius: "4px",
              textDecoration: "none",
              background: "rgba(255, 255, 255, 0.05)",
            }}
            id={`open-funnel-${page.id}`}
            title="Open in new window"
          >
            ↗ Open
          </a>
        </div>

        {/* Stats */}
        <div style={{ display: "flex", gap: "1.5rem", marginTop: "0.75rem" }}>
          {[
            { label: "Views", value: page.views.toLocaleString() },
            { label: "Leads", value: page.leads.toLocaleString() },
            { label: "Conversion", value: page.conversionRate },
          ].map((stat) => (
            <div key={stat.label}>
              <div style={{ fontSize: "1rem", fontWeight: 700, color: "var(--text-primary)" }}>
                {stat.value}
              </div>
              <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em", fontWeight: 500 }}>
                {stat.label}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function LeadMagnetsPage() {
  const router = useRouter();
  const [pages, setPages] = useState<LeadMagnet[]>(PAGES);
  const [quotaLimit, setQuotaLimit] = useState(5);
  const [showNewDialog, setShowNewDialog] = useState(false);
  const [showQuotaDialog, setShowQuotaDialog] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState("gradient-navy-violet");
  const [newTitle, setNewTitle] = useState("");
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

  const handleCreateMagnet = () => {
    const title = newTitle.trim() || "New Lead Magnet";
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "custom-funnel";
    const newId = `lm${Date.now().toString().slice(-4)}`;
    setMagnetSlug(newId, slug);
    const customDesign = selectedTemplate === "customize-design";
    const newPage: LeadMagnet = {
      id: newId,
      title,
      slug,
      status: "published",
      views: 0,
      leads: 0,
      conversionRate: "0.0%",
      templateKey: selectedTemplate,
      createdAt: "Today",
    };

    setPages([newPage, ...pages]);
    setShowNewDialog(false);
    setNewTitle("");
    // Customize Design opens the drag-and-drop page builder (plan §6 create flow);
    // starter designs open the guided editor.
    if (customDesign) {
      router.push(`/lead-magnets/${newId}/builder?title=${encodeURIComponent(title)}`);
    } else {
      router.push(`/lead-magnets/${newId}/editor`);
    }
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
    setPages((prev) => prev.filter((p) => p.id !== id));
  };

  return (
    <>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "1.5rem", flexWrap: "wrap", gap: "1rem" }}>
        <div className="animate-fade-up">
          <h1 className="page-title">Lead Magnets</h1>
          <p className="page-subtitle">
            Build opt-in pages, quizzes, and lead capture funnels
          </p>
        </div>
        <div className="animate-fade-up" style={{ display: "flex", alignItems: "center", gap: "0.625rem", flexWrap: "wrap" }}>
          {/* Quota indicator */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.5rem",
              fontSize: "0.8rem",
              color: isQuotaFull ? "#FACC15" : "var(--text-muted)",
              background: isQuotaFull ? "rgba(234,179,8,0.08)" : "var(--bg-elevated)",
              border: `1px solid ${isQuotaFull ? "rgba(234,179,8,0.25)" : "var(--border)"}`,
              borderRadius: "var(--radius-pill)",
              padding: "0.375rem 0.875rem",
            }}
          >
            <span>{quotaUsed} / {quotaLimit >= 999 ? "Unlimited" : quotaLimit} pages</span>
            {isQuotaFull ? (
              <span className="badge badge-warning" style={{ fontSize: "0.6rem" }}>Quota full</span>
            ) : (
              <span className="badge badge-success" style={{ fontSize: "0.6rem" }}>{quotaLimit - quotaUsed} free</span>
            )}
          </div>

          {/* Increase Quota button */}
          <button
            className="btn-secondary"
            onClick={() => setShowQuotaDialog(true)}
            style={{ fontSize: "0.8rem", padding: "0.4rem 0.875rem", display: "inline-flex", alignItems: "center", gap: "0.375rem" }}
            id="increase-quota-btn"
            title="Increase your active lead magnet capacity"
          >
            <ZapIcon /> Increase Quota
          </button>

          {/* New Magnet button - active */}
          <button
            className="btn-primary"
            onClick={() => {
              if (isQuotaFull) {
                setShowQuotaDialog(true);
              } else {
                setShowNewDialog(true);
              }
            }}
            style={{ fontSize: "0.8rem", padding: "0.45rem 1rem", display: "inline-flex", alignItems: "center", gap: "0.375rem" }}
            id="new-lead-magnet-btn"
            title={isQuotaFull ? "Quota reached — click to increase quota" : "Create a new lead magnet"}
          >
            <PlusIcon /> New Magnet
          </button>
        </div>
      </div>

      {/* Quota Toast Notification */}
      {quotaToast && (
        <div
          className="animate-fade-up"
          style={{
            background: "rgba(34, 197, 94, 0.12)",
            border: "1px solid rgba(34, 197, 94, 0.3)",
            color: "#4ADE80",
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
            style={{ padding: "0.2rem 0.4rem", color: "#4ADE80", fontSize: "0.75rem" }}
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
      <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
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
        <Link href="/" style={{ color: "var(--text-muted)", textDecoration: "none" }}>Apps</Link>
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

      {/* New magnet dialog */}
      {showNewDialog && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.75)",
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
          aria-label="Create New Lead Magnet"
        >
          <div
            className="card animate-fade-up"
            style={{
              width: "100%",
              maxWidth: "560px",
              padding: "2rem",
              background: "var(--bg-card)",
              border: "1px solid var(--border)",
              boxShadow: "0 25px 60px rgba(0,0,0,0.6)",
              position: "relative",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setShowNewDialog(false)}
              className="btn-ghost"
              style={{ position: "absolute", top: "1rem", right: "1rem", padding: "0.35rem", borderRadius: "50%" }}
              aria-label="Close dialog"
            >
              ✕
            </button>

            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.35rem" }}>
              <span style={{ fontSize: "1.25rem" }}>🧲</span>
              <h2 style={{ fontSize: "1.15rem", fontWeight: 700 }}>Create New Lead Magnet</h2>
            </div>
            <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "1.25rem" }}>
              Name your campaign and pick a starter design. You can fully customize all copy, styling, and forms in the editor —
              or choose <strong>Customize Design</strong> to build the funnel from scratch with the drag-and-drop page builder.
            </p>

            {/* Title Input */}
            <div style={{ marginBottom: "1.25rem" }}>
              <label style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--text-label)", display: "block", marginBottom: "0.375rem" }}>
                Lead Magnet Title
              </label>
              <input
                className="input"
                placeholder="e.g. Free 2026 AI Growth Blueprint, Local Business Audit Checklist…"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                id="new-magnet-title-input"
                style={{ width: "100%", fontSize: "0.85rem" }}
                autoFocus
              />
            </div>

            {/* Template Chooser */}
            <div style={{ marginBottom: "1.5rem" }}>
              <label style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--text-label)", display: "block", marginBottom: "0.5rem" }}>
                Choose Starter Design
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "0.75rem" }}>
                {[
                  ...Object.entries(TEMPLATE_PREVIEW).map(([key, tmpl]) => ({ key, ...tmpl, icon: "🧲" })),
                  {
                    key: "customize-design",
                    bg: "linear-gradient(135deg, #241b3f 0%, #4c1d95 55%, #be185d 100%)",
                    label: "Customize Design",
                    icon: "🧱",
                  },
                ].map((tmpl) => {
                  const isSelected = selectedTemplate === tmpl.key;
                  return (
                    <div
                      key={tmpl.key}
                      onClick={() => setSelectedTemplate(tmpl.key)}
                      style={{
                        borderRadius: "10px",
                        overflow: "hidden",
                        border: isSelected ? "2px solid var(--accent)" : "2px solid var(--border)",
                        cursor: "pointer",
                        transition: "all 0.18s ease",
                        boxShadow: isSelected ? "0 0 16px var(--accent-glow)" : "none",
                      }}
                      className="template-option"
                      id={`template-${tmpl.key}`}
                      aria-label={`Select template: ${tmpl.label}`}
                    >
                      <div
                        style={{
                          height: "80px",
                          background: tmpl.bg,
                          position: "relative",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <span style={{ fontSize: "1.25rem", opacity: isSelected ? 1 : 0.7 }}>{tmpl.icon}</span>
                        {tmpl.key === "customize-design" && (
                          <span
                            style={{
                              position: "absolute",
                              top: "6px",
                              left: "6px",
                              fontSize: "0.55rem",
                              fontWeight: 800,
                              letterSpacing: "0.06em",
                              padding: "2px 6px",
                              borderRadius: "999px",
                              background: "rgba(0,0,0,0.55)",
                              color: "#fff",
                            }}
                          >
                            PAGE BUILDER
                          </span>
                        )}
                        {isSelected && (
                          <div
                            style={{
                              position: "absolute",
                              top: "6px",
                              right: "6px",
                              background: "var(--accent)",
                              color: "#fff",
                              width: "18px",
                              height: "18px",
                              borderRadius: "50%",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: "0.65rem",
                            }}
                          >
                            ✓
                          </div>
                        )}
                        <div
                          style={{
                            position: "absolute",
                            bottom: 0,
                            left: 0,
                            right: 0,
                            height: "3px",
                            background: isSelected ? "var(--accent)" : "transparent",
                          }}
                        />
                      </div>
                      <div
                        style={{
                          background: isSelected ? "var(--accent-glow)" : "var(--bg-elevated)",
                          padding: "0.5rem",
                          fontSize: "0.72rem",
                          fontWeight: isSelected ? 700 : 500,
                          color: isSelected ? "var(--text-primary)" : "var(--text-secondary)",
                          textAlign: "center",
                          borderTop: "1px solid var(--border)",
                        }}
                      >
                        {tmpl.label}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Action buttons */}
            <div style={{ display: "flex", gap: "0.75rem" }}>
              <button className="btn-secondary" style={{ flex: 1 }} onClick={() => setShowNewDialog(false)} id="cancel-template-btn">
                Cancel
              </button>
              <button
                className="btn-primary"
                style={{ flex: 2, justifyContent: "center" }}
                id="create-magnet-btn"
                onClick={handleCreateMagnet}
              >
                {selectedTemplate === "customize-design" ? "Create → Customize Design" : "Create → Open Editor"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
