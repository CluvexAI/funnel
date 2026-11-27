import { Bebas_Neue, JetBrains_Mono, Space_Grotesk } from "next/font/google";

// The three faces of the offer page (a condensed display face, a geometric heading face and a mono label face), loaded for this route only so no other page gets heavier.
const display = Bebas_Neue({ subsets: ["latin"], weight: "400", variable: "--font-bebas", display: "swap" });
const heading = Space_Grotesk({ subsets: ["latin"], variable: "--font-grotesk", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jbmono", display: "swap" });

export default function OfferLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${display.variable} ${heading.variable} ${mono.variable}`}>{children}</div>;
}
