"use client";

import { useEffect, useState } from "react";
import type { AccountInfo } from "@academy/contracts";
import { Button, ErrorText, Field } from "@/components/ui";
import { Fold } from "@/components/fold";
import { FormDialog } from "@/components/form-dialog";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { addPasskey, passkeyCancelled, passkeysSupported } from "@/lib/passkeys";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm, askText } from "@/components/dialogs";
import { RowNotice } from "@/components/account/setting-row";
import { CodeInput } from "@/components/account/two-factor";

/**
 * My account → Security: the passkeys, folded with their number. Rename and remove stay one click
 * on each; "Add a passkey" asks for the current code in a window when two-step sign-in is on, and
 * goes straight to the browser's passkey prompt otherwise (there is nothing to fill in).
 */
export function PasskeysFold({ account, token, reload }: { account: AccountInfo; token: string; reload: () => void }) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [supported, setSupported] = useState(true);
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const on = account.twoFactor.totp;
  const passkeys = account.passkeys;
  useEffect(() => setSupported(passkeysSupported()), []);

  async function act(key: string, fn: () => Promise<string | void>): Promise<boolean> {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const msg = await fn();
      if (msg) setNotice(msg);
      return true;
    } catch (e) {
      if (!passkeyCancelled(e)) setError(errorText(e));
      return false;
    } finally {
      setBusy(null);
    }
  }
  const add = () =>
    act("passkey", async () => {
      await addPasskey(token, on ? code.trim() : undefined);
      setCode("");
      reload();
      return t("account.passkeys.addedOk");
    });

  return (
    <Fold
      id="passkeys"
      title={t("account.passkeys.title")}
      count={passkeys.length}
      meta={passkeys.length ? passkeys.map((p) => p.name).join(", ") : t("account.passkeys.none")}
    >
      <p className="text-sm text-slate-500">{t("account.passkeys.hint")}</p>
      {passkeys.length > 0 && (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800" data-testid="passkeys">
          {passkeys.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
              <span aria-hidden className="text-lg">
                🔑
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{p.name}</p>
                <p className="text-xs text-slate-500">
                  {t("account.passkeys.added", { date: date(p.createdAt) })}
                  {" · "}
                  {p.lastUsedAt
                    ? t("account.passkeys.lastUsed", { date: date(p.lastUsedAt) })
                    : t("account.passkeys.neverUsed")}
                </p>
              </div>
              <Button
                variant="ghost"
                disabled={busy !== null}
                onClick={async () => {
                  const name = (await askText(t("account.passkeys.renamePrompt"), p.name))?.trim();
                  if (name && name !== p.name)
                    void act(
                      `rename-${p.id}`,
                      async () => (await api.renamePasskey(token, p.id, name.slice(0, 60)), reload()),
                    );
                }}
              >
                {t("account.passkeys.rename")}
              </Button>
              <Button
                variant="ghost"
                disabled={busy !== null}
                onClick={async () =>
                  (await askConfirm(t("account.passkeys.removeConfirm", { name: p.name }))) &&
                  act(`remove-${p.id}`, async () => (await api.removePasskey(token, p.id), reload()))
                }
              >
                {t("account.passkeys.remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {notice && <RowNotice>{notice}</RowNotice>}
      {!adding && <ErrorText error={error} />}
      {supported ? (
        <Button
          variant="secondary"
          disabled={busy === "passkey"}
          onClick={() => {
            if (!on) return void add();
            setCode("");
            setError(null);
            setAdding(true);
          }}
        >
          {t("account.passkeys.add")}
        </Button>
      ) : (
        <p className="text-sm text-slate-500">{t("account.passkeys.unsupported")}</p>
      )}
      <FormDialog
        open={adding}
        onClose={() => setAdding(false)}
        title={t("account.passkeys.add")}
        onSubmit={add}
        submitLabel={t("account.passkeys.add")}
        submitDisabled={!code.trim()}
        busy={busy === "passkey"}
        error={error}
      >
        <Field label={t("account.twoFactor.confirmCode")} hint={t("account.twoFactor.confirmCodeHint")}>
          <CodeInput value={code} onChange={setCode} />
        </Field>
      </FormDialog>
    </Fold>
  );
}
