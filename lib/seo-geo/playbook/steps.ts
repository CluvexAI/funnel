// The Optimize guide: nine phases, each a list of steps. Every step says why it matters, what good looks like, how to do it, and how we check it. A step is
// verified when the scan's checks that it names all pass; otherwise the owner marks it done (self-reported), and a pasted link can be checked. The text is data
// (guided optimization playbook, decision D10): each step carries `reviewedAt`, so stale advice shows as stale. Where a tool in this app does the work, `tool` opens it.

export type StepMode = "auto" | "assist" | "guide";

export interface StepDef {
  id: string;
  phase: number;
  title: string;
  /** Time and who, in a few words. */
  effort: string;
  mode: StepMode;
  /** Why AI engines and search care. */
  why: string;
  /** What good looks like. */
  good: string[];
  /** How to do it, step by step. */
  how: string[];
  /** A workbench in this app that does (part of) the work. */
  tool?: { label: string; href: string };
  /** Scan check ids that verify the step: all must pass. */
  checks?: string[];
  /** Steps that should be done first. */
  needs?: string[];
  /** The owner can paste a link as evidence. */
  evidence?: boolean;
  reviewedAt: string;
}

export const PHASES: readonly { n: number; title: string; blurb: string }[] = [
  { n: 1, title: "Set up and baseline", blurb: "Know where you start, so you can show what changed." },
  { n: 2, title: "Define the brand", blurb: "AI recommends what it can identify and describe the same way everywhere." },
  { n: 3, title: "Make the site readable by AI", blurb: "Let the crawlers in and make sure they see your content." },
  { n: 4, title: "Choose the right searches", blurb: "Decide which questions each page should answer." },
  { n: 5, title: "Shape the content", blurb: "Answer first, structured, specific, easy to quote." },
  { n: 6, title: "Mark it up and prove trust", blurb: "Structured data, named people, real reviews, sources." },
  { n: 7, title: "Earn off-site authority", blurb: "What others say about you counts more than what you say." },
  { n: 8, title: "Convert the visit", blurb: "A citation is wasted if the visitor has nowhere to go." },
  { n: 9, title: "Measure and repeat", blurb: "Check again every month and keep what works." },
];

const D = "2026-11-18";
const PO = { label: "Open the Page Optimizer", href: "/seo-geo/pages" };
const CC = { label: "Open Content Creation", href: "/seo-geo/content" };
const KW = { label: "Open the money keyword planner", href: "/seo-geo/toolkit?tab=money" };
const AIV = { label: "Open the AI visibility tracker", href: "/seo-geo/toolkit?tab=visibility" };
const LNK = { label: "Open the links workspace", href: "/seo-geo/toolkit?tab=links" };
const BRD = { label: "Open the brand and people editor", href: "/seo-geo/toolkit?tab=brand" };
const TECH = { label: "Open the Technical workbench", href: "/seo-geo/technical" };

