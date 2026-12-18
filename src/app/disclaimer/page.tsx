import type { Metadata } from "next";
import Link from "next/link";

// /disclaimer: the platform's public disclaimer (general, earnings, AI content, third-party platforms). Public: no sign-in needed.

export const metadata: Metadata = {
  title: "Disclaimer | Cluvex Funnel",
  description: "Important limits on what Cluvex Funnel promises: no guaranteed income or results, AI content, third-party platforms and professional advice.",
};

const UPDATED = "14 December 2026";
const CONTACT = process.env.NEXT_PUBLIC_PRIVACY_EMAIL?.trim() || "info@cluvex.in";

const h2: React.CSSProperties = { fontSize: "1.05rem", fontWeight: 800, color: "var(--text-primary)", margin: "2rem 0 0.6rem" };
const p: React.CSSProperties = { margin: "0 0 0.85rem" };
const ul: React.CSSProperties = { margin: "0 0 0.85rem", paddingLeft: "1.25rem", display: "grid", gap: "0.4rem" };
const strong: React.CSSProperties = { color: "var(--text-primary)" };
const link: React.CSSProperties = { color: "var(--accent-light, var(--accent))" };

export default function DisclaimerPage() {
  return (
    <main style={{ minHeight: "100vh", background: "var(--bg-base)" }}>
      <div style={{ maxWidth: 780, margin: "0 auto", padding: "2.5rem 1.25rem 4rem" }}>
        <Link href="/" style={{ fontSize: "0.8rem", ...link }}>← Back to Cluvex Funnel</Link>
        <h1 style={{ fontSize: "1.9rem", fontWeight: 800, color: "var(--text-primary)", margin: "1rem 0 0.35rem" }}>Disclaimer</h1>
        <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>Last updated {UPDATED}</div>

        <div className="card" style={{ padding: "1.5rem 1.6rem", marginTop: "1.25rem", fontSize: "0.88rem", color: "var(--text-secondary)", lineHeight: 1.8 }}>
          <p style={p}>
            This disclaimer applies to Cluvex Funnel (&quot;we&quot;, &quot;us&quot;), our website, the reseller and admin dashboards, and the tools, training and content we provide. By using
            them you accept the points below. Please read it together with our <Link href="/privacy" style={link}>Privacy Policy</Link>.
          </p>

          <h2 style={h2}>1. No guaranteed income or results</h2>
          <p style={p}>
            Cluvex Funnel is a software platform and a reselling programme. We do not promise, and nothing on our website, dashboards, demos, videos or messages
            should be read as a promise, that you will earn any amount of money, win any number of clients, generate any number of leads or sales, or reach any
            particular ranking, reach or return on ad spend.
          </p>
          <ul style={ul}>
            <li>Figures, income examples, leaderboards, screenshots and success stories show what some people achieved. They are <strong style={strong}>not typical</strong> and are not a forecast of what you will earn.</li>
            <li>Your results depend on your skills, effort, time, market, offer, pricing, ad budget, the quality of your clients and many things we do not control.</li>
            <li>Running a business involves risk, including the loss of money you spend on ads, tools and time. Only invest what you can afford to lose.</li>
          </ul>

          <h2 style={h2}>2. Earnings and commissions</h2>
          <p style={p}>
            Commissions, bonuses and other income shown in the dashboard are calculated from recorded sales and our programme rules at the time. They can change
            as rules, prices and plans change, and they may be reduced or withheld for refunds, chargebacks, failed payments, fraud or breach of our terms.
            Amounts in the dashboard are for information and are not a payment until they are paid out. You are responsible for your own taxes on what you earn.
          </p>

          <h2 style={h2}>3. Not professional advice</h2>
          <p style={p}>
            Our software, courses, templates, checklists and content are for general information and education. They are not legal, tax, financial, investment,
            accounting, medical or other professional advice, and nothing here creates an adviser–client relationship. Speak to a qualified professional before you
            act on anything that affects your legal or financial position.
          </p>

          <h2 style={h2}>4. AI-generated content</h2>
          <p style={p}>
            Several tools write copy, create images, voice and video, research businesses and build client portals using artificial intelligence. AI output can be
            wrong, out of date, incomplete, biased, or similar to existing material.
          </p>
          <ul style={ul}>
            <li>Read and check everything before you publish it or send it to a client, including prices, claims, contact details, business facts and images.</li>
            <li>Make sure what you publish is true, that you have the rights to use it, and that it does not copy another person&apos;s work, logo or likeness.</li>
            <li>You are responsible for the content you publish and for how you use it. We are not responsible for loss caused by relying on AI output without checking it.</li>
          </ul>

          <h2 style={h2}>5. Advertising and third-party platforms</h2>
          <p style={p}>
            The platform connects to services we do not own or control, such as advertising networks (for example Meta, Google, TikTok, Pinterest and Snapchat), payment
            providers, messaging services, hosting, AI providers and map and business-listing data. Those services have their own terms, policies, fees and limits, and
            they can change, suspend or end access at any time.
          </p>
          <ul style={ul}>
            <li>We do not guarantee that an ad, page, account or business listing will be approved, shown, ranked or kept active.</li>
            <li>You must follow each platform&apos;s advertising and data rules, and the laws on advertising, consumer protection, privacy, spam and messaging that apply to you and your audience, including asking for consent where required.</li>
            <li>We are not responsible for what a third-party service does, for its outages, or for losses caused by a block, ban or policy change.</li>
          </ul>

          <h2 style={h2}>6. Your clients and the businesses you serve</h2>
          <p style={p}>
            If you build portals, funnels, stores or campaigns for clients, you are responsible for the agreement with them, for what you promise them, for the accuracy of
            what you publish on their behalf and for how their customers&apos; information is handled. We provide tools; we are not a party to your dealings with your clients.
          </p>

          <h2 style={h2}>7. Availability and accuracy of the service</h2>
          <p style={p}>
            We work to keep the platform running and accurate, but it is provided &quot;as is&quot; and &quot;as available&quot;. We do not promise that it will be uninterrupted, error-free,
            secure from every threat, or that data, statistics, analytics or reports will always be complete or exact. Features, prices, credits and plans can change.
            Keep your own copies of anything important.
          </p>

          <h2 style={h2}>8. Links and outside content</h2>
          <p style={p}>
            Our pages and the pages our users publish may link to websites, videos and files run by others. We do not control them, do not endorse them unless we say so, and
            are not responsible for their content or practices. Views and testimonials from users, partners or guests are their own.
          </p>

          <h2 style={h2}>9. Limit of our responsibility</h2>
          <p style={p}>
            To the fullest extent the law allows, we are not liable for any indirect, incidental, special or consequential loss, or for loss of income, profit, business,
            data or goodwill, arising from your use of, or inability to use, the platform or its content. Nothing in this disclaimer limits any right or liability that
            cannot be limited by law. Our <Link href="/privacy" style={link}>Privacy Policy</Link> and the terms you accepted when you signed up apply in addition to this page.
          </p>

          <h2 style={h2}>10. Changes and questions</h2>
          <p style={p}>
            We may update this disclaimer from time to time; the date at the top shows the latest version. For questions, write to{" "}
            <a href={`mailto:${CONTACT}`} style={link}>{CONTACT}</a>.
          </p>
        </div>

        <div style={{ marginTop: "1.5rem", fontSize: "0.75rem", color: "var(--text-muted)", textAlign: "center" }}>© 2026 Cluvex Technologies India. All rights reserved.</div>
      </div>
    </main>
  );
}
