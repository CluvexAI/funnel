import os, json
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'lib', 'seo-geo', '__fixtures__', 'parity')
os.makedirs(out + '/html', exist_ok=True)
os.makedirs(out + '/robots', exist_ok=True)
os.makedirs(out + '/llms', exist_ok=True)

def page(title, body, head=''):
    return f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>{title}</title>{head}</head><body>{body}</body></html>'

NAV = '<nav><a href="/">Home</a> <a href="/about">About</a> <a href="/contact">Contact</a> <a href="/pricing">Pricing and plans for every budget and need</a></nav>'
FOOT = '<footer><p>Copyright 2026 all rights reserved. Terms of service and privacy policy apply to every visitor of this website at all times.</p></footer>'

local = page('Smile Dental Clinic Pune', NAV + '''
<h1>Smile Dental Clinic in Pune</h1>
<p>Smile Dental Clinic is a family dental practice on MG Road in Pune that has treated over 2,000 patients since 2012. The clinic offers root canal treatment, teeth whitening, braces and routine check-ups, and every treatment plan is explained in writing before work begins so patients always know the cost.</p>
<h2>What does a root canal cost in Pune?</h2>
<p>A root canal in Pune costs between 3,500 and 9,000 rupees depending on the tooth and the dentist. Smile Dental Clinic charges 4,500 rupees for front teeth and 7,500 rupees for molars, and the price includes the X-ray and one follow-up visit. Most patients finish treatment in two visits spaced a week apart. According to the Indian Dental Association, 85% of root canal treatments last more than ten years when the tooth is restored with a crown. Dr. Meera Rao, who leads the clinic, completed her specialist training in 2015 and uses digital imaging for every case.</p>
<h2>Opening hours</h2>
<p>The clinic is open Monday to Saturday from 9 am to 7 pm. Emergency appointments are available on Sundays by phone. Call us to book.</p>
<ul><li>Step 1: book a consultation by phone or WhatsApp</li><li>Step 2: receive a written treatment plan and price</li><li>Step 3: start treatment on the day that suits you</li></ul>
''' + FOOT)

saas = page('Flowboard project software', NAV + '''
<h1>Flowboard</h1>
<h2>What is Flowboard?</h2>
<p>Flowboard is a project management platform that helps teams plan work, track progress and ship on time. In simple terms, Flowboard turns a shared list of tasks into a live board that every team member can update. More than 12,000 teams in 40 countries use Flowboard, and Gartner named it a leader in collaborative work management in 2025. Pricing starts at $12 per user per month, and a 14-day free trial needs no credit card. Our research found that teams using Flowboard finish projects 23% faster than teams using spreadsheets.</p>
<h2>How does Flowboard compare to spreadsheets?</h2>
<p>Spreadsheets store information but they do not coordinate people. First, Flowboard assigns every task to a named owner. Second, it sends reminders before deadlines. Finally, it keeps a history of every change, so nothing is lost. For example, a marketing team can plan a campaign using Flowboard templates and share a read-only view with clients via a secure link.</p>
''' + FOOT)

shop = page('Cotton Tees', NAV + '''
<h1>Cotton Tees</h1>
<p>It is soft and they love it. This is the best shirt. We think you will too, so please buy it today and tell your friends about it as soon as possible.</p>
<h2>Shipping</h2>
<p>We ship everywhere. It arrives fast. They are always happy with it and that is why we are the leading provider of high-quality shirts and we pride ourselves on being second to none in the whole market for every customer.</p>
<h2>Returns</h2>
<p>Returns are easy. Send it back if you do not like it, and we will refund your money within seven days of receiving the parcel back at our warehouse in Mumbai.</p>
''' + FOOT)

