import type { Metadata } from "next";
import { SocialShell } from "@/components/social/shell";

export const metadata: Metadata = { title: "Social Media" };

// Social Media: the frame (brand switcher, tabs, Socials, New Post) around every tab.
export default function SocialMediaLayout({ children }: { children: React.ReactNode }) {
  return <SocialShell>{children}</SocialShell>;
}
