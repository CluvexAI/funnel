// The "your download is ready" email (server only). Never throws; the caller records whether it went out.

import { sendEmail } from "@/lib/mail/send";
import { accessToken, markEmailSent } from "./store";
import type { DigitalOrder, DigitalProduct } from "./shared";

export const downloadUrl = (origin: string, orderId: string): string => `${origin.replace(/\/+$/, "")}/d/${accessToken(orderId)}`;

export async function sendDeliveryEmail(order: DigitalOrder, product: DigitalProduct, origin: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const days = product.delivery.validDays;
  const text = [
    `Hi ${order.buyerName || "there"},`,
    "",
    `Thank you for your purchase of "${product.title}". Your download is ready:`,
    "",
    downloadUrl(origin, order.id),
    "",
    `The link works for ${days} day${days === 1 ? "" : "s"} and each file can be downloaded up to ${product.delivery.maxDownloads} times. Keep this email safe.`,
  ].join("\n");
  const out = await sendEmail({ to: order.buyerEmail, subject: `Your download: ${product.title}`.slice(0, 150), text });
  if (out.ok) { markEmailSent(order.id); return { ok: true }; }
  return { ok: false, error: out.error };
}
