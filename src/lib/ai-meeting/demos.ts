// AI Meeting: scripted live demos. Pure checks and cleaning (no browser here), so they can be tested and used on both sides.
import { MAX_DEMO_STEPS, MAX_LOGIN_FIELD, DEMO_ACTIONS, clip, newId, type Demo, type DemoAction, type DemoBrowserKind, type DemoStep } from "./types";

export const newDemoId = (): string => newId("demo");
export const newStepId = (): string => newId("st");
const KEYS = new Set(["Enter", "Tab", "Escape", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "PageDown", "PageUp", "Home", "End", "Space", "Backspace"]);

const v4 = (h: string): number[] | null => { const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h); if (!m) return null; const a = m.slice(1).map(Number); return a.every((n) => n <= 255) ? a : null; };
/** Is this IP address one that only exists inside a network (loopback, private, link-local, carrier-grade NAT, the cloud metadata address, IPv6 local)? */
export function privateAddress(ip: string): boolean {
  const h = ip.toLowerCase().replace(/^\[|\]$/g, "");
  const a = v4(h.replace(/^::ffff:/, ""));
  if (a) {
    const [x, y, z] = a;
    return x === 0 || x === 10 || x === 127 || (x === 169 && y === 254) || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 100 && y >= 64 && y <= 127)
      || (x === 192 && y === 0 && (z === 0 || z === 2)) || (x === 198 && (y === 18 || y === 19)) || (x === 198 && y === 51 && z === 100) || (x === 203 && y === 0 && z === 113) || x >= 224;
  }
  if (h.includes(":")) return h === "::" || h === "::1" || /^f[cd]/.test(h) || /^fe[89ab]/.test(h) || h.startsWith("ff");
  return false;
}
/** A name the demo browser may open without looking it up: not localhost, not a single-label or internal name, not a private IP. DNS is checked again at run time. */
export function publicHostName(host: string, env: Record<string, string | undefined> = process.env): boolean {
  if (env.DEMO_ALLOW_PRIVATE === "1") return true;
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!h || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".lan") || h.endsWith(".home") || h.endsWith(".corp")) return false;
  if (v4(h) || h.includes(":") || h.startsWith("[")) return !privateAddress(h);
  return h.includes(".");
}
export function httpsUrl(s: unknown, env: Record<string, string | undefined> = process.env): URL | null {
  try { const u = new URL(String(s ?? "").trim()); if (u.protocol !== "https:" || u.username || u.password || !publicHostName(u.hostname, env)) return null; return u; } catch { return null; }
}
/** The site a demo belongs to: its last two name parts (app.example.com and www.example.com are both example.com). */
export const siteOf = (host: string): string => { const p = host.toLowerCase().split("."); return p.length <= 2 ? p.join(".") : p.slice(-2).join("."); };
export const sameSite = (a: string, b: string): boolean => siteOf(a) === siteOf(b);

export interface DemoLoginInput { username?: unknown; password?: unknown; clear?: unknown }
export interface DemoInput { id?: unknown; title?: unknown; startUrl?: unknown; steps?: unknown; login?: DemoLoginInput; browser?: unknown }
/** What the owner asked for the sign-in: keep what is saved, remove it, or save these (a blank password with a username keeps the saved password). */
export type LoginChange = { kind: "keep" } | { kind: "clear" } | { kind: "set"; username: string; password: string | null };
export type CleanDemo = { ok: true; title: string; startUrl: string; steps: DemoStep[]; login: LoginChange; browser?: DemoBrowserKind } | { ok: false; error: string };
const plain = (v: unknown): string => (typeof v === "string" ? v : "").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, MAX_LOGIN_FIELD + 1);

