import { connection } from "next/server";
import { notFound } from "next/navigation";
import { ResellerOfferPage } from "@/components/offers/offer-page";
import { getOfferBySlug } from "@/lib/offers/store";
import { placeholderValues, fillPlaceholders } from "@/lib/offers/content";
import type { Metadata } from "next";

// A public page whose existence depends on live data: block until it is known so a missing offer is a real 404.
export const instant = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  await connection();
  const { slug } = await params;
  const offer = getOfferBySlug(slug);
  if (!offer) return { title: "Exclusive Reseller Offer | Cluvex" };

  const values = placeholderValues({ pricing: offer.pricing, startsAt: offer.startsAt, endsAt: offer.endsAt, audience: offer.audience });
  const plain = (t: string) => fillPlaceholders(t, values).replace(/\*\*/g, "");
  return {
    title: `${offer.name} | Cluvex Reseller Special`,
    description: plain(offer.content.hero.sub) || "Exclusive time-boxed reseller promotion with bonus credits and software access.",
  };
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await params;
  const offer = getOfferBySlug(slug);
  if (!offer) notFound();

  return <ResellerOfferPage slug={slug} />;
}
