"use client";

import { useState } from "react";
import { oauthProviders, type AccountInfo, type OAuthProvider } from "@academy/contracts";
import { ProviderIcon } from "@/components/auth-card";
import { Button, ErrorText } from "@/components/ui";
import { Fold } from "@/components/fold";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** My account → Security: the sign-in accounts (Google, Microsoft …) connected to this one, folded. */
export function ConnectedAccountsFold({
  account,
  token,
  available,
  reload,
}: {
  account: AccountInfo;
  token: string;
  /** The providers this portal offers now. */
  available: readonly OAuthProvider[];
  reload: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [busy, setBusy] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const providers = oauthProviders.filter(
    (p) => available.includes(p) || account.connected.some((c) => c.provider === p),
  );
  if (providers.length === 0) return null;

  async function act(p: OAuthProvider, fn: () => Promise<void>) {
    setBusy(p);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Fold
      id="connected"
      title={t("account.connected")}
      meta={
        account.connected.length
          ? account.connected.map((c) => t(`auth.providers.${c.provider}`)).join(", ")
          : t("account.notConnected")
      }
    >
      <p className="text-sm text-slate-500">{t("account.connectedHint")}</p>
      <ErrorText error={error} />
      <ul className="divide-y divide-slate-100 dark:divide-slate-800" data-testid="connected-accounts">
        {providers.map((p) => {
          const c = account.connected.find((x) => x.provider === p);
          return (
            <li key={p} className="flex flex-wrap items-center gap-3 py-3">
              <ProviderIcon provider={p} />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{t(`auth.providers.${p}`)}</p>
                <p className="truncate text-xs text-slate-500">
                  {c ? (c.email ? t("account.connectedAs", { email: c.email }) : "✓") : t("account.notConnected")}
                </p>
              </div>
              {c ? (
                <Button
                  variant="ghost"
                  disabled={busy === p}
                  onClick={() => act(p, async () => (await api.disconnectAccount(token, p), reload()))}
                >
                  {t("account.disconnect")}
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  disabled={busy === p || !available.includes(p)}
                  onClick={() => act(p, async () => window.location.assign((await api.connectAccount(token, p)).url))}
                >
                  {t("account.connect")}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Fold>
  );
}
