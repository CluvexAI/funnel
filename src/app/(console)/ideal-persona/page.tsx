import type { Metadata } from "next";
import { IdealPersonaApp } from "@/components/ideal-persona/ideal-persona-app";

export const metadata: Metadata = { title: "Ideal Customer Persona" };

export default function IdealPersonaPage() {
  return <IdealPersonaApp />;
}
