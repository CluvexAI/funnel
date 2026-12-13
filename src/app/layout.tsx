import type { Metadata } from "next";
import { Suspense } from "react";
import { Inter, Playfair_Display } from "next/font/google";
import "./globals.css";
import { TouchCapture } from "@/components/funnel/touch-capture";
import { DialogHost } from "@/components/ui/dialogs";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

// Display serif for storefront category headings (Store Studio preview + shop).
const playfair = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-playfair",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Cluvex Digital Solutions — Business Suite",
  description:
    "White-label SaaS reseller console — Lead Magnets, Pipeline CRM, Analytics, Automation, and AI Ads under your brand.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${playfair.variable}`} data-accent="pink" data-scroll-behavior="smooth" suppressHydrationWarning>
      {/* Browser extensions (e.g. ColorZilla's cz-shortcut-listen) add attributes to <body> before React loads. */}
      <body suppressHydrationWarning>
        {children}
        <DialogHost />
        <Suspense fallback={null}>
          <TouchCapture />
        </Suspense>
      </body>
    </html>
  );
}
