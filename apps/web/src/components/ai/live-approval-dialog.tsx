"use client";

import { useState } from "react";
import {
  liveTransferBases,
  type LiveApprovalView,
  type LivePairView,
  type LiveTransferBasis,
} from "@academy/contracts";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

interface Draft {
  legalBasis: string;
  dpaReference: string;
  transferBasis: LiveTransferBasis;
  transferDetails: string;
  dataFlows: string;
  reviewOn: string;
}

const draftOf = (a: LiveApprovalView | null): Draft => ({
  legalBasis: a?.legalBasis ?? "",
  dpaReference: a?.dpaReference ?? "",
  transferBasis: a?.transferBasis ?? "eu_only",
  transferDetails: a?.transferDetails ?? "",
  dataFlows: a?.dataFlows ?? "",
  reviewOn: a?.reviewOn ?? "",
});

/**
 * Recording or changing a live provider's approval (ADR 0311) in a window: the same six fields in
 * the same order as before in the row. Saving closes it; an error stays inside.
 */
export function LiveApprovalDialog({
  token,
  pair,
  onClose,
  onSaved,
}: {
  token: string;
  pair: LivePairView;
  onClose: () => void;
  onSaved: (pairs: LivePairView[]) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [draft, setDraft] = useState<Draft>(() => draftOf(pair.approval));
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const ready = [draft.legalBasis, draft.dpaReference, draft.transferDetails, draft.dataFlows].every(
    (v) => v.trim().length >= 3,
  );
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftOf(pair.approval));

  async function save() {
    setError(null);
    try {
      const { pairs } = await api.saveLiveApproval(token, pair.provider, pair.mode, {
        legalBasis: draft.legalBasis.trim(),
        dpaReference: draft.dpaReference.trim(),
        transferBasis: draft.transferBasis,
        transferDetails: draft.transferDetails.trim(),
        dataFlows: draft.dataFlows.trim(),
        reviewOn: draft.reviewOn || null,
      });
      onSaved(pairs);
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  return (
    <FormDialog
      open
      onClose={onClose}
      size="lg"
      title={pair.approval ? t("liveProviders.edit") : t("liveProviders.record")}
      intro={`${t(`liveProviders.modes.${pair.mode}`)} · ${t(`liveProviders.providers.${pair.provider}`)}`}
      submitLabel={t("liveProviders.save")}
      submitDisabled={!ready}
      error={error}
      dirty={dirty}
      onSubmit={save}
      testId={`live-approval-dialog-${pair.mode}`}
    >
      <Field label={t("liveProviders.legalBasis")} hint={t("liveProviders.legalBasisHint")}>
        <Textarea
          required
          minLength={3}
          maxLength={2000}
          rows={2}
          value={draft.legalBasis}
          onChange={(e) => set({ legalBasis: e.target.value })}
        />
      </Field>
      <Field label={t("liveProviders.dpaReference")} hint={t("liveProviders.dpaReferenceHint")}>
        <Input
          required
          minLength={3}
          maxLength={1000}
          value={draft.dpaReference}
          onChange={(e) => set({ dpaReference: e.target.value })}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("liveProviders.transferBasis")}>
          <Select
            value={draft.transferBasis}
            onChange={(e) => set({ transferBasis: e.target.value as LiveTransferBasis })}
          >
            {liveTransferBases.map((b) => (
              <option key={b} value={b}>
                {t(`liveProviders.transferBases.${b}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("liveProviders.reviewOn")}>
          <Input type="date" value={draft.reviewOn} onChange={(e) => set({ reviewOn: e.target.value })} />
        </Field>
      </div>
      <Field label={t("liveProviders.transferDetails")} hint={t("liveProviders.transferDetailsHint")}>
        <Textarea
          required
          minLength={3}
          maxLength={2000}
          rows={2}
          value={draft.transferDetails}
          onChange={(e) => set({ transferDetails: e.target.value })}
        />
      </Field>
      <Field label={t("liveProviders.dataFlows")} hint={t("liveProviders.dataFlowsHint")}>
        <Textarea
          required
          minLength={3}
          maxLength={4000}
          rows={3}
          value={draft.dataFlows}
          onChange={(e) => set({ dataFlows: e.target.value })}
        />
      </Field>
    </FormDialog>
  );
}
