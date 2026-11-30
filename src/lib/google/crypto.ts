// Google sign-in — encryption at rest (AES-256-GCM, key derived from TOKEN_ENC_KEY). Implementation and the
// fail-closed production rule live in lib/security/secrets.ts.

import { makeCipher } from "@/lib/security/secrets";

const cipher = makeCipher("cluvex-google-token-v1", ["TOKEN_ENC_KEY"]);

/** Returns "iv:tag:ciphertext", all base64. */
export const encrypt = cipher.encrypt;
export const decrypt = cipher.decrypt;
export const randomToken = cipher.randomToken;
