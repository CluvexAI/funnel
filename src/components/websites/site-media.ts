// The pictures and videos a website's pages point at.

import { childrenOf, type AnyNode, type FunnelDoc } from "@/components/builder/model";

const flatten = (nodes: AnyNode[]): AnyNode[] => nodes.flatMap((n) => [n, ...flatten(childrenOf(n))]);
/** Every hosted picture or video address the site's elements point at (built-in placeholders are left out). */
export function siteFiles(doc: FunnelDoc): string[] {
  const found = doc.pages
    .flatMap((p) => flatten([...p.tree, ...p.popups.flatMap((x) => x.tree)]))
    .flatMap((n) => ("props" in n ? Object.values(n.props) : []))
    .flatMap((v) => (Array.isArray(v) ? v : [v]))
    .flatMap((v) => (typeof v === "string" ? v.split("|").map((x) => x.trim()) : []))
    .filter((v) => /^(https?:\/\/|\/)[^\s]+\.(png|jpe?g|gif|webp|svg|avif|mp4|webm)(\?[^\s]*)?$/i.test(v));
  return [...new Set(found)];
}
