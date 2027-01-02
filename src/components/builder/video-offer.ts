// The button that appears under a video once playback reaches a chosen time. Shared by the player, the setup screen and the server.

export interface VideoOffer { text: string; url: string; /** Seconds into the video. */ at: number }

export const MAX_OFFER_S = 6 * 3600;

/** Web addresses and same-site paths only: never a script address. */
export const isOfferLink = (url: string): boolean => /^https?:\/\/[^\s]+$/i.test(url) || /^\/(?!\/)[^\s]*$/.test(url);

/** The offer set on a video element, or null when it has no usable one. */
export function offerOf(props: Record<string, unknown>): VideoOffer | null {
  const text = String(props.offerText ?? "").trim().slice(0, 80);
  const url = String(props.offerUrl ?? "").trim();
  if (!text || !isOfferLink(url)) return null;
  return { text, url, at: Math.min(MAX_OFFER_S, Math.max(0, Math.round(Number(props.offerAt) || 0))) };
}

export const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
