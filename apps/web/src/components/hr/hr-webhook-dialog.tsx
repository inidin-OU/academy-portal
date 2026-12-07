"use client";

import { useState } from "react";
import type { HrConnectionView } from "@academy/contracts";
import { Button, Field, Input } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { CopyLine, Explain } from "@/components/steps";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { HOOK_DOCS, HR_NAMES } from "./hr-names";

/**
 * The HR system's webhook in a window: how to set it up there, the address to give it, the signing
 * secret (and Personio's company id). Saving or removing closes it; an error stays inside.
 */
export function HrWebhookDialog({
  token,
  connection,
  onClose,
  onChanged,
}: {
  token: string;
  connection: HrConnectionView;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [companyId, setCompanyId] = useState(connection.webhook.companyId ?? "");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const personio = connection.kind === "personio";
  const change = async (remove = false) => {
    setBusy(true);
    setError(null);
    try {
      if (remove) await api.hr.removeHook(token);
      else await api.hr.hook(token, { ...(personio ? { companyId: companyId.trim() } : {}), signingSecret: secret });
      setSecret("");
      onChanged();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <FormDialog
      open
      onClose={onClose}
      size="lg"
      title={t("admin.hr.webhook")}
      error={error}
      busy={busy}
      dirty={!!secret}
      submitDisabled={(personio && !companyId.trim()) || !secret}
      onSubmit={async () => ((await change()) ? undefined : false)}
      testId="hr-webhook"
      extra={
        connection.webhook.configured && (
          <Button
            disabled={busy}
            variant="secondary"
            type="button"
            onClick={async () => {
              if (await change(true)) onClose();
            }}
          >
            {t("admin.hr.hookRemove")}
          </Button>
        )
      }
    >
      <Explain
        text={t(
          personio
            ? "admin.hr.webhookHint"
            : connection.kind === "factorial"
              ? "admin.hr.webhookHintFactorial"
              : connection.kind === "hibob"
                ? "admin.hr.webhookHintHibob"
                : "admin.hr.webhookHintFrappe",
        )}
      />
      <a className="text-sm underline" href={HOOK_DOCS[connection.kind]} target="_blank" rel="noreferrer">
        {t("admin.hr.hookDocsFor", {
          system: HR_NAMES[connection.kind as "personio" | "frappe" | "factorial" | "hibob"],
        })}
      </a>
      {connection.hookUrl && <CopyLine value={connection.hookUrl} />}
      <div className="grid gap-3 sm:grid-cols-2">
        {personio && (
          <Field label={t("admin.hr.hookCompany")}>
            <Input required maxLength={200} value={companyId} onChange={(e) => setCompanyId(e.target.value)} />
          </Field>
        )}
        <Field label={t("admin.hr.hookSecret")}>
          <Input
            type="password"
            autoComplete="new-password"
            required
            minLength={personio ? 32 : 16}
            maxLength={64}
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
          />
        </Field>
      </div>
      <p className="text-xs text-slate-500">{t("admin.hr.hookRotationHint")}</p>
      <p className="text-sm">
        {t(connection.webhook.configured ? "admin.hr.hookConfigured" : "admin.hr.hookNotConfigured")}
        {connection.webhook.pending && <> · {t("admin.hr.hookPending")}</>}
        {connection.webhook.lastReceivedAt && (
          <> · {t("admin.hr.hookReceived", { when: dateTime(connection.webhook.lastReceivedAt) })}</>
        )}
      </p>
    </FormDialog>
  );
}
