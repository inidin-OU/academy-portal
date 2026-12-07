"use client";

import { useState } from "react";
import { knowledgeLevels, type AccountInfo, type KnowledgeLevel } from "@academy/contracts";
import { Button, Field, Select, Textarea } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { RowNotice, SettingRow } from "@/components/account/setting-row";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

type Draft = { level: KnowledgeLevel | ""; interests: string; background: string };

/**
 * The learner profile for the AI companion as a row: level and interests, “Edit” opens the window
 * with level, interests and background. In an organisation it is the membership's; with a platform
 * account the companion's, the same in every session (ADR 0352), so a platform account sees this
 * row on its own profile tab.
 */
export function LearningRow({
  token,
  account,
  onSaved,
}: {
  token: string;
  account: AccountInfo;
  onSaved: (account: AccountInfo) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const profile = account.profile;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const open = () => {
    setError(null);
    setNotice(null);
    setDraft({ level: profile.level ?? "", interests: profile.interests, background: profile.background });
  };
  const close = () => (setDraft(null), setError(null));
  /** False keeps the window open with the error shown in it. */
  const save = async () => {
    if (!draft) return false;
    setBusy(true);
    setError(null);
    try {
      onSaved(
        await api.updateMe(token, {
          level: draft.level || null,
          interests: draft.interests.trim(),
          background: draft.background.trim(),
        }),
      );
      setNotice(t("account.saved"));
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SettingRow
        label={t("account.learning.title")}
        value={[
          profile.level ? t(`account.learning.levels.${profile.level}`) : t("account.learning.levelNone"),
          profile.interests,
        ]
          .filter(Boolean)
          .join(" · ")}
        action={
          <Button variant="secondary" onClick={open}>
            {t("common.edit")}
          </Button>
        }
      />
      {notice && <RowNotice>{notice}</RowNotice>}
      {draft && (
        <FormDialog
          open
          onClose={close}
          size="lg"
          title={t("account.learning.title")}
          intro={t("account.learning.hint")}
          onSubmit={save}
          busy={busy}
          submitDisabled={
            (draft.level || null) === profile.level &&
            draft.interests.trim() === profile.interests &&
            draft.background.trim() === profile.background
          }
          error={error}
        >
          <Field label={t("account.learning.level")}>
            <Select
              value={draft.level}
              onChange={(e) => setDraft({ ...draft, level: e.target.value as KnowledgeLevel | "" })}
            >
              <option value="">{t("account.learning.levelNone")}</option>
              {knowledgeLevels.map((l) => (
                <option key={l} value={l}>
                  {t(`account.learning.levels.${l}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("account.learning.interests")} hint={t("account.learning.interestsHint")}>
            <Textarea
              rows={2}
              maxLength={500}
              value={draft.interests}
              onChange={(e) => setDraft({ ...draft, interests: e.target.value })}
            />
          </Field>
          <Field label={t("account.learning.background")} hint={t("account.learning.backgroundHint")}>
            <Textarea
              rows={3}
              maxLength={1000}
              value={draft.background}
              onChange={(e) => setDraft({ ...draft, background: e.target.value })}
            />
          </Field>
          <p className="text-xs text-slate-500">{t("account.learning.privacy")}</p>
        </FormDialog>
      )}
    </>
  );
}
