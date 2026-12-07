"use client";

/** The Google Workspace directory of a Google connection: its own part, with its own key upload and admin field. */
import { useState, type FormEvent } from "react";
import type { SsoConnectionView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Button, Field, Input } from "@/components/ui";
import { Explain } from "@/components/steps";
import type { SignInRun } from "./shared";

/** Google Workspace: a service account with domain-wide delegation lets teams follow Workspace groups. */
export function GoogleDirectory({
  token,
  connection: c,
  onChange,
  run,
}: {
  token: string;
  connection: SsoConnectionView;
  onChange: (c: SsoConnectionView) => void;
  run: SignInRun;
}) {
  const { t } = useI18n();
  const [key, setKey] = useState<string | null>(null);
  const [admin, setAdmin] = useState(c.directory?.admin ?? "");
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!key) return;
    void run(async () => {
      onChange((await api.sso.setDirectory(token, c.id, key, admin)).connection);
      setKey(null);
      return t("admin.signIn.directory.saved");
    });
  };
  return (
    <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800" data-testid="google-directory">
      <h4 className="text-sm font-semibold">{t("admin.signIn.directory.title")}</h4>
      <Explain text={t("admin.signIn.directory.hint")} />
      {c.directory ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>
            {t("admin.signIn.directory.as", { account: c.directory.serviceAccount, admin: c.directory.admin })}
          </span>
          <Button
            variant="ghost"
            className="ml-auto px-2 py-1"
            onClick={() => void run(async () => onChange((await api.sso.removeDirectory(token, c.id)).connection))}
          >
            {t("admin.signIn.remove")}
          </Button>
        </div>
      ) : (
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          <Field label={t("admin.signIn.directory.key")}>
            <Input
              type="file"
              accept="application/json,.json"
              required
              onChange={(e) => void e.target.files?.[0]?.text().then(setKey)}
            />
          </Field>
          <Field label={t("admin.signIn.directory.admin")}>
            <Input
              type="email"
              required
              value={admin}
              onChange={(e) => setAdmin(e.target.value)}
              placeholder="admin@example.com"
            />
          </Field>
          <div className="sm:col-span-2">
            <Button type="submit" variant="secondary" disabled={!key}>
              {t("common.save")}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
