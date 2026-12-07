"use client";

/** The SCIM tab of company sign-in: the provisioning URL and the tokens a directory uses to reach it. */
import { useCallback, useEffect, useState } from "react";
import type { ScimTokenView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui";
import { CopyValue, useFeedback } from "@/components/admin";
import { askConfirm } from "@/components/dialogs";
import { MoreHelp } from "@/components/more-help";
import { Explain } from "@/components/steps";

/** Automatic provisioning: the directory (Entra, Okta, …) creates, updates and suspends people and groups. */
export function ScimSection({ token }: { token: string }) {
  const { t, dateTime } = useI18n();
  const { run, quiet, view } = useFeedback();
  const [data, setData] = useState<{ baseUrl: string; tokens: ScimTokenView[] } | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const load = useCallback(() => void quiet(async () => setData(await api.scim.get(token))), [token, quiet]);
  useEffect(load, [load]);
  if (!data) return null;
  return (
    <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800" data-testid="scim">
      <h3 className="text-sm font-semibold">{t("admin.signIn.scim.title")}</h3>
      <Explain text={t("admin.signIn.scim.hint")} />
      <MoreHelp to="scim" />
      {view}
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
        <dt className="text-slate-500">{t("admin.signIn.scim.url")}</dt>
        <dd className="min-w-0">
          <CopyValue value={data.baseUrl} />
        </dd>
        {secret && (
          <>
            <dt className="text-slate-500">{t("admin.signIn.scim.secret")}</dt>
            <dd className="min-w-0 space-y-1">
              <CopyValue value={secret} />
              <p className="text-xs text-amber-700 dark:text-amber-400">{t("admin.signIn.scim.once")}</p>
            </dd>
          </>
        )}
      </dl>
      <ul className="space-y-1 text-sm">
        {data.tokens.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center gap-2">
            <code className="text-xs">{x.prefix}…</code>
            <span className="text-xs text-slate-500">
              {x.lastUsedAt
                ? t("admin.signIn.scim.used", { date: dateTime(x.lastUsedAt) })
                : t("admin.signIn.scim.unused")}
            </span>
            <Button
              variant="ghost"
              className="ml-auto px-2 py-1"
              onClick={async () =>
                (await askConfirm(t("admin.signIn.scim.revokeConfirm"))) &&
                void run(async () => (await api.scim.revoke(token, x.id), load()))
              }
            >
              {t("admin.signIn.scim.revoke")}
            </Button>
          </li>
        ))}
      </ul>
      <Button
        variant="secondary"
        onClick={() => void run(async () => (setSecret((await api.scim.create(token)).secret), load()))}
      >
        {t("admin.signIn.scim.create")}
      </Button>
    </section>
  );
}
