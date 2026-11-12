"use client";

// Real numbers for the Apps dashboard tiles, from this workspace's own data: CRM leads and won stages, published pages,
// and commission. Nothing here is a placeholder, so a fresh reseller sees zeros.

import { useEffect, useState } from "react";
import { getFunnelsRaw, subscribeFunnels } from "@/components/funnel/storage";
import { useCrm } from "@/components/pipeline/store";
import { resellingMetrics, useNow, useReselling } from "@/components/reselling/store";

export interface DashboardMetric { label: string; value: string; delta: string; positive: boolean }

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export function useDashboardMetrics(): DashboardMetric[] {
  const crm = useCrm();
  const now = useNow();
  const reselling = resellingMetrics(useReselling(), now);
  const [pages, setPages] = useState(0);

  useEffect(() => {
    const read = () => {
      try {
        const map = JSON.parse(getFunnelsRaw() ?? "{}") as Record<string, unknown>;
        setPages(map && typeof map === "object" ? Object.keys(map).length : 0);
      } catch { setPages(0); }
    };
    read();
    return subscribeFunnels(read);
  }, []);

  const wonLanes = new Set(crm.lanes.filter((l) => l.stageKind === "won").map((l) => l.id));
  const total = crm.leads.length;
  const won = crm.leads.filter((l) => wonLanes.has(l.laneId)).length;
  const rate = total ? (won / total) * 100 : 0;

  return [
    { label: "Total Leads", value: total.toLocaleString("en-IN"), delta: total ? "In your pipeline" : "No leads yet", positive: total > 0 },
    { label: "Conversion Rate", value: `${rate.toFixed(1)}%`, delta: total ? `${won} won` : "Nothing won yet", positive: won > 0 },
    { label: "Active Pages", value: String(pages), delta: pages ? "Lead magnets and pages" : "Create your first", positive: pages > 0 },
    { label: "Total Earned", value: inr(reselling.totalEarned), delta: reselling.salesThisMonth ? `${reselling.salesThisMonth} sales this month` : "No sales this month", positive: reselling.totalEarned > 0 },
  ];
}
