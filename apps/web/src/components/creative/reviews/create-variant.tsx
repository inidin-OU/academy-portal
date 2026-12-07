"use client";
/** The form that makes a variant of a reviewed version; it keeps its own name, request id and outcome. */
import { useRef, useState } from "react";
import { Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** Asks for a name and queues a variant of the version; one request id per form, so a retry is not a second one. */
export function CreateVariant({
  token,
  spaceId,
  versionId,
  sourceTitle,
  onCreated,
}: {
  token: string;
  spaceId: string;
  versionId: string;
  sourceTitle: string;
  onCreated: () => void;
}) {
  const { t } = useI18n(),
    errorText = useErrorText(),
    requestId = useRef(crypto.randomUUID());
  const [title, setTitle] = useState(sourceTitle + " · " + t("creative.variants.suffix")),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [created, setCreated] = useState(false);
  return (
    <Card className="space-y-3">
      <h3 className="font-semibold">{t("creative.variants.create")}</h3>
      <p className="text-sm text-slate-500">{t("creative.variants.hint")}</p>
      <ErrorText error={error} />
      {created ? (
        <p role="status" className="text-sm text-brand-700 dark:text-brand-300">
          {t("creative.variants.queued")}
        </p>
      ) : (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            void api
              .creative(token)
              .createVariant(spaceId, versionId, { requestId: requestId.current, title })
              .then(
                () => {
                  setCreated(true);
                  onCreated();
                },
                (e) => setError(errorText(e)),
              )
              .finally(() => setBusy(false));
          }}
        >
          <Field label={t("creative.artifacts.name")}>
            <Input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} />
          </Field>
          <Button disabled={busy || !title.trim()}>{t("creative.variants.create")}</Button>
        </form>
      )}
    </Card>
  );
}
