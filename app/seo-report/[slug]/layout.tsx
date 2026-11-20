import type { Metadata } from "next";
import { Archivo_Black, Space_Grotesk } from "next/font/google";

const display = Archivo_Black({ subsets: ["latin"], weight: "400", variable: "--pa-display", display: "swap" });
const body = Space_Grotesk({ subsets: ["latin"], variable: "--pa-body", display: "swap" });

// A private link sent to one business owner: never listed by search engines.
export const metadata: Metadata = { title: "SEO, AEO & GEO report", robots: { index: false, follow: false } };

export default function SeoReportLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${display.variable} ${body.variable}`}>{children}</div>;
}