/** Trims and checks a demo. A step that cannot work is refused with a plain reason, so a bad script never reaches a live meeting. */
export function cleanDemo(b: DemoInput, env: Record<string, string | undefined> = process.env, saved: { username: string } | null = null): CleanDemo {
  const title = clip(b.title, 120);
  if (!title) return { ok: false, error: "Give the demo a name." };
  if (b.browser !== undefined && b.browser !== "auto" && b.browser !== "playwright" && b.browser !== "openmausbot") return { ok: false, error: "Choose automatic, the built-in browser or the OpenMausBot browser." };
  const browser: DemoBrowserKind | undefined = b.browser === "openmausbot" || b.browser === "playwright" ? b.browser : undefined; // "auto" or nothing: decided when the demo runs
  const start = httpsUrl(b.startUrl, env);
  if (!start) return { ok: false, error: "The start address must be a public https address (not localhost or a private network)." };
  let login: LoginChange = { kind: "keep" };
  if (b.login && typeof b.login === "object") {
    const username = plain(b.login.username).trim(), password = plain(b.login.password);
    if (b.login.clear === true || (!username && !password)) login = { kind: "clear" };
    else {
      if (!username) return { ok: false, error: "Write the username for the demo account, or remove the saved sign-in." };
      if (username.length > MAX_LOGIN_FIELD || password.length > MAX_LOGIN_FIELD) return { ok: false, error: `The username and password can be up to ${MAX_LOGIN_FIELD} characters.` };
      if (!password && !saved) return { ok: false, error: "Write the password for the demo account." };
      login = { kind: "set", username, password: password || null };
    }
  }
  const willHaveLogin = login.kind === "set" || (login.kind === "keep" && saved !== null);
  const raw = Array.isArray(b.steps) ? (b.steps as Record<string, unknown>[]) : [];
  if (raw.length === 0) return { ok: false, error: "Add at least one step." };
  if (raw.length > MAX_DEMO_STEPS) return { ok: false, error: `A demo can have up to ${MAX_DEMO_STEPS} steps.` };
  const known = new Set<string>(DEMO_ACTIONS.map((a) => a.key));
  const steps: DemoStep[] = [];
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i] ?? {};
    const n = `Step ${i + 1}`;
    const action = String(r.action ?? "") as DemoAction;
    if (!known.has(action)) return { ok: false, error: `${n}: choose what to do.` };
    const target = clip(r.target, 300), value = clip(r.value, 300), say = clip(r.say, 800);
    const step: DemoStep = { id: typeof r.id === "string" && r.id ? r.id.slice(0, 40) : newStepId(), action };
    if (action === "say") { if (!say) return { ok: false, error: `${n}: write what the AI should say.` }; }
    else if (action === "login") { if (!willHaveLogin) return { ok: false, error: `${n}: save a username and password for this demo first (Sign-in section above the steps).` }; }
    else if (action === "goto") {
      const u = httpsUrl(value, env);
      if (!u) return { ok: false, error: `${n}: the page must be a public https address.` };
      if (!sameSite(u.hostname, start.hostname)) return { ok: false, error: `${n}: the demo stays on ${siteOf(start.hostname)}. Use pages of the same site.` };
      step.value = u.toString();
    } else if (action === "click") { if (!target) return { ok: false, error: `${n}: say what to click.` }; step.target = target; }
    else if (action === "type") { if (!target) return { ok: false, error: `${n}: say which field to type in.` }; if (!value) return { ok: false, error: `${n}: write the text to type.` }; step.target = target; step.value = value; }
    else if (action === "press") { if (!KEYS.has(value)) return { ok: false, error: `${n}: key must be one of ${[...KEYS].join(", ")}.` }; step.value = value; }
    else if (action === "scroll") { const px = Math.round(Number(value || 500)); if (!Number.isFinite(px) || px === 0 || Math.abs(px) > 5000) return { ok: false, error: `${n}: scroll by 1 to 5000 pixels (negative goes up).` }; step.value = String(px); }
    else if (action === "wait") { if (target) step.target = target; const ms = Math.round(Number(value || 1500)); if (!Number.isFinite(ms) || ms < 200 || ms > 15_000) return { ok: false, error: `${n}: wait between 200 and 15000 milliseconds.` }; step.value = String(ms); }
    if (say) step.say = say; // an "Only say" step is its words, so they must be kept
    steps.push(step);
  }
  return { ok: true, title, startUrl: start.toString(), steps, login, browser };
}

/** Short text for the model: what step the demo is on. */
export function demoLine(d: Pick<Demo, "title" | "steps">, index: number): string {
  const s = d.steps[Math.max(0, Math.min(index, d.steps.length - 1))];
  const what = s.action === "login" ? "signing in with the demo account" : s.action === "goto" ? `opening ${s.value}` : s.action === "click" ? `clicking "${s.target}"` : s.action === "type" ? `typing into "${s.target}"` : s.action === "press" ? `pressing ${s.value}` : s.action === "scroll" ? "scrolling" : s.action === "wait" ? "waiting" : "talking";
  return `Live demo "${d.title}", step ${Math.min(index, d.steps.length - 1) + 1} of ${d.steps.length}: ${what}.${s.say ? ` Step notes: ${s.say}` : ""}`;
}
