// Pieces of the badge page: the credential's heading, its check status and the check whose it is.
// Render functions and a pure helper, no hooks.
import type { BadgeVerification } from "@academy/contracts";
import type { useI18n } from "@/lib/i18n";
import { Badge, Button, Field, Input } from "@/components/ui";

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];
/** Dates in the person's language. */
type DateOf = ReturnType<typeof useI18n>["date"];

/** The parts of an Open Badges 3.0 credential the page shows. */
export interface Credential {
  name?: string;
  validFrom?: string;
  /** Certificates of required trainings: valid until the training is due again. */
  validUntil?: string;
  issuer?: { id: string; name?: string };
  credentialSubject?: {
    identifier?: { identityHash: string; salt: string }[];
    achievement?: { name?: string; description?: string; achievementType?: string };
  };
}

/** Why a credential is not valid, in words. */
export const reasonText = (t: T, r?: string) =>
  !r
    ? t("badges.reasons.other")
    : r === "expired"
      ? t("badges.reasons.expired")
      : r.includes("revoked")
        ? t("badges.reasons.revoked")
        : r.includes("not known")
          ? t("badges.reasons.unknown")
          : r.includes("signature")
            ? t("badges.reasons.signature")
            : t("badges.reasons.other");

/** The credential's heading: what was earned, from whom and when, until when, and what it is about. */
export function headElement(t: T, date: DateOf, c: Credential) {
  return (
    <div className="flex items-start gap-4">
      <div
        aria-hidden
        className="grid size-16 shrink-0 place-items-center rounded-full bg-brand-100 text-3xl dark:bg-brand-700/30"
      >
        🏅
      </div>
      <div className="space-y-1">
        <h1 className="text-xl font-semibold">{c.credentialSubject?.achievement?.name ?? c.name}</h1>
        <p className="text-sm text-slate-500">
          {c.credentialSubject?.achievement?.achievementType === "Course"
            ? t("badges.course")
            : t("badges.achievement")}{" "}
          ·{" "}
          {c.validFrom
            ? t("badges.issuedBy", {
                issuer: c.issuer?.name ?? t("badges.unknownIssuer"),
                date: date(c.validFrom, "long"),
              })
            : t("badges.issuedByNoDate", { issuer: c.issuer?.name ?? t("badges.unknownIssuer") })}
        </p>
        {c.validUntil && (
          <p className="text-sm text-slate-500">{t("badges.validUntil", { date: date(c.validUntil, "long") })}</p>
        )}
        {c.credentialSubject?.achievement?.description && (
          <p className="text-sm">{c.credentialSubject.achievement.description}</p>
        )}
      </div>
    </div>
  );
}

/** Whether the signature and revocation check passed, and why not. */
export function statusElement(t: T, v: BadgeVerification) {
  return (
    <div data-testid="badge-status" className="flex items-center gap-2 text-sm">
      {v.valid ? (
        <Badge tone="green">{t("badges.verified")}</Badge>
      ) : (
        <Badge tone="amber">{t("badges.notValid")}</Badge>
      )}
      <span className="text-slate-600 dark:text-slate-400">
        {v.valid ? t("badges.verifiedHint") : reasonText(t, v.reason)}
      </span>
    </div>
  );
}

/** What the check whose badge it is needs. */
export interface CheckOf {
  email: string;
  setEmail: (email: string) => void;
  owner: boolean | null;
  setOwner: (owner: boolean | null) => void;
  checkRecipient: () => Promise<void>;
}

/** Checking whose badge it is: an email address against the credential's hashed recipient. */
export function checkElement(t: T, { email, setEmail, owner, setOwner, checkRecipient }: CheckOf) {
  return (
    <div className="space-y-2">
      <Field label={t("badges.checkTitle")} hint={t("badges.checkHint")}>
        <div className="flex gap-2">
          <Input
            type="email"
            value={email}
            onChange={(e) => (setEmail(e.target.value), setOwner(null))}
            placeholder="name@example.com"
          />
          <Button variant="secondary" onClick={checkRecipient} disabled={!email}>
            {t("badges.check")}
          </Button>
        </div>
      </Field>
      {owner !== null && (
        <p className="text-sm" role="status">
          {owner ? `✅ ${t("badges.isOwner")}` : `❌ ${t("badges.notOwner")}`}
        </p>
      )}
    </div>
  );
}
