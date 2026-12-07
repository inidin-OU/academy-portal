"use client";

import { useState } from "react";
import type { KnowledgeDocumentDetail } from "@academy/contracts";
import { Button, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * A document's version and validity (ADR 0512): what the AI read is a proposal that decides
 * nothing until an administrator confirms or corrects it here.
 */
export function DocumentValidity({
  token,
  doc,
  onChanged,
}: {
  token: string;
  doc: KnowledgeDocumentDetail;
  onChanged: () => void;
}) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(doc.validFrom ?? "");
  const [until, setUntil] = useState(doc.validUntil ?? "");
  const [version, setVersion] = useState(doc.version ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!["ready", "review"].includes(doc.status)) return null;

  const known = doc.validFrom || doc.validUntil || doc.version;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.knowledge.confirmValidity(token, doc.id, {
        validFrom: from || null,
        validUntil: until || null,
        version: version.trim() || null,
      });
      setOpen(false);
      onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded border border-slate-200 p-3 text-sm" data-testid="knowledge-validity">
      {known && (
        <p>
          {[
            (doc.validFrom || doc.validUntil) &&
              `${doc.validFrom ? date(doc.validFrom) : "…"} – ${doc.validUntil ? date(doc.validUntil) : "…"}`,
            doc.version && `${t("knowledge.documents.version")} ${doc.version}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      <p className="text-xs text-slate-500">
        {doc.validityConfirmed ? t("knowledge.documents.validityConfirmed") : t("knowledge.documents.validityProposed")}
      </p>
      <ErrorText error={error} />
      {open ? (
        <div className="grid gap-2 sm:grid-cols-3">
          <Field label={t("knowledge.documents.validityFrom")}>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label={t("knowledge.documents.validityUntil")}>
            <Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
          </Field>
          <Field label={t("knowledge.documents.validityVersion")}>
            <Input value={version} maxLength={80} onChange={(e) => setVersion(e.target.value)} />
          </Field>
          <div className="flex gap-2 sm:col-span-3">
            <Button type="button" disabled={busy} onClick={() => void save()}>
              {t("knowledge.documents.validityConfirm")}
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              {t("knowledge.documents.validityCancel")}
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
          {t("knowledge.documents.validityEdit")}
        </Button>
      )}
    </div>
  );
}
