export const PLATFORMS = ["meta", "tiktok", "google", "pinterest", "snapchat"] as const;
export type Platform = (typeof PLATFORMS)[number];
export const PLATFORM_LABEL: Record<Platform, string> = { meta: "Meta (Facebook / Instagram)", tiktok: "TikTok", google: "Google Ads", pinterest: "Pinterest", snapchat: "Snapchat" };

/** Click ids, browser ids and ad macros captured from the landing URL / cookies. Every field is optional and length-capped. */
export interface Touch {
  utm_source?: string; utm_medium?: string; utm_campaign?: string; utm_term?: string; utm_content?: string;
  fbclid?: string; gclid?: string; gbraid?: string; wbraid?: string; ttclid?: string; epik?: string; ScCid?: string;
  cx_cid?: string; cx_adset?: string; cx_ad?: string; cx_kw?: string; cx_mt?: string; cx_plc?: string;
  fbp?: string; fbc?: string; ttp?: string; ga?: string;
  landing?: string; referrer?: string; at?: number;
}
export const TOUCH_KEYS: (keyof Touch)[] = [
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid", "gbraid", "wbraid", "ttclid", "epik", "ScCid",
  "cx_cid", "cx_adset", "cx_ad", "cx_kw", "cx_mt", "cx_plc", "fbp", "fbc", "ttp", "ga", "landing", "referrer",
];
export interface Attribution { firstTouch?: Touch; lastTouch?: Touch }

export interface Destination {
  id: string; platform: Platform; name: string; enabled: boolean;
  /** Pixel / dataset id (Meta, TikTok, Snapchat), ad account id (Pinterest) or conversion action resource (Google). */
  pixelId: string;
  /** Encrypted access token. Never returned to the browser. */
  tokenEnc: string;
  /** Platform-specific extras: Google { customerId, developerToken }, TikTok none. Secret parts are encrypted in `tokenEnc2`. */
  extra: Record<string, string>;
  tokenEnc2?: string;
  testCode: string;
  /** Event name sent for a new lead. */
  eventName: string;
  /** Event name for a lead that reaches Won. */
  wonEventName: string;
  /** "always" sends every lead; "consent" only leads that ticked the consent box. */
  consentRule: "always" | "consent";
  /** Meta only: also load this pixel's browser script on funnel pages (base code + PageView), so Meta can detect it and the page view is tracked. */
  loadPixel?: boolean;
  createdAt: number;
  /** Set on a funnel's own destination (entered on its Ads tracking tab): it gets that funnel's events only, in that workspace. */
  funnelId?: string;
  workspaceId?: string | null;
}

/** "lead" and "won" are about a contact; the others are something a visitor did on a funnel page. */
export type EventName = "lead" | "won" | "demo50" | "demo90" | "offer";

export interface TrackedEvent {
  id: string; // event_id
  at: number;
  workspaceId: string | null;
  pipelineId: string;
  page: string;
  name: EventName;
  funnelId?: string;
  /** The visitor declined the funnel's consent banner: recorded, and sent to no ad platform. */
  withheld?: boolean;
  value?: number; currency?: string;
  consented: boolean;
  /** Raw server-side only: used to build the platform payloads at send time. Trimmed when the event is pruned. */
  user: { emailH?: string; phoneH?: string; fnH?: string; lnH?: string; ip?: string; ua?: string };
  url: string;
  touch: Touch;
  click: string; // short label for the report: "meta · Campaign · Ad"
}

export type DeliveryStatus = "pending" | "sent" | "failed" | "skipped";
export interface Delivery {
  eventId: string; destinationId: string; platform: Platform;
  status: DeliveryStatus; attempts: number; nextAttemptAt: number; error?: string; response?: string; at: number; test?: boolean;
}

export interface SendResult { ok: boolean; error?: string; response?: string; skipped?: string }
