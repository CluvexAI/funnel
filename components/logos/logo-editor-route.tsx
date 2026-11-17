"use client";

import { useParams } from "next/navigation";
import { LogoEditor } from "./editor";

/** Reads the logo id in the browser, so the page itself needs no request data while it is prerendered. */
export function LogoEditorRoute() {
  const { id } = useParams<{ id: string }>();
  return <LogoEditor id={String(id ?? "")} />;
}
