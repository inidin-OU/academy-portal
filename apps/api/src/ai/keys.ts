import type { Keyring } from "../crypto/keyring.js";
import type { PlatformKms } from "../crypto/kms.js";
import type { Tx } from "../db/client.js";
import type { AiScope } from "./scope-tables.js";

/** The keyring's label for connection keys: where the first ones came from, so moved keys still open. */
export const AI_KEY_FIELD = "integration_settings.api_key";

/** Keys at rest: an organisation's under its own key, the platform's sealed with the platform key. */
export class AiKeys {
  /** Organisations' keys need the keyring, the platform's the platform key; a side may be left out where it isn't used. */
  constructor(private readonly deps: { keyring?: Keyring; kms?: PlatformKms }) {}

  private get kms(): PlatformKms {
    if (!this.deps.kms) throw new Error("the platform's AI keys need the platform key");
    return this.deps.kms;
  }

  private get keyring(): Keyring {
    if (!this.deps.keyring) throw new Error("an organisation's AI keys need its keyring");
    return this.deps.keyring;
  }

  async seal(tx: Tx, scope: AiScope, plain: string): Promise<string> {
    return scope
      ? this.keyring.encrypt(tx, scope, AI_KEY_FIELD, plain)
      : this.kms.sealConsoleSecret(plain).toString("base64");
  }

  async open(tx: Tx, scope: AiScope, stored: string): Promise<string> {
    return scope
      ? this.keyring.decrypt(tx, scope, AI_KEY_FIELD, stored)
      : this.kms.openSecret(Buffer.from(stored, "base64"));
  }
}
