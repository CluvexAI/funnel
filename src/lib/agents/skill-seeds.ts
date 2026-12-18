// The starter skills of the shared library. They are written from the platform's own rules (small local businesses in India, prices in rupees,
// facts only from the data given) and are enabled for no agent until an admin enables them. An admin may edit or delete any of them.

import type { Skill } from "./types";

export const STARTER_SKILLS: Omit<Skill, "updatedAt" | "author">[] = [
  {
    name: "india-local-business-copy",
    description: "Use when writing any text a small local business in India will publish or send: ads, offers, captions, product text, messages. Keeps it plain, local, in rupees and free of invented claims.",
    instructions: [
      "# Writing for a small local business in India",
      "1. Use only what you were given about the business: name, city, services, prices, offers. If a fact is missing, leave it out; never invent prices, awards, years in business, reviews or results.",
      "2. Write in simple, warm English that a shopkeeper or clinic owner would say aloud. Short sentences. No jargon, no hype words such as best, number one, guaranteed unless the business itself said it.",
      "3. Prices are in rupees: write ₹499 or Rs. 499, never a dollar sign. Say what the price includes.",
      "4. Name the city or area once, so the text feels local. Add one clear next step (call, visit, WhatsApp).",
      "5. Before you answer, check the text against reference/dos-and-donts.md.",
    ].join("\n"),
    files: [{ path: "reference/dos-and-donts.md", content: "# Do and don't\n\nDo\n- Lead with what the customer gets.\n- Use the business's own words for its services.\n- Keep one offer per message.\n\nDon't\n- Promise results (\"double your sales\", \"cure\", \"100% safe\").\n- Compare with a named competitor.\n- Leave placeholders such as [name] or {{city}} in the text.\n- Use more than one exclamation mark.\n" }],
  },
  {
    name: "fact-check-before-writing",
    description: "Use before finishing any text that states facts about a business, a product or a number: checks every claim against the data you were given and removes what cannot be backed.",
    instructions: [
      "# Check every claim",
      "1. List each factual claim in your draft (a price, a year, a number of customers, a rating, a service, a place).",
      "2. For each one, find where in the data you were given it comes from. Use reference/claim-checklist.md to record it.",
      "3. Remove or rewrite any claim you cannot find. Say \"not given\" rather than guessing.",
      "4. Numbers must match the data exactly, including units and currency.",
      "5. Only then give the final text, without the checklist.",
    ].join("\n"),
    files: [{ path: "reference/claim-checklist.md", content: "# Claim checklist\n\n| Claim in the draft | Where it came from | Keep? |\n|---|---|---|\n| (write each claim here) | (the field or message it came from) | yes / no |\n" }],
  },
  {
    name: "seo-page-structure",
    description: "Use when writing or fixing a web page so that search engines and AI answers can quote it: the order of headings, the opening answer, the questions and the facts to include.",
    instructions: [
      "# Structure a page to be found and quoted",
      "1. One H1 that says what the page is and where (service + city).",
      "2. Open with a two-sentence answer to the main question; put the key fact (what, where, price from, how to book) in it.",
      "3. Use H2 headings that are questions people ask, each answered in two to four sentences before any detail.",
      "4. Put the business name, address and phone exactly as given, once, near the top and in the footer.",
      "5. End with an FAQ of the three real questions. Use reference/page-outline.md as the skeleton.",
    ].join("\n"),
    files: [{ path: "reference/page-outline.md", content: "# Page outline\n\n- H1: <service> in <city>\n- Opening answer (2 sentences)\n- H2: What is included?\n- H2: How much does it cost?\n- H2: How do I book?\n- Business details (name, address, phone, hours)\n- FAQ (3 questions)\n" }],
  },
];
