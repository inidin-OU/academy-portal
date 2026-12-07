"use client";

/** One legal document's field in the organisation profile, with its own write/preview switch. */
import { MAX_ORGANISATION_LEGAL_MARKDOWN, type OrganisationLegalDocument } from "@academy/contracts";
import { useState } from "react";
import { Button, Input, Textarea } from "@/components/ui";
import { Markdown } from "@/components/markdown";
import { useI18n } from "@/lib/i18n";
import type { LegalDraft, LegalKind } from "./common";

/** One legal document (ADR 0350): a link, a Termly policy, or an own text in Markdown with a preview. */
export function LegalDocumentField({
  doc,
  value,
  onChange,
}: {
  doc: OrganisationLegalDocument;
  value: LegalDraft;
  onChange: (v: LegalDraft) => void;
}) {
  const { t } = useI18n();
  const [preview, setPreview] = useState(false);
  const kinds: LegalKind[] = ["link", "termly", "text"];
  return (
    <fieldset className="space-y-2" data-testid={`legal-${doc}`}>
      <legend className="sr-only">{t(`admin.organisation.legal.docs.${doc}`)}</legend>
      <p className="text-xs text-slate-500">{t(`admin.organisation.legal.hints.${doc}`)}</p>
      <div role="radiogroup" aria-label={t("admin.organisation.legal.kind")} className="flex flex-wrap gap-4 text-sm">
        {kinds.map((kind) => (
          <label key={kind} className="flex items-center gap-1.5">
            <input
              type="radio"
              name={`legal-kind-${doc}`}
              className="accent-brand-600"
              checked={value.kind === kind}
              onChange={() => onChange({ ...value, kind })}
            />
            {t(`admin.organisation.legal.kinds.${kind}`)}
          </label>
        ))}
      </div>
      {value.kind !== "text" ? (
        <Input
          aria-label={t(`admin.organisation.legal.docs.${doc}`)}
          maxLength={4000}
          inputMode={value.kind === "link" ? "url" : undefined}
          placeholder={t(`admin.organisation.legal.placeholders.${value.kind}`)}
          value={value.value}
          onChange={(e) => onChange({ ...value, value: e.target.value })}
        />
      ) : (
        <div className="space-y-2">
          <div className="flex gap-2 text-sm">
            <Button type="button" variant={preview ? "ghost" : "secondary"} onClick={() => setPreview(false)}>
              {t("admin.organisation.legal.write")}
            </Button>
            <Button type="button" variant={preview ? "secondary" : "ghost"} onClick={() => setPreview(true)}>
              {t("admin.organisation.legal.preview")}
            </Button>
          </div>
          {preview ? (
            <div className="space-y-2">
              <div className="max-h-[32rem] overflow-y-auto rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
                {/* Raw HTML is not rendered here either; the API renders and sanitises the published text. */}
                {value.markdown.trim() ? (
                  <Markdown images={false}>{value.markdown}</Markdown>
                ) : (
                  <p className="text-slate-500">{t("admin.organisation.legal.previewEmpty")}</p>
                )}
              </div>
              <p className="text-xs text-slate-500">{t("admin.organisation.legal.previewNote")}</p>
            </div>
          ) : (
            <div className="space-y-1">
              <Textarea
                aria-label={t(`admin.organisation.legal.docs.${doc}`)}
                aria-describedby={`legal-${doc}-hint`}
                rows={12}
                maxLength={MAX_ORGANISATION_LEGAL_MARKDOWN}
                className="font-mono text-sm"
                value={value.markdown}
                onChange={(e) => onChange({ ...value, markdown: e.target.value })}
              />
              <p id={`legal-${doc}-hint`} className="text-xs text-slate-500">
                {t("admin.organisation.legal.markdownHint", {
                  count: MAX_ORGANISATION_LEGAL_MARKDOWN - value.markdown.length,
                })}
              </p>
            </div>
          )}
        </div>
      )}
    </fieldset>
  );
}
