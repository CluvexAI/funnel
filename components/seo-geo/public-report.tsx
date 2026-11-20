"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { AuditContact } from "@/lib/ai-audit/contact";
import type { SeoScan } from "@/lib/seo-geo/types";
import "@/app/audit/audit-public.css";
import "./story-report.css";
import { ContactFooter } from "./contact-footer";
import { printReport } from "./print-report";
import { ReportBody } from "./seo-report";

type Shared = Omit<SeoScan, "previous" | "fixes" | "siteId" | "siteRev" | "id"> & { previous: { createdAt: number; geo: number | null; seo: number | null; aeo: number | null } | null; contact?: AuditContact };

/** What a business owner sees when they open the link they were sent: the report, read-only, with who prepared it and how to reach them at the end. */
export function PublicSeoReport() {
  const { slug } = useParams<{ slug: string }>();
  const [report, setReport] = useState<Shared | null | undefined>(undefined);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    let off = false;
    fetch(`/api/seo-report/${encodeURIComponent(String(slug ?? ""))}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { report?: Shared } | null) => { if (!off) setReport(j?.report ?? null); })
      .catch(() => { if (!off) setReport(null); });
    return () => { off = true; };
  }, [slug]);

  if (report === undefined) return <div className="pa-page ps-page"><p className="pa-msg">Loading report…</p></div>;
  if (!report) return <div className="pa-page ps-page"><div className="pa-msg"><h1 className="ps-h2">This report is not available</h1><p className="ps-sub">The link may have been turned off. Ask the person who sent it for a new one.</p></div></div>;

  const scan = { ...report, id: "shared", siteId: undefined, previous: report.previous ? { id: "", ...report.previous } : undefined } as unknown as SeoScan;
  const save = async () => {
    setPrinting(true);
    await printReport(document.querySelector<HTMLElement>(".ps-page"), `${report.host} - SEO, AEO and GEO report`);
    setPrinting(false);
  };
  return (
    <ReportBody scan={scan}>
      <ContactFooter contact={report.contact} host={report.host} />
      <div className="ps-btns ps-noprint" style={{ justifyContent: "center", marginTop: "1.2rem" }}>
        <button type="button" className="ps-btn" disabled={printing} onClick={() => void save()}>{printing ? "Preparing…" : "Save as PDF"}</button>
      </div>
    </ReportBody>
  );
}
