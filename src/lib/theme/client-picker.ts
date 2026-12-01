// The dashboard "internal colour" choices a reseller can give a white-label client: the 12 launch schemes (./schemes.ts) plus the colour
// variations taken from the Lead Magnet templates (./client-schemes.ts, generated). The admin's own Branding page keeps to the 12.

import { SCHEMES, type Scheme } from "./schemes";
import { TEMPLATE_SCHEMES } from "./client-schemes";

export const CLIENT_SCHEMES: readonly Scheme[] = [...SCHEMES, ...TEMPLATE_SCHEMES];
export const clientSchemeById = (id: unknown): Scheme | undefined => CLIENT_SCHEMES.find((s) => s.id === id);
