import { Suspense } from "react";
import { Archivo_Black, Space_Grotesk } from "next/font/google";
import { SeoShell } from "@/components/seo-geo/seo-shell";

// The report uses the same display and body fonts as the public Local Fame Audit.
const display = Archivo_Black({ subsets: ["latin"], weight: "400", variable: "--pa-display", display: "swap" });
const body = Space_Grotesk({ subsets: ["latin"], variable: "--pa-body", display: "swap" });

// Every page of the tool sits inside the workspace frame (project switcher and side menu).
export default function SeoGeoLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${display.variable} ${body.variable}`}>
      <Suspense fallback={null}><SeoShell>{children}</SeoShell></Suspense>
    </div>
  );
}
