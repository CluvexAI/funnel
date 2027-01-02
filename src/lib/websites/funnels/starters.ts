// One starter page per step type, built from the editor's own elements so everything on it can be edited. Text the owner has to supply is
// written as "Add your ..." placeholders: no invented offers, prices or reviews.

import { uid, type AnyNode, type PageDoc } from "@/components/builder/model";
import { templateElement as el, templateSection as section } from "@/components/builder/prebuilt";
import type { StepType } from "./graph";

const HEAD = { fontSize: "clamp(1.8rem, 4.5vw, 2.8rem)", fontWeight: "900", lineHeight: "1.12", color: "var(--text)", textAlign: "center" as const };
const SUB = { fontSize: "1.05rem", color: "var(--muted)", lineHeight: "1.7", textAlign: "center" as const };

const intro = (title: string, text: string): AnyNode[] => [el("headline", { text: title }, HEAD), el("subheadline", { text }, SUB)];
const button = (label: string): AnyNode => el("button", { label, linkType: "next", url: "", pageId: "" }, { margin: "0 auto" });
const form = (title: string, buttonText: string, successMessage: string): AnyNode =>
  el("form", { title, buttonText, showEmail: true, showPhone: true, consentEnabled: true, consentText: "I agree to be contacted about this enquiry by phone, SMS and email. I can reply STOP at any time to opt out.", successMessage, afterSubmit: "next", pageId: "", url: "" });
const block = (children: AnyNode[]): AnyNode => section("medium", children, { padding: "48px 24px" });

const LAYOUTS: Record<StepType, () => AnyNode[]> = {
  landing: () => [
    block([...intro("Add your main headline", "Add one sentence about what you offer and who it is for."), button("Add your button text")]),
    block([el("bulletList", { items: ["Add your first benefit", "Add your second benefit", "Add your third benefit"] })]),
  ],
  optin: () => [block([...intro("Add your free offer", "Say what visitors get when they leave their details."), form("Get it free", "Send it to me", "Thanks! We will be in touch soon.")])],
  sales: () => [
    block(intro("Add your product or service", "Explain the problem it solves.")),
    block([el("pricingTable", { title: "Your offer", buttonText: "Buy now", items: ["Add your plan name | Add price | Add what is included"] })]),
    block([el("faq", { items: ["Add a common question | Add your answer"] })]),
  ],
  upsell: () => [block([...intro("Add your upgrade offer", "Say what the upgrade adds and what it costs."), button("Yes, add this"), el("paragraph", { text: "No thanks, continue" }, SUB)])],
  downsell: () => [block([...intro("Add your lower-priced offer", "Offer a smaller option and what it costs."), button("Yes, I'll take this"), el("paragraph", { text: "No thanks, continue" }, SUB)])],
  webinar: () => [block([...intro("Add your webinar title", "Add the date, time and what people will learn."), form("Save your seat", "Register", "You're registered. We will send the details.")])],
  thankyou: () => [block(intro("Thank you!", "Add what happens next."))],
  page: () => [section("wide", [], { padding: "56px 24px" })],
};

export function starterPage(stepType: StepType, name: string): PageDoc {
  return { id: uid("page"), name, slug: stepType, pageType: "content", tree: LAYOUTS[stepType](), popups: [] };
}
