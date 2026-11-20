// The Template picker of the one-to-one email composer on a prospect's page: ready-made emails grouped like Snov.io's ("Sales", "Marketing",
// "Follow-ups", "Fundraising", "Link building", "PR outreach"). Variables use the same {{first_name|there}} syntax as campaigns. Anything in
// [SQUARE BRACKETS] is a blank the sender must fill in: the composer refuses to send while one is left. Nothing here claims a result, a
// price, a client or an award, so there is nothing to invent: the sender supplies the facts.

export interface LibraryTemplate { id: string; name: string; subject: string; body: string }
export interface LibraryCategory { id: string; name: string; templates: LibraryTemplate[] }

const sign = "Thank you for your time,\n{{sender_name}}";

export const EMAIL_LIBRARY: LibraryCategory[] = [
  {
    id: "sales", name: "Sales", templates: [
      { id: "sales-stay-ahead", name: "Stay ahead of the competition (Special offer)", subject: "Stay ahead of the competition. Special offer for {{first_name|you}} {{last_name|}}", body: `Hi {{first_name|there}},

We know it's not easy [LEAD'S GOAL].

Staying ahead of your competition, especially in the [LEAD'S INDUSTRY] industry, is essential. Time has to be spent every single day to make sure you make the right decision and stay on top.

Efficient. Reliable. Trustworthy. These are just a few things you become when you don't have to spend hours [LEAD'S PAIN POINT]. [YOUR COMPANY NAME] is here for you. [NAME AND VERY SHORT PITCH] is the solution you've been looking for.

Let us help you get back into rhythm. Your time and effort deserve to be matched with the prowess of [YOUR COMPANY NAME].

Reply to schedule a demo with our specialist now.

Best regards,
[YOUR NAME], [YOUR POSITION] at [COMPANY NAME]` },
      { id: "sales-pitch-1", name: "Sales pitch 1 (Frustrated with a pain point)", subject: "Frustrated with [LEAD'S PAIN POINT]?", body: `Hello {{first_name|there}},\n\nA [LEAD'S COMPANY DESCRIPTION] needs the right tools to flourish. So how do you [YOUR PRODUCT'S SELLING POINT], or, better yet, [YOUR PRODUCT'S SELLING POINT 2]?\n\n[YOUR PRODUCT'S MAIN FUNCTION] with [YOUR COMPANY NAME].\nGrow your profits and efficiency without sacrificing quality. With us, you will [YOUR PRODUCT'S MAIN SELLING POINT].\nTry [PRODUCT NAME] now here [LINK TO PRODUCT PAGE OR PRICING] or reply to this email for more details.\n\nHave a great day,\n\n[YOUR NAME], [YOUR POSITION] at [COMPANY NAME]` },
      { id: "sales-pitch-2", name: "Sales pitch 2 (An offer for you)", subject: "Re: An offer for {{first_name|you}}", body: `Hi {{first_name|there}},\n\n[MAIN PROBLEM YOU SOLVE] can be tiresome.\n\nLet [YOUR COMPANY NAME] carry that burden for you.\n[SELLING POINT 1], [SELLING POINT 2], [SELLING POINT 3], and so much more.\n\nTake the chance [LINK]. You won't regret it.\n\n[YOUR NAME], [YOUR POSITION] at [COMPANY NAME]` },
      { id: "sales-pitch-3", name: "Sales pitch 3 (Specifics)", subject: "Specifics", body: `Hi {{first_name|there}}!\n\nI know you're very busy. [LEAD'S PROBLEM 1], [LEAD'S PROBLEM 2], and [LEAD'S PROBLEM 3] slowly bringing you down?\n\nWhat if I told you you can [YOUR PRODUCT'S FUNCTION 1] and [YOUR PRODUCT'S FUNCTION 2] while [MAIN SELLING POINT]?\n\nLook no further than [YOUR COMPANY NAME]'s [YOUR PRODUCT NAME]. With [PRODUCT'S SELLING POINT], it can [LEAD'S DESIRED RESULT].\n\nMake sure to check out [LINK] the specifics of the product here if you want to leave all your [LEAD'S PAIN POINT] problems in the past.\n\nBest regards,\n[YOUR NAME], [YOUR POSITION] at [COMPANY NAME]` },
      { id: "sales-pitch-4", name: "Sales pitch 4 (Let's schedule a call)", subject: "An offer from [YOUR COMPANY NAME]. Let's schedule a call.", body: `Do you ever wish there was an easy way to [LEAD'S PAIN POINT]?\n\n[YOUR COMPANY NAME] is utilizing the latest technology to make sure you don't [PAIN POINT 1], [PAIN POINT 2], or [PAIN POINT 3] and always stay on top.\n\nIf you are not interested, no worries! Thank you for giving me a minute of your time.\nIf you want to explore what [YOUR COMPANY NAME] has to offer, you can find more details here [LINK TO YOUR PRODUCT PAGE].\n\nKindest regards,\n[YOUR NAME], [YOUR POSITION] at [COMPANY NAME]` },
      { id: "sales-intro", name: "Short introduction", subject: "Quick question, {{first_name|there}}", body: `Hi {{first_name|there}},\n\nI work with [TYPE OF BUSINESS] on [WHAT YOU HELP WITH]. I saw you are {{title|working}} at {{company_name|your company}}, so I thought it might be relevant.\n\nWould it be useful if I sent a short note on how [HOW YOU HELP]?\n\n${sign}` },
      { id: "sales-problem", name: "Problem first", subject: "[PROBLEM] at {{company_name|your company}}?", body: `Hi {{first_name|there}},\n\nMany [ROLE OR INDUSTRY] tell me [PROBLEM] takes up more time than it should. We help with that by [WHAT YOU DO IN ONE LINE].\n\nIs this something you are looking at right now?\n\n${sign}` },
      { id: "sales-demo", name: "Offer a short call", subject: "15 minutes this week?", body: `Hi {{first_name|there}},\n\nI would like to show you [PRODUCT OR SERVICE] in a 15-minute call and learn what matters to {{company_name|your team}}.\n\nWould [DAY] at [TIME] suit you, or is another time better?\n\n${sign}` },
    ],
  },
  {
    id: "marketing", name: "Marketing", templates: [
      { id: "blogger-1", name: "Blogger outreach 1 (Service/product review offer)", subject: "Something great for your audience", body: `Hi {{first_name|there}},

My name is [YOUR NAME] from [YOUR COMPANY NAME]. I love your blog and the research you put into every one of your articles. Your review of [REVIEW EXAMPLE] was next-level.

I'm reaching out to you because I have a product I believe your audience would appreciate. Would you be willing to test and review [YOUR PRODUCT NAME]?

I can provide a free [SAMPLE OR DEMO ACCOUNT] for you to review, and three extra ones that you can give away to your audience.

Please let me know if you're interested.
Thank you for your time,

[YOUR NAME]` },
      { id: "blogger-2", name: "Blogger outreach 2 (Service/product review offer)", subject: "Would really appreciate your feedback", body: `Hi {{first_name|there}},

I was digging around for information on [BLOG TOPIC] and came across your [ARTICLE/POST/LIST OF TOOLS] [ARTICLE NAME WITH LINK TO IT].

I love your writing style and the resources you have shared with your audience are a real goldmine.

I think our company [COMPANY NAME] would be a great fit for [BLOG NAME] readers, and we'd love to collaborate with you. Our [TOOL/PRODUCT/SERVICE] might make a great addition to your page.

We are open to any of your ideas as well.
Thank you for your time.

[YOUR NAME], [YOUR POSITION] at [COMPANY NAME]` },
      { id: "blogger-3", name: "Blogger outreach 3 (Service/product review offer)", subject: "A quick idea for [BLOG NAME]", body: `Hi {{first_name|there}},

I follow [BLOG NAME] and enjoyed your piece on [ARTICLE TOPIC].

We make [PRODUCT OR SERVICE], which [WHAT IT DOES FOR READERS IN ONE LINE]. I would like to give you [FREE ACCESS OR SAMPLE] to try, and if you find it useful, you are welcome to share your honest view with your readers.

Would you like me to send it over?

Thank you for your time,
[YOUR NAME], [YOUR POSITION] at [COMPANY NAME]` },
      { id: "blogger-4", name: "Blogger outreach 4 (Collaboration offer)", subject: "Would love to collaborate with you!", body: `Hey {{first_name|there}}!

I noticed your name on [ROUNDUP/GOOGLE/RECOMMENDATIONS].

I'm reaching out because my company, [COMPANY NAME], have just launched [PRODUCT/SERVICE DESCRIPTION].

We think our [PRODUCT/SERVICE] would be a great fit for [THEIR BLOG NAME] readers, and we'd love to collaborate with you!

I can offer [$/DISCOUNT/FREE PRODUCTS] for this collaboration, and it'd be great if we could get the ball rolling with ideas.

Best,
[YOUR NAME], [YOUR POSITION] at [COMPANY NAME]` },
    ],
  },
  {
    id: "follow-ups", name: "Follow-ups", templates: [
      { id: "fu-1", name: "Follow-up 1 (The offer is still standing)", subject: "Frustrated with [PROBLEM]", body: `Hello {{first_name|there}},\n\nChecking to see if you received our previous email and let you know the offer is still standing.\nI know [LEAD'S PROBLEM] can get frustrating.\n\nThere's nothing worse than [LEAD'S MAIN PAIN POINT].\n\nOur solution can help you avoid and fix any problems regarding [PAIN POINT]. Let us know if you'd be interested in scheduling a demo with our specialists. Reply to this email or call [NUMBER].\n\nHave a great day,\n[YOUR NAME], [YOUR POSITION] at [COMPANY NAME]` },
      { id: "fu-2", name: "Follow-up 2 (A little more detail)", subject: "An offer for {{first_name|you}} from [YOUR COMPANY NAME]", body: `Hi {{first_name|there}},\n\nTo make sure there are no questions left about our product in case you are interested, let me give you a little more details.\n\nWe are offering a [SHORT PITCH]. Your company is one of the most [PRAISE OF LEAD'S COMPANY] ones we've come across and we really hope you succeed even further. We hope to help you do that.\n\nIf you are not interested, no worries! Thank you for giving us a minute of your time.\nIf you want to explore what [YOUR COMPANY NAME] has to offer, you can read more details here [LINK TO YOUR PRODUCT PAGE] or get in touch by replying to this email. I'll be more than happy to schedule a call as well.\n\nKindest regards,\n[YOUR NAME], [YOUR POSITION] at [COMPANY NAME]` },
      { id: "fu-3", name: "Follow-up 3 (Details)", subject: "Details", body: `Hello {{first_name|there}},\n\nI see you don't seem to be interested in my offer regarding [YOUR PRODUCT DESCRIPTION] that could help you [MAIN SELLING POINT].\nIf you ever change your mind, you can reach me via email, or by calling [YOUR NUMBER].\n\nHave a great day,\n[YOUR NAME], [YOUR POSITION] at [COMPANY NAME]` },
      { id: "fu-4", name: "Follow-up 4 (Let's schedule a call)", subject: "An offer from [COMPANY NAME]. Let's schedule a call.", body: `Hi {{first_name|there}},\n\nWe'd love to chat with you to tell you more about our product and what we can do for [LEAD'S COMPANY NAME].\nClick here [LINK TO YOUR CALENDLY OR ANY OTHER SCHEDULING SERVICE] to schedule a call or an appointment at a time that's best for you.\nLooking forward to speaking with you.\n\nAll the best,\n[YOUR NAME], [YOUR POSITION] at [COMPANY NAME]` },
      { id: "fu-5", name: "Follow-up 5 (Just a friendly follow-up)", subject: "Just a friendly follow-up", body: `Hi {{first_name|there}}!\nJust following up on my previous email.\n\nMaybe I didn't explain my offer well enough and you need more information, or you just didn't like me and would like to call me an idiot - in any case, looking forward to your reply!\n\nWe can schedule a short Skype call.\n\nAll the best,\n[YOUR NAME]` },
      { id: "fu-6", name: "Follow-up 6 (Hope you're doing alright)", subject: "Hope you're doing alright!", body: `Hi {{first_name|there}},\nJust following up on my previous email.\nYep, still looking forward to hearing from you!\n\nBest regards,\n[YOUR NAME]` },
      { id: "fu-bump", name: "Gentle reminder", subject: "Re: following up", body: `Hi {{first_name|there}},\n\nI wanted to follow up on my last email in case it got buried. Is [TOPIC] something you would like to talk about?\n\nIf not, just tell me and I will not write again.\n\n${sign}` },
      { id: "fu-value", name: "Add something useful", subject: "One more thing on [TOPIC]", body: `Hi {{first_name|there}},\n\nAfter my last note, I thought this might help: [A USEFUL FACT, LINK OR TIP THAT IS TRUE].\n\nHappy to answer any question about it.\n\n${sign}` },
    ],
  },
  {
    id: "fundraising", name: "Fundraising", templates: [
      { id: "fund-intro", name: "Investor introduction", subject: "[COMPANY NAME]: a short introduction", body: `Hi {{first_name|there}},\n\nI am [YOUR NAME], founder of [COMPANY NAME]. We [WHAT THE COMPANY DOES IN ONE LINE]. I am writing because you invest in [AREA YOU KNOW THEY INVEST IN].\n\nMay I send a short summary?\n\n${sign}` },
    ],
  },
  {
    id: "link-building", name: "Link building", templates: [
      { id: "link-1", name: "Link building 1 (Content partnership)", subject: "Content partnership with {{company_name|your company}}", body: `Hi {{first_name|there}},\n\nI've noticed that you're linking to our competitor [COMPETITOR'S NAME] in [ARTICLE'S TOPIC] and thought that [YOUR COMPANY NAME] can be interesting for you too.\n\nI'd be happy to collaborate and offer you [YOUR OFFER] for giving us a try!\n\nPS. I saw that you share great articles on [TOPIC]. If you publish posts from guest authors, I would love to share our experience.\n\nLet me know your thoughts on my offer.\n\nThanks! Stay safe!\n\n[YOUR NAME],\n\n[YOUR POSITION AT COMPANY] at [YOUR COMPANY]` },
      { id: "link-2", name: "Link building 2 (Thanks for mentioning us)", subject: "[PREVIOUS EMAIL SUBJECT LINE]", body: `Hi {{first_name|there}},\n\nI've just checked out the article [ARTICLE NAME] and I loved it! Many thanks for including [YOUR COMPANY NAME] in it.\n\nLet's stay in touch.\n\nTake care!\n\n[YOUR NAME],\n\n[YOUR POSITION AT COMPANY] at [YOUR COMPANY]` },
      { id: "link-3", name: "Link building 3 (A broken link)", subject: "One of your links on {{domain|your website}} is broken", body: `Hi {{first_name|there}},\n\nI was looking for some good data on [TOPIC] and stumbled upon your [ARTICLE NAME].\n\nThank you for producing such high-quality content: I've found all answers to my question. However, I noticed that the link directing to the [SITE NAME WITH 404 ERROR] is broken and leads to a 404.\n\n[BROKEN LINK URL]\n\nI feel like one of my own posts on [TOPIC] would be a great addition to your page and a good replacement for the broken link: [REASON 1], [REASON 2], [REASON 3].\n\n[YOUR POST URL]\n\nLet me know what you think about this.\n\nThanks {{first_name|a lot}}!\n\n[YOUR NAME],\n\n[YOUR POSITION AT COMPANY] at [YOUR COMPANY]` },
      { id: "link-4", name: "Link building 4 (Your article mentioned my company)", subject: "Your article mentioned my company - [YOUR COMPANY NAME]", body: `Hi {{first_name|there}},\n\nI noticed you mentioned our company [YOUR COMPANY NAME], in your blog post [POST URL]. I'm really glad that you find [PERSONALIZED WHAT: STATS, INFOGRAPHICS, TOOLSET] interesting! I wonder if you can mention us as a resource.\n\nLooking forward to your reply. Thanks in advance. Have a great day ahead,\n\n[YOUR NAME],\n\n[YOUR POSITION AT COMPANY] at [YOUR COMPANY]` },
      { id: "link-5", name: "Link building 5 (Roundup collab)", subject: "An invitation for a roundup collab", body: `Hi {{first_name|there}}!\n\nI really anticipate your weekly [TOPIC] roundups. Thanks for a great job!\n\nI just published this piece of content that I think would be perfect for your [SECTION NAME] section - [LINK TO CONTENT].\n\nIt's a [YOUR COPY DESCRIPTION].\n\nLet me know what you think.\n\nI'd be happy to share your roundup on my social media platforms. Thanks for the consideration!\n\n[YOUR NAME],\n\n[YOUR POSITION AT COMPANY] at [YOUR COMPANY]` },
      { id: "link-6", name: "Link building 6 (Link exchange)", subject: "[YOUR COMPANY NAME]'s offer to exchange high-value links", body: `Hello {{first_name|there}}!\n\nI visited your site {{domain|your site}} today and it looks really solid. I run a site that is also about [SUBJECT], and I'm wondering if you would like to exchange links with me?\n\nYou can check out my site at [YOUR COMPANY WEBSITE]. If you're in, please fill in the form on this page:\n\n[FORM URL]\n\nThe link to your site will be posted as soon as you've submitted your site's information. In return, please post a link to my site:\n\nTitle: [LINK TITLE]\n\nURL: [YOUR LINK]\n\nDescription: [YOUR URL DESCRIPTION]\n\nWith best wishes,\n\n[YOUR NAME],\n\n[YOUR POSITION AT COMPANY] at [YOUR COMPANY]` },
      { id: "link-resource", name: "Suggest a resource", subject: "A resource for your page on [TOPIC]", body: `Hi {{first_name|there}},\n\nI read your page about [TOPIC] on [THEIR WEBSITE]. We published [YOUR PAGE] ([LINK]) which covers [WHAT IT ADDS]. It might be useful for your readers.\n\nIf you think so, would you consider linking to it?\n\n${sign}` },
    ],
  },
  {
    id: "pr-outreach", name: "PR outreach", templates: [
      { id: "pr-pitch", name: "Story pitch", subject: "Story idea for [PUBLICATION]", body: `Hi {{first_name|there}},\n\nI saw your recent piece on [THEIR ARTICLE TOPIC]. We have a story that may fit your readers: [THE STORY IN ONE SENTENCE].\n\nI can send the facts, data and a person to speak to. Would that be useful?\n\n${sign}` },
    ],
  },
];

/** Blanks left in a draft, such as [YOUR NAME]. The composer will not send while any remain. */
export const blanksIn = (text: string): string[] => [...new Set(text.match(/\[[A-Z$][A-Z0-9 ,'’&/_$:-]{2,}\]/g) ?? [])];
