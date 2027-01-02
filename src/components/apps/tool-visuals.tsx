/** Line icons + brand tints for the tools on the Apps page (replaces the emoji). */

interface Visual {
  d: string;
  color: string;
}

const VISUALS: Record<string, Visual> = {
  "link-in-bio": { color: "#818CF8", d: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7 M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" },
  "lead-magnets": { color: "#F43F5E", d: "M6 15a6 6 0 0 0 12 0V3h-4v12a2 2 0 0 1-4 0V3H6z M6 8h4 M14 8h4" },
  "pipeline-crm": { color: "#60A5FA", d: "M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z M8 10v4 M12 10v2 M16 10v6" },
  "funnel-crm": { color: "#EC4899", d: "M3 4h18l-7 8v6l-4 2v-8L3 4z" },
  "ai-ads": { color: "#F43F5E", d: "M3 11l18-5v12L3 13v-2z M11.6 16.8a3 3 0 1 1-5.8-1.6" },
  "social-media": { color: "#F472B6", d: "M5 10m-2.3 0a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0-4.6 0 M15 4.5m-2.3 0a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0-4.6 0 M15 15.5m-2.3 0a2.3 2.3 0 1 0 4.6 0a2.3 2.3 0 1 0-4.6 0 M7.1 8.9l5.8-3.3 M7.1 11.1l5.8 3.3" },
  "online-store": { color: "#818CF8", d: "M3 9l1.6-5h14.8L21 9 M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0 M4 12v8h16v-8 M10 20v-5h4v5" },
  "digital-products": { color: "#94A3B8", d: "M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z M3 6h18 M16 10a4 4 0 0 1-8 0" },
  courses: { color: "#34D399", d: "M22 10L12 5 2 10l10 5 10-5z M6 12v5c3 2 9 2 12 0v-5" },
  "evergreen-webinar": { color: "#60A5FA", d: "M4.9 19.1a10 10 0 0 1 0-14.2 M7.8 16.2a6 6 0 0 1 0-8.4 M16.2 7.8a6 6 0 0 1 0 8.4 M19.1 4.9a10 10 0 0 1 0 14.2 M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z" },
  analytics: { color: "#A78BFA", d: "M3 3v18h18 M8 17v-6 M13 17V7 M18 17v-9" },
  inbox: { color: "#38BDF8", d: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" },
  automation: { color: "#FBBF24", d: "M13 2L3 14h9l-1 8 10-12h-9l1-8z" },
  calendar: { color: "#34D399", d: "M7 3v4 M17 3v4 M4 8h16 M5 5h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" },
  "website-builder": { color: "#F43F5E", d: "M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M2 9h20 M6 7h.01 M9 7h.01" },
  "logo-maker": { color: "#60A5FA", d: "M12 19l7-7 3 3-7 7-3-3z M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z M2 2l7.6 7.6" },
  "seo-aeo-geo": { color: "#A78BFA", d: "M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M21 21l-4.3-4.3 M11 8l.9 2.1L14 11l-2.1.9L11 14l-.9-2.1L8 11l2.1-.9z" },
  "ai-video": { color: "#38BDF8", d: "M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z M3 9h18 M8 4l3 5 M13 4l3 5 M10 13l5 3-5 3z" },
  "short-video-reels": { color: "#FBBF24", d: "M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z M10 9l5 3-5 3z" },
  "thumbnail-generator": { color: "#34D399", d: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z M21 15l-5-5L5 21" },
  "ai-voice-assistant": { color: "#FB923C", d: "M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z M19 10v2a7 7 0 0 1-14 0v-2 M12 19v3 M8 22h8" },
  "ai-meeting": { color: "#6366F1", d: "M3 6h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z M17 10l5-3v10l-5-3 M8 10.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z M5.5 15a2.5 2.5 0 0 1 5 0" },
  "tool-library": { color: "#94A3B8", d: "M5 11h14a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z M8 11V7a4 4 0 0 1 8 0v4" },
  payments: { color: "#2DD4BF", d: "M3 6h18a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z M2 10h20" },
  "lead-finder": { color: "#38BDF8", d: "M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M21 21l-4.3-4.3" },
  "ideal-persona": { color: "#F59E0B", d: "M12 4m-3.2 0a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0-6.4 0 M5 20c0-3.9 3.1-6.5 7-6.5s7 2.6 7 6.5 M19.5 4.5l.7 1.6 1.6.7-1.6.7-.7 1.6-.7-1.6-1.6-.7 1.6-.7z" },
  "ai-audit": { color: "#A78BFA", d: "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" },
  reactivation: { color: "#0EA5E9", d: "M20 12a8 8 0 0 1-14 5.3 M4 12a8 8 0 0 1 14-5.3 M18 3v4h-4 M6 21v-4h4" },
  vsl: { color: "#F43F5E", d: "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M10 9l5 3-5 3z M3 21h18" },
  outreach: { color: "#FB923C", d: "M22 2L11 13 M22 2l-7 20-4-9-9-4z" },
  "record-sale": { color: "#34D399", d: "M12 1v22 M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" },
  "sales-pipeline": { color: "#FB923C", d: "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" },
  "client-portal": { color: "#22D3EE", d: "M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M23 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75" },
  "domain-requests": { color: "#818CF8", d: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M2 12h20 M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z" },
};

const FALLBACK: Visual = { color: "#A78BFA", d: "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" };

export const toolTint = (key: string): string => (VISUALS[key] ?? FALLBACK).color;

/** Rounded tinted tile with the tool's line icon. */
export function ToolIcon({ toolKey, size = 44 }: { toolKey: string; size?: number }) {
  const v = VISUALS[toolKey] ?? FALLBACK;
  return (
    <div
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: 14,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: v.color,
        background: `color-mix(in srgb, ${v.color} 14%, transparent)`,
        border: `1px solid color-mix(in srgb, ${v.color} 28%, transparent)`,
      }}
    >
      <svg width={size * 0.45} height={size * 0.45} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={v.d} />
      </svg>
    </div>
  );
}
