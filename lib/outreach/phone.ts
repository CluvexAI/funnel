// Phone numbers. LinkedIn does not expose them, so they come only from a licensed data provider the operator configures:
//   PHONE_PROVIDER_URL   https endpoint that accepts POST {linkedin_url, email, full_name, company} and answers JSON with a "phone"
//   PHONE_PROVIDER_KEY   sent as "Authorization: Bearer <key>" (or the header named in PHONE_PROVIDER_HEADER, for example X-API-Key)
// Without both, nothing is looked up and nothing is invented.

export interface PhoneQuery { linkedin_url: string; email: string; full_name: string; company: string }
export type Fetcher = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export const phoneConfigured = (env: NodeJS.ProcessEnv = process.env): boolean => Boolean(env.PHONE_PROVIDER_URL?.trim().startsWith("https://") && env.PHONE_PROVIDER_KEY?.trim());

/** A phone number kept only when it looks like one: 7 to 15 digits, optional leading +, spaces and dashes tidied. */
export function cleanPhone(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
  const digits = s.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15 || !/^[+\d\s().-]+$/.test(s)) return "";
  return `${s.startsWith("+") ? "+" : ""}${digits}`;
}

export async function lookupPhone(q: PhoneQuery, opts: { env?: NodeJS.ProcessEnv; fetcher?: Fetcher } = {}): Promise<{ phone: string | null; why: string }> {
  const env = opts.env ?? process.env;
  if (!phoneConfigured(env)) return { phone: null, why: "No phone data provider is set up on this server." };
  const doFetch: Fetcher = opts.fetcher ?? ((url, init) => fetch(url, init));
  try {
    const res = await doFetch(env.PHONE_PROVIDER_URL!.trim(), {
      method: "POST",
      headers: { "Content-Type": "application/json", [env.PHONE_PROVIDER_HEADER?.trim() || "Authorization"]: env.PHONE_PROVIDER_HEADER?.trim() ? env.PHONE_PROVIDER_KEY!.trim() : `Bearer ${env.PHONE_PROVIDER_KEY!.trim()}` },
      body: JSON.stringify(q),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return { phone: null, why: `The phone provider answered ${res.status}.` };
    const j = (await res.json().catch(() => null)) as { phone?: unknown } | null;
    const phone = cleanPhone(j?.phone);
    return phone ? { phone, why: "" } : { phone: null, why: "The provider has no number for this person." };
  } catch { return { phone: null, why: "The phone provider could not be reached." }; }
}
