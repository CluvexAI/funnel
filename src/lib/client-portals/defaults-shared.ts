// Pure default constants shared by the server (creation) and the browser
// (Store Studio). Keep this file free of server-only imports (fs, store …) —
// client components import it.

import type { CheckoutSettings, InquiryField } from "./types";

/** Default enquiry-form fields (Sell / Inquiry → Form fields). */
export const DEFAULT_INQUIRY_FIELDS: InquiryField[] = [
  { id: "name", label: "Name", type: "name", required: true, enabled: true },
  { id: "phone", label: "Phone", type: "phone", required: true, enabled: true },
  { id: "email", label: "Email", type: "email", required: false, enabled: true },
  { id: "date", label: "Preferred date", type: "date", required: false, enabled: true },
  { id: "time", label: "Preferred time", type: "time", required: false, enabled: true },
];

export const DEFAULT_INQUIRY_TEXT = {
  buttonLabel: "Inquire",
  formTitle: "Send an enquiry",
  formSubtitle: "Fill in your details and we'll get back to you shortly.",
  submitLabel: "Send enquiry",
  successMessage: "Thanks! We've received your enquiry and will be in touch soon.",
};

export const DEFAULT_CHECKOUT: CheckoutSettings = {
  fulfillment: "delivery",
  questions: [],
  gstEnabled: false,
  gstPercent: 18,
  extraCharges: [],
  paymentQrUrl: "",
  paymentNote: "Scan to pay, then send a screenshot on WhatsApp to confirm",
  autoInvoice: true,
  invoiceMethods: { upi: false, phonepe: false, bank: false, cod: false },
  invoiceNote: "Thanks for your order! Please pay within 24 hours.",
  showMap: false,
};
