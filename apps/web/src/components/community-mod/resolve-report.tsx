"use client";

import { useState } from "react";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { Button, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

export type ReportWhy = { facts?: string; rule?: string; ground?: "law" | "terms" };

/**
 * A moderator's decision on a reported post. Hiding it is a measure: its author gets the facts and
 * the rule as a statement of reasons, and the reporter the decision (ADR 0332). The statement is
 * written in a window (no forms in the page); its fields, their wording and their
 * order are those of before. `onResolve` throws when the decision didn't go through.
 */
export function ResolveReport({
  busy,
  onResolve,
}: {
  busy: boolean;
  onResolve: (outcome: "kept" | "hidden", why: ReportWhy) => Promise<void>;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const dialog = useDialog();
  const [facts, setFacts] = useState(""),
    [rule, setRule] = useState(""),
    [ground, setGround] = useState<"law" | "terms">("terms");
  const [error, setError] = useState<string | null>(null),
    [keepError, setKeepError] = useState<string | null>(null);
  return (
    <>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setError(null);
            dialog.show();
          }}
        >
          {t("community.hide")}
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setKeepError(null);
            onResolve("kept", {}).catch((e) => setKeepError(errorText(e)));
          }}
        >
          {t("community.keep")}
        </Button>
      </div>
      <ErrorText error={keepError} />
      <FormDialog
        {...dialog.props}
        testId="community-hide"
        title={t("community.hide")}
        submitLabel={t("community.hide")}
        danger
        submitDisabled={facts.trim().length < 10}
        error={error}
        dirty={Boolean(facts.trim() || rule.trim())}
        onSubmit={async () => {
          setError(null);
          try {
            await onResolve("hidden", { facts: facts.trim(), rule: rule.trim(), ground });
          } catch (e) {
            setError(errorText(e));
            return false;
          }
        }}
      >
        <Field label={t("notices.moderation.hideReason")}>
          <Textarea
            required
            minLength={10}
            maxLength={3000}
            rows={4}
            value={facts}
            onChange={(e) => setFacts(e.target.value)}
          />
        </Field>
        <Field label={t("notices.admin.groundLabel")}>
          <Select value={ground} onChange={(e) => setGround(e.target.value as "law" | "terms")}>
            <option value="terms">{t("notices.admin.groundTerms")}</option>
            <option value="law">{t("notices.admin.groundLaw")}</option>
          </Select>
        </Field>
        <Field label={t("notices.admin.rule")} hint={t("notices.admin.ruleHint")}>
          <Input maxLength={500} value={rule} onChange={(e) => setRule(e.target.value)} />
        </Field>
      </FormDialog>
    </>
  );
}
