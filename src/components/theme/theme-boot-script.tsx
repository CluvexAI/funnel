"use client";

import { useServerInsertedHTML } from "next/navigation";
import { THEME_BOOT } from "./boot";

/**
 * Puts the theme boot script into the server HTML, ahead of the first paint, without it being part of the React tree.
 * A <script> rendered inside a component logs "Encountered a script tag while rendering React component" whenever the page
 * is rendered on the client (a soft navigation or a refresh). Inserted this way it exists only in the document HTML.
 */
export function ThemeBootScript() {
  useServerInsertedHTML(() => <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />);
  return null;
}
