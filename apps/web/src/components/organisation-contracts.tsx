"use client";
/** Admin → contracts with the platform: the organisation terms and the DPA, their versions and acceptance. */
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ContractKind, ContractState, DpaSection, OrganisationContractsView } from "@academy/contracts";
import { api } from "@/lib/api";
import { adminHref } from "@/lib/admin-parts";
import { contractFormOf, refreshContractForm, type ContractForm } from "@/lib/contract-draft";
import { PillTabs, useSubTab } from "@/components/tabs";
import { useI18n } from "@/lib/i18n";
import { useOperator } from "@/lib/portal";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { ContractDetailsPart } from "@/components/organisation/contract-details";
import { ContractDataPart } from "@/components/organisation/contract-data";

/** A contract that waits for acceptance: its current version is not the one accepted, and nothing is still open. */
const due = (c: ContractState) => c.accepted?.version !== c.version && c.openPoints.length === 0;

/** The contracts page's parts, one at a time (#contracts/details …). */
const CONTRACT_PARTS = ["contracts", "details", "data"] as const;

/**
 * Admin → Organisation → Contracts (ADR 0257, 0260): the Terms for Organisations and the data
 * processing agreement with the operator (ADR 0269). Filled in from what the Academy knows; the organisation
 * completes the details once, a global administrator accepts each contract, and each accepted
 * version can be downloaded as a PDF.
 */
export function OrganisationContractsPanel({ token }: { token: string }) {
  const { t } = useI18n();
  const operator = useOperator();
  const errorText = useErrorText();
  const [view, setView] = useState<OrganisationContractsView | null>(null);
  const [form, setForm] = useState<ContractForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [part, setPart] = useSubTab(CONTRACT_PARTS);

  const show = (v: OrganisationContractsView) => {
    setView(v);
    setForm(contractFormOf(v.details));
  };
  // The export poll: new export state, but details typed meanwhile stay (refreshContractForm).
  const refresh = (v: OrganisationContractsView) => {
    setView(v);
    setForm((f) => refreshContractForm(f, v.details));
  };
  useEffect(() => {
    api.organisationContracts(token).then(show, (e: unknown) => setError(errorText(e)));
  }, [token, errorText]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!view || !form) return error ? <ErrorText error={error} /> : null;

  return (
    <div className="max-w-4xl space-y-6">
      <Card className="space-y-2">
        <h2 className="font-semibold">{t("admin.contracts.title")}</h2>
        <p className="text-sm text-slate-500">
          {t("admin.contracts.hint", { operator: view.provider.legalName || operator.product })}
        </p>
      </Card>
      <PillTabs
        tabs={CONTRACT_PARTS.map((id) => ({ id, label: t(`admin.contracts.parts.${id}`) }))}
        value={part}
        onChange={setPart}
        label={t("admin.contracts.title")}
      />

      {part === "contracts" && (
        <>
          {!view.saved && (
            <p className="flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
              {t("admin.contracts.detailsFirst")}
              <Button type="button" variant="secondary" onClick={() => setPart("details")}>
                {t("admin.contracts.parts.details")}
              </Button>
            </p>
          )}
          {view.restrictions.length > 0 && <RestrictionsCard view={view} />}
          {view.contracts.map((c) => (
            <ContractCard key={c.kind} token={token} contract={c} view={view} busy={busy} run={run} onChange={show} />
          ))}
        </>
      )}

      {part === "details" && (
        <ContractDetailsPart token={token} view={view} form={form} setForm={setForm} onSaved={show} />
      )}

      {part === "data" && (
        <ContractDataPart token={token} view={view} busy={busy} run={run} onChange={show} onPoll={refresh} />
      )}
      <ErrorText error={error} />
    </div>
  );
}

/** The contract's state: the current version accepted, a new version to accept, or not accepted yet. */
function statusKey(c: ContractState, current: boolean) {
  if (current) return "admin.contracts.status.accepted";
  return c.accepted ? "admin.contracts.status.newVersion" : "admin.contracts.status.open";
}

/** The notice of a coming version, worded for the terms or for the data processing agreement. */
function noticeKey(c: ContractState) {
  return c.kind === "terms" ? "admin.contracts.noticeTerms" : "admin.contracts.noticeDpa";
}

