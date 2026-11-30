// Playbook templates (§6.2) — shared by the store (seed on config creation)
// and the agent engine (step execution).

import type { AgentConfig, PlaybookStep } from "./types";

export type PlaybookTemplateKey = "webinar" | "direct_sale" | "verify_only" | "custom";

export interface PlaybookTemplateDef {
  key: PlaybookTemplateKey;
  name: string;
  desc: string;
  steps: Omit<PlaybookStep, "id" | "agentConfigId">[];
}

export const PLAYBOOK_TEMPLATES: PlaybookTemplateDef[] = [
  {
    key: "verify_only",
    name: "Verify & qualify only",
    desc: "Confirm details, tag the outcome, notify the owner.",
    steps: [
      {
        order: 0,
        channel: "sms",
        label: "Confirmation SMS",
        delaySeconds: 0,
        body: "Hi {first_name}! {business} here — thanks for your enquiry. We'll call you shortly to confirm your details. Reply STOP to opt out.",
        condition: "always",
        enabled: true,
      },
      {
        order: 1,
        channel: "call",
        label: "Verification call",
        delaySeconds: 120,
        body: "",
        condition: "always",
        enabled: true,
      },
      {
        order: 2,
        channel: "email",
        label: "Summary email",
        delaySeconds: 300,
        body: "Hi {first_name},\n\nThanks for speaking with our AI assistant. Here's a quick summary of what we discussed about {offer}.\n\n{signature}",
        condition: "always",
        enabled: true,
      },
      {
        order: 3,
        channel: "task",
        label: "Owner follow-up task",
        delaySeconds: 600,
        body: "Review verified lead and decide next step",
        condition: "always",
        enabled: true,
      },
    ],
  },
  {
    key: "webinar",
    name: "Webinar / demo booking",
    desc: "SMS → call → join link → reminders → no-show follow-up.",
    steps: [
      {
        order: 0,
        channel: "sms",
        label: "Confirmation SMS",
        delaySeconds: 0,
        body: "Hi {first_name}! {business} here — you're registered for {offer}. We'll call you to confirm your seat. Reply STOP to opt out.",
        condition: "always",
        enabled: true,
      },
      {
        order: 1,
        channel: "call",
        label: "Verification call",
        delaySeconds: 120,
        body: "",
        condition: "always",
        enabled: true,
      },
      {
        order: 2,
        channel: "email",
        label: "Join link email",
        delaySeconds: 300,
        body: "Hi {first_name},\n\nGreat news — your seat for {offer} is confirmed. Join here: {link}\n\nSee you there!\n{signature}",
        condition: "always",
        enabled: true,
      },
      {
        order: 3,
        channel: "sms",
        label: "Reminder SMS (24h)",
        delaySeconds: 86400,
        body: "Hi {first_name}, quick reminder — {offer} is coming up soon. See you there! Reply STOP to opt out.",
        condition: "no_reply",
        enabled: true,
      },
      {
        order: 4,
        channel: "email",
        label: "No-show follow-up",
        delaySeconds: 172800,
        body: "Hi {first_name},\n\nSorry we missed you at {offer}. Want the recording and a quick recap?\n\n{signature}",
        condition: "no_reply",
        enabled: true,
      },
    ],
  },
  {
    key: "direct_sale",
    name: "Direct sale",
    desc: "Offer + payment link cadence through to a final nudge.",
    steps: [
      {
        order: 0,
        channel: "sms",
        label: "First touch SMS",
        delaySeconds: 0,
        body: "Hi {first_name}! {business} here — thanks for checking out {offer}. I'll share the details by email shortly. Reply STOP to opt out.",
        condition: "always",
        enabled: true,
      },
      {
        order: 1,
        channel: "call",
        label: "Verification call",
        delaySeconds: 120,
        body: "",
        condition: "always",
        enabled: true,
      },
      {
        order: 2,
        channel: "email",
        label: "Offer + payment link",
        delaySeconds: 600,
        body: "Hi {first_name},\n\nHere's the offer we discussed for {offer}. You can complete your order securely here: {link}\n\nHappy to answer any questions.\n{signature}",
        condition: "always",
        enabled: true,
      },
      {
        order: 3,
        channel: "sms",
        label: "Day-1 SMS",
        delaySeconds: 86400,
        body: "Hi {first_name} — just checking in on {offer}. Any questions I can help with? Reply STOP to opt out.",
        condition: "no_reply",
        enabled: true,
      },
      {
        order: 4,
        channel: "call",
        label: "Day-2 call",
        delaySeconds: 172800,
        body: "",
        condition: "no_reply",
        enabled: true,
      },
      {
        order: 5,
        channel: "email",
        label: "Day-4 objection FAQ",
        delaySeconds: 345600,
        body: "Hi {first_name},\n\nA few questions people usually ask about {offer}…\n\n{faq}\n\n{signature}",
        condition: "no_reply",
        enabled: true,
      },
      {
        order: 6,
        channel: "email",
        label: "Day-7 final nudge",
        delaySeconds: 604800,
        body: "Hi {first_name},\n\nFinal note — the offer for {offer} is still available if you'd like it. If not, no problem at all.\n\n{signature}",
        condition: "no_reply",
        enabled: true,
      },
    ],
  },
];

export function templateSteps(key: PlaybookTemplateKey): Omit<PlaybookStep, "id" | "agentConfigId">[] {
  const tpl = PLAYBOOK_TEMPLATES.find((t) => t.key === key) ?? PLAYBOOK_TEMPLATES[0];
  return tpl.steps;
}

export function defaultPlaybookSteps(config: AgentConfig): Omit<PlaybookStep, "id">[] {
  return templateSteps(config.playbookTemplate).map((s) => ({ ...s, agentConfigId: config.id }));
}
