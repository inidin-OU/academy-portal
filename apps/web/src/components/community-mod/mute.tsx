"use client";

import { useState } from "react";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { Button, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const START = { days: "7", reason: "", rule: "" };

/**
 * A moderator mutes a post's author in an area: days, reason and the rule, given in a window
 * (no forms in the page). The fields and their wording are those of before.
 */
export function MuteButton({
  token,
  areaId,
  accountId,
  name,
  disabled,
}: {
  token: string;
  areaId: string;
  accountId: string;
  name: string;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const dialog = useDialog();
  const [mute, setMute] = useState(START);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button
        variant="ghost"
        disabled={disabled}
        onClick={() => {
          setError(null);
          dialog.show();
        }}
      >
        {t("community.mute")}
      </Button>
      <FormDialog
        {...dialog.props}
        testId="community-mute"
        size="sm"
        title={t("community.mute")}
        intro={name}
        submitLabel={t("community.mute")}
        submitDisabled={!mute.reason.trim()}
        error={error}
        dirty={Boolean(mute.reason.trim() || mute.rule.trim())}
        onSubmit={async () => {
          setError(null);
          try {
            await api.community.mute(token, areaId, {
              accountId,
              days: Number(mute.days) || 7,
              reason: mute.reason,
              rule: mute.rule.trim(),
            });
            setMute(START);
          } catch (e) {
            setError(errorText(e));
            return false;
          }
        }}
      >
        <Field label={t("community.muteDays")}>
          <Input
            type="number"
            min={1}
            max={365}
            value={mute.days}
            onChange={(e) => setMute({ ...mute, days: e.target.value })}
          />
        </Field>
        <Field label={t("community.muteReason")}>
          <Input
            required
            maxLength={500}
            value={mute.reason}
            onChange={(e) => setMute({ ...mute, reason: e.target.value })}
          />
        </Field>
        <Field label={t("notices.moderation.muteRule")}>
          <Input maxLength={500} value={mute.rule} onChange={(e) => setMute({ ...mute, rule: e.target.value })} />
        </Field>
      </FormDialog>
    </>
  );
}
