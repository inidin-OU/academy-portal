"use client";

import { useEffect, useState } from "react";
import { integrationScopes, type MachineClientView } from "@academy/contracts";
import { api, integrationRequest } from "@/lib/api";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { askConfirm } from "@/components/dialogs";
import { MoreHelp } from "@/components/more-help";
import { CopyLine } from "@/components/steps";
import { FormDialog } from "@/components/form-dialog";

export function MachineClientsPanel({ token }: { token: string }) {
  const { t } = useI18n();
  const [clients, setClients] = useState<MachineClientView[]>([]);
  const [name, setName] = useState(""),
    [scopes, setScopes] = useState<string[]>([]);
  const [secret, setSecret] = useState<{ secret: string; client: MachineClientView; tokenUrl: string } | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  // The API reference is the docs site's (ADR 0274); the API's own pages are signed in only (ADR 0337).
  const [docsSite, setDocsSite] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    api.publicDocs(token).then(
      (d) => {
        if (active) setDocsSite(d.siteUrl);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [token]);
  const call = <T,>(path = "", method = "GET", body?: unknown) =>
    integrationRequest<T>("/v1/integrations/machine-clients" + path, token, method, body);
  const refresh = async () => setClients((await call<{ clients: MachineClientView[] }>()).clients);
  useEffect(() => {
    let active = true;
    void call<{ clients: MachineClientView[] }>()
      .then((r) => {
        if (active) setClients(r.clients);
      })
      .catch(() => {
        if (active) setError(t("automation.failed"));
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loads the clients once per token; call is rebuilt each render from token alone, and t only words a failure, which must not refetch on a language change
  }, [token]);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
    } catch {
      setError(t("automation.failed"));
    } finally {
      setBusy(false);
    }
  };
  const button = "rounded border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-50 dark:border-slate-600";
  return (
    <section className="space-y-4 rounded-xl border border-slate-200 p-5 dark:border-slate-700">
      <div>
        <h2 className="text-lg font-semibold">{t("automation.clients")}</h2>
        <p className="mt-1 text-sm text-slate-500">{t("automation.clientsInfo")}</p>
        {docsSite && (
          <a
            className="text-sm text-brand-600 underline"
            href={`${docsSite}/en/develop/api/`}
            target="_blank"
            rel="noreferrer"
          >
            {t("automation.docs")}
          </a>
        )}
        <MoreHelp to="integrations/machine-access" />
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {secret && (
        <div className="space-y-2 rounded border border-amber-400 p-3">
          <p className="font-medium">{t("automation.secretOnce")}</p>
          <p className="mt-2">{t("automation.clientId")}</p>
          <CopyLine value={secret.client.id} />
          <CopyLine value={secret.secret} />
          <p className="mt-2">{t("automation.tokenUrl")}</p>
          <CopyLine value={secret.tokenUrl} />
          <button type="button" className={button} onClick={() => setSecret(null)}>
            {t("automation.savedSecret")}
          </button>
        </div>
      )}
      {clients
        .filter((c) => !c.revokedAt)
        .map((c) => (
          <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3">
            <div>
              <p className="font-medium">{c.name}</p>
              <code className="text-xs">{c.id}</code>
              <p className="text-xs text-slate-500">
                {c.scopes
                  .map((scope) => t(("automation.scopeLabels." + scope.replace(":", "_")) as MessageKey))
                  .join(", ")}
              </p>
            </div>
            <button
              type="button"
              className={button}
              disabled={busy}
              onClick={async () => {
                if (await askConfirm(t("automation.revokeConfirm")))
                  void run(async () => {
                    await call("/" + c.id, "DELETE");
                    if (secret?.client.id === c.id) setSecret(null);
                  });
              }}
            >
              {t("automation.revoke")}
            </button>
          </div>
        ))}
      <button type="button" className={button} onClick={() => setCreating(true)}>
        {t("automation.addClient")}
      </button>
      <FormDialog open={creating} onClose={() => setCreating(false)} title={t("automation.addClient")} dirty={!!name}>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const result = await call<{ client: MachineClientView; secret: string; tokenUrl: string }>("", "POST", {
                name,
                scopes,
              });
              setSecret(result);
              setName("");
              setScopes([]);
              setCreating(false);
            });
          }}
        >
          <label className="block text-sm">
            {t("automation.name")}
            <input
              className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <fieldset>
            <legend className="mb-2 text-sm">{t("automation.scopes")}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {integrationScopes.map((scope) => (
                <label className="flex gap-2 text-sm" key={scope}>
                  <input
                    type="checkbox"
                    checked={scopes.includes(scope)}
                    onChange={(e) =>
                      setScopes((old) => (e.target.checked ? [...old, scope] : old.filter((v) => v !== scope)))
                    }
                  />
                  {t(("automation.scopeLabels." + scope.replace(":", "_")) as MessageKey)}
                </label>
              ))}
            </div>
          </fieldset>
          <button className={button} disabled={busy || !scopes.length}>
            {t("automation.addClient")}
          </button>
        </form>
      </FormDialog>
    </section>
  );
}
