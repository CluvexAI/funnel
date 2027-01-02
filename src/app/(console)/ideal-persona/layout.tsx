// The two fonts of the ICP reports, the same pair the public audit report uses (app/audit/[slug]/layout.tsx).

import { Archivo_Black, Space_Grotesk } from "next/font/google";

const display = Archivo_Black({ subsets: ["latin"], weight: "400", variable: "--pa-display", display: "swap" });
const body = Space_Grotesk({ subsets: ["latin"], variable: "--pa-body", display: "swap" });

export default function IdealPersonaLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${display.variable} ${body.variable}`}>{children}</div>;
}
