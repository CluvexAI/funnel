import type { Metadata } from "next";
import Link from "next/link";

// /privacy: the platform's public privacy policy. Public (no sign-in); the sign-up, login and front pages link here.
// The privacy contact address is info@cluvex.in; NEXT_PUBLIC_PRIVACY_EMAIL can override it.

export const metadata: Metadata = {
  title: "Privacy Policy | Cluvex Funnel",
  description: "How Cluvex Funnel collects, uses, shares and protects personal information, and the choices and rights you have.",
};

const UPDATED = "14 December 2026";
const CONTACT = process.env.NEXT_PUBLIC_PRIVACY_EMAIL?.trim() || "info@cluvex.in";

const h2: React.CSSProperties = { fontSize: "1.05rem", fontWeight: 800, color: "var(--text-primary)", margin: "2rem 0 0.6rem" };
const p: React.CSSProperties = { margin: "0 0 0.85rem" };
const ul: React.CSSProperties = { margin: "0 0 0.85rem", paddingLeft: "1.25rem", display: "grid", gap: "0.4rem" };
const strong: React.CSSProperties = { color: "var(--text-primary)" };

export default function PrivacyPage() {
  return (
    <main style={{ minHeight: "100vh", background: "var(--bg-base)" }}>
      <div style={{ maxWidth: 780, margin: "0 auto", padding: "2.5rem 1.25rem 4rem" }}>
        <Link href="/" style={{ fontSize: "0.8rem", color: "var(--accent-light, var(--accent))" }}>← Back to Cluvex Funnel</Link>
        <h1 style={{ fontSize: "1.9rem", fontWeight: 800, color: "var(--text-primary)", margin: "1rem 0 0.35rem" }}>Privacy Policy</h1>
        <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>Last updated {UPDATED}</div>

        <div className="card" style={{ padding: "1.5rem 1.6rem", marginTop: "1.25rem", fontSize: "0.88rem", color: "var(--text-secondary)", lineHeight: 1.8 }}>
          <p style={p}>
            Cluvex Funnel (&quot;we&quot;, &quot;us&quot;) is a platform that resellers and agencies use to build lead magnets, funnels, client portals, courses, webinars,
            online stores and AI marketing assets, and to manage their leads and clients. This policy explains what personal information we handle,
            why, who we share it with and what you can do about it. It covers our website, the reseller and admin dashboards, and the pages and apps
            our users publish on the platform.
          </p>

          <h2 style={h2}>1. Two roles: who decides what happens to your data</h2>
          <p style={p}>
            <strong style={strong}>Reseller and agency accounts.</strong> When you sign up for the platform we decide how your account information is used. This policy
            describes that use.
          </p>
          <p style={p}>
            <strong style={strong}>Visitors, leads and customers of a reseller.</strong> When you fill in a form, book a call, buy a product, join a course or message a business
            that publishes a page on the platform, that business (the reseller) decides why your information is collected and how it is used. We
            store and process it for them as a service provider. To see, correct or delete that information, contact the business first; we will help
            them respond to you.
          </p>

          <h2 style={h2}>2. What we collect</h2>
          <ul style={ul}>
            <li><strong style={strong}>Account details:</strong> name, email address, phone number, business name, a hashed password, and sign-in and two-step verification records.</li>
            <li><strong style={strong}>Identity and payout documents</strong> that a reseller chooses to upload for verification. These are kept in an encrypted private store and are only shown to the account owner and authorised administrators.</li>
            <li><strong style={strong}>Business content:</strong> funnels, pages, products, courses, webinars, bookings, messages, contacts, pipeline records, files, images and videos you create or upload.</li>
            <li><strong style={strong}>Lead and customer information</strong> captured through forms, checkouts, bookings and chats on pages our users publish (for example name, email, phone, answers to questions, order details).</li>
            <li><strong style={strong}>Payment information:</strong> we record what was bought, the amount and the status. Card and bank details are handled by the payment provider and are not stored on our servers.</li>
            <li><strong style={strong}>Usage and device data:</strong> pages visited, referral source, campaign parameters, approximate location from the IP address, browser and device type, and error logs.</li>
            <li><strong style={strong}>Support messages</strong> and anything you send us when you ask for help.</li>
            <li><strong style={strong}>Prompts and generated content</strong> when you use our AI features (see section 5).</li>
          </ul>

          <h2 style={h2}>3. How we use it</h2>
          <ul style={ul}>
            <li>To create and run your account, deliver the tools you use, and keep your data separate from other accounts.</li>
            <li>To take payments, issue credits, send receipts and keep billing records.</li>
            <li>To send service messages (verification codes, password resets, security alerts, notifications you ask for) and, where allowed, product updates you can opt out of.</li>
            <li>To measure and improve how pages and campaigns perform, including the tracking each reseller switches on for their own funnels (section 6).</li>
            <li>To detect fraud, abuse and security problems, enforce our terms, and meet legal obligations.</li>
            <li>To provide support and investigate problems.</li>
          </ul>
          <p style={p}>We do not sell personal information.</p>

          <h2 style={h2}>4. Who we share it with</h2>
          <p style={p}>We share information only as needed to run the service, and only with providers that process it for us:</p>
          <ul style={ul}>
            <li><strong style={strong}>Hosting, database and file storage</strong> providers that run the platform.</li>
            <li><strong style={strong}>Payment providers</strong> that process purchases and payouts.</li>
            <li><strong style={strong}>Messaging providers</strong> for email, SMS, WhatsApp and voice, when a reseller or the platform sends messages.</li>
            <li><strong style={strong}>AI providers</strong> that generate text, images, voice and video (section 5).</li>
            <li><strong style={strong}>Advertising and analytics platforms</strong> that a reseller connects to their own account (section 6).</li>
            <li><strong style={strong}>Professional advisers, authorities and courts</strong> where the law requires it or to protect rights, safety and property.</li>
            <li>A buyer, if the business we serve is sold or restructured; the new owner must honour this policy.</li>
          </ul>
          <p style={p}>Some of these providers are located outside your country, including outside India. Where that happens we rely on contracts and the providers&apos; own security commitments to protect the information.</p>

          <h2 style={h2}>5. AI features</h2>
          <p style={p}>
            When you use AI tools (for example to write copy, generate images, voice or video, research a business, or build a client portal) the text you enter,
            and the business details needed for the task, are sent to the AI provider for that task and the result is returned to you. We choose providers
            whose terms do not allow them to train their public models on API requests, but each provider&apos;s own terms apply. Do not enter information
            you are not permitted to share, such as government identity numbers or other people&apos;s confidential data. Generated content is saved in your
            account so you can use it again.
          </p>

          <h2 style={h2}>6. Cookies, pixels and tracking</h2>
          <p style={p}>
            We use a sign-in session cookie so you stay signed in, and small browser storage entries for preferences such as theme and layout. These are necessary for the
            service to work.
          </p>
          <p style={p}>
            Resellers can add tracking to their own funnels, such as the Meta pixel, TikTok, Google, Pinterest and Snapchat tags, or server-side lead tracking.
            When a reseller turns this on, a visitor&apos;s page views and form submissions (and, for server-side tracking, hashed contact details) are sent to that
            advertising platform for measuring and optimising that reseller&apos;s ads. The reseller is responsible for telling their visitors about this and for
            asking for consent where the law requires it. You can limit tracking through your browser settings and each platform&apos;s ad preferences.
          </p>

          <h2 style={h2}>7. How long we keep it</h2>
          <p style={p}>
            We keep account and business data while the account is open and for a limited period afterwards so you can come back, resolve disputes and meet tax,
            accounting and legal duties. Verification documents are kept only as long as needed for the check and for legal reasons. Backups and logs are
            overwritten on a regular cycle. When we no longer need information we delete it or make it anonymous.
          </p>

          <h2 style={h2}>8. How we protect it</h2>
          <ul style={ul}>
            <li>Passwords are stored hashed, and administrators sign in with two-step verification.</li>
            <li>Each reseller&apos;s data is kept in its own workspace and is not visible to other resellers.</li>
            <li>Sensitive documents are stored encrypted and are opened only through short-lived links.</li>
            <li>Access to production systems is limited and administrator actions are logged.</li>
          </ul>
          <p style={p}>No online service is completely secure. If a breach affects your information we will tell you and the authorities as the law requires.</p>

          <h2 style={h2}>9. Your choices and rights</h2>
          <p style={p}>Subject to the law that applies to you (including India&apos;s Digital Personal Data Protection Act, 2023), you can ask to:</p>
          <ul style={ul}>
            <li>access the personal information we hold about you and get a copy;</li>
            <li>correct or complete it, or update it yourself in your account;</li>
            <li>delete it, or close your account;</li>
            <li>withdraw consent you gave, or object to certain uses, such as marketing messages (every marketing message has an unsubscribe option);</li>
            <li>nominate someone to exercise these rights for you, and complain to us or to the data protection authority.</li>
          </ul>
          <p style={p}>We may need to confirm who you are first, and we may keep what the law requires us to keep. If your information is in a reseller&apos;s account, we will pass your request to them.</p>

          <h2 style={h2}>10. Children</h2>
          <p style={p}>The platform is for businesses and is not directed at children under 18. We do not knowingly collect information from them. If you believe a child has given us information, contact us and we will remove it.</p>

          <h2 style={h2}>11. Changes to this policy</h2>
          <p style={p}>We may update this policy as the platform or the law changes. The date at the top shows the latest version. For significant changes we will notify account holders in the dashboard or by email.</p>

          <h2 style={h2}>12. Contact us</h2>
          <p style={p}>
            {CONTACT ? <>For privacy questions, requests or complaints, write to <a href={`mailto:${CONTACT}`} style={{ color: "var(--accent-light, var(--accent))" }}>{CONTACT}</a>. </> : null}
            Signed-in users can also send a request through the Support page in their dashboard. Please say what you want us to do and which account or page it concerns, so we can respond quickly.
          </p>
        </div>

        <div style={{ marginTop: "1.5rem", fontSize: "0.75rem", color: "var(--text-muted)", textAlign: "center" }}>© 2026 Cluvex Technologies India. All rights reserved.</div>
      </div>
    </main>
  );
}
