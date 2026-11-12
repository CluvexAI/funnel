import type { CSSProperties, ReactNode } from "react";
import { accentVars, type PageState } from "./state";

/**
 * Applies the funnel's chosen accent (--accent, --accent-glow, --on-accent, borders, shadows) to everything
 * inside it. Wrap every public surface of a funnel (thank-you page, popups) so none falls back to the default pink.
 */
export function AccentScope({ state, children }: { state: PageState; children: ReactNode }) {
  return <div style={{ display: "contents", ...(accentVars(state) as CSSProperties) }}>{children}</div>;
}
