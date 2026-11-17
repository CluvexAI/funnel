"use client";

import { renderSvg } from "@/lib/logos/render-svg";
import { iconByKey } from "@/lib/logos/icons";
import type { LogoSpec } from "@/lib/logos/types";

/** A logo drawn from its spec. The markup comes from renderSvg (escaped text, vetted icon shapes), never from user HTML. */
export function LogoView({ spec, previewBg, className, label }: { spec: LogoSpec; previewBg?: string; className?: string; label?: string }) {
  return <div className={className} role="img" aria-label={label ?? "Logo"} dangerouslySetInnerHTML={{ __html: renderSvg(spec, { previewBg, responsive: true, title: label }) }} />;
}

/** One library icon in the current text colour (picker tiles). Two-tone icons show their body in `tone` (the Cluvex orange by default). */
export function IconGlyph({ iconKey, size = 28, tone = "#F36D2E" }: { iconKey: string; size?: number; tone?: string }) {
  const icon = iconByKey(iconKey);
  if (!icon) return null;
  if (icon.duo) return <svg width={size} height={size} viewBox="0 0 256 256" aria-hidden><path d={icon.duo.tone} fill={tone} opacity="0.9" /><path d={icon.duo.main} fill="currentColor" /></svg>;
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden dangerouslySetInnerHTML={{ __html: icon.markup }} />;
}
