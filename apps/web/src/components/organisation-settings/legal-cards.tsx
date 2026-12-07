"use client";

/** The legal part of the organisation profile: its legal documents, and its seat with the withdrawal confirmations. */
import {
  ORGANISATION_LEGAL_DOCUMENTS,
  withdrawalConfirmationsRequired,
  type OrganisationLegalDocument,
  type OrganisationProfile,
} from "@academy/contracts";
import { Badge, Card, Field, Input } from "@/components/ui";
import { Fold, Folds } from "@/components/fold";
import { Explain } from "@/components/steps";
import { useI18n } from "@/lib/i18n";
import { seatOf, type Draft, type SetDraft } from "./common";
import { LegalDocumentField } from "./legal-document-field";

/**
 * The organisation's legal documents, one fold each, with the warnings for what selling publicly
 * still needs (`missingForSales`) and for a missing privacy notice.
 */
export function LegalCard({
  org,
  draft,
  set,
  missingForSales,
}: {
  org: OrganisationProfile;
  draft: Draft;
  set: SetDraft;
  missingForSales: readonly OrganisationLegalDocument[];
}) {
  const { t } = useI18n();
  return (
    <Card className="space-y-4">
      <div className="space-y-1.5">
        <h2 className="font-semibold">{t("admin.organisation.legal.title")}</h2>
        <Explain text={t("admin.organisation.legal.hint")} />
        <Fold title={t("admin.organisation.legal.howTitle")} tone="muted">
          <p className="text-sm text-slate-500" data-testid="legal-where">
            {t("admin.organisation.legal.where")}
          </p>
          <p className="text-sm text-slate-500">{t("admin.organisation.legal.platform")}</p>
          <p className="text-sm text-slate-500">{t("admin.organisation.legal.selling")}</p>
        </Fold>
      </div>
      {missingForSales.length > 0 && (
        <p
          role="status"
          className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"
        >
          {t("admin.organisation.legal.missing", {
            documents: missingForSales.map((d) => t(`admin.organisation.legal.docs.${d}`)).join(", "),
          })}
        </p>
      )}
      {!org.legal.privacy && !missingForSales.includes("privacy") && (
        <p
          role="status"
          className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"
          data-testid="privacy-notice-missing"
        >
          {t("admin.organisation.legal.privacyMissing")}
        </p>
      )}
      <Folds>
        {ORGANISATION_LEGAL_DOCUMENTS.map((k) => {
          const v = draft.legal[k];
          const filled = (v.kind === "text" ? v.markdown : v.value).trim().length > 0;
          return (
            <Fold
              key={k}
              id={`legal-${k}`}
              title={t(`admin.organisation.legal.docs.${k}`)}
              meta={filled ? t(`admin.organisation.legal.kinds.${v.kind}`) : t("admin.organisation.legal.notSet")}
              aside={
                missingForSales.includes(k) ? (
                  <Badge tone="amber">{t("admin.organisation.legal.neededForSales")}</Badge>
                ) : filled ? (
                  <Badge tone="green">{t("admin.organisation.legal.set")}</Badge>
                ) : undefined
              }
            >
              <LegalDocumentField
                doc={k}
                value={v}
                onChange={(next) => set({ legal: { ...draft.legal, [k]: next } })}
              />
            </Fold>
          );
        })}
      </Folds>
      {ORGANISATION_LEGAL_DOCUMENTS.some((k) => org.legal[k]) && (
        <a
          className="text-sm font-medium text-brand-600 hover:underline"
          href={`/o/${org.slug}/legal`}
          target="_blank"
          rel="noopener"
        >
          {t("admin.organisation.legal.view")} →
        </a>
      )}
    </Card>
  );
}

/**
 * The organisation's seat and the two withdrawal confirmations (ADR 0285): the switch is locked on
 * while the seat that counts is in the EU/EEA or not known.
 */
export function WithdrawalCard({ draft, set }: { draft: Draft; set: SetDraft }) {
  const { t } = useI18n();
  return (
    <Card className="space-y-4">
      <div className="space-y-1.5">
        <h2 className="font-semibold">{t("admin.organisation.withdrawal.title")}</h2>
        <p className="text-sm text-slate-500">{t("admin.organisation.withdrawal.hint")}</p>
      </div>
      <Field
        label={t("admin.organisation.withdrawal.seat")}
        hint={
          draft.sellerCountry
            ? t("admin.organisation.withdrawal.seatHint", { country: draft.sellerCountry })
            : t("admin.organisation.withdrawal.seatHintNone")
        }
      >
        <Input
          maxLength={2}
          pattern="[A-Za-z]{2}"
          autoComplete="country"
          className="w-24 uppercase"
          value={draft.seatCountry}
          onChange={(e) => set({ seatCountry: e.target.value.toUpperCase().slice(0, 2) })}
          data-testid="seat-country"
        />
      </Field>
      {(() => {
        const required = withdrawalConfirmationsRequired(seatOf(draft));
        return (
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-brand-600"
              checked={required || draft.withdrawalConfirmations}
              disabled={required}
              onChange={(e) => set({ withdrawalConfirmations: e.target.checked })}
              data-testid="withdrawal-confirmations-switch"
            />
            <span>
              {t("admin.organisation.withdrawal.confirmations")}
              <span className="block text-xs text-slate-500">
                {t(required ? "admin.organisation.withdrawal.required" : "admin.organisation.withdrawal.optional")}
              </span>
            </span>
          </label>
        );
      })()}
    </Card>
  );
}
