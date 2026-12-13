// AI Meeting live demos: the saved password of a demo account is encrypted at rest (AES-256-GCM, like the other stored secrets) and is only
// ever decrypted on the server, at the moment the demo browser types it. Server only.
import { makeCipher } from "@/lib/security/secrets";

const cipher = makeCipher("cluvex-demo-logins-v1", ["PORTAL_ENC_KEY", "TOKEN_ENC_KEY"]);
export const sealPassword = (plain: string): string => cipher.encrypt(plain);
export function openPassword(sealed: string): string | null {
  try { return cipher.decrypt(sealed); } catch { return null; }
}
