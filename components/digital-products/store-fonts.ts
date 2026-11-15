// The typefaces a seller can pick for their public store (Storefront tab → Font). Loaded through next/font, like the app's own fonts.
import { Playfair_Display, Poppins, Space_Grotesk } from "next/font/google";
import type { StoreFont } from "@/lib/digital-products/shared";

const poppins = Poppins({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], display: "swap" });
const grotesk = Space_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700"], display: "swap" });
const serif = Playfair_Display({ subsets: ["latin"], weight: ["400", "600", "700", "800"], display: "swap" });

export const STORE_FONT_CLASS: Record<StoreFont, string> = { poppins: poppins.className, grotesk: grotesk.className, serif: serif.className };
