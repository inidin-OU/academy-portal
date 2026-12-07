"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type {
  ContractAcceptanceDocumentView,
  ContractAcceptanceView,
  ContractDocumentKey,
  TerminationContract,
} from "@academy/contracts";
import { buttonClass, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useLegalDocuments } from "@/lib/legal";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { useOperator } from "@/lib/portal";
import { Fold, Folds } from "@/components/fold";
import { stillWithdrawable, withdrawHereHref } from "@/lib/withdraw-here";

/**
 * The withdrawal button right at a purchase (Art. 11a CRD, VÕS § 56⁴ (1); ADR 0281), as visible as
 * the cancel button: it opens the signed-in form at /cancel with the contract and its reference filled
 * in. Shown only while the server says the purchase may still be withdrawn from, with until when.
 */
export function WithdrawHere({
  contract,
  reference,
  until,
}: {
  contract: TerminationContract;
  reference?: string;
  until: string | null | undefined;
}) {
  const { t, date } = useI18n();
  if (!stillWithdrawable(until)) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Link
        href={withdrawHereHref(contract, reference)}
        className={buttonClass("secondary")}
        data-testid="withdraw-here"
      >
        {t("common.withdrawContract")}
      </Link>
      <span className="text-xs text-slate-500">{t("common.withdrawContractUntil", { date: date(until, "long") })}</span>
    </span>
  );
}

/** A contract document's name: the platform's terms, the seller's terms of sale, the withdrawal information. */
export const CONTRACT_DOC_NAME: Record<ContractDocumentKey, MessageKey> = {
  terms: "common.legalDocs.terms",
  sales: "common.legalDocs.sales",
  withdrawal: "common.withdrawalInfo",
};

/** One document of a purchase: the version accepted, opened in the portal, or the seller's own link as it was. */
function AcceptedDocument({
  acceptance,
  d,
}: {
  acceptance: ContractAcceptanceView;
  d: ContractAcceptanceDocumentView;
}) {
  const { t, date } = useI18n();
  const name = t(CONTRACT_DOC_NAME[d.doc]);
  const link = "text-brand-600 underline-offset-4 hover:underline";
  if (d.source === "link" || d.source === "termly_policy") {
    return (
      <li>
        <a href={d.url!} target="_blank" rel="noopener noreferrer" className={link}>
          {t("account.contracts.accepted.linked", { doc: name })} <span aria-hidden>↗</span>
        </a>
      </li>
    );
  }
  const label = d.versionAt
    ? t("account.contracts.accepted.version", { doc: name, date: date(d.versionAt) })
    : t("account.contracts.accepted.shown", { doc: name, date: date(acceptance.acceptedAt) });
  return (
    <li>
      <Link href={`/account/contracts/${acceptance.id}/${d.doc}`} className={link}>
        {label}
      </Link>
    </li>
  );
}

