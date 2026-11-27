"use client";

// Social Media app: the first-run wizard, three steps: Company, Product details, Ideal customer profiles (the audience the AI employee writes for).
// It can be skipped, and it is opened again from Settings. Finishing or skipping saves that it was seen.

import { useState } from "react";
import type { ProductDetails } from "@/lib/social-ai/rules";
import { api } from "./api";
import { useSocial } from "./context";
import { CompanyForm, ERR, IcpManager, ProductForm } from "./strategy-audience";
import { Modal, muted } from "./ui";

export function SetupWizard({ onClose }: { onClose: () => void }) {
  const { brand } = useSocial();
  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState<Partial<ProductDetails> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const finish = async () => {
    if (!brand) return;
    setBusy(true);
    const r = await api.finishSetup(brand.id, { industry: brand.industry ?? "", location: brand.location ?? "" });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    onClose();
  };

  const titles = ["", "Company", "Product details", "Ideal customer profiles"];
  const hints = [
    "",
    "Tell us about the company. Enter your website and let the AI draft the description, then correct it.",
    "Describe what you sell: what it is, what it does and what the customer gets.",
    "An ideal customer profile describes who you want to reach. The AI can suggest some from the details you gave, or you can write your own.",
  ];
  return (
    <Modal title={`Set up Social Media · Step ${step} of 3`} onClose={() => void finish()} width={760}>
      <h3 style={{ margin: "0 0 0.3rem", fontSize: "1rem" }}>{titles[step]}</h3>
      <p style={{ ...muted, margin: "0 0 0.8rem" }}>{hints[step]}</p>
      {brand ? (
        step === 1 ? <CompanyForm brandId={brand.id} onProductDraft={setDraft} />
          : step === 2 ? <ProductForm brandId={brand.id} draft={draft} />
          : <IcpManager brandId={brand.id} />
      ) : null}
      {error ? <p role="alert" style={ERR}>{error}</p> : null}
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void finish()}>Skip for now</button>
        <div style={{ display: "flex", gap: 8 }}>
          {step > 1 ? <button type="button" className="btn-secondary" onClick={() => setStep(step - 1)}>Back</button> : null}
          {step < 3 ? <button type="button" className="btn-primary" onClick={() => setStep(step + 1)}>Next</button> : <button type="button" className="btn-primary" disabled={busy} onClick={() => void finish()}>Finish</button>}
        </div>
      </div>
    </Modal>
  );
}
