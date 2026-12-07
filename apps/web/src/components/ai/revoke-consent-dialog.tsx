"use client";

import { useState } from "react";
import type { LikenessConsentView } from "@academy/contracts";
import { Button, Field, Input } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const DANGER =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50";

/**
 * Revoking a likeness consent (ADR 0288) in a window: the reason and how the revocation came in,
 * then "Revoke". Same field, hint and buttons as before in the row; on success its avatars and
 * voices are blocked and the window closes.
 */
export function RevokeConsentDialog({
  token,
  consent,
  onClose,
  onRevoked,
}: {
  token: string;
  consent: LikenessConsentView;
  onClose: () => void;
  onRevoked: (next: LikenessConsentView, videosHidden?: number) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function revoke() {
    setBusy(true);
    setError(null);
    try {
      const { consent: next, videosHidden } = await api.revokeLikenessConsent(token, consent.id, reason.trim());
      onRevoked(next, videosHidden);
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormDialog
      open
      onClose={onClose}
      title={t("likeness.revoke")}
      intro={consent.subjectEmail ? `${consent.subjectName} · ${consent.subjectEmail}` : consent.subjectName}
      error={error}
      busy={busy}
      dirty={!!reason.trim()}
      onSubmit={revoke}
      testId="likeness-revoke"
      footer={
        <>
          <span className="flex-1" />
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            {t("likeness.revokeCancel")}
          </Button>
          <button type="submit" disabled={busy || reason.trim().length < 3} className={DANGER}>
            {t("likeness.revokeConfirm")}
          </button>
        </>
      }
    >
      <Field label={t("likeness.revokeReason")} hint={t("likeness.revokeReasonHint")}>
        <Input required minLength={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
