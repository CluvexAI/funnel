import type { Metadata } from "next";
import Link from "next/link";

// /terms: the platform's public Terms and Conditions. Public: no sign-in needed.

export const metadata: Metadata = {
  title: "Terms and Conditions | Cluvex Funnel",
  description: "The rules for using Cluvex Funnel: accounts, plans and credits, the reseller programme, acceptable use, your content, AI features and our responsibilities.",
};

const UPDATED = "14 December 2026";
const CONTACT = process.env.NEXT_PUBLIC_PRIVACY_EMAIL?.trim() || "info@cluvex.in";

const h2: React.CSSProperties = { fontSize: "1.05rem", fontWeight: 800, color: "var(--text-primary)", margin: "2rem 0 0.6rem" };
const p: React.CSSProperties = { margin: "0 0 0.85rem" };
const ul: React.CSSProperties = { margin: "0 0 0.85rem", paddingLeft: "1.25rem", display: "grid", gap: "0.4rem" };
const strong: React.CSSProperties = { color: "var(--text-primary)" };
const link: React.CSSProperties = { color: "var(--accent-light, var(--accent))" };

export default function TermsPage() {
  return (
    <main style={{ minHeight: "100vh", background: "var(--bg-base)" }}>
      <div style={{ maxWidth: 780, margin: "0 auto", padding: "2.5rem 1.25rem 4rem" }}>
        <Link href="/" style={{ fontSize: "0.8rem", ...link }}>← Back to Cluvex Funnel</Link>
        <h1 style={{ fontSize: "1.9rem", fontWeight: 800, color: "var(--text-primary)", margin: "1rem 0 0.35rem" }}>Terms and Conditions</h1>
        <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>Last updated {UPDATED}</div>

        <div className="card" style={{ padding: "1.5rem 1.6rem", marginTop: "1.25rem", fontSize: "0.88rem", color: "var(--text-secondary)", lineHeight: 1.8 }}>
          <p style={p}>
            These terms are the agreement between you and Cluvex Technologies India (&quot;Cluvex&quot;, &quot;we&quot;, &quot;us&quot;) for the Cluvex Funnel platform: our website, the reseller and admin dashboards, the
            tools in them, and the training and content we provide (together, the &quot;Service&quot;). By creating an account, paying, or using the Service you agree to these terms. If you do
            not agree, do not use it. They apply together with our <Link href="/privacy" style={link}>Privacy Policy</Link>, <Link href="/disclaimer" style={link}>Disclaimer</Link> and <Link href="/refund" style={link}>No Refund Policy</Link>.
          </p>

          <h2 style={h2}>1. Who can use the Service</h2>
          <ul style={ul}>
            <li>You must be at least 18 and able to enter a binding contract. If you sign up for a company, you confirm you may bind it.</li>
            <li>The Service is for business use. You must give true, current information and keep it up to date.</li>
            <li>You must follow the laws that apply to you, including laws on advertising, consumer protection, privacy, messaging and tax.</li>
          </ul>

          <h2 style={h2}>2. Your account</h2>
          <p style={p}>
            You are responsible for everything done through your account. Keep your password and verification codes private, use the two-step verification we offer, and tell us at once if you think
            someone else has got in. Do not share a login between people, and do not let anyone else resell or use your access. We may ask you to verify your identity or documents before we open,
            unlock or pay out on an account.
          </p>

          <h2 style={h2}>3. Plans, credits and payment</h2>
          <ul style={ul}>
            <li>Plans, prices, included tools, limits and credit costs are shown when you buy and in your dashboard. We may change them for future periods; we will not change a period you have already paid for.</li>
            <li>Subscriptions renew automatically at the end of each period until you cancel before the renewal date.</li>
            <li>Credits pay for usage-based tools such as AI generation and messaging. They are not money, cannot be exchanged for cash, and may expire or be adjusted as stated when you buy them.</li>
            <li>You authorise us and our payment providers to charge the payment method you give. Prices exclude taxes unless shown otherwise, and you are responsible for any taxes that apply.</li>
            <li>All payments are non-refundable except as set out in our <Link href="/refund" style={link}>No Refund Policy</Link>.</li>
            <li>If a payment fails, we may limit or suspend access until it is paid.</li>
          </ul>

          <h2 style={h2}>4. The reseller programme</h2>
          <p style={p}>
            If you join as a reseller you may promote and resell the Service and use it to serve your own clients, under the programme rules shown in your dashboard.
          </p>
          <ul style={ul}>
            <li>Commissions, bonuses and rankings are worked out from recorded, paid sales under the rules at the time. They can change for future sales, and can be reduced or withheld for refunds, chargebacks, failed payments, fraud or breach of these terms.</li>
            <li>You work for yourself. You are not our employee, agent or partner, and you cannot make promises or sign anything for us.</li>
            <li>You must describe the Service and what it can do truthfully. Do not promise or imply guaranteed income, jobs, results or approvals, and do not misuse our name or logos.</li>
            <li>You are responsible for your own taxes, licences and the agreements you make with your clients and recruits.</li>
          </ul>

          <h2 style={h2}>5. Acceptable use</h2>
          <p style={p}>You must not use the Service to, or allow anyone else to:</p>
          <ul style={ul}>
            <li>break the law, or publish anything unlawful, defamatory, hateful, harassing, sexually exploitative or that puts anyone at risk;</li>
            <li>send spam or messages to people who have not agreed to receive them, or break messaging, e-mail or telemarketing rules;</li>
            <li>run misleading, deceptive or prohibited ads or pages, including false testimonials, fake income claims, or content that breaks the rules of the ad or social platform it appears on;</li>
            <li>infringe anyone&apos;s copyright, trademark, privacy or other rights, or use someone&apos;s name, image or voice without permission;</li>
            <li>collect or use people&apos;s personal information without a lawful basis, or ask for sensitive data you have no need for;</li>
            <li>upload malware, probe or attack the Service, bypass limits, credits, security or access controls, or scrape or copy it at scale;</li>
            <li>resell, sublicense or share the Service in a way our rules do not allow, or use it to build a competing product;</li>
            <li>use the AI tools to produce content that is illegal or that you have no right to create.</li>
          </ul>

          <h2 style={h2}>6. Your content and your customers&apos; data</h2>
          <p style={p}>
            You keep ownership of the content you upload or create with the Service (&quot;Your Content&quot;). You give us a limited licence to host, copy, display, process and transmit it only as needed to run
            the Service for you and to meet our legal duties. You promise that you have the rights to Your Content and that it follows these terms.
          </p>
          <p style={p}>
            For leads, customers and visitors whose information you collect through the Service, you decide why and how it is used and we process it for you. You must have a lawful basis and give the notices
            and get the consents the law requires, and keep your own privacy notice on your pages. See our <Link href="/privacy" style={link}>Privacy Policy</Link> for how we handle information.
          </p>

          <h2 style={h2}>7. AI features</h2>
          <p style={p}>
            AI tools produce content from what you provide, and the output can be wrong or similar to existing material. You are responsible for checking it and for how you use it. As between you
            and us, you may use the output you generate under your plan for your business, subject to these terms and the terms of the AI providers behind each tool. We do not promise that any output
            is accurate, unique or free of third-party rights.
          </p>

          <h2 style={h2}>8. Third-party services</h2>
          <p style={p}>
            The Service works with services we do not run, such as ad networks, payment providers, messaging services and AI providers. Their terms and policies apply when you use them, you may need your own
            accounts with them, and we are not responsible for their actions, changes or outages. See the <Link href="/disclaimer" style={link}>Disclaimer</Link>.
          </p>

          <h2 style={h2}>9. Our property</h2>
          <p style={p}>
            The Service, its software, designs, text, graphics, trademarks and logos belong to Cluvex or our licensors and are protected by law. We give you a limited, non-exclusive, non-transferable
            right to use the Service for your business while your account is in good standing. You may not copy, modify, reverse engineer or resell it except as the law or the programme rules allow.
            If you send us ideas or feedback, we may use them without owing you anything.
          </p>

          <h2 style={h2}>10. Suspension and ending</h2>
          <p style={p}>
            You can stop using the Service and close your account at any time, subject to the payment terms above. We may suspend or end your access, remove content or withhold payouts if you break these
            terms, if a payment is overdue or disputed, if we suspect fraud or abuse, if a platform or a law requires it, or to protect others or the Service. Where we reasonably can, we will tell you why.
            When an account ends, your right to use the Service stops, amounts owed remain due, and the parts of these terms that by their nature should continue (payment, ownership, liability, disputes) continue.
            Export what you need before closing; we may delete your data after a reasonable period.
          </p>

          <h2 style={h2}>11. No warranties</h2>
          <p style={p}>
            The Service is provided &quot;as is&quot; and &quot;as available&quot;. To the fullest extent the law allows, we do not give any warranty that it will be uninterrupted, error-free, secure from every
            threat, or suited to a particular purpose, and we do not guarantee any income, leads, sales, rankings or other result.
          </p>

          <h2 style={h2}>12. Limit of our liability</h2>
          <p style={p}>
            To the fullest extent the law allows, Cluvex and its owners, staff and partners are not liable for any indirect, incidental, special or consequential loss, or for loss of income, profit, business,
            data or goodwill, arising from the Service. Our total liability for any claim relating to the Service is limited to the amount you paid us for the Service in the three months before the event that caused
            the claim. Nothing in these terms limits a liability that cannot be limited by law.
          </p>

          <h2 style={h2}>13. Indemnity</h2>
          <p style={p}>
            You will cover us for losses, claims and costs (including reasonable legal fees) that come from Your Content, your use of the Service in breach of these terms or the law, your dealings with your
            clients and customers, or your infringement of someone&apos;s rights.
          </p>

          <h2 style={h2}>14. Governing law and disputes</h2>
          <p style={p}>
            These terms are governed by the laws of India. Please contact us first at the address below so we can try to settle a dispute informally. If we cannot, the courts of India have jurisdiction, as
            the law allows. Nothing here limits any consumer right you have that cannot be waived.
          </p>

          <h2 style={h2}>15. Changes to these terms</h2>
          <p style={p}>
            We may update these terms as the Service and the law change. The date at the top shows the latest version. For material changes we will tell you in the dashboard or by e-mail. If you keep using
            the Service after a change takes effect, you accept the new terms; if you do not agree, stop using it and close your account.
          </p>

          <h2 style={h2}>16. General</h2>
          <p style={p}>
            These terms, with the policies linked above, are the whole agreement between you and us about the Service. If part of them is found unenforceable, the rest still applies. If we do not enforce a term, we
            have not given it up. You may not transfer your rights under these terms without our written consent; we may transfer ours as part of a sale or restructuring of our business. We are not liable for failures
            caused by events beyond our reasonable control.
          </p>

          <h2 style={h2}>17. Contact us</h2>
          <p style={p}>
            Questions about these terms: <a href={`mailto:${CONTACT}`} style={link}>{CONTACT}</a>, or the Support page in your dashboard.
          </p>
        </div>

        <div style={{ marginTop: "1.5rem", fontSize: "0.75rem", color: "var(--text-muted)", textAlign: "center" }}>© 2026 Cluvex Technologies India. All rights reserved.</div>
      </div>
    </main>
  );
}
