"use client";

import Link from "next/link";
import type { OrganisationLegalLinks as LegalLinks } from "@academy/contracts";
import { OrganisationLegalLinks } from "@/components/organisation-legal";
import { useI18n } from "@/lib/i18n";

/**
 * Who the buyer contracts with and whose texts apply (ADR 0250; Art. 6, 6a Consumer Rights
 * Directive): the seller, that it sells as a business, the organisation's own texts, the Academy's
 * for using the Academy. The same on a course's and a live session's public page; `of` only changes
 * the words that name the thing sold and what a learner needs for it.
 */
export function SellerNotice({
  of,
  paid,
  seller,
  organisation,
  slug,
  legal,
  online = true,
}: {
  of: "course" | "session";
  paid: boolean;
  seller: "organisation" | "platform";
  organisation: string;
  slug: string;
  legal: LegalLinks;
  /** A session in person needs no browser; a course and an online session do. */
  online?: boolean;
}) {
  const { t } = useI18n();
  const platform = paid && seller === "platform";
  const docs = paid
    ? platform
      ? (["imprint", "privacy"] as const)
      : (["imprint", "sales", "withdrawal", "privacy"] as const)
    : (["imprint", "privacy", "terms"] as const);
  const trader =
    of === "course"
      ? platform
        ? "catalog.legal.traderPlatform"
        : "catalog.legal.trader"
      : platform
        ? "catalog.legal.traderSessionPlatform"
        : "catalog.legal.traderSession";
  const contract =
    of === "course"
      ? platform
        ? "catalog.legal.contractPlatform"
        : "catalog.legal.contract"
      : platform
        ? "catalog.legal.contractSessionPlatform"
        : "catalog.legal.contractSession";
  return (
    <div className="mt-5 space-y-2 border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-500 dark:border-slate-800">
      {paid && (
        <p className="font-semibold text-slate-700 dark:text-slate-300">
          {t(platform ? "catalog.legal.sellerPlatform" : "catalog.legal.seller", { organisation })}
        </p>
      )}
      {paid && <p>{t(trader, { organisation })}</p>}
      {paid && online && (
        <p>{t(of === "course" ? "catalog.legal.requirements" : "catalog.legal.requirementsSession")}</p>
      )}
      <p>
        {paid ? t(contract, { organisation }) : t("catalog.legal.joining", { organisation })}{" "}
        <OrganisationLegalLinks slug={slug} organisation={organisation} legal={legal} only={docs} />
        {platform && (
          <>
            {" "}
            ·{" "}
            <Link href="/legal/sales" className="font-medium text-teal-700 hover:underline">
              {t("common.legalDocs.sales")}
            </Link>{" "}
            ·{" "}
            <Link href="/withdrawal" className="font-medium text-teal-700 hover:underline">
              {t("common.legalDocs.withdrawal")}
            </Link>
          </>
        )}
      </p>
      <p>
        {t("catalog.legal.platformTexts")}{" "}
        <Link href="/legal/terms" className="hover:underline">
          {t("common.legalDocs.terms")}
        </Link>{" "}
        ·{" "}
        <Link href="/privacy" className="hover:underline">
          {t("common.legalDocs.privacy")}
        </Link>
      </p>
    </div>
  );
}
