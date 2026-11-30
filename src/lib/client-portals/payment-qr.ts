// The payment QR code an Online Store owner uploads (Store Studio -> Payment). Only our own upload path or an https address is ever kept,
// so what reaches the shop and the WhatsApp message is always a plain image address.

export const safeQrUrl = (v: unknown): string => {
  const s = typeof v === "string" ? v.trim().slice(0, 500) : "";
  return /^\/api\/uploads\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(s) || /^https:\/\/[^\s"'<>]+$/.test(s) ? s : "";
};

/** The payment note shown to a buyer: plain text, trimmed and capped. */
export const cleanPayNote = (v: unknown): string => (typeof v === "string" ? v.trim().slice(0, 200) : "");
