// AI Voice Agent → API Keys: the third-party services an agent can use (voice, model, transcriber, tools, phone
// numbers, storage, observability) and the credentials each one needs. Client-safe: data + validation only.

export type KeyCategory = "voice" | "model" | "transcriber" | "tool" | "phone" | "cloud" | "observability" | "server";

export const CATEGORY_ORDER: { id: KeyCategory; title: string; tag: string }[] = [
  { id: "voice", title: "Voice Providers", tag: "VOICE" },
  { id: "model", title: "Model Providers", tag: "MODEL" },
  { id: "transcriber", title: "Transcriber Providers", tag: "TRANSCRIBER" },
  { id: "tool", title: "Tool Providers", tag: "TOOL" },
  { id: "phone", title: "Phone Number Providers", tag: "PHONE" },
  { id: "cloud", title: "Cloud Providers", tag: "CLOUD" },
  { id: "observability", title: "Observability Providers", tag: "OBSERVABILITY" },
  { id: "server", title: "Server Configuration", tag: "SERVER" },
];

export interface KeyField {
  key: string;
  label: string;
  /** Secret fields are write-only: stored on the server, never sent back (only a ••••last4 hint). */
  secret: boolean;
  placeholder?: string;
  optional?: boolean;
  /** "url" fields must be public https addresses. */
  kind?: "text" | "url" | "json";
  help?: string;
  /** When set, a non-empty value must match (checked on save, so a typo is caught before it is stored). */
  pattern?: RegExp;
  patternMessage?: string;
}

export interface KeyProvider {
  id: string;
  name: string;
  glyph: string;
  color: string;
  fields: KeyField[];
  /** True when we can check the credentials against the provider's own API. */
  verifiable: boolean;
  deprecated?: boolean;
  /** Providers that need their own setup page instead of the key dialog (SIP trunks: gateways, auth, options). */
  custom?: "sip";
  /** One card per category the provider appears in. */
  cards: { category: KeyCategory; blurb: string }[];
}

const apiKey = (name: string, placeholder?: string): KeyField => ({ key: "apiKey", label: "API key", secret: true, placeholder: placeholder ?? `Paste your ${name} API key` });
const text = (key: string, label: string, placeholder?: string, optional = false, help?: string): KeyField => ({ key, label, secret: false, placeholder, optional, help });
const secret = (key: string, label: string, placeholder?: string, optional = false): KeyField => ({ key, label, secret: true, placeholder, optional });
const formatted = (f: KeyField, pattern: RegExp, patternMessage: string): KeyField => ({ ...f, pattern, patternMessage });
const url = (key: string, label: string, placeholder?: string, optional = false): KeyField => ({ key, label, secret: false, kind: "url", placeholder, optional });

const P = (id: string, name: string, color: string, glyph: string, fields: KeyField[], verifiable: boolean, cards: KeyProvider["cards"], deprecated = false): KeyProvider => ({ id, name, glyph, color, fields, verifiable, cards, ...(deprecated ? { deprecated } : {}) });
const withCustom = (p: KeyProvider, custom: "sip"): KeyProvider => ({ ...p, custom });

