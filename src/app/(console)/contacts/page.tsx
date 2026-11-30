"use client";

export default function ContactsPage() {
  const contacts = [
    { name: "Priya Sharma", email: "priya@example.com", company: "Acme Corp", quality: "B", engagement: 72, tags: ["hot", "trial"] },
    { name: "Rahul Gupta", email: "rahul@example.com", company: "NextCom", quality: "C", engagement: 45, tags: ["outreach"] },
    { name: "Anjali Mehta", email: "anjali@example.com", company: "GrowFast", quality: "A", engagement: 91, tags: ["paid", "vip"] },
  ];

  const tabs = ["Contacts", "Companies", "Forms", "CMS"];

  return (
    <>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "2rem", flexWrap: "wrap", gap: "1rem" }}>
        <div className="animate-fade-up">
          <h1 className="page-title">Contacts / CRM</h1>
          <p className="page-subtitle">Your full contact database — filter, import, and manage</p>
        </div>
        <div className="animate-fade-up" style={{ display: "flex", gap: "0.625rem" }}>
          <button className="btn-secondary" style={{ fontSize: "0.8rem" }} id="import-contacts-btn">⬆ Import</button>
          <button className="btn-primary" style={{ fontSize: "0.8rem" }} id="create-contact-btn">+ Create Contact</button>
        </div>
      </div>

      <div className="cat-tabs animate-fade-up" style={{ marginBottom: "1.5rem" }}>
        {tabs.map((t) => (
          <button key={t} className={`cat-tab${t === "Contacts" ? " active" : ""}`} id={`contacts-tab-${t.toLowerCase()}`}>{t}</button>
        ))}
      </div>

      <div className="card animate-fade-up animate-delay-100" style={{ padding: 0, overflow: "hidden" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8125rem" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--border)" }}>
              {["Name", "Email", "Company", "Quality", "Engagement", "Tags"].map((h) => (
                <th key={h} style={{ textAlign: "left", padding: "0.75rem 1rem", color: "var(--text-muted)", fontWeight: 600, fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.06em" }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {contacts.map((c) => (
              <tr key={c.email} style={{ borderBottom: "1px solid var(--border)", cursor: "pointer" }}
                onMouseOver={(e) => (e.currentTarget.style.background = "var(--bg-hover)")}
                onMouseOut={(e) => (e.currentTarget.style.background = "transparent")}
              >
                <td style={{ padding: "0.875rem 1rem" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
                    <div className="avatar" style={{ width: "1.75rem", height: "1.75rem", fontSize: "0.7rem" }}>
                      {c.name[0]}
                    </div>
                    <span style={{ fontWeight: 600 }}>{c.name}</span>
                  </div>
                </td>
                <td style={{ padding: "0.875rem 1rem", color: "var(--text-secondary)" }}>{c.email}</td>
                <td style={{ padding: "0.875rem 1rem", color: "var(--text-secondary)" }}>{c.company}</td>
                <td style={{ padding: "0.875rem 1rem" }}>
                  <span className={`badge ${c.quality === "A" ? "badge-success" : c.quality === "B" ? "badge-accent" : "badge-warning"}`}>
                    {c.quality}
                  </span>
                </td>
                <td style={{ padding: "0.875rem 1rem" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    <div className="progress-bar-track" style={{ width: "60px" }}>
                      <div className="progress-bar-fill" style={{ width: `${c.engagement}%` }} />
                    </div>
                    <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{c.engagement}</span>
                  </div>
                </td>
                <td style={{ padding: "0.875rem 1rem" }}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "0.25rem" }}>
                    {c.tags.map((tag) => (
                      <span key={tag} className="tag-chip">{tag}</span>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
