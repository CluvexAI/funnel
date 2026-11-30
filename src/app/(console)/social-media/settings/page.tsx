import { SocialSettings } from "@/components/social/settings";
import { SettingsMore } from "@/components/social/settings-more";

export default function SocialSettingsPage() {
  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <SocialSettings />
      <SettingsMore />
    </div>
  );
}
