import type { Metadata } from "next";
import { LogosHome } from "@/components/logos/logos-home";

export const metadata: Metadata = { title: "Logo Maker" };

// My Logos: the list, with Create logo.
export default function LogoMakerPage() {
  return <LogosHome />;
}
