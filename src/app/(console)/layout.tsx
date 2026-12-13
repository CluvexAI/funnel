import { ThemeBootScript } from "@/components/theme/theme-boot-script";
import ConsoleShell from "./console-shell";

// A server layout around the console shell, only so the saved dashboard theme can be written into the page before the first paint
// (an inline script put into the HTML, see ThemeBootScript). Everything else lives in the shell.
export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ThemeBootScript />
      <ConsoleShell>{children}</ConsoleShell>
    </>
  );
}
