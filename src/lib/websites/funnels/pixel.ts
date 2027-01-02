// A funnel's Facebook Pixel ID is a setting, and the public page loads Meta's own code for it. It used to be written into the website's
// custom code, which is removed on /site/ addresses; that marked block is still read so IDs saved that way keep working.

const BLOCK = /\n?<!-- cluvex-pixel -->[\s\S]*?<!-- \/cluvex-pixel -->/g;

export const isPixelId = (v: string): boolean => /^\d{5,20}$/.test(v);

/** The ID in the old marked block, or "". */
export const pixelIdOf = (header: string): string => header.match(/<!-- cluvex-pixel -->[\s\S]*?fbq\('init', '(\d+)'\)/)?.[1] ?? "";

/** The site's head code without the old block, so the same pixel is not loaded twice. */
export const stripPixelBlock = (header: string): string => header.replace(BLOCK, "");
