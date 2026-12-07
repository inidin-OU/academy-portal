"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { contractDocumentKeys, type ContractDocumentKey, type ContractDocumentTextView } from "@academy/contracts";
import { Card, ErrorText } from "@/components/ui";
import { CONTRACT_DOC_NAME } from "@/components/contracts";
import { api, ApiRequestError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * One contract text exactly as it applied to one of the person's purchases (ADR 0286): the stored
 * Termly text or the snapshot of the operator's own text, signed in and only for the account it
 * belongs to. An organisation's own text is its link, as it was at the purchase.
 */
export default function AcceptedDocumentPage() {
  const { id, doc } = useParams<{ id: string; doc: string }>();
  const { t, date } = useI18n();
  const { session } = useAuth();
  const errorText = useErrorText();
  const [view, setView] = useState<ContractDocumentTextView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const token = session?.token;
  const known = (contractDocumentKeys as readonly string[]).includes(doc);
  useEffect(() => {
    if (!token || !known) return;
    api
      .contractAcceptanceDocument(token, id, doc as ContractDocumentKey)
      .then(setView, (e: unknown) =>
        setError(
          e instanceof ApiRequestError && e.status === 404 ? t("account.contracts.accepted.notFound") : errorText(e),
        ),
      );
  }, [token, id, doc, known, t, errorText]);
  const back = (
    <Link href="/account#contracts" className="text-sm text-brand-600 hover:underline">
      ← {t("account.contracts.accepted.back")}
    </Link>
  );
  if (!known)
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        {back}
        <ErrorText error={t("account.contracts.accepted.notFound")} />
      </div>
    );
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {back}
      <ErrorText error={error} />
      {!view && !error && <p className="text-sm text-slate-500">{t("common.loading")}</p>}
      {view && (
        <Card className="space-y-4">
          <div>
            <h1 className="text-2xl font-semibold">{t(CONTRACT_DOC_NAME[view.doc])}</h1>
            <p className="mt-1 text-sm text-slate-500">
              {t("account.contracts.accepted.acceptedOn", {
                title: view.title || t(CONTRACT_DOC_NAME[view.doc]),
                date: date(view.acceptedAt),
              })}
              {view.versionAt && <> · {t("account.contracts.accepted.versionOf", { date: date(view.versionAt) })}</>}
            </p>
          </div>
          {view.html !== null ? (
            <>
              <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {t(
                  view.source === "termly_text"
                    ? "account.contracts.accepted.termly"
                    : "account.contracts.accepted.own",
                )}
              </p>
              {/* Kept as stored: a Termly text the console cleaned to plain structure, or the operator's own text made and cleaned by the console. */}
              <div
                lang={view.language ?? undefined}
                className="legal-text"
                dangerouslySetInnerHTML={{ __html: view.html }}
              />
              {view.contentHash && (
                <p className="break-all border-t border-slate-200 pt-3 text-xs text-slate-500">
                  {t("account.contracts.accepted.hash", { hash: view.contentHash })}
                </p>
              )}
            </>
          ) : (
            view.url && (
              <p className="text-sm">
                {t("account.contracts.accepted.external")}{" "}
                <a
                  href={view.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all text-brand-600 underline"
                >
                  {view.url}
                </a>
              </p>
            )
          )}
        </Card>
      )}
    </div>
  );
}
