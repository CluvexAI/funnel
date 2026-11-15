import { notFound } from "next/navigation";
import { ResellerOfferPage } from "@/components/offers/offer-page";
import { getOfferBySlug } from "@/lib/offers/store";
import type { Metadata } from "next";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const offer = getOfferBySlug(slug);
  if (!offer) return { title: "Exclusive Reseller Offer | Cluvex" };

  return {
    title: `${offer.name} | Cluvex Reseller Special`,
    description: offer.content.subheadline || "Exclusive time-boxed reseller promotion with bonus credits and software access.",
  };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const offer = getOfferBySlug(slug);
  if (!offer) notFound();

  return <ResellerOfferPage slug={slug} />;
}
