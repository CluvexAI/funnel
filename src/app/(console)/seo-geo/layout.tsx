import { Archivo_Black, Space_Grotesk } from "next/font/google";

// The report uses the same display and body fonts as the public Local Fame Audit.
const display = Archivo_Black({ subsets: ["latin"], weight: "400", variable: "--pa-display", display: "swap" });
const body = Space_Grotesk({ subsets: ["latin"], variable: "--pa-body", display: "swap" });

export default function SeoGeoLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${display.variable} ${body.variable}`}>{children}</div>;
}
