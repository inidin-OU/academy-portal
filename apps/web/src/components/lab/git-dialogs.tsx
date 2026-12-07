"use client";

import { useState } from "react";
import type { AccessTokenView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { CopyBox } from "@/components/access-tokens";
import { Fold } from "@/components/fold";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { Button, Field, Input } from "../ui";

/** "New repository": its name and a description, in a window (no form in the page). */
export function NewRepoButton({
  token,
  disabled,
  onCreated,
}: {
  token: string;
  disabled: boolean;
  onCreated: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const dialog = useDialog();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  async function create() {
    setError(null);
    try {
      await api.gitRepos(token).create({ name: name.trim(), description: description.trim() });
      setName("");
      setDescription("");
      onCreated();
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  }
  return (
    <>
      <Button type="button" disabled={disabled} onClick={() => dialog.show()}>
        {t("lab.git.create")}
      </Button>
      <FormDialog
        {...dialog.props}
        title={t("lab.git.create")}
        onSubmit={create}
        submitLabel={t("lab.git.create")}
        submitDisabled={!name.trim()}
        error={error}
        dirty={!!name.trim() || !!description.trim()}
      >
        <Field label={t("lab.git.name")} hint={t("lab.git.nameHint")}>
          <Input
            required
            maxLength={63}
            pattern="[a-z0-9][a-z0-9._\-]*"
            value={name}
            onChange={(e) => setName(e.target.value.toLowerCase())}
            className="font-mono"
            spellCheck={false}
          />
        </Field>
        <Field label={t("lab.git.description")}>
          <Input maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
      </FormDialog>
    </>
  );
}

/**
 * The Git tokens, folded with their number: what they are for, the list with revoke,
 * and a new one. A new token's secret shows once, in a window with copy.
 */
export function GitTokensFold({
  token,
  tokens,
  busy,
  act,
  onChanged,
}: {
  token: string;
  tokens: AccessTokenView[];
  busy: boolean;
  act: (fn: () => Promise<void>) => Promise<void>;
  onChanged: () => void;
}) {
  const { t, relative } = useI18n();
  const [secret, setSecret] = useState<string | null>(null);
  const newToken = () =>
    act(async () => {
      const created = await api.createToken(token, { name: t("lab.git.tokenName"), scope: "git", expiresInDays: 90 });
      setSecret(created.secret);
      onChanged();
    });
  return (
    <Fold title={t("lab.git.tokensTitle")} count={tokens.length} meta={t("lab.git.tokensMeta")}>
      <p className="text-sm text-slate-500">{t("lab.git.tokensHint")}</p>
      {tokens.length > 0 && (
        <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
          {tokens.map((tk) => (
            <li key={tk.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 break-words">
                <code className="text-xs">{tk.prefix}…</code>
                <span className="text-slate-500">
                  {" "}
                  · {tk.expiresAt ? t("lab.git.expires", { when: relative(tk.expiresAt) }) : t("lab.git.noExpiry")}
                </span>
              </span>
              <Button
                type="button"
                variant="ghost"
                className="text-xs"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await api.revokeToken(token, tk.id);
                    onChanged();
                  })
                }
              >
                {t("lab.git.revoke")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button type="button" variant="secondary" onClick={() => void newToken()} disabled={busy}>
        {t("lab.git.newToken")}
      </Button>
      <FormDialog open={!!secret} onClose={() => setSecret(null)} size="sm" title={t("lab.git.tokensTitle")}>
        {secret && (
          <div className="space-y-1" data-testid="git-token-secret">
            <p className="text-sm text-amber-700 dark:text-amber-300">{t("lab.git.tokenOnce")}</p>
            <CopyBox value={secret} label={t("lab.git.tokensTitle")} />
          </div>
        )}
      </FormDialog>
    </Fold>
  );
}