publisher = page('The Bread Journal', NAV + '''
<article>
<h1>How sourdough starter works</h1>
<p>A sourdough starter is a fermented mixture of flour and water that contains wild yeast and lactic acid bacteria. The yeast makes the dough rise and the bacteria give the bread its tangy flavour. Bakers feed the starter with fresh flour and water every day to keep both organisms active, and a healthy starter doubles in size within four to eight hours of feeding.
In practice, most home bakers keep their starter at 24 degrees and feed it at a ratio of 1:1:1 by weight (starter, flour, water). We analyzed 150 home baking logs and found that starters fed twice daily peaked 35% higher than starters fed once. Research shows that temperature is the biggest single factor in how quickly a starter ripens.</p>
<h2>Why is my starter not rising?</h2>
<p>Most starters stall because the kitchen is too cold. Move the jar somewhere warm, such as the top of the fridge, and feed it again. If nothing happens after three days, throw away half and feed with whole wheat flour, which carries more wild yeast than white flour does.</p>
<ol><li>Check the temperature</li><li>Feed with whole wheat flour</li><li>Wait 48 hours</li></ol>
</article>
''' + FOOT)

shell = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Loading</title></head><body><div id="root"></div><script src="/static/app.js"></script></body></html>'

ssr_text = ' '.join(['Our team of experienced engineers builds reliable software for growing companies across India and we have done so since 2012.'] * 25)
ssr = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Acme Software</title></head><body><div id="__next"><main><h1>Acme Software</h1><p>' + ssr_text + '</p></main></div></body></html>'

inline = page('Inline markup', NAV + '''
<h1>Inline markup page</h1>
<p>Smile Dental Clinic is a <b>family dental practice</b> on <a href="/map">MG Road</a> in Pune that has treated <strong>2,000 patients</strong> since 2012. The clinic offers <em>root canal treatment</em>, teeth whitening, braces and routine check-ups every day of the week.</p>
<h2>What is included?</h2>
<p>Every treatment plan includes an <a href="/xray">X-ray</a>, a written <b>price</b> and one follow-up visit, so patients always know the <i>full cost</i> before work begins and can compare it with other clinics in Pune.
This second line sits on a new line in the source and has the number 4,500 rupees in it.</p>
''' + FOOT)

files = {'local-service': local, 'saas': saas, 'ecommerce': shop, 'publisher': publisher, 'js-shell': shell, 'ssr-framework': ssr, 'inline-markup': inline}
for k, v in files.items():
    open(f'{out}/html/{k}.html', 'w', encoding='utf8').write(v)

robots = {
  'open': 'User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap.xml\n',
  'wildcard-block': 'User-agent: *\nDisallow: /\n',
  'gptbot-block': 'User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n\nUser-agent: CCBot\nDisallow: /\n\nSitemap: https://example.com/sitemap.xml\n',
  'partial': 'User-agent: *\nDisallow: /admin/\n\nUser-agent: ClaudeBot\nDisallow: /private/\n\nSitemap: https://example.com/sitemap.xml\n',
  'no-sitemap': 'User-agent: *\nAllow: /\n\nUser-agent: PerplexityBot\nDisallow: /\n',
}
for k, v in robots.items():
    open(f'{out}/robots/{k}.txt', 'w', encoding='utf8').write(v)

llms = {
  'malformed': 'just a note about the site without any structure at all',
  'title-only': '# Acme\nSome words here but no description and no sections or links.',
  'minimal': '# Acme\n> Acme builds software.\n\n## Pages\n\n- [Home](https://acme.example/): Start here\n- [About](https://acme.example/about): Who we are\n',
  'good': '# Acme\n> Acme builds software for growing companies.\n\n## Products\n\n- [Flowboard](https://acme.example/flowboard): Project software\n- [Ledger](https://acme.example/ledger): Accounting\n- [Pricing](https://acme.example/pricing): Plans\n\n## Company\n\n- [About](https://acme.example/about): Who we are\n- [Careers](https://acme.example/careers): Join us\n',
  'comprehensive': '# Acme\n> Acme builds software for growing companies.\n\n## Products\n\n' + '\n'.join(f'- [Product {i}](https://acme.example/p{i}): Description {i}' for i in range(1, 8)) + '\n\n## Company\n\n- [About](https://acme.example/about): Who we are\n- [Careers](https://acme.example/careers): Join us\n- [Blog](https://acme.example/blog): News\n\n## Contact\n\n- [Contact us](https://acme.example/contact): hello@acme.example\n',
}
for k, v in llms.items():
    open(f'{out}/llms/{k}.txt', 'w', encoding='utf8').write(v)
open(f'{out}/llms/_full-exists.json', 'w').write(json.dumps({'malformed': False, 'title-only': False, 'minimal': False, 'good': False, 'comprehensive': True}))
print('fixtures written')
