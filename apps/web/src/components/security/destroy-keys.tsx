"use client";

import { useState, type FormEvent } from "react";
import type { AccountInfo } from "@academy/contracts";
import { Button, Field, Input } from "@/components/ui";
import { Fold } from "@/components/fold";
import { askText } from "@/components/dialogs";
import { PasswordInput } from "@/components/auth-card";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { confirmWithPasskey, passkeyCancelled, passkeysSupported } from "@/lib/passkeys";

const DESTROY_PHRASE = "destroy all data keys";

type DestroyProof = {
  password?: string;
  code?: string;
  passkey?: { challengeId: string; response: Record<string, unknown> };
};

/**
 * "Destroy all keys", only for leaving Academy: a closed danger part. The typed phrase first, then
 * it's the person, not just the open session.
 */
export function DestroyKeys({ token, act }: { token: string; act: (fn: () => Promise<string>) => unknown }) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const reset = () => {
    setConfirming(false);
    setPassword("");
    setCode("");
  };
  return (
    <Fold
      tone="danger"
      title={t("admin.advanced.keys.destroyTitle")}
      meta={t("admin.advanced.keys.destroyMeta")}
      testId="keys-destroy"
    >
      <p className="text-xs text-slate-500">{t("admin.advanced.keys.destroyHint")}</p>
      {!confirming ? (
        <Button
          variant="secondary"
          className="text-red-700! dark:text-red-400!"
          onClick={async () => {
            if ((await askText(t("admin.advanced.keys.destroyPrompt", { phrase: DESTROY_PHRASE }))) !== DESTROY_PHRASE)
              return;
            setAccount(await api.account(token).catch(() => null));
            setConfirming(true);
          }}
        >
          {t("admin.advanced.keys.destroy")}
        </Button>
      ) : (
        <DestroyConfirm
          account={account}
          password={password}
          code={code}
          onPassword={setPassword}
          onCode={setCode}
          onCancel={reset}
          onDestroy={(confirm) =>
            act(async () => {
              let proof: DestroyProof;
              try {
                proof = await confirm();
              } catch (err) {
                if (passkeyCancelled(err)) return "";
                throw err;
              }
              const { destroyed } = await api.destroyKeys(token, proof);
              reset();
              return t("admin.advanced.keys.destroyed", { count: destroyed });
            })
          }
          passkey={() => confirmWithPasskey(token, "keys")}
        />
      )}
    </Fold>
  );
}

/** Confirming it's the person before the keys go: the password and the code, or a passkey; without either, a recent sign-in. */
function DestroyConfirm({
  account,
  password,
  code,
  onPassword,
  onCode,
  onCancel,
  onDestroy,
  passkey,
}: {
  account: AccountInfo | null;
  password: string;
  code: string;
  onPassword: (v: string) => void;
  onCode: (v: string) => void;
  onCancel: () => void;
  onDestroy: (confirm: () => Promise<DestroyProof>) => void;
  passkey: () => Promise<{ challengeId: string; response: Record<string, unknown> }>;
}) {
  const { t } = useI18n();
  const hasPassword = !!account?.hasPassword;
  const hasCode = !!account?.twoFactor.totp;
  const hasPasskey = !!account && account.passkeys.length > 0 && passkeysSupported();
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onDestroy(async () => ({ ...(hasPassword ? { password } : {}), ...(hasCode && code ? { code } : {}) }));
      }}
    >
      {hasPassword ? (
        <Field label={t("account.emailChange.password")}>
          <PasswordInput
            value={password}
            onChange={(e) => onPassword(e.target.value)}
            autoComplete="current-password"
          />
        </Field>
      ) : (
        <p className="text-xs text-slate-500 sm:col-span-2">{t("account.emailChange.recentSignIn")}</p>
      )}
      {hasCode && (
        <Field label={t("account.emailChange.code")}>
          <Input
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => onCode(e.target.value)}
          />
        </Field>
      )}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button
          type="submit"
          variant="secondary"
          className="text-red-700! dark:text-red-400!"
          disabled={hasPassword && !password}
        >
          {t("admin.advanced.keys.destroyTitle")}
        </Button>
        {hasPasskey && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => onDestroy(async () => ({ passkey: await passkey() }))}
          >
            {t("account.emailChange.withPasskey")}
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
