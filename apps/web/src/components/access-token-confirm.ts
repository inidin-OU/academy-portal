/**
 * How a person can confirm making an access token (ADR 0371): with their password, a second-step code, or a
 * passkey on this device. Read from the account; `access-tokens.tsx` shows the matching fields.
 */
import type { AccountInfo } from "@academy/contracts";
import { passkeysSupported } from "@/lib/passkeys";

/** The ways to confirm open to this account: password, TOTP code, and a passkey (only where the browser can). */
export function confirmWays(account: AccountInfo | null) {
  return {
    hasPassword: !!account?.hasPassword,
    hasCode: !!account?.twoFactor.totp,
    hasPasskey: !!account && account.passkeys.length > 0 && passkeysSupported(),
  };
}
