/**
 * Form type presets for the "Forms, Surveys And Quizzes" library — each inserts
 * a pre-filled form element (Application, Contact, Donation, Order, …).
 */
import { createElementNode, type ElementNode, type ElementTypeName, type Props } from "./model";

export interface FormPreset {
  key: string;
  name: string;
  type: ElementTypeName;
  props: Props;
}

const CONSENT = "I agree to be contacted about this enquiry by phone, SMS and email.";

export const FORM_PRESETS: FormPreset[] = [
  {
    key: "application",
    name: "Application Form",
    type: "form",
    props: {
      title: "Apply now",
      buttonText: "Submit application",
      showEmail: true,
      showPhone: true,
      consentEnabled: true,
      consentText: "I agree to be contacted about this application.",
      successMessage: "Thanks! Your application has been received.",
      afterSubmit: "message",
      pageId: "",
      url: "",
    },
  },
  {
    key: "contact",
    name: "Contact Form",
    type: "form",
    props: {
      title: "Contact us",
      buttonText: "Send message",
      showEmail: true,
      showPhone: true,
      consentEnabled: true,
      consentText: CONSENT,
      successMessage: "Thanks! We'll get back to you within one business day.",
      afterSubmit: "message",
      pageId: "",
      url: "",
    },
  },
  {
    key: "donation",
    name: "Donation Form",
    type: "form",
    props: {
      title: "Support our work",
      buttonText: "Donate now",
      showEmail: true,
      showPhone: false,
      consentEnabled: true,
      consentText: "I agree to be contacted about my donation.",
      successMessage: "Thank you for your support! 🎉",
      afterSubmit: "message",
      pageId: "",
      url: "",
    },
  },
  {
    key: "order",
    name: "Order Form",
    type: "orderForm",
    props: {
      title: "Complete your order",
      buttonText: "Place order",
      showPhone: true,
      showAddress: true,
      showNotes: true,
      consentEnabled: true,
      consentText: "I agree to be contacted about this order by phone, SMS and email.",
      successMessage: "Thanks! Your order has been received.",
    },
  },
  {
    key: "registration",
    name: "Registration Form",
    type: "form",
    props: {
      title: "Register now",
      buttonText: "Complete registration",
      showEmail: true,
      showPhone: true,
      consentEnabled: true,
      consentText: "I agree to be contacted about my registration.",
      successMessage: "You're registered! Check your inbox for details.",
      afterSubmit: "message",
      pageId: "",
      url: "",
    },
  },
  {
    key: "request",
    name: "Request Form",
    type: "form",
    props: {
      title: "Request a quote",
      buttonText: "Send request",
      showEmail: true,
      showPhone: true,
      consentEnabled: true,
      consentText: CONSENT,
      successMessage: "Request received — we'll send your quote shortly.",
      afterSubmit: "message",
      pageId: "",
      url: "",
    },
  },
  {
    key: "subscribe",
    name: "Subscribe Form",
    type: "subscribe",
    props: {
      title: "Subscribe to our mailing list",
      placeholder: "Your email address",
      buttonText: "Subscribe",
      showConsent: true,
      consentText: "I agree to receive emails and can unsubscribe at any time.",
      successMessage: "You're subscribed! Check your inbox to confirm.",
    },
  },
];

/** Build a pre-filled form element from a preset key (null when unknown). */
export function buildFormPreset(key: string): ElementNode | null {
  const preset = FORM_PRESETS.find((p) => p.key === key);
  if (!preset) return null;
  const node = createElementNode(preset.type, { ...preset.props });
  node.name = preset.name;
  return node;
}
