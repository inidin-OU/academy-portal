"use client";

import { useState } from "react";
import { EVIDENCE_NOTE_MAX, EVIDENCE_NOTE_MIN } from "@academy/contracts";
import { Button, Field, Textarea } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { useI18n } from "@/lib/i18n";

/**
 * Switching learning evidence on (ADR 0301): the confirmation that purpose, legal basis and risk
 * classification are documented, and the note on where, in a window. Wording and order as before
 * in the page: title, explanation, the confirmation, the note, then "switch on".
 */
export function EvidenceConfirmDialog({
  open,
  busy,
  error,
  onClose,
  onSwitchOn,
}: {
  open: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  /** Resolves to whether it was switched on; the window stays open when not. */
  onSwitchOn: (note: string) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const [confirmed, setConfirmed] = useState(false);
  const [note, setNote] = useState("");
  const close = () => {
    setConfirmed(false);
    setNote("");
    onClose();
  };
  return (
    <FormDialog
      open={open}
      onClose={close}
      title={t("aiFunctions.evidence.title")}
      error={error}
      busy={busy}
      dirty={confirmed || !!note.trim()}
      testId="evidence-confirm"
      onSubmit={async () => {
        const ok = await onSwitchOn(note.trim());
        if (!ok) return false;
        setConfirmed(false);
        setNote("");
      }}
      footer={
        <>
          <span className="flex-1" />
          <Button type="button" variant="ghost" onClick={close} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button
            type="submit"
            disabled={busy || !confirmed || note.trim().length < EVIDENCE_NOTE_MIN}
            data-testid="evidence-switch-on"
          >
            {t("aiFunctions.evidence.switchOn")}
          </Button>
        </>
      }
    >
      <p className="text-sm text-slate-500">{t("aiFunctions.evidence.intro")}</p>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
          data-testid="evidence-confirmed"
        />
        <span>{t("aiFunctions.evidence.confirm")}</span>
      </label>
      <Field label={t("aiFunctions.evidence.note")} hint={t("aiFunctions.evidence.noteHint")}>
        <Textarea
          rows={3}
          value={note}
          maxLength={EVIDENCE_NOTE_MAX}
          onChange={(e) => setNote(e.target.value)}
          data-testid="evidence-note"
        />
      </Field>
    </FormDialog>
  );
}
