"use client";
/**
 * The window with one piece of evidence: its details, the proof file, approving or rejecting it with a reason,
 * crediting it to a round, and its history. Its own part so the evidence page keeps the state; this only shows it
 * and calls back.
 */
import Link from "next/link";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import type { EvidenceEvent, EvidenceOptions, ExternalEvidence } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { api, saveBlob } from "@/lib/api";
import { Button, Field, Select, Textarea } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { Fold } from "@/components/fold";

/** A piece of evidence as opened: the evidence and what happened to it. */
export type EvidenceDetailView = { evidence: ExternalEvidence; events: EvidenceEvent[] };

/** The detail window; every action goes through `perform` and reloads the list with `refresh`. */
export function EvidenceDetail({
  token,
  selected,
  setSelected,
  options,
  view,
  busy,
  perform,
  refresh,
  reason,
  setReason,
  recordId,
  setRecordId,
  date,
}: {
  token: string;
  selected: EvidenceDetailView;
  setSelected: Dispatch<SetStateAction<EvidenceDetailView | null>>;
  options: EvidenceOptions | null;
  view: ReactNode;
  busy: boolean;
  perform: (fn: () => Promise<string | void>) => void;
  refresh: () => Promise<void>;
  reason: string;
  setReason: (reason: string) => void;
  recordId: string;
  setRecordId: (recordId: string) => void;
  /** A calendar date as written, in the reader's language. */
  date: (value: string) => string;
}) {
  const { t, dateTime, number, day } = useI18n();
  const e = selected.evidence;
  return (
    <FormDialog open onClose={() => setSelected(null)} size="lg" title={`${e.title} · ${e.person}`}>
      {view}
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <dt>{t("evidence.provider")}</dt>
        <dd>{e.provider}</dd>
        <dt>{t("evidence.completedOn")}</dt>
        <dd>{day(e.completedOn)}</dd>
        <dt>{t("evidence.validUntil")}</dt>
        <dd>{e.validUntil ? date(e.validUntil) : t("evidence.unspecified")}</dd>
        <dt>{t("evidence.result")}</dt>
        <dd>
          {t(e.passed ? "evidence.passed" : "evidence.failed")}
          {e.score !== null ? " · " + number(e.score, { style: "percent" }) : ""}
        </dd>
        <dt>{t("evidence.source")}</dt>
        <dd>
          {e.kind === "external" && e.source === "self" ? t("evidence.sourceSelf") : e.source}
          {e.externalId ? " · " + e.externalId : ""}
        </dd>
        <dt>{t("evidence.status")}</dt>
        <dd>{t(`evidence.${e.status}`)}</dd>
      </dl>
      {e.fileName && (
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => perform(async () => saveBlob(await api.evidence.file(token, e.id), e.fileName!))}
        >
          {t("common.download")} · {e.fileName}
        </Button>
      )}
      {e.recordId && (
        <Link className="block text-sm text-brand-600 underline" href={`/certificates/${e.recordId}`}>
          {t("evidence.certificateLink")}
        </Link>
      )}
      {e.canReview && e.status !== "rejected" && !e.recordId && (
        <div className="space-y-3 border-t pt-4">
          <Field label={t("evidence.round")} hint={t("evidence.roundHint")}>
            <Select value={recordId} disabled={busy || !e.passed} onChange={(v) => setRecordId(v.target.value)}>
              <option value="">{t("evidence.noCredit")}</option>
              {options?.rounds
                .filter((r) => r.userId === e.userId && r.openedOn <= e.completedOn)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.course} · {r.team}
                  </option>
                ))}
            </Select>
          </Field>
          {e.status === "submitted" ? (
            <form
              className="space-y-3"
              onSubmit={(ev) => {
                ev.preventDefault();
                perform(async () => {
                  setSelected(
                    await api.evidence.review(token, e.id, {
                      status: "approved",
                      reason,
                      ...(recordId ? { recordId } : {}),
                    }),
                  );
                  setRecordId("");
                  await refresh();
                  return t("evidence.saved");
                });
              }}
            >
              <Field label={t("evidence.reason")}>
                <Textarea required maxLength={2000} value={reason} onChange={(v) => setReason(v.target.value)} />
              </Field>
              <div className="flex gap-2">
                <Button disabled={busy || !reason.trim()}>{t("evidence.approve")}</Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy || !reason.trim()}
                  onClick={() =>
                    perform(async () => {
                      setSelected(await api.evidence.review(token, e.id, { status: "rejected", reason }));
                      setRecordId("");
                      await refresh();
                      return t("evidence.saved");
                    })
                  }
                >
                  {t("evidence.reject")}
                </Button>
              </div>
            </form>
          ) : (
            <Button
              disabled={busy || !recordId || !e.passed}
              onClick={() =>
                perform(async () => {
                  setSelected(await api.evidence.credit(token, e.id, recordId));
                  setRecordId("");
                  await refresh();
                  return t("evidence.saved");
                })
              }
            >
              {t("evidence.credit")}
            </Button>
          )}
        </div>
      )}
      <Fold title={t("evidence.history")} count={selected.events.length}>
        <ol className="space-y-2 text-sm">
          {selected.events.map((event) => (
            <li key={event.id} className="border-l-2 border-slate-200 pl-3">
              {dateTime(event.createdAt)} · {event.actor} · {t(`evidence.${event.action}`)}
              {event.reason && <p className="whitespace-pre-wrap text-slate-500">{event.reason}</p>}
            </li>
          ))}
        </ol>
      </Fold>
    </FormDialog>
  );
}
