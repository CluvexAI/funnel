// Rebuilds the Link in Bio custom-domain host index from every workspace's pages. Normally not needed (the index keeps itself in step and
// builds itself when missing); run it after restoring a backup or editing pages by hand.
//   npm run bio:hosts
// STOP the app first: it keeps a live copy of these documents and would write it back over this.

import { rebuildHostIndex } from "../src/lib/link-in-bio/domain";

console.log(`Indexed ${rebuildHostIndex()} custom domain(s).`);