export const STEPS: readonly StepDef[] = [
  // 1. Set up and baseline
  { id: "market", phase: 1, title: "Choose your market and up to three competitors", effort: "10 min · reseller", mode: "guide", reviewedAt: D,
    why: "Answers differ by country and language, and you can only judge your visibility against the businesses people compare you with.",
    good: ["The country and language you sell in are written down", "Two or three real competitors (their websites) are listed"],
    how: ["Write the country, city and language the customers search in.", "Search your main service in Google and note the three businesses that appear most.", "Save their web addresses in the notes of this step."] },
  { id: "run-scan", phase: 1, title: "Run the scan", effort: "2 min · reseller", mode: "auto", reviewedAt: D, checks: [],
    why: "The scan is the starting score every later step is measured against.", good: ["A finished scan of the site exists"], how: ["Run a Quick or Full scan of the site from the Optimizer page."] },
  { id: "baseline-ai", phase: 1, title: "Take a baseline: what do AI tools say about you today?", effort: "20 min · reseller", mode: "guide", reviewedAt: D, tool: AIV, evidence: true,
    why: "Without a before picture you cannot show that the work paid off. Answers vary run to run, so record what you see, not what you hope.",
    good: ["Five questions a customer would ask are written down", "For each, you noted whether ChatGPT, Perplexity and Google's AI answer mention or link you, and who they name instead", "The date is recorded"],
    how: ["Write five questions: best <your service> in <your city>, how much does <service> cost, <your business> reviews, <your business> vs <competitor>, what is <your business>.", "Ask each one in ChatGPT, Perplexity and Google. Repeat once, because answers change.", "Note: mentioned, linked, or absent, and the businesses named instead.", "Save the notes (or a shared document link) in this step as the baseline."] },
  { id: "key-pages", phase: 1, title: "Pick the three pages that matter most", effort: "10 min · reseller + owner", mode: "assist", reviewedAt: D, tool: PO,
    why: "Most results come from a few pages. Start with the ones that earn enquiries.", good: ["The home page, the top service or product page, and the top local or landing page are chosen"],
    how: ["Choose the three pages.", "Run each through the Page Optimizer with the search it should answer."] },

  // 2. Define the brand
  { id: "brand-brief", phase: 2, title: "Write a one-line definition of the business", effort: "15 min · owner", mode: "guide", reviewedAt: D, tool: BRD,
    why: "AI engines describe a business from the words used about it everywhere. One clear definition, repeated, is what they repeat back.",
    good: ["<Name> is a <category> that <does what> for <whom> in <where>", "Three differentiators, each with a proof (a number, a certificate, a client)", "A line on what you are not, if another business shares your name"],
    how: ["Fill in the sentence with plain words, no slogans.", "List three things that set you apart, and the proof for each.", "Write a 50-word and a 100-word version.", "Paste the final text in the notes of this step: you will reuse it in the next steps."] },
  { id: "profiles", phase: 2, title: "Business profile and official profiles on the site", effort: "15 min · reseller", mode: "assist", reviewedAt: D, checks: ["schema-org", "same-as"], evidence: true,
    why: "Linking your official profiles from the site tells engines these accounts are the same entity as the website.",
    good: ["Name, address, phone and email are in the structured data", "Google Business Profile, Facebook, Instagram, LinkedIn and YouTube are linked from the site"],
    how: ["Website Builder: open SEO, then Business & AI, and fill in the details and the profile links.", "Other sites: add the links in the footer and add Organization markup with `sameAs`."] },
  { id: "experts", phase: 2, title: "Name the experts: authors and reviewers", effort: "30 min · owner", mode: "guide", reviewedAt: D, tool: BRD, checks: ["author"],
    why: "Engines and readers trust content with a named, real person behind it, most of all on health, money, legal and safety topics.",
    good: ["Each key page shows who wrote or owns it, with a short bio and a real photo", "For health, finance, legal or safety topics, a qualified reviewer is named and the credentials are real and checkable"],
    how: ["Pick the people: owner, specialists, reviewers.", "Write an 80-word bio for each with their real experience.", "Add a byline and a short author box to the key pages.", "Never state a credential you cannot evidence."] },
  { id: "bios", phase: 2, title: "Use the same name and description everywhere", effort: "30 min · reseller", mode: "guide", reviewedAt: D, tool: BRD, evidence: true, needs: ["brand-brief"],
    why: "Consistent facts across your site and profiles let engines corroborate you.",
    good: ["The business name is spelled the same on the site, Google Business Profile and social profiles", "The about text matches the one-line definition"],
    how: ["Open each profile and compare name, address, phone and description with the definition.", "Fix every difference.", "Paste a link to the main profile as evidence."] },

  // 3. Make the site readable by AI
  { id: "crawler-policy", phase: 3, title: "Decide which AI crawlers may read the site", effort: "10 min · reseller", mode: "assist", reviewedAt: D, checks: ["ai-crawlers", "sitemap-robots"], tool: TECH,
    why: "If robots.txt blocks the crawlers that power AI answers, your pages cannot be quoted, whatever else you do.",
    good: ["The search and answer crawlers are allowed", "A sitemap line is in robots.txt", "Blocking training-only crawlers is a choice you made on purpose"],
    how: ["Open the Technical workbench and read the current robots.txt next to the proposed one.", "Choose a policy and install the file, keeping your own rules.", "Use Check live file to confirm."] },
  { id: "bot-access", phase: 3, title: "Check that a firewall is not blocking AI bots", effort: "10 min · reseller", mode: "assist", reviewedAt: D, tool: TECH, evidence: true,
    why: "robots.txt can say yes while a firewall or CDN answers an AI bot with an error.",
    good: ["The bot test shows the main AI bots reach the home page", "If one is blocked, the firewall's AI-crawler setting was reviewed"],
    how: ["Run the bot access test in the Technical workbench.", "If a bot shows Possibly blocked, open your CDN or firewall settings and allow verified AI crawlers.", "Run the test again."] },
  { id: "readable", phase: 3, title: "Content is in the page, indexable and in the sitemap", effort: "30 min · reseller or developer", mode: "guide", reviewedAt: D, checks: ["ssr", "home-ok", "indexable", "sitemap", "canonical"],
    why: "Most AI crawlers do not run JavaScript. If your text is drawn in the browser, they see an empty page.",
    good: ["The page's text is in the HTML the server sends", "No page you want found says noindex", "A sitemap lists every important page", "Each page names its canonical address"],
    how: ["View the page source and search for your headline: it must be there.", "If it is not, ask for server-side rendering or a pre-rendered version.", "Publish a sitemap and list it in robots.txt.", "Add a canonical link to every page."] },
  { id: "llms", phase: 3, title: "Publish an llms.txt", effort: "20 min · reseller", mode: "assist", reviewedAt: D, checks: ["llms-txt"], tool: TECH,
    why: "llms.txt is a short, plain summary of the site for AI tools. It is a proposed convention and no engine has promised to use it, so it is cheap and harmless but not a lever to promise results on.",
    good: ["A title, a one-line summary and linked sections of your main pages", "The file scores 70 or more in the check"],
    how: ["Use the llms.txt wizard in the Technical workbench.", "Upload the file to the root of the site, or enable it in Website Builder.", "Check the live file."] },
  { id: "speed", phase: 3, title: "HTTPS, mobile layout and speed", effort: "1 hour · reseller or developer", mode: "guide", reviewedAt: D, checks: ["https", "mobile", "speed"],
    why: "Slow or insecure pages lose visitors and are crawled less.", good: ["HTTPS everywhere", "A mobile viewport", "A mobile speed score of 90 or more"],
    how: ["Turn on HTTPS and redirect http to https.", "Compress images and remove unused scripts and popups.", "Run a Full scan to see the speed score."] },

  // 4. Choose the right searches
  { id: "money-keywords", phase: 4, title: "List your money searches", effort: "45 min · reseller + owner", mode: "guide", reviewedAt: D, tool: KW,
    why: "A money search is one where the searcher is ready to buy or book. Pages should be written for those first.",
    good: ["Ten to fifteen searches that match what you sell, with a place word where it applies (in <city>, near me)", "Each marked as buying, comparing or learning"],
    how: ["Write what a customer types when they want to buy: the service, a place, a price word.", "Add the suggestions Google shows when you type each one.", "Mark each as buying, comparing or learning.", "Keep the list in the notes of this step. Keyword volume tools are not part of this app yet."] },
  { id: "map-keywords", phase: 4, title: "Give each search its own page", effort: "30 min · reseller", mode: "guide", reviewedAt: D, tool: KW, needs: ["money-keywords"],
    why: "Two pages for the same search compete with each other, and one page for many searches answers none of them well.",
    good: ["Every money search has exactly one page", "A search with no page is on the list of pages to create"],
    how: ["Write each search next to the page that should answer it.", "Merge pages that overlap.", "Mark searches with no page: create them in the content step."] },
  { id: "longtail", phase: 4, title: "List the questions customers really ask", effort: "30 min · owner", mode: "assist", reviewedAt: D, tool: PO, needs: ["map-keywords"],
    why: "People ask AI tools full questions. Pages that answer the exact question are the ones that get quoted.",
    good: ["Five to ten real questions per key page, from calls, WhatsApp and reviews", "Each answered on the page"],
    how: ["Ask the owner and the person who answers the phone for the questions they hear most.", "Paste them into the Page Optimizer's question box for each page.", "See which are missing."] },
  { id: "prompts", phase: 4, title: "Turn the top questions into your tracking list", effort: "15 min · reseller", mode: "guide", reviewedAt: D, tool: AIV, needs: ["longtail"],
    why: "The same list is what you ask AI tools every month to see if you are being cited.",
    good: ["Ten to twenty questions, each tagged discovery, price, comparison, brand or local"],
    how: ["Copy the best questions into one list.", "Tag each one.", "Use the same list for the baseline and for every monthly check."] },

  // 5. Shape the content
  { id: "titles", phase: 5, title: "Titles and descriptions that say what the page answers", effort: "20 min per page · reseller", mode: "assist", reviewedAt: D, checks: ["titles", "descriptions"], tool: PO,
    why: "The title and description are the first text engines and people see.", good: ["30 to 60 character titles with the search and the business name", "120 to 155 character descriptions that say what the visitor gets"],
    how: ["Run the page in the Page Optimizer.", "Copy the title and description from the fix kit, or apply them to a Website Builder draft."] },
  { id: "answer-first", phase: 5, title: "Open each key page with the answer", effort: "20 min per page · reseller", mode: "assist", reviewedAt: D, checks: ["citability", "answer-length"], tool: PO,
    why: "Engines quote passages that answer a question in their first sentence and make sense on their own.",
    good: ["A 40 to 60 word answer directly under the main heading", "Sections of 80 to 170 words that name the subject and hold a real number"],
    how: ["Use the fix kit to write the opening answer from your facts.", "Rewrite the weakest sections so each stands alone.", "Check again."] },
  { id: "questions", phase: 5, title: "Headings written as the questions customers ask", effort: "15 min per page · reseller", mode: "assist", reviewedAt: D, checks: ["question-headings"], tool: PO,
    why: "A heading that is the question, followed by its answer, is the easiest shape for an engine to lift.", good: ["At least three headings per key page are questions, each answered in its first sentence"],
    how: ["Use the Page Optimizer's headings-as-questions suggestions.", "Check each still matches the text under it."] },
  { id: "faq", phase: 5, title: "Add an FAQ from facts you know", effort: "30 min per page · owner", mode: "assist", reviewedAt: D, checks: ["schema-faq"], tool: PO,
    why: "A FAQ puts the long-tail questions on the page in a shape machines read well.", good: ["Three or more real questions with short answers taken from the owner's facts", "FAQ markup that repeats the visible text exactly"],
    how: ["Add your facts in the Page Optimizer and read the FAQ it builds.", "Answers it cannot support stay as gaps: fill them in yourself.", "Publish the FAQ and its markup together."] },
  { id: "facts", phase: 5, title: "Add the real numbers", effort: "30 min · owner", mode: "guide", reviewedAt: D, checks: ["numbers"],
    why: "Prices, timelines, counts and years are what an answer can quote. Vague claims are skipped.", good: ["Prices or a from-price, how long it takes, years in business, number of customers, with the owner as the source"],
    how: ["List the figures you can stand behind.", "Put each where it answers a question.", "Never round up or invent a number."] },
  { id: "internal", phase: 5, title: "Link related pages to each other", effort: "20 min · reseller", mode: "guide", reviewedAt: D, checks: ["internal-links"],
    why: "Links show crawlers and visitors how your pages relate.", good: ["Every key page links to two or three related pages in the text, with words that describe the page"],
    how: ["For each key page, find two related pages.", "Add the links inside sentences, not only in the menu."] },
  { id: "new-pages", phase: 5, title: "Create pages for searches you have no page for", effort: "1 hour per page · reseller", mode: "assist", reviewedAt: D, tool: CC, needs: ["map-keywords"],
    why: "A search with no page cannot be won.", good: ["Each gap has a page written from the owner's own facts, with no gaps left"],
    how: ["Open Content Creation and write the page from your facts.", "Fill every [NEEDS] gap.", "Add it to the site and check it in the Page Optimizer."] },

  // 6. Mark it up and prove trust
  { id: "org-schema", phase: 6, title: "Organization or LocalBusiness markup", effort: "15 min · reseller", mode: "assist", reviewedAt: D, checks: ["schema-org", "schema-any"],
    why: "Structured data states the facts about the business in a form machines read without guessing.", good: ["Name, logo, address, phone, hours and profile links in the markup, matching the page"],
    how: ["Website Builder: fill in Business & AI under SEO; the markup is added for you.", "Other sites: add JSON-LD from the Page Optimizer or your plugin."] },
  { id: "people-schema", phase: 6, title: "Mark up the authors and reviewers", effort: "20 min · reseller", mode: "guide", reviewedAt: D, tool: BRD, needs: ["experts"],
    why: "Person markup ties the content to a real, identifiable expert.", good: ["A Person for each author with a profile link", "A reviewer named on health, finance, legal and safety pages"],
    how: ["Add Person markup with name, job title and sameAs links.", "Reference it as the author of each page."] },
  { id: "page-schema", phase: 6, title: "Markup that fits each page type", effort: "20 min per page · reseller", mode: "assist", reviewedAt: D, checks: ["schema-website", "schema-faq"], tool: PO,
    why: "Service, Product, Article and FAQ markup describe what the page is. Use it to mirror visible text, not to chase rich results: Google limits FAQ and HowTo rich results.",
    good: ["The right type on each page, repeating exactly what is visible"], how: ["Use the Page Optimizer's markup checks.", "Add only markup for content that is on the page."] },
  { id: "validate", phase: 6, title: "Validate the markup", effort: "10 min · reseller", mode: "guide", reviewedAt: D, evidence: true,
    why: "Broken markup is ignored.", good: ["Google's Rich Results Test and Schema.org's validator show no errors on the key pages"],
    how: ["Paste each key page into the test.", "Fix errors and warnings that apply.", "Save a link to the result."] },
  { id: "trust-pages", phase: 6, title: "About, contact, privacy and terms", effort: "1 hour · owner", mode: "guide", reviewedAt: D, checks: ["about", "contact", "policies"],
    why: "These pages tell engines and people there is a real business here.", good: ["An About page that says who, where and since when", "A contact page with phone, email and address", "Privacy and terms pages in the footer"],
    how: ["Write the About page from the one-line definition.", "Put full contact details on one page and link it from every page.", "Add privacy and terms pages."] },
  { id: "reviews", phase: 6, title: "Show real reviews", effort: "ongoing · owner", mode: "guide", reviewedAt: D, checks: ["reviews"], evidence: true,
    why: "Reviews are a trust signal on and off your site.", good: ["Real customer reviews with names on the key pages", "Your Google reviews page is linked"],
    how: ["Ask five happy customers for a short review.", "Show them with the customer's name and a link to the source.", "Never write or buy reviews."] },
  { id: "sources", phase: 6, title: "Link to the sources behind your facts", effort: "30 min · reseller", mode: "guide", reviewedAt: D, checks: ["sources"],
    why: "Facts that are not your own need a trusted source.", good: ["Each outside fact links to its source"], how: ["Find the original source for each outside fact.", "Link it in the sentence."] },
  { id: "dates", phase: 6, title: "Show when pages were last updated", effort: "15 min · reseller", mode: "guide", reviewedAt: D, checks: ["dates"],
    why: "Freshness tells engines the page is kept.", good: ["A visible Updated date on pages that change, and a real reason to update it"], how: ["Add Updated <month year> to prices, offers and guides.", "Update the date only when you changed the page."] },

  // 7. Earn off-site authority
  { id: "directories", phase: 7, title: "Get listed on the profiles and directories your customers use", effort: "2 hours · reseller + owner", mode: "guide", reviewedAt: D, evidence: true, checks: ["same-as"],
    why: "Engines cross-check a business against places other than its own site.", good: ["Google Business Profile complete and verified", "Facebook, Instagram, LinkedIn, YouTube where you are active", "The main directories in your country and trade, with the same name, address and phone"],
    how: ["India: also Justdial, Sulekha and IndiaMART where they fit. Europe: the national business registry and trade directories.", "Use the same business definition and details everywhere.", "Save the profile links in the notes."] },
  { id: "review-sites", phase: 7, title: "Collect reviews on the review platforms", effort: "ongoing · owner", mode: "guide", reviewedAt: D, evidence: true,
    why: "Independent reviews are among the strongest trust signals.", good: ["Reviews on Google and one trade platform, replied to by the owner"],
    how: ["Send customers a direct review link after each job.", "Reply to every review.", "Never offer rewards for positive reviews."] },
  { id: "pr", phase: 7, title: "Digital PR: give journalists a reason to write about you", effort: "ongoing · owner + reseller", mode: "guide", reviewedAt: D, evidence: true,
    why: "Mentions on news and trade sites are what AI engines cite about a business.", good: ["A real angle built on your own data or expertise", "A short release and pitch, sent by a person, to the right editor"],
    how: ["Find one thing you know that nobody else publishes: a number, a trend, a local story.", "Write a short release in the inverted pyramid with a quote from a named expert.", "Pitch editors and reporters you have researched, one at a time, with one clear ask.", "This app drafts nothing for outreach and sends nothing: you send it.", "Record every mention with its link."] },
  { id: "guest-posts", phase: 7, title: "Guest posts on sites your customers read", effort: "ongoing · expert", mode: "guide", reviewedAt: D, tool: LNK, evidence: true,
    why: "A useful article by a named expert on a relevant site builds authority and links.", good: ["A topic match and a real audience", "An author bio with a link to your site", "No payment for links, no networks of sites"],
    how: ["List five sites in your trade your customers read.", "Pitch an article idea with an outline.", "Mark any paid or exchanged link rel=\"sponsored\".", "Record the published link."] },
  { id: "mentions", phase: 7, title: "Track mentions and turn unlinked ones into links", effort: "monthly · reseller", mode: "guide", reviewedAt: D, tool: LNK, evidence: true,
    why: "A mention without a link still helps, and a polite request often turns it into one.", good: ["A list of where the brand is mentioned, with link status"],
    how: ["Search the brand name in quotes each month.", "Note each new mention and whether it links.", "Ask politely for a link where it does not."] },
  { id: "community", phase: 7, title: "Be present where people ask", effort: "ongoing · owner", mode: "guide", reviewedAt: D,
    why: "Engines draw on forums, Q&A sites and video for what real people say.", good: ["Helpful, honest answers under your real name where the rules allow it", "A YouTube presence with useful videos if it suits the trade"],
    how: ["Find the questions about your trade on Reddit, Quora and forums.", "Answer helpfully and disclose who you are.", "Never post fake reviews or pretend to be a customer."] },
  { id: "entity", phase: 7, title: "Entity listings: Wikidata and Wikipedia, only if notable", effort: "weeks · reseller", mode: "guide", reviewedAt: D, checks: ["wikidata"],
    why: "A knowledge-base entry helps engines identify you, but it needs independent sources.", good: ["Do not create your own entry without independent coverage", "If there is coverage, a neutral Wikidata item with references"],
    how: ["Build real press and directory coverage first.", "Only then add a Wikidata item, following its rules for notability and conflicts of interest."] },

  // 8. Convert the visit
  { id: "primary-action", phase: 8, title: "One clear next step on every key page", effort: "30 min · reseller", mode: "guide", reviewedAt: D,
    why: "Visitors who arrive from an answer are ready for a next step.", good: ["One main action per page (call, book, quote), visible without scrolling and again after the answer"],
    how: ["Pick the one action each page should lead to.", "Put a button for it near the top and below the FAQ."] },
  { id: "tap-to-call", phase: 8, title: "Tap-to-call and WhatsApp on mobile", effort: "15 min · reseller", mode: "guide", reviewedAt: D, checks: ["contact"],
    why: "Most local visits are on phones.", good: ["A tap-to-call and a WhatsApp link in the header or a sticky bar"], how: ["Add tel: and wa.me links.", "Test them on a phone."] },
  { id: "short-form", phase: 8, title: "A short form and a thank-you page", effort: "30 min · reseller", mode: "guide", reviewedAt: D,
    why: "Every extra field loses enquiries.", good: ["Five fields or fewer", "A thank-you page that says what happens next"], how: ["Cut the form to what you need to reply.", "Label the button with the action, not Submit."] },
  { id: "proof-near-action", phase: 8, title: "Put proof next to the action", effort: "20 min · reseller", mode: "guide", reviewedAt: D, checks: ["reviews"],
    why: "Doubt peaks at the moment of action.", good: ["A review, a rating, a guarantee or years in business beside the button"], how: ["Place one real piece of proof next to each main button."] },
  { id: "tracking", phase: 8, title: "Track enquiries", effort: "30 min · reseller", mode: "guide", reviewedAt: D,
    why: "You cannot improve what you cannot count.", good: ["Calls, form sends and WhatsApp taps are counted, and visits from AI tools are tagged where possible"], how: ["Set up analytics goals for the main actions.", "Review them monthly."] },

  // 9. Measure and repeat
  { id: "monthly-ai", phase: 9, title: "Repeat the AI questions every month", effort: "30 min monthly · reseller", mode: "guide", reviewedAt: D, tool: AIV, evidence: true, needs: ["baseline-ai"],
    why: "Only the same questions, asked the same way, show a real change.", good: ["The same list asked on the same engines each month and compared with the baseline, with the sample size noted"],
    how: ["Ask each tracked question twice on each engine.", "Record mentioned, linked or absent.", "Compare with the baseline. Report what changed, not a ranking."] },
  { id: "rescan", phase: 9, title: "Run the scan again", effort: "2 min · reseller", mode: "auto", reviewedAt: D,
    why: "A new scan shows which steps now pass.", good: ["At least two scans of the site, a month or more apart"], how: ["Re-scan from the report, or turn on the monthly re-scan."] },
  { id: "source-map", phase: 9, title: "Review who gets cited instead of you", effort: "30 min monthly · reseller", mode: "guide", reviewedAt: D, tool: AIV,
    why: "The sources an engine names for your questions show where it looks.", good: ["A list of the sites and pages named for your questions, grouped by type, with a plan to appear on the best ones"],
    how: ["For each tracked question, note the sources the answer links.", "Group them: directories, lists, news, review sites, forums, competitors.", "Pick the two easiest to appear on."] },
  { id: "refresh", phase: 9, title: "Refresh the three key pages", effort: "monthly · reseller", mode: "assist", reviewedAt: D, tool: PO,
    why: "Fresh, accurate pages keep being cited.", good: ["Prices, facts and dates on the key pages are current"], how: ["Re-check each key page in the Page Optimizer.", "Update what changed and the Updated date."] },
  { id: "roadmap", phase: 9, title: "Give the owner a roadmap", effort: "10 min · reseller", mode: "auto", reviewedAt: D,
    why: "A client pays for progress they can see.", good: ["An exported roadmap: what is done, what is next, what was skipped and why"], how: ["Use Export roadmap on this page and send it with the report."] },
];

export const stepById = (id: string): StepDef | undefined => STEPS.find((s) => s.id === id);