/** My purchases with the versions of the texts they were made under (ADR 0286). */
function useAcceptances() {
  const { session } = useAuth();
  const errorText = useErrorText();
  const [list, setList] = useState<ContractAcceptanceView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const token = session?.token;
  useEffect(() => {
    if (!token) return;
    let live = true;
    api.contractAcceptances(token).then(
      (v) => live && setList(v.acceptances),
      (e: unknown) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [token, errorText]);
  return { list, error };
}

/** Per purchase the date and the versions of the texts it was made under (ADR 0286). */
function AcceptedVersions({ list, error }: { list: ContractAcceptanceView[] | null; error: string | null }) {
  const { t, date } = useI18n();
  return (
    <div className="space-y-2" data-testid="contract-acceptances">
      <p className="text-sm text-slate-500">{t("account.contracts.accepted.hint")}</p>
      <ErrorText error={error} />
      {list && !list.length && <p className="text-sm text-slate-500">{t("account.contracts.accepted.none")}</p>}
      {list && list.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {list.map((a) => (
            <li key={a.id} className="py-2">
              <p className="font-medium">{a.title || t(`account.contracts.accepted.kind.${a.kind}`)}</p>
              <p className="text-xs text-slate-500">
                {a.seller
                  ? t("account.contracts.accepted.boughtFrom", { date: date(a.acceptedAt), seller: a.seller })
                  : t("account.contracts.accepted.bought", { date: date(a.acceptedAt) })}
              </p>
              {a.documents.length > 0 && (
                <ul className="mt-1 space-y-0.5">
                  {a.documents.map((d) => (
                    <AcceptedDocument key={d.doc} acceptance={a} d={d} />
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The contract documents as far as they are published under Legal texts (ADR 0280, ADR 0283). */
function useContractDocLinks(withdrawal: boolean): ReactNode[] {
  const { t } = useI18n();
  const docs = useLegalDocuments();
  const link = "text-brand-600 underline-offset-4 hover:underline";
  return [
    docs?.sales && (
      <Link key="sales" href="/legal/sales" className={link}>
        {t("common.legalDocs.sales")}
      </Link>
    ),
    docs?.terms && (
      <Link key="terms" href="/legal/terms" className={link}>
        {t("common.legalDocs.terms")}
      </Link>
    ),
    withdrawal && docs?.withdrawal && (
      <Link key="withdrawal" href="/legal/withdrawal" className={link}>
        {t("common.withdrawalInfo")}
      </Link>
    ),
  ].filter(Boolean);
}

function DocLinks({ items }: { items: ReactNode[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  );
}

/** The contract documents a person or an organisation agreed to, under a heading. */
function ContractDocuments({ withdrawal }: { withdrawal: boolean }) {
  const { t } = useI18n();
  const items = useContractDocLinks(withdrawal);
  if (!items.length) return null;
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-medium">{t("account.contracts.documents")}</h3>
      <DocLinks items={items} />
    </div>
  );
}

/**
 * My account → Contracts (ADR 0229), for those who learn on their own: Premium is their contract with
 * the platform, so cancelling and withdrawing are here, not in every page's footer. Both buttons
 * stand out (VÕS § 56⁴ (1), Art. 11a CRD); the form at /cancel is used signed in only (ADR 0281).
 */
export function MyContracts() {
  const { t } = useI18n();
  // A single instance offers no Premium (ADR 0269).
  const single = useOperator().mode === "single";
  const docs = useContractDocLinks(true);
  const accepted = useAcceptances();
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("account.contracts.title")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t("account.contracts.hint")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {!single && (
          <Link href="/premium" className={buttonClass("secondary")}>
            {t("account.contracts.premium")}
          </Link>
        )}
        <Link href="/purchases" className={buttonClass("ghost")}>
          {t("nav.purchases")}
        </Link>
      </div>
      <div className="space-y-2">
        <h3 className="text-sm font-medium">{t("account.contracts.endTitle")}</h3>
        <p className="text-sm text-slate-500">{t("account.contracts.endHint")}</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/cancel" className={buttonClass("secondary")}>
            {t("common.cancelContracts")}
          </Link>
          <Link href="/cancel?type=withdrawal" className={buttonClass("secondary")}>
            {t("common.withdrawContract")}
          </Link>
        </div>
      </div>
      {/* The documents and the versions agreed to, folded with their numbers. */}
      <Folds>
        {docs.length > 0 && (
          <Fold id="documents" title={t("account.contracts.documents")} count={docs.length}>
            <DocLinks items={docs} />
          </Fold>
        )}
        <Fold
          id="accepted"
          title={t("account.contracts.accepted.title")}
          count={accepted.list?.length}
          meta={t("account.contracts.accepted.foldMeta")}
        >
          <AcceptedVersions list={accepted.list} error={accepted.error} />
        </Fold>
      </Folds>
    </Card>
  );
}

/**
 * Finances → Plan (ADR 0229): the organisation's contract with the platform. It is changed and
 * cancelled with the plan above; as a business the organisation has no consumer right of withdrawal,
 * so its members never see cancellation or withdrawal links.
 */
export function OrganisationContractCard() {
  const { t } = useI18n();
  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-semibold">{t("admin.plan.contract.title")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t("admin.plan.contract.hint")}</p>
      </div>
      <ContractDocuments withdrawal={false} />
    </Card>
  );
}
