// The industries the Logo Maker knows: which icon groups suit them, starter keywords, the tone their wording and fonts lean to, and
// palettes that usually fit. All of it only ranks and suggests: the reseller can pick anything.

import type { StyleTag } from "./fonts";

export type Tone = "friendly" | "professional" | "bold" | "luxury";
export const TONES: readonly Tone[] = ["friendly", "professional", "bold", "luxury"];

export interface Industry { name: string; groups: string[]; keywords: string[]; tone: Tone; palettes: string[]; styles: StyleTag[] }

export const INDUSTRIES: readonly Industry[] = [
  { name: "Digital Marketing", groups: ["marketing", "business", "tech"], keywords: ["growth", "leads", "brand", "ads", "social", "results"], tone: "bold", palettes: ["sunset", "royal", "violet", "neon"], styles: ["minimal", "bold"] },
  { name: "SaaS & Technology", groups: ["tech", "business"], keywords: ["software", "cloud", "data", "smart", "automation", "app"], tone: "professional", palettes: ["royal", "indigo", "midnight", "sky"], styles: ["minimal"] },
  { name: "Education & Coaching", groups: ["education", "community"], keywords: ["learn", "coach", "grow", "skills", "mentor", "success"], tone: "friendly", palettes: ["ocean", "amber", "forest", "royal"], styles: ["elegant", "organic"] },
  { name: "Real Estate", groups: ["realestate", "business"], keywords: ["home", "property", "key", "living", "estate", "city"], tone: "professional", palettes: ["gold-navy", "royal", "slate", "terracotta"], styles: ["elegant"] },
  { name: "Restaurant & Food", groups: ["food"], keywords: ["fresh", "taste", "kitchen", "grill", "cafe", "bakery"], tone: "friendly", palettes: ["ember", "sunset", "amber", "forest"], styles: ["organic", "elegant"] },
  { name: "Fitness & Gym", groups: ["fitness"], keywords: ["strong", "fit", "train", "energy", "power", "health"], tone: "bold", palettes: ["neon", "ember", "charcoal", "sunset"], styles: ["bold", "minimal"] },
  { name: "Salon & Beauty", groups: ["beauty"], keywords: ["beauty", "style", "glow", "hair", "skin", "luxe"], tone: "luxury", palettes: ["rose", "noir", "berry", "gold-navy"], styles: ["elegant", "organic"] },
  { name: "Clinic & Health", groups: ["health"], keywords: ["care", "health", "heal", "wellness", "family", "trust"], tone: "professional", palettes: ["sky", "mint", "ocean", "teal-coral"], styles: ["minimal", "elegant"] },
  { name: "Retail & Fashion", groups: ["retail", "beauty"], keywords: ["style", "shop", "trend", "wear", "boutique", "collection"], tone: "friendly", palettes: ["rose", "violet", "mono", "teal-coral"], styles: ["elegant", "minimal"] },
  { name: "Travel & Hospitality", groups: ["travel", "nature"], keywords: ["travel", "stay", "explore", "journey", "resort", "adventure"], tone: "friendly", palettes: ["teal-coral", "ocean", "sunset", "sand"], styles: ["elegant", "organic"] },
  { name: "Construction & Home Services", groups: ["construction", "realestate"], keywords: ["build", "repair", "home", "quality", "tools", "pro"], tone: "bold", palettes: ["amber", "slate", "ember", "forest"], styles: ["bold", "elegant"] },
  { name: "Automobile", groups: ["auto"], keywords: ["drive", "motor", "speed", "service", "garage", "wheels"], tone: "bold", palettes: ["crimson", "charcoal", "royal", "sunset"], styles: ["bold", "minimal"] },
  { name: "Legal", groups: ["legal", "business"], keywords: ["justice", "law", "trust", "counsel", "rights", "advocate"], tone: "luxury", palettes: ["gold-navy", "slate", "crimson", "royal"], styles: ["elegant"] },
  { name: "Finance & Accounting", groups: ["business"], keywords: ["wealth", "capital", "invest", "secure", "tax", "advisor"], tone: "professional", palettes: ["gold-navy", "royal", "forest", "slate"], styles: ["elegant", "minimal"] },
  { name: "Photography & Creative", groups: ["creative"], keywords: ["studio", "frame", "art", "design", "lens", "story"], tone: "luxury", palettes: ["noir", "mono", "violet", "teal-coral"], styles: ["elegant", "minimal"] },
  { name: "Non-profit & Community", groups: ["community", "nature"], keywords: ["community", "hope", "help", "together", "care", "future"], tone: "friendly", palettes: ["forest", "ocean", "amber", "rose"], styles: ["organic", "elegant"] },
  { name: "Pets & Animals", groups: ["pets", "nature"], keywords: ["pets", "paw", "care", "grooming", "vet", "friends"], tone: "friendly", palettes: ["teal-coral", "sunset", "forest", "violet"], styles: ["organic"] },
  { name: "Cleaning Services", groups: ["cleaning"], keywords: ["clean", "fresh", "shine", "spotless", "care", "home"], tone: "friendly", palettes: ["sky", "mint", "ocean", "lime"], styles: ["minimal", "organic"] },
  { name: "Music & Entertainment", groups: ["music", "creative"], keywords: ["music", "sound", "live", "beats", "stage", "events"], tone: "bold", palettes: ["neon", "violet", "crimson", "midnight"], styles: ["bold", "organic"] },
  { name: "Other", groups: ["general", "business"], keywords: ["quality", "service", "local", "trusted", "simple", "modern"], tone: "professional", palettes: ["ocean", "forest", "sunset", "slate"], styles: ["minimal", "elegant"] },
];

export const industryByName = (n: string): Industry => INDUSTRIES.find((i) => i.name === n) ?? INDUSTRIES[INDUSTRIES.length - 1];
