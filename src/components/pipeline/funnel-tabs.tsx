import Link from "next/link";

/** The two screens of the Funnel & Website CRM. */
export function FunnelTabs({ on }: { on: "leads" | "setup" }) {
  const tab = (key: typeof on, href: string, label: string) => (
    <Link href={href} aria-current={on === key ? "page" : undefined} style={{ textDecoration: "none", fontSize: "0.8rem", fontWeight: 800, padding: "0.35rem 0.9rem", borderRadius: 99, background: on === key ? "var(--accent)" : "transparent", color: on === key ? "#fff" : "var(--text-muted)" }}>{label}</Link>
  );
  return (
    <nav aria-label="Funnel & Website CRM" style={{ display: "flex", gap: 4, alignSelf: "flex-start", border: "1px solid var(--border)", borderRadius: 99, padding: 4 }}>
      {tab("leads", "/funnel-crm", "Lead CRM")}
      {tab("setup", "/funnel-crm/setup", "Video tracking setup")}
    </nav>
  );
}
