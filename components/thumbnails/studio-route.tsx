"use client";

import { useParams } from "next/navigation";
import { ThumbnailStudio } from "./studio";

/** Reads the project id in the browser, so the page itself needs no request data while it is prerendered. */
export function ThumbnailStudioRoute() {
  const { id } = useParams<{ id: string }>();
  return <ThumbnailStudio id={String(id ?? "")} />;
}
