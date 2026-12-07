"use client";
/** Cancelling or withdrawing from Pro or another contract: the form, the check step and the receipt. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { terminationContracts, type PremiumTerminationReceipt, type TerminationContract } from "@academy/contracts";
import { PublicShell, useDocumentTitle } from "@/components/catalog";
import { Button, Card, ErrorText, Field, Input, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useLegalDocuments, withdrawalHref } from "@/lib/legal";
import { useOperator } from "@/lib/portal";
import { useErrorText } from "@/lib/use-error-text";
import { contractFromQuery, prefillReference } from "@/lib/withdraw-here";

type Kind = "cancel" | "withdraw";

/** The page's title: cancelling or withdrawing. */
function titleKey(kind: Kind) {
  return kind === "cancel" ? "premium.terminate.cancelTitle" : "premium.terminate.withdrawTitle";
}

/** The intro by what is declared and whether it is about Pro or another contract. */
function introKey(kind: Kind, pro: boolean) {
  if (kind === "cancel") return pro ? "premium.terminate.cancelIntro" : "premium.terminate.cancelIntroOther";
  return pro ? "premium.terminate.withdrawIntro" : "premium.terminate.withdrawIntroOther";
}

/** An extraordinary cancellation needs a reason; otherwise the reason is optional. */
function reasonRequired(kind: Kind, form: { extraordinary: boolean }): boolean {
  return form.extraordinary && kind === "cancel";
}

/** Whether the form may go on to the check step: a required reason must not be blank. */
function isValid(kind: Kind, form: { extraordinary: boolean; reason: string }) {
  return !form.extraordinary || kind !== "cancel" || form.reason.trim();
}

/** What is declared, for the check step: an ordinary or extraordinary cancellation, or the withdrawal. */
function whatKey(kind: Kind, extraordinary: boolean) {
  if (kind !== "cancel") return "premium.terminate.kinds.withdraw";
  return extraordinary ? "premium.terminate.extraordinary" : "premium.terminate.ordinary";
}

/** The receipt of a declaration: on the page to save or print; the same goes out by email. */
function Receipt({
  receipt,
  contractName,
  reference,
  who,
}: {
  receipt: PremiumTerminationReceipt;
  contractName: string;
  reference: string;
  who: string;
}) {
  const { t, locale, formatAt } = useI18n();
  const operator = useOperator();
  const at = (iso: string, time = false) =>
    formatAt(iso, time ? { dateStyle: "long", timeStyle: "short" } : { dateStyle: "long" });
  return (
    <Card className="space-y-3 print:border-0">
      <h2 className="text-lg font-semibold">{t(`premium.terminate.done.${receipt.outcome}`)}</h2>
      <dl className="grid gap-1 text-sm sm:grid-cols-[12rem_1fr]">
        <dt className="text-slate-500">{t("premium.terminate.received")}</dt>
        <dd>{at(receipt.receivedAt, true)}</dd>
        <dt className="text-slate-500">{t("premium.terminate.contract")}</dt>
        <dd>{contractName}</dd>
        {reference && (
          <>
            <dt className="text-slate-500">{t("premium.terminate.reference")}</dt>
            <dd className="break-words">{reference}</dd>
          </>
        )}
        {who && (
          <>
            <dt className="text-slate-500">{t("premium.terminate.account")}</dt>
            <dd>{who}</dd>
          </>
        )}
        {receipt.effectiveAt && (
          <>
            <dt className="text-slate-500">
              {t(receipt.outcome === "withdrawn" ? "premium.terminate.endedOn" : "premium.terminate.endsOn")}
            </dt>
            <dd>{at(receipt.effectiveAt)}</dd>
          </>
        )}
        {receipt.refundedCents > 0 && receipt.currency && (
          <>
            <dt className="text-slate-500">{t("premium.terminate.refund")}</dt>
            <dd>
              {new Intl.NumberFormat(locale, { style: "currency", currency: receipt.currency.toUpperCase() }).format(
                receipt.refundedCents / 100,
              )}
            </dd>
          </>
        )}
      </dl>
      {receipt.review && <p className="text-sm">{t("premium.terminate.review")}</p>}
      <p className="text-sm text-slate-500">
        {t(receipt.outcome === "not_found" ? "premium.terminate.notFoundHint" : "premium.terminate.mailed", {
          email: operator.email ?? operator.company ?? operator.product,
        })}
      </p>
      <Button variant="secondary" className="print:hidden" onClick={() => window.print()}>
        {t("premium.terminate.print")}
      </Button>
    </Card>
  );
}

