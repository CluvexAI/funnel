import { THEME_BOOT } from "@/components/theme/boot";
import ConsoleShell from "./console-shell";

// A server layout around the console shell, only so the saved dashboard theme can be written into the page before the first paint
// (an inline script in the HTML). Everything else lives in the shell.
export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      <ConsoleShell>{children}</ConsoleShell>
    </>
  );
}