/** One contract (terms or DPA): its state, the accepted version, a coming version's notice, download and accept. */
function ContractCard({
  token,
  contract: c,
  view,
  busy,
  run,
  onChange,
}: {
  token: string;
  contract: ContractState;
  view: OrganisationContractsView;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  onChange: (v: OrganisationContractsView) => void;
}) {
  const { t, dateTime, date } = useI18n();
  const operator = useOperator();
  const [authorised, setAuthorised] = useState(false);
  // Who accepted, in the reader's language when the parts are known; else as stored.
  const signerText = (a: NonNullable<ContractState["accepted"]>) =>
    a.signedBy
      ? t(a.signedBy.atSignup ? "admin.contracts.signerAtSignup" : "admin.contracts.signerAccepted", {
          who: a.signedBy.who,
          email: a.signedBy.email,
        })
      : a.signer;
  const [business, setBusiness] = useState(false);
  const current = c.accepted?.version === c.version;
  const ready = c.openPoints.length === 0;
  const name = t(`admin.contracts.kinds.${c.kind}.title`);
  const file = (version: string, draft = false) =>
    `${c.kind === "terms" ? "terms-for-organisations" : "data-processing-agreement"}-${version}${draft ? "-draft" : ""}.pdf`;
  return (
    <Card className="space-y-3" data-testid={`contract-${c.kind}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{name}</h3>
          <p className="mt-0.5 text-sm text-slate-500">
            {t(`admin.contracts.kinds.${c.kind}.hint`, { operator: view.provider.legalName || operator.product })}
          </p>
        </div>
        <Badge tone={current ? "green" : "amber"}>{t(statusKey(c, current))}</Badge>
      </div>
      {c.accepted && (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t("admin.contracts.acceptedLine", {
            version: c.accepted.version,
            date: dateTime(c.accepted.acceptedAt),
            signer: signerText(c.accepted),
          })}
        </p>
      )}
      {!ready && (
        <p
          role="status"
          className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"
        >
          {t("admin.contracts.notReady")}
        </p>
      )}
      {!current && c.notice && (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t(noticeKey(c), {
            sent: date(c.notice.sentAt),
            effective: date(c.notice.effectiveAt),
          })}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        {c.accepted && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() =>
              void run(() => api.contractPdf(token, c.kind, c.accepted!.version, file(c.accepted!.version)))
            }
          >
            {t("admin.contracts.downloadAccepted", { version: c.accepted.version })}
          </Button>
        )}
        {!current && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void run(() => api.contractPdf(token, c.kind, null, file(c.version, true)))}
          >
            {t("admin.contracts.downloadDraft")}
          </Button>
        )}
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-medium">
          {t("admin.contracts.preview", { contract: name, version: c.version })}
        </summary>
        <p className="mt-2 text-xs text-slate-500">{t("admin.contracts.previewHint")}</p>
        <AgreementText sections={c.sections} />
      </details>
      {!current &&
        (view.canAccept ? (
          <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            {c.kind === "terms" && (
              <label className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={business}
                  onChange={(e) => setBusiness(e.target.checked)}
                />
                <span>{t("admin.contracts.business", { organisation: view.organisation.legalName })}</span>
              </label>
            )}
            <label className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={authorised}
                onChange={(e) => setAuthorised(e.target.checked)}
              />
              <span>
                {t("admin.contracts.authorised", {
                  contract: name,
                  organisation: view.organisation.legalName,
                  version: c.version,
                })}
              </span>
            </label>
            {!view.saved && <p className="text-sm text-amber-700">{t("admin.contracts.saveFirst")}</p>}
            <Button
              disabled={busy || !authorised || (c.kind === "terms" && !business) || !view.saved || !ready}
              onClick={() => void run(async () => onChange(await api.acceptContract(token, c.kind, c.version)))}
            >
              {t("admin.contracts.accept", { contract: name })}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-slate-500">{t("admin.contracts.onlyGlobalAdmin")}</p>
        ))}
    </Card>
  );
}

/** What the platform restricted, with its reasons and the way to respond (Terms § 12, 15). */
function RestrictionsCard({ view }: { view: OrganisationContractsView }) {
  const { t, date } = useI18n();
  return (
    <Card className="space-y-3 border-amber-300 dark:border-amber-800" data-testid="contract-restrictions">
      <h3 className="font-semibold">{t("admin.contracts.restrictions.title")}</h3>
      {view.restrictions.map((r) => (
        <div key={r.id} className="space-y-1 text-sm">
          <p className="font-medium">
            {t(`admin.contracts.restrictions.kinds.${r.kind}`)} ·{" "}
            {t("admin.contracts.restrictions.from", { date: date(r.effectiveAt) })}
          </p>
          <p>
            <span className="text-slate-500">{t("admin.contracts.restrictions.facts")}:</span> {r.facts}
          </p>
          <p>
            <span className="text-slate-500">{t("admin.contracts.restrictions.rule")}:</span> {r.rule}
          </p>
        </div>
      ))}
      <Link
        href="/help/tickets/new?category=complaint"
        className="text-sm font-semibold text-brand-600 hover:underline"
      >
        {t("admin.contracts.restrictions.complain")}
      </Link>
    </Card>
  );
}

/** On the other pages of the administration: the contracts that wait for acceptance, with the way there. */
export function ContractsNotice({ token }: { token: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<ContractKind[]>([]);
  useEffect(() => {
    let live = true;
    api.organisationContracts(token).then(
      (v) => live && setOpen(v.contracts.filter(due).map((c) => c.kind)),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [token]);
  if (!open.length) return null;
  return (
    <p
      role="status"
      className="max-w-4xl rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"
      data-testid="contracts-notice"
    >
      {t("admin.contracts.notice", { contracts: open.map((k) => t(`admin.contracts.kinds.${k}.title`)).join(", ") })}{" "}
      <Link href={`${adminHref("organisation")}#contracts`} className="font-semibold underline">
        {t("admin.contracts.open")}
      </Link>
    </p>
  );
}

/** A contract as the PDF shows it: titles, paragraphs, lists and tables. */
export function AgreementText({ sections }: { sections: DpaSection[] }) {
  return (
    <div className="mt-4 space-y-5 text-sm leading-relaxed text-slate-700 dark:text-slate-300" lang="en">
      {sections.map((s) => (
        <section key={s.title} className="space-y-2">
          <h4 className="font-semibold text-slate-900 dark:text-slate-100">{s.title}</h4>
          {s.items.map((item, i) =>
            item.kind === "p" ? (
              <p key={i}>{item.text}</p>
            ) : item.kind === "list" ? (
              <ul key={i} className="list-disc space-y-1 pl-5">
                {item.items.map((li) => (
                  <li key={li}>{li}</li>
                ))}
              </ul>
            ) : (
              <div key={i} className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr>
                      {item.head.map((h) => (
                        <th key={h} className="border border-slate-200 px-2 py-1 text-left dark:border-slate-700">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {item.rows.map((r, k) => (
                      <tr key={k}>
                        {r.map((cell, j) => (
                          <td
                            key={j}
                            className="border border-slate-200 px-2 py-1 align-top whitespace-pre-line dark:border-slate-700"
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ),
          )}
        </section>
      ))}
    </div>
  );
}