export const KEY_PROVIDERS: KeyProvider[] = [
  // ── voice / transcriber ──
  P("elevenlabs", "ElevenLabs", "#FFFFFF", "II", [apiKey("ElevenLabs")], true, [
    { category: "voice", blurb: "AI voice cloning and generation with natural speech synthesis." },
    { category: "transcriber", blurb: "High-accuracy speech-to-text transcription service." },
  ]),
  P("cartesia", "Cartesia", "#22C55E", "C", [apiKey("Cartesia")], true, [{ category: "voice", blurb: "Lightning-fast text-to-speech with ultra-low latency." }]),
  P("deepgram", "Deepgram", "#13EF93", "D", [apiKey("Deepgram")], true, [
    { category: "voice", blurb: "Real-time speech recognition with low latency for production use." },
    { category: "transcriber", blurb: "Real-time speech recognition with low latency for production use." },
  ]),
  P("azure-speech", "Azure Speech", "#0078D4", "A", [apiKey("Azure Speech"), text("region", "Region", "e.g. centralindia")], false, [
    { category: "voice", blurb: "Enterprise text-to-speech and speech-to-text by Microsoft." },
    { category: "transcriber", blurb: "Azure Speech Services for high-quality transcription." },
  ]),
  P("inworld", "Inworld", "#F4F4F5", "I", [apiKey("Inworld")], false, [{ category: "voice", blurb: "AI voices designed for interactive character experiences." }]),
  P("rime", "RimeAI", "#EF4444", "R", [apiKey("RimeAI")], false, [{ category: "voice", blurb: "Realistic text-to-speech with emotional voice control." }]),
  P("smallest", "SmallestAI", "#A78BFA", "S", [apiKey("SmallestAI")], false, [{ category: "voice", blurb: "Ultra-fast, low-latency voice synthesis for real-time…" }]),
  P("neuphonic", "Neuphonic", "#38BDF8", "N", [apiKey("Neuphonic")], false, [{ category: "voice", blurb: "Natural-sounding text-to-speech with emotional AI." }]),
  P("hume", "Hume", "#FACC15", "H", [apiKey("Hume")], true, [{ category: "voice", blurb: "Emotionally intelligent AI voices with expressive speech." }]),
  P("lmnt", "LMNT", "#34D399", "L", [apiKey("LMNT")], true, [{ category: "voice", blurb: "Real-time AI voice synthesis optimized for conversational AI." }]),
  P("minimax", "MiniMax", "#F43F5E", "M", [apiKey("MiniMax"), text("groupId", "Group ID", "MiniMax group id", true)], false, [{ category: "voice", blurb: "Advanced LLM and TTS models with multilingual support" }]),
  P("playht", "PlayHT (Deprecated)", "#9CA3AF", "P", [apiKey("PlayHT"), text("userId", "User ID", "PlayHT user id")], false, [{ category: "voice", blurb: "High-quality AI voice generation with custom voice cloning." }], true),
  P("assemblyai", "AssemblyAI", "#3B82F6", "A", [apiKey("AssemblyAI")], true, [{ category: "transcriber", blurb: "Advanced speech recognition with speaker diarization and…" }]),
  P("gladia", "Gladia", "#E5E7EB", "G", [apiKey("Gladia")], true, [{ category: "transcriber", blurb: "Accurate speech-to-text API with multilingual support." }]),
  P("speechmatics", "Speechmatics", "#38BDF8", "S", [apiKey("Speechmatics")], true, [{ category: "transcriber", blurb: "Enterprise-grade speech recognition with custom…" }]),
  P("soniox", "Soniox", "#6366F1", "S", [apiKey("Soniox")], false, [{ category: "transcriber", blurb: "Real-time speech recognition with 60+ language support." }]),
  P("reson8", "Reson8", "#8B5CF6", "R", [apiKey("Reson8")], false, [{ category: "transcriber", blurb: "Turn-detection speech recognition for live conversations." }]),

  // ── models ──
  P("openai", "OpenAI", "#E5E7EB", "◎", [apiKey("OpenAI", "sk-…")], true, [{ category: "model", blurb: "State-of-the-art GPT and o-series models" }]),
  P("anthropic", "Anthropic", "#F97316", "A", [apiKey("Anthropic", "sk-ant-…")], true, [{ category: "model", blurb: "Claude series models focused on safe, helpful AI." }]),
  P("bedrock", "Anthropic Bedrock", "#10B981", "B", [secret("accessKeyId", "AWS access key ID", "AKIA…"), secret("secretAccessKey", "AWS secret access key"), text("region", "AWS region", "e.g. us-east-1")], false, [{ category: "model", blurb: "Claude models via your own AWS Bedrock account (BYOK)." }]),
  P("google", "Google", "#3B82F6", "G", [apiKey("Google AI (Gemini)", "AIza…")], true, [{ category: "model", blurb: "Gemini series models for rich AI understanding." }]),
  P("azure-openai", "Azure OpenAI", "#0078D4", "A", [apiKey("Azure OpenAI"), url("endpoint", "Endpoint", "https://your-resource.openai.azure.com"), text("deployment", "Deployment name", "e.g. gpt-4o-mini", true)], false, [{ category: "model", blurb: "Azure-hosted OpenAI models with enterprise governance." }]),
  P("inflection", "Inflection AI", "#22C55E", "Pi", [apiKey("Inflection AI")], false, [{ category: "model", blurb: "Inflection conversational models tuned for empathetic dialogue." }]),
  P("cerebras", "Cerebras", "#F97316", "C", [apiKey("Cerebras", "csk-…")], true, [{ category: "model", blurb: "High performance inference platform." }]),
  P("xai", "xAI", "#E5E7EB", "xAI", [apiKey("xAI", "xai-…")], true, [{ category: "model", blurb: "Grok series models with real-time knowledge access." }]),
  P("mistral", "Mistral", "#F59E0B", "M", [apiKey("Mistral")], true, [{ category: "model", blurb: "Mistral family of efficient open-source models." }]),
  P("together", "Together AI", "#3B82F6", "T", [apiKey("Together AI")], true, [{ category: "model", blurb: "Hosted open-source LLMs served through Together AI." }]),
  P("groq", "Groq", "#F43F5E", "Gq", [apiKey("Groq", "gsk_…")], true, [{ category: "model", blurb: "Ultra-fast open-model inference (Llama and more)." }]),
  P("anyscale", "Anyscale", "#38BDF8", "A", [apiKey("Anyscale")], false, [{ category: "model", blurb: "Anyscale platform for scalable open-source LLM hosting." }]),
  P("openrouter", "OpenRouter", "#E5E7EB", "OR", [apiKey("OpenRouter", "sk-or-…")], true, [{ category: "model", blurb: "Unified API to many community LLMs via OpenRouter." }]),
  P("perplexity", "Perplexity AI", "#22D3EE", "P", [apiKey("Perplexity", "pplx-…")], false, [{ category: "model", blurb: "Perplexity AI models tuned for informed responses." }]),
  P("deepinfra", "DeepInfra", "#8B5CF6", "D", [apiKey("DeepInfra")], true, [{ category: "model", blurb: "DeepInfra managed inference for popular open models." }]),
  P("custom-llm", "Custom LLM", "#9CA3AF", "⚙", [url("baseUrl", "Base URL", "https://llm.example.com/v1"), secret("apiKey", "API key", "Bearer token", true), text("model", "Model name", "e.g. my-model", true)], false, [{ category: "model", blurb: "Connect your own custom language model endpoint." }]),

  // ── tools ──
  P("make", "Make", "#6D28D9", "M", [secret("apiToken", "API token"), text("zone", "Zone", "e.g. eu1", true)], true, [{ category: "tool", blurb: "Automate workflows with Make.com integration webhooks." }]),
  P("slack", "Slack", "#8B5CF6", "S", [secret("botToken", "Bot token", "xoxb-…")], true, [{ category: "tool", blurb: "Send messages and notifications to Slack channels." }]),
  P("google-calendar", "Google Calendar", "#F97316", "G", [{ key: "serviceAccountJson", label: "Service account JSON", secret: true, kind: "json", placeholder: "Paste the service-account key file contents" }], false, [{ category: "tool", blurb: "Manage calendar events and schedule appointments." }]),
  P("google-sheets", "Google Sheets", "#22C55E", "G", [{ key: "serviceAccountJson", label: "Service account JSON", secret: true, kind: "json", placeholder: "Paste the service-account key file contents" }], false, [{ category: "tool", blurb: "Read and write data to Google Sheets spreadsheets." }]),

  // ── phone numbers ──
  withCustom(P("sip-trunk", "SIP Trunk", "#3B82F6", "S", [], false, [{ category: "phone", blurb: "Bring your own SIP trunk or carrier for phone connectivity." }]), "sip"),
  P("twilio", "Twilio", "#F22F46", "T", [
    formatted(text("accountSid", "Account SID", "ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"), /^AC[0-9a-fA-F]{32}$/, "The Account SID starts with AC and is 34 characters long (Twilio Console → Account info)."),
    formatted(secret("authToken", "Auth token", "Your Twilio auth token"), /^[0-9a-fA-F]{32}$/, "The Auth token is 32 characters (digits and letters a–f). Copy it from the Twilio Console."),
    formatted(text("phoneNumber", "Phone number (caller ID)", "+14155550123", true), /^\+[1-9]\d{6,14}$/, "Use international format, e.g. +14155550123."),
    formatted(text("messagingServiceSid", "Messaging Service SID", "MGxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", true), /^MG[0-9a-fA-F]{32}$/, "A Messaging Service SID starts with MG and is 34 characters long."),
    formatted(text("whatsappSender", "WhatsApp sender", "whatsapp:+14155238886", true), /^whatsapp:\+[1-9]\d{6,14}$/, "Use the form whatsapp:+14155238886."),
  ], true, [
    { category: "phone", blurb: "Phone numbers, voice minutes, SMS and WhatsApp messaging in one account." },
    { category: "tool", blurb: "Send SMS and WhatsApp messages from your agent." },
  ]),
  P("telnyx", "Telnyx", "#FACC15", "T", [apiKey("Telnyx", "KEY…")], true, [{ category: "phone", blurb: "Global phone numbers with reliable voice infrastructure." }]),
  P("vonage", "Vonage", "#6366F1", "V", [text("apiKeyPublic", "API key", "Vonage API key"), secret("apiSecret", "API secret")], true, [{ category: "phone", blurb: "International phone numbers and communications API." }]),

  // ── cloud storage ──
  P("aws-s3", "AWS S3", "#A855F7", "A", [secret("accessKeyId", "Access key ID", "AKIA…"), secret("secretAccessKey", "Secret access key"), text("region", "Region", "e.g. ap-south-1"), text("bucket", "Bucket name")], false, [{ category: "cloud", blurb: "Scalable cloud storage for recordings and artifacts." }]),
  P("aws-s3-sts", "AWS S3 (STS)", "#F59E0B", "A", [text("roleArn", "IAM role ARN", "arn:aws:iam::123456789012:role/…"), text("region", "Region", "e.g. ap-south-1"), text("bucket", "Bucket name"), secret("externalId", "External ID", undefined, true)], false, [{ category: "cloud", blurb: "Secure S3 storage using IAM role assumption - no static credentials." }]),
  P("azure-blob", "Azure Blob Storage", "#EF4444", "A", [text("accountName", "Storage account name"), secret("accountKey", "Account key"), text("container", "Container name")], false, [{ category: "cloud", blurb: "Enterprise cloud storage by Microsoft Azure." }]),
  P("gcs", "Google Cloud Storage", "#A855F7", "G", [{ key: "serviceAccountJson", label: "Service account JSON", secret: true, kind: "json", placeholder: "Paste the service-account key file contents" }, text("bucket", "Bucket name")], false, [{ category: "cloud", blurb: "Reliable object storage with global edge network." }]),
  P("r2", "Cloudflare R2", "#EC4899", "C", [text("accountId", "Account ID"), secret("accessKeyId", "Access key ID"), secret("secretAccessKey", "Secret access key"), text("bucket", "Bucket name")], false, [{ category: "cloud", blurb: "Zero-egress cloud storage with global distribution." }]),
  P("supabase", "Supabase", "#F59E0B", "S", [url("projectUrl", "Project URL", "https://xyzcompany.supabase.co"), secret("serviceKey", "Service role key"), text("bucket", "Bucket name")], false, [{ category: "cloud", blurb: "Open-source cloud storage with built-in authentication." }]),
  P("s3-compatible", "S3-compatible storage", "#3B82F6", "S", [url("endpoint", "Endpoint", "https://s3.example.com"), secret("accessKeyId", "Access key ID"), secret("secretAccessKey", "Secret access key"), text("bucket", "Bucket name"), text("region", "Region", "optional", true)], false, [{ category: "cloud", blurb: "Deliver recordings and call data to any S3-compatible bucket." }]),

  // ── observability / server ──
  P("langfuse", "Langfuse", "#EC4899", "L", [text("publicKey", "Public key", "pk-lf-…"), secret("secretKey", "Secret key", "sk-lf-…"), url("host", "Host", "https://cloud.langfuse.com", true)], true, [{ category: "observability", blurb: "LLM observability, tracing, and analytics platform." }]),
  P("server-config", "Server Configuration", "#F97316", "S", [url("serverUrl", "Server URL", "https://hooks.example.com/voice"), secret("secret", "Shared secret", "Sent with each request", true), text("timeoutSec", "Timeout (seconds)", "20", true)], false, [{ category: "server", blurb: "Configure custom server credentials and authentication." }]),
];

