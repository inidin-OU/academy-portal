"use client";

import { useCallback, useEffect, useState } from "react";
import { QUARANTINE_DAYS, type KnowledgeHeldUploadView, type KnowledgeUploadView } from "@academy/contracts";
import { FormDialog } from "@/components/form-dialog";
import { MoreText } from "@/components/more-text";
import { Button, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { UploadState, day, mb } from "./upload-state";

/** A held upload looked at in a window: what was read from it, a note, approve or reject. */
function HeldUploadDialog({
  upload,
  busy,
  error,
  onDecide,
  onClose,
}: {
  upload: KnowledgeHeldUploadView;
  busy: boolean;
  error: string | null;
  onDecide: (decision: "approve" | "reject", note: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [note, setNote] = useState("");
  return (
    <FormDialog
      open
      onClose={onClose}
      testId="held-upload"
      size="lg"
      title={upload.path}
      intro={`${upload.uploadedBy} · ${mb(upload.size)}${upload.origin ? ` · ${t(`knowledge.uploads.origin.${upload.origin}`)}` : ""}`}
      busy={busy}
      error={error}
      dirty={note.trim() !== ""}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
            {t("knowledge.common.close")}
          </Button>
          <span className="flex-1" />
          <Button type="button" variant="secondary" disabled={busy} onClick={() => onDecide("reject", note)}>
            {t("knowledge.uploads.reject")}
          </Button>
          <Button type="button" disabled={busy} onClick={() => onDecide("approve", note)}>
            {t("knowledge.uploads.approve")}
          </Button>
        </>
      }
    >
      {upload.licenceProof && (
        <p className="text-sm">
          <span className="font-medium">{t("knowledge.uploads.proof")}:</span> {upload.licenceProof}
        </p>
      )}
      {upload.declaration && <p className="text-sm italic">„{upload.declaration}“</p>}
      <div className="max-h-96 space-y-3 overflow-y-auto rounded-md border border-slate-200 p-3 text-sm dark:border-slate-700">
        {upload.passages.map((p, i) => (
          <div key={i}>
            {p.heading && <p className="font-medium">{p.heading}</p>}
            <p className="whitespace-pre-wrap">{p.text}</p>
          </div>
        ))}
        {upload.more && <p className="text-xs text-slate-500">{t("knowledge.uploads.more")}</p>}
      </div>
      <Field label={t("knowledge.uploads.note")}>
        <Input maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </FormDialog>
  );
}

/**
 * Trainers' uploads waiting for an administrator (quarantine): one row each; "Look and decide"
 * opens the upload in a window (details in a window, not a card in the page).
 */
export function HeldUploadsPanel({
  token,
  onDecided,
  onCount,
}: {
  token: string;
  onDecided?: () => void;
  onCount?: (count: number) => void;
}) {
  const { t, formatAt } = useI18n();
  const errorText = useErrorText();
  const [items, setItems] = useState<KnowledgeUploadView[] | null>(null);
  const [open, setOpen] = useState<KnowledgeHeldUploadView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [decideError, setDecideError] = useState<string | null>(null);
  const load = useCallback(() => {
    api.knowledge.heldUploads(token).then(
      (r) => setItems(r.uploads),
      (err) => setError(errorText(err)),
    );
    // errorText is recreated each render.
  }, [token, errorText]);
  useEffect(load, [load]);
  useEffect(() => {
    if (items) onCount?.(items.filter((u) => u.status === "quarantined").length);
  }, [items, onCount]);

  async function show(id: string) {
    setError(null);
    setDecideError(null);
    try {
      setOpen((await api.knowledge.heldUpload(token, id)).upload);
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function decide(decision: "approve" | "reject", note: string) {
    if (!open) return;
    setBusy(true);
    setDecideError(null);
    try {
      await api.knowledge.decideUpload(token, open.id, { decision, ...(note.trim() ? { note: note.trim() } : {}) });
      setOpen(null);
      load();
      onDecided?.();
    } catch (err) {
      setDecideError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2" data-testid="held-uploads">
      <h3 className="font-semibold">{t("knowledge.uploads.heldTitle")}</h3>
      <MoreText
        text={t("knowledge.uploads.heldIntro", { days: QUARANTINE_DAYS })}
        className="max-w-3xl text-sm text-slate-500"
      />
      <ErrorText error={error} />
      {!items ? null : !items.length ? (
        <p className="text-sm text-slate-500">{t("knowledge.uploads.heldNone")}</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {items.map((u) => (
            <li
              key={u.id}
              className="flex flex-wrap items-center gap-2 border-b border-slate-100 py-1.5 dark:border-slate-800"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{u.path}</span>
                <span className="block text-xs text-slate-500">
                  {u.uploadedBy} · {u.areaName} · {mb(u.size)} ·{" "}
                  {u.origin ? t(`knowledge.uploads.originShort.${u.origin}`) : ""} ·{" "}
                  {t("knowledge.uploads.heldUntil", { date: day(formatAt, u.expiresAt) })}
                </span>
              </span>
              <UploadState upload={u} />
              {u.status === "quarantined" && (
                <Button type="button" variant="secondary" className="py-1 text-xs" onClick={() => void show(u.id)}>
                  {t("knowledge.uploads.look")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <HeldUploadDialog
          key={open.id}
          upload={open}
          busy={busy}
          error={decideError}
          onDecide={(decision, note) => void decide(decision, note)}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
