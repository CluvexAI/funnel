import type { Metadata } from "next";
import Link from "next/link";

// /refund: the platform's public No Refund Policy. Public: no sign-in needed.

export const metadata: Metadata = {
  title: "No Refund Policy | Cluvex Funnel",
  description: "Cluvex Funnel purchases, plans and credits are non-refundable. Read what this covers, the few exceptions, and how to contact us about a billing problem.",
};

const UPDATED = "14 December 2026";
const CONTACT = process.env.NEXT_PUBLIC_PRIVACY_EMAIL?.trim() || "info@cluvex.in";

const h2: React.CSSProperties = { fontSize: "1.05rem", fontWeight: 800, color: "var(--text-primary)", margin: "2rem 0 0.6rem" };
const p: React.CSSProperties = { margin: "0 0 0.85rem" };
const ul: React.CSSProperties = { margin: "0 0 0.85rem", paddingLeft: "1.25rem", display: "grid", gap: "0.4rem" };
const strong: React.CSSProperties = { color: "var(--text-primary)" };
const link: React.CSSProperties = { color: "var(--accent-light, var(--accent))" };

export default function RefundPage() {
  return (
    <main style={{ minHeight: "100vh", background: "var(--bg-base)" }}>
      <div style={{ maxWidth: 780, margin: "0 auto", padding: "2.5rem 1.25rem 4rem" }}>
        <Link href="/" style={{ fontSize: "0.8rem", ...link }}>← Back to Cluvex Funnel</Link>
        <h1 style={{ fontSize: "1.9rem", fontWeight: 800, color: "var(--text-primary)", margin: "1rem 0 0.35rem" }}>No Refund Policy</h1>
        <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>Last updated {UPDATED}</div>

        <div className="card" style={{ padding: "1.5rem 1.6rem", marginTop: "1.25rem", fontSize: "0.88rem", color: "var(--text-secondary)", lineHeight: 1.8 }}>
          <div role="note" style={{ padding: "0.9rem 1rem", marginBottom: "1.1rem", border: "1px solid var(--border)", borderRadius: 12, background: "var(--bg-panel, transparent)", color: "var(--text-primary)", fontWeight: 600 }}>
            All payments made to Cluvex Funnel are final and non-refundable. Please read this page before you buy.
          </div>

          <p style={p}>
            This policy applies to everything you buy directly from Cluvex Funnel (&quot;we&quot;, &quot;us&quot;): reseller programme and platform plans, subscriptions and renewals, credits and credit
            bundles, add-ons, software access, training, and any other product or service sold through our website or dashboards. By paying, you agree to it.
            It should be read with our <Link href="/disclaimer" style={link}>Disclaimer</Link> and <Link href="/privacy" style={link}>Privacy Policy</Link>.
          </p>

          <h2 style={h2}>1. Why purchases are non-refundable</h2>
          <p style={p}>
            What we sell is digital. Access to the software, the tools and the training starts as soon as your payment is confirmed, our costs for hosting, AI generation, messaging and
            support begin straight away, and a digital product cannot be returned once it has been used or opened. For these reasons we do not offer refunds, cancellations with a refund, or
            money-back guarantees, whether or not you have used the service.
          </p>

          <h2 style={h2}>2. What is not refunded</h2>
          <ul style={ul}>
            <li><strong style={strong}>Plans and subscriptions,</strong> including the first payment, renewals and upgrades, for any period that has started.</li>
            <li><strong style={strong}>Credits and credit bundles,</strong> used or unused. Credits have no cash value and cannot be exchanged for money.</li>
            <li><strong style={strong}>Add-ons, software access and training</strong> once access has been given.</li>
            <li><strong style={strong}>Change of mind,</strong> not using the service, not finding the time, or buying by mistake.</li>
            <li><strong style={strong}>Results you hoped for,</strong> such as income, clients, leads, sales or ad performance. We do not guarantee results (see the Disclaimer).</li>
            <li><strong style={strong}>Problems caused outside our platform,</strong> such as an ad account being restricted, a third-party service changing or ending, or your own device, internet or settings.</li>
            <li><strong style={strong}>Account closure</strong> that follows a breach of our terms.</li>
          </ul>

          <h2 style={h2}>3. Cancelling</h2>
          <p style={p}>
            You can stop a subscription from renewing at any time by cancelling before the renewal date. You keep access until the end of the period you already paid for. Cancelling stops
            future charges; it does not return money already paid. A free trial that ends turns into a paid plan only if the account is set up that way, and the first paid period is not refunded.
          </p>

          <h2 style={h2}>4. The exceptions</h2>
          <p style={p}>We will look at a request and, if it is genuine, put the payment right (by refund, credit or correction) only in these cases:</p>
          <ul style={ul}>
            <li><strong style={strong}>A duplicate or wrong charge:</strong> you were charged twice for the same thing, or charged an amount different from the one you agreed to.</li>
            <li><strong style={strong}>A payment that did not give you what you paid for:</strong> you paid but your plan, credits or access were never delivered and we could not fix it within a reasonable time.</li>
            <li><strong style={strong}>An unauthorised payment</strong> that you report promptly.</li>
            <li><strong style={strong}>Where the law requires it.</strong> Nothing here removes a right you have under the law that applies to you.</li>
          </ul>
          <p style={p}>
            To raise one of these, write to us within <strong style={strong}>7 days</strong> of the payment with your account email, the date and amount, the payment reference and what went wrong. Approved refunds go back to the
            original payment method and can take 5 to 10 working days to appear, depending on your bank or the payment provider.
          </p>

          <h2 style={h2}>5. Chargebacks and disputes</h2>
          <p style={p}>
            Please contact us before disputing a payment with your bank or card company; most billing problems can be fixed quickly. If a payment is disputed without contacting us, we may
            suspend the account while we respond to the dispute, and we will give the payment provider the records of your purchase and use of the service.
          </p>

          <h2 style={h2}>6. Payments to your own clients and stores</h2>
          <p style={p}>
            If you sell products, courses, bookings or services to your own customers through the platform, those sales are between you and your customer. Each reseller sets and publishes their own
            refund terms for what they sell, and is responsible for honouring them. This page does not apply to those sales, and we do not issue refunds for them on your behalf unless the law requires it.
          </p>

          <h2 style={h2}>7. Changes to this policy</h2>
          <p style={p}>
            We may update this policy. The version in force when you pay is the one that applies to that payment. The date at the top shows the latest version.
          </p>

          <h2 style={h2}>8. Contact us</h2>
          <p style={p}>
            For a billing problem or a question about this policy, write to <a href={`mailto:${CONTACT}`} style={link}>{CONTACT}</a>, or use the Support page in your dashboard.
          </p>
        </div>

        <div style={{ marginTop: "1.5rem", fontSize: "0.75rem", color: "var(--text-muted)", textAlign: "center" }}>© 2026 Cluvex Technologies India. All rights reserved.</div>
      </div>
    </main>
  );
}
