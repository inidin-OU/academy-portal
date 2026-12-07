import type { LikenessKind, LikenessProvider } from "@academy/contracts";
import type { Keyring } from "../crypto/keyring.js";
import type { Tx } from "../db/client.js";
import { queueDeletion } from "../integrations/provider-deletions.js";
import { LIKENESS_FIELDS } from "../modules/integrations/likeness-routes.js";
import { markRevokedVideos } from "./likeness.js";

/**
 * A member erased (GDPR Art. 17) who is the person shown in a consent of the register, by the e-mail
 * recorded with it (ADR 0315): their consent ends with them. It is revoked, the videos showing them
 * are hidden from learners, and their avatars and voices are deleted at the providers as far as
 * these allow. Runs inside the erasure's transaction. Returns how many consents it ended.
 */
export async function endLikenessOfErased(tx: Tx, keyring: Keyring, tenantId: string, email: string): Promise<number> {
  const wanted = email.trim().toLowerCase();
  if (!wanted || wanted.endsWith(".invalid")) return 0;
  const given = await tx<{ id: string; subjectEmail: string }[]>`
    select id, subject_email from likeness_consents where revoked_at is null and subject_email is not null`;
  let ended = 0;
  for (const c of given) {
    const recorded = await keyring.decryptOr(tx, tenantId, LIKENESS_FIELDS.email, c.subjectEmail, "");
    if (recorded.trim().toLowerCase() !== wanted) continue;
    await tx`
      update likeness_consents set revoked_at = now(), revoked_by = null,
        revoke_reason = ${await keyring.encrypt(tx, tenantId, LIKENESS_FIELDS.reason, "The person's account was erased.")}
      where id = ${c.id}`;
    const items = await tx<{ provider: LikenessProvider; kind: LikenessKind; externalId: string; label: string }[]>`
      update likeness_consent_items set active = false where consent_id = ${c.id} returning provider, kind, external_id, label`;
    for (const i of items) {
      if (i.provider === "library") continue;
      await queueDeletion(tx, {
        tenantId,
        provider: i.provider,
        kind: i.kind,
        externalId: i.externalId,
        label: i.label,
        reason: "person_erased",
      });
    }
    ended++;
  }
  if (ended) await markRevokedVideos(tx);
  return ended;
}
