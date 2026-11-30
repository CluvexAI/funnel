import type { Basis, Campaign, CrmTask, Deal, DealStage, TeamMember, EmailStatus, LinkedinTask, Prospect, SenderView, Suppression } from "@/lib/outreach/model";
import type { Stats } from "@/lib/outreach/engine";
import type { Starter } from "@/lib/outreach/templates";

type Brief = { id: string; name: string; email: string; company: string; title: string; linkedin: string } | null;
export interface Snap {
  identity: { company: string; address: string };
  phoneProvider: boolean;
  icps: import("@/lib/outreach/model").Icp[];
  schedules: import("@/lib/outreach/model").Schedule[];
  domains: (import("@/lib/outreach/model").SendingDomain & { mailboxes: number; records: import("@/lib/outreach/domains").DnsRecord[] })[];
  lists: { id: string; name: string; createdAt: number; count: number; readyEmail: number; readyLinkedin: number }[];
  liAccounts: { id: string; name: string; url: string; paused: boolean; createdAt: number; open: number; connected: boolean; connectedAt?: number; pauseReason?: string; stats: { profileViews: number; likes: number; follows: number; connectionRequests: number; messages: number; endorsements: number; today: number } }[];
  folders: { id: string; name: string; createdAt: number }[];
  trashCount: number;
  prospects: Prospect[];
  prospectTotal: number;
  senders: (SenderView & { ramp: { day: number; allowed: number; done: boolean } })[];
  deals: (Deal & { prospect: Brief; campaign: string })[];
  dealSummary: { stage: DealStage; count: number; value: number }[];
  crmTasks: CrmTask[];
  team: TeamMember[];
  dealStats: ReturnType<typeof import("@/lib/outreach/extras").dealStats>;
  capture: { hasToken: boolean; listId: string; basis: Basis };
  searches: { id: string; name: string; kind: "people" | "companies"; filters: import("@/lib/outreach/search").Filters; createdAt: number }[];
  campaigns: (Campaign & { stats: Stats; problems: string[] })[];
  tasks: (LinkedinTask & { prospect: Brief; campaign: string; account: string })[];
  threads: { id: string; campaign: string; prospect: Brief }[];
  replies: { id: string; campaign: string; prospect: Brief }[];
  suppressions: Suppression[];
  starters: Starter[];
}
export type Act = (body: Record<string, unknown>) => Promise<{ ok: boolean; error: string; data: Record<string, unknown> }>;

export async function post(body: Record<string, unknown>): Promise<{ ok: boolean; error: string; data: Record<string, unknown> }> {
  try {
    const r = await fetch("/api/outreach", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: r.ok && j.ok !== false, error: typeof j.error === "string" ? j.error : r.ok ? "" : "Something went wrong.", data: j };
  } catch { return { ok: false, error: "Could not reach the server.", data: {} }; }
}

export const STATUS_DOT: Record<EmailStatus, [string, string]> = {
  valid: ["#16A34A", "Valid"], risky: ["#EAB308", "Risky"], invalid: ["#EF4444", "Invalid"], unknown: ["#94A3B8", "Not checked"], guessed: ["#3B82F6", "Guessed"], catch_all: ["#F97316", "Catch-all domain"],
};
export const BASIS_LABEL: Record<Basis, string> = { "legitimate-interest": "Legitimate interest", consent: "They agreed", "existing-customer": "Existing customer", unknown: "Not set" };
export const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: 4 };
export const hint: React.CSSProperties = { fontSize: "0.76rem", color: "var(--text-muted)", margin: "4px 0" };
export const row: React.CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" };