export const providerById = (id: string): KeyProvider | undefined => KEY_PROVIDERS.find((p) => p.id === id);

/** What the browser may see for one provider: secrets only as a ••••last4 hint. */
export interface KeyStatus {
  id: string;
  connected: boolean;
  /** SIP trunks only: how many trunks are saved. */
  trunks?: number;
  savedAt: number;
  fields: Record<string, { hasValue: boolean; hint: string; value: string }>;
  lastTest: { ok: boolean | null; message: string; at: number } | null;
}

export function maskTail(s: string): string {
  const t = (s ?? "").trim();
  return t ? `••••${t.slice(-4)}` : "";
}

// ─── Validation ──────────────────────────────────────────────────────────────

const PRIVATE_HOST = /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.lan|metadata\.google\.internal)$/i;

/** Public https URL only — no credentials, no localhost / private-network / link-local addresses. */
export function isPublicHttpsUrl(raw: string): boolean {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return false; }
  if (u.protocol !== "https:" || u.username || u.password) return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!h || PRIVATE_HOST.test(h)) return false;
  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224) return false;
  }
  if (h.includes(":") && (h === "::1" || h === "::" || /^f[cd]/.test(h) || /^fe[89ab]/.test(h))) return false;
  return true;
}

/**
 * Validates what the owner typed for a provider. `existing` holds already-saved values: a blank secret keeps the saved one.
 * Returns the complete value map to store, or an error.
 */