/**
 * Cancelling or withdrawing from one of the account's own contracts (ADR 0092, 0277, 0281): the
 * cancellation button of § 312k BGB and the withdrawal function of Art. 11a CRD, signed in. The person
 * names the contract: Pro, a purchase from an organisation, or a course on request or point pack. A
 * confirmation page follows the button; after sending, the receipt shows here and goes out by email.
 * Like every page of the portal it needs a session (ADR 0282): signed out it sends to the sign-in.
 */
export function PremiumTerminatePage() {
  const { t } = useI18n();
  const withdrawalAt = withdrawalHref(useLegalDocuments());
  const operator = useOperator();
  const { session, ready } = useAuth();
  const router = useRouter();
  const errorText = useErrorText();
  // A single instance sells neither Pro nor courses on request (ADR 0269).
  const single = operator.mode === "single";
  const offered = terminationContracts.filter((c) => !single || c === "organisation");
  const [kind, setKind] = useState<Kind>("cancel");
  const [contract, setContract] = useState<TerminationContract>(single ? "organisation" : "premium");
  const [form, setForm] = useState({ extraordinary: false, reason: "", reference: "" });
  const [step, setStep] = useState<"form" | "confirm">("form");
  const [receipt, setReceipt] = useState<PremiumTerminationReceipt | null>(null),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("type") === "withdrawal") setKind("withdraw");
    const c = contractFromQuery(q.get("contract"));
    if (c && (!single || c === "organisation")) setContract(c);
    // From the withdrawal button at a purchase: which one, so the person need not type it. Only a short
    // plain string; the server decides which of the account's own contracts it is about.
    const reference = prefillReference(q.get("reference"));
    if (reference) setForm((f) => (f.reference ? f : { ...f, reference }));
  }, [single]);
  useDocumentTitle(t(titleKey(kind)));
  useEffect(() => {
    if (ready && !session)
      router.replace(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }, [ready, session, router]);
  const pro = contract === "premium";
  const reference = pro ? "" : form.reference;
  const send = async () => {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      setReceipt(
        await api.premium.terminate(session.token, {
          kind,
          contract,
          reference,
          reason: form.reason,
          extraordinary: kind === "cancel" && form.extraordinary,
        }),
      );
    } catch (e) {
      setError(errorText(e));
      setStep("form");
    } finally {
      setBusy(false);
    }
  };
  const contractName = t(`premium.terminate.contracts.${contract}`);
  const who = session ? `${session.user.name} · ${session.user.email}` : "";
  const valid = isValid(kind, form);
  return (
    <PublicShell homeHref="/">
      <article className="mx-auto max-w-2xl space-y-6 px-4 py-12 sm:px-6">
        <h1 className="text-3xl font-bold tracking-tight text-brand-600">{t(titleKey(kind))}</h1>
        {!ready || !session ? (
          <p className="text-slate-500">{t("common.loading")}</p>
        ) : receipt ? (
          <Receipt receipt={receipt} contractName={contractName} reference={reference} who={who} />
        ) : step === "form" ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) setStep("confirm");
            }}
          >
            <div className="flex flex-wrap gap-3 text-sm" role="radiogroup">
              {(["cancel", "withdraw"] as const).map((k) => (
                <label key={k} className="flex items-center gap-2">
                  <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
                  {t(`premium.terminate.kinds.${k}`)}
                </label>
              ))}
            </div>
            {offered.length > 1 && (
              <fieldset className="space-y-2 text-sm">
                <legend className="font-medium">{t("premium.terminate.contractLabel")}</legend>
                {offered.map((c) => (
                  <label key={c} className="flex items-start gap-2">
                    <input
                      type="radio"
                      name="contract"
                      className="mt-1"
                      checked={contract === c}
                      onChange={() => setContract(c)}
                    />
                    {t(`premium.terminate.contracts.${c}`)}
                  </label>
                ))}
              </fieldset>
            )}
            <p className="text-sm text-slate-600">{t(introKey(kind, pro))}</p>
            <Field label={t("premium.terminate.account")}>
              <Input readOnly value={who} />
            </Field>
            {!pro && (
              <Field label={t("premium.terminate.reference")} hint={t("premium.terminate.referenceHint")}>
                <Input
                  maxLength={500}
                  value={form.reference}
                  onChange={(e) => setForm({ ...form, reference: e.target.value })}
                />
              </Field>
            )}
            {kind === "cancel" && (
              <fieldset className="space-y-2 text-sm">
                <legend className="font-medium">{t("premium.terminate.type")}</legend>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="type"
                    checked={!form.extraordinary}
                    onChange={() => setForm({ ...form, extraordinary: false })}
                  />
                  {t("premium.terminate.ordinary")}
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="type"
                    checked={form.extraordinary}
                    onChange={() => setForm({ ...form, extraordinary: true })}
                  />
                  {t("premium.terminate.extraordinary")}
                </label>
                <p className="text-slate-500">{t("premium.terminate.when")}</p>
              </fieldset>
            )}
            {(kind === "withdraw" || form.extraordinary) && (
              <Field
                label={t(
                  reasonRequired(kind, form) ? "premium.terminate.reasonRequired" : "premium.terminate.reasonOptional",
                )}
              >
                <Textarea
                  maxLength={2000}
                  required={reasonRequired(kind, form)}
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                />
              </Field>
            )}
            <Button disabled={!valid}>{t("premium.terminate.next")}</Button>
            <p className="text-xs text-slate-500">
              {t("premium.terminate.ticket")}{" "}
              <Link className="underline" href="/help/tickets/new">
                {t("premium.terminate.openTicket")}
              </Link>
              {withdrawalAt && (
                <>
                  {" "}
                  ·{" "}
                  <a className="underline" href={withdrawalAt}>
                    {t("premium.terminate.withdrawalInfo")}
                  </a>
                </>
              )}
            </p>
          </form>
        ) : (
          <Card className="space-y-4">
            <h2 className="font-semibold">{t("premium.terminate.check")}</h2>
            <dl className="grid gap-1 text-sm sm:grid-cols-[12rem_1fr]">
              <dt className="text-slate-500">{t("premium.terminate.what")}</dt>
              <dd>{t(whatKey(kind, form.extraordinary))}</dd>
              <dt className="text-slate-500">{t("premium.terminate.contract")}</dt>
              <dd>{contractName}</dd>
              {reference && (
                <>
                  <dt className="text-slate-500">{t("premium.terminate.reference")}</dt>
                  <dd className="break-words">{reference}</dd>
                </>
              )}
              <dt className="text-slate-500">{t("premium.terminate.account")}</dt>
              <dd>{who}</dd>
              {kind === "cancel" && (
                <>
                  <dt className="text-slate-500">{t("premium.terminate.whenLabel")}</dt>
                  <dd>{t("premium.terminate.next_possible")}</dd>
                </>
              )}
              {form.reason && (
                <>
                  <dt className="text-slate-500">{t("premium.terminate.reasonOptional")}</dt>
                  <dd className="whitespace-pre-wrap break-words">{form.reason}</dd>
                </>
              )}
            </dl>
            <ErrorText error={error} />
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={() => void send()}>
                {t(kind === "cancel" ? "premium.terminate.confirmCancel" : "premium.terminate.confirmWithdraw")}
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => setStep("form")}>
                {t("premium.terminate.back")}
              </Button>
            </div>
          </Card>
        )}
      </article>
    </PublicShell>
  );
}
