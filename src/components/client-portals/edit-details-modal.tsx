"use client";

// Client Portals — edit-details modal (the card's "Edit" link): client contact,
// business identity and address fields.

import { useState } from "react";
import { Field, Modal, toast } from "@/components/pipeline/ui";
import { patchPortal } from "./api";
import type { PortalCard } from "@/lib/client-portals/types";

export function EditDetailsModal({
  card,
  onClose,
  onSaved,
}: {
  card: PortalCard;
  onClose: () => void;
  onSaved: (next: PortalCard) => void;
}) {
  const [form, setForm] = useState({
    firstName: card.contact.ownerName.split(" ")[0] ?? "",
    lastName: card.contact.ownerName.split(" ").slice(1).join(" "),
    email: card.contact.email,
    businessName: card.businessName,
    niche: card.niche,
    phone: card.contact.phone,
    website: card.contact.website,
    address: card.address.address,
    city: card.address.city,
    state: card.address.state,
    country: card.address.country,
    zip: card.address.zip,
    includeSampleData: card.includeSampleData,
    accountType: card.accountType,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await patchPortal(card.id, form);
      toast("Portal details updated.", "success");
      onSaved(res.portal);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      id="edit-portal-modal"
      title={`Edit — ${card.businessName}`}
      subtitle="Company details & client contact"
      onClose={onClose}
      width={620}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" id="edit-portal-save" className="btn-primary" disabled={saving} onClick={save}>
            {saving ? "Saving…" : "Save changes"}
          </button>
        </>
      }
    >
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
        <Field label="Client first name">
          <input className="input" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
        </Field>
        <Field label="Client last name">
          <input className="input" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
        </Field>
      </div>
      <Field label="Client email">
        <input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
      </Field>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
        <Field label="Business name">
          <input className="input" value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} />
        </Field>
        <Field label="Niche">
          <input className="input" value={form.niche} onChange={(e) => setForm({ ...form, niche: e.target.value })} />
        </Field>
        <Field label="Phone">
          <input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </Field>
        <Field label="Website">
          <input className="input" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
        </Field>
      </div>
      <Field label="Address">
        <input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
      </Field>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.6rem" }}>
        <Field label="City">
          <input className="input" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
        </Field>
        <Field label="State">
          <input className="input" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} />
        </Field>
        <Field label="ZIP">
          <input className="input" value={form.zip} onChange={(e) => setForm({ ...form, zip: e.target.value })} />
        </Field>
      </div>
      {error ? <div style={{ fontSize: "0.75rem", color: "#F87171" }}>{error}</div> : null}
    </Modal>
  );
}
