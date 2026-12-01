"use client";

// "Renew your reseller account": the payment window opened by the Renew Now banner and by Settings → Billing. The price is decided by the server (the
// reseller offer the admin marked for renewals, or the membership price); the reseller pays the platform (Razorpay, or the other gateways the admin
// switched on); a verified payment extends the membership from its current end. After paying the reseller is taken to the Reselling page.

import { Modal } from "@/components/pipeline/ui";
import { SubscriptionPay } from "./subscription-pay";

export function RenewMembershipModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Renew your reseller account" subtitle="Pay securely online. Your membership is extended from its current end date." onClose={onClose} width={480} avoidSidebar>
      <SubscriptionPay purpose="reseller" returnTo="reselling" renew title="Reseller membership" onPaid={() => { window.setTimeout(() => window.location.assign("/reselling"), 1800); }} />
    </Modal>
  );
}