export function sanitizeKeyInput(providerId: string, input: unknown, existing: Record<string, string> = {}): { values?: Record<string, string>; error?: string } {
  const p = providerById(providerId);
  if (!p) return { error: "Unknown provider." };
  if (p.custom) return { error: `${p.name} is set up on its own page.` };
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const values: Record<string, string> = {};
  for (const f of p.fields) {
    const raw = typeof o[f.key] === "string" ? (o[f.key] as string).trim() : "";
    // A blank secret means "keep what's saved" (the browser never has it, so it can't resend it).
    const v = raw || (f.secret ? existing[f.key] ?? "" : raw);
    if (!v) {
      if (f.optional) continue;
      return { error: `${f.label} is required.` };
    }
    if (v.length > (f.kind === "json" ? 8000 : 600)) return { error: `${f.label} is too long.` };
    if (f.secret && f.kind !== "json" && v.length < 8) return { error: `${f.label} looks too short — paste the full value.` };
    if (f.pattern && !f.pattern.test(v)) return { error: f.patternMessage ?? `${f.label} doesn't look right.` };
    if (f.kind === "url" && !isPublicHttpsUrl(v)) return { error: `${f.label} must be a public https:// address.` };
    if (f.kind === "json") {
      try {
        const j = JSON.parse(v) as Record<string, unknown>;
        if (typeof j.client_email !== "string" || typeof j.private_key !== "string") return { error: `${f.label} must be a Google service-account key file (it has client_email and private_key).` };
      } catch { return { error: `${f.label} must be valid JSON.` }; }
    }
    if (!f.secret && f.kind !== "url" && /[\r\n]/.test(v)) return { error: `${f.label} must be a single line.` };
    values[f.key] = v;
  }
  return { values };
}

export function groupedCards(connectedIds: Set<string>, query: string) {
  const q = query.trim().toLowerCase();
  const match = (p: KeyProvider, blurb: string, category: KeyCategory) => !q || `${p.name} ${blurb} ${category}`.toLowerCase().includes(q);
  const connected = KEY_PROVIDERS.filter((p) => connectedIds.has(p.id) && p.cards.some((c) => match(p, c.blurb, c.category)));
  const groups = CATEGORY_ORDER.map((cat) => ({
    ...cat,
    items: KEY_PROVIDERS.flatMap((p) => p.cards.filter((c) => c.category === cat.id && match(p, c.blurb, c.category)).map((c) => ({ provider: p, blurb: c.blurb }))),
  })).filter((g) => g.items.length > 0);
  return { connected, groups };
}
