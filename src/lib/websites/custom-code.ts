// An owner's custom code is their own JavaScript. A published site also opens at /site/<name> on the console's own address, where such a script
// could call the console's APIs with the sign-in of whoever is looking. So it runs only on the site's own connected domain.

import type { FunnelDoc } from "@/components/builder/model";
import { EMPTY_TRACKING } from "@/components/builder/tracking";

export const CUSTOM_CODE_NOTICE = "Custom code runs only on your own connected domain. It does not run on the /site/ address, so connect a domain in the Domain tab to use it.";

/** The document without any custom code, for serving anywhere but the site's own domain. */
export const withoutCustomCode = (doc: FunnelDoc): FunnelDoc => ({ ...doc, tracking: EMPTY_TRACKING, pages: doc.pages.map((p) => ({ ...p, code: undefined })) });
