// Safety net: no test may write into the real `.data` folder. A suite that saves AI Meeting demos without choosing its own file
// (AI_MEETING_DEMOS_PATH) once filled the owner's demo list with "Webzy / example.com" test demos.
// Suites that set their own path still win; ones that save many demos should set a fresh one per test (see attach-show.test.ts).
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.AI_MEETING_DEMOS_PATH ||= path.join(mkdtempSync(path.join(os.tmpdir(), "cluvex-test-demos-")), "demos.json");
// Same for agent notifications: any suite that queues an approval or ends a long task now notifies the admins, and must not fill the real inbox.
process.env.AGENT_NOTIFICATIONS_PATH ||= path.join(mkdtempSync(path.join(os.tmpdir(), "cluvex-test-notify-")), "agent-notifications.json");
// And conversations with agents.
process.env.AGENT_CONVERSATIONS_PATH ||= path.join(mkdtempSync(path.join(os.tmpdir(), "cluvex-test-convo-")), "agent-conversations.json");
// Websites, funnels and their leads: a suite that restores its env too early once added test funnels to the owner's list.
const scratch = mkdtempSync(path.join(os.tmpdir(), "cluvex-test-sites-"));
for (const [k, f] of [["WEBSITES_STORE_PATH", "sites"], ["WEBSITE_FUNNELS_STORE_PATH", "funnels"], ["CRM_STORE_PATH", "crm"], ["CRM_INBOX_PATH", "inbox"], ["SLUG_REGISTRY_PATH", "slugs"], ["LINK_IN_BIO_HOSTS_PATH", "hosts"]])
  process.env[k] ||= path.join(scratch, `${f}.json`);
