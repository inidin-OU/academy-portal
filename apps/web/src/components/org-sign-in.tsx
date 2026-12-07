"use client";

/**
 * Admin → Sign-in: the organisation's company sign-in. The panel holds the page's state and the "add a connection"
 * window; each connection, the SCIM tab and the form's fields are their own parts under org-sign-in/.
 */
import { useCallback, useEffect, useState } from "react";
import type { SsoConnectionView, SsoSetup } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Button, Card } from "@/components/ui";
import { CopyValue, PanelHeader, useFeedback } from "./admin";
import { Explain } from "@/components/steps";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { Fold, Folds } from "@/components/fold";
import { TabBar, useTab } from "@/components/tabs";
import { useErrorText } from "@/lib/use-error-text";
import { AddConnectionFields } from "./org-sign-in/add-connection-fields";
import { Connection } from "./org-sign-in/connection";
import { ScimSection } from "./org-sign-in/scim-section";
import { emptyForm } from "./org-sign-in/shared";

/** The page's parts (#connections, #scim). */
const SIGN_IN_PARTS = ["connections", "scim"] as const;

/** Company sign-in: the organisation's own Microsoft Entra, Google Workspace or OpenID Connect app and its email domains. */
export function OrgSignInPanel({ token }: { token: string }) {
  const { t, maybe } = useI18n();
  const { run, quiet, view, setError } = useFeedback();
  const [setup, setSetup] = useState<SsoSetup | null>(null);
  const [connections, setConnections] = useState<SsoConnectionView[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [part, setPart] = useTab(SIGN_IN_PARTS);
  const adding = useDialog();
  const [addError, setAddError] = useState<string | null>(null);
  const errorText = useErrorText();
  const load = useCallback(() => {
    void quiet(async () => {
      const r = await api.sso.get(token);
      setSetup(r.setup);
      setConnections(r.connections);
    });
  }, [token, quiet]);
  useEffect(load, [load]);
  // Back from a test sign-in (Admin → Sign-in?sso_test=<connection>): say what the provider answered.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("sso_test");
    if (!id) return;
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
    void run(async () => {
      const { result } = await api.sso.testResult(token, id);
      if (!result) return;
      if (!result.ok)
        return setError(
          t("admin.signIn.testFailed", { reason: maybe(`errors.${result.error}`) ?? result.error ?? "" }),
        );
      return t(result.domainProven ? "admin.signIn.testOk" : "admin.signIn.testOkNotProven", {
        email: result.email ?? "",
      });
    });
  }, [token, run, setError, t, maybe]);
  const replace = (c: SsoConnectionView) => setConnections((all) => all.map((x) => (x.id === c.id ? c : x)));
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  // Connecting happens in a window; its errors show there, the success on the page.
  const create = async () => {
    setAddError(null);
    try {
      const { connection } = await api.sso.create(token, {
        provider: form.provider,
        name: form.name,
        ...(form.provider === "saml"
          ? {
              samlMetadata: form.samlMetadata,
              samlEmailAttribute: form.samlEmailAttribute,
              samlNameAttribute: form.samlNameAttribute,
            }
          : {
              clientId: form.clientId,
              clientSecret: form.clientSecret,
              secretExpiresAt: form.secretExpiresAt || null,
            }),
        ...(form.provider === "microsoft" ? { directoryId: form.directoryId } : {}),
        ...(form.provider === "oidc" ? { issuer: form.issuer } : {}),
      });
      setConnections((all) => [...all, connection]);
      setForm(emptyForm);
      void run(async () => t("admin.signIn.added"));
    } catch (e) {
      setAddError(errorText(e));
      return false;
    }
  };

  if (!setup) return view;
  return (
    <Card className="space-y-5">
      <PanelHeader
        title={t("admin.signIn.title")}
        subtitle={t("saml.intro")}
        action={
          setup.enabled &&
          part === "connections" && (
            <Button onClick={() => (setAddError(null), adding.show())}>{t("admin.signIn.addTitle")}</Button>
          )
        }
      />
      <TabBar
        tabs={SIGN_IN_PARTS.map((id) => ({ id, label: t(`admin.signIn.parts.${id}`) }))}
        value={part}
        onChange={setPart}
        label={t("admin.signIn.title")}
      />
      {view}
      {part === "scim" && <ScimSection token={token} />}
      {part === "connections" && (
        <>
          {!setup.enabled && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              {t("admin.signIn.platformOff")}
            </p>
          )}
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
            <dt className="text-slate-500">{t("saml.redirectLabel")}</dt>
            <dd className="min-w-0">
              <CopyValue value={setup.redirectUri} />
            </dd>
          </dl>
          <Fold title={t("admin.signIn.howTitle")} tone="muted">
            <Explain text={t("saml.instructions")} />
          </Fold>
          {connections.length === 0 ? (
            <p className="text-sm text-slate-500">{t("admin.signIn.none")}</p>
          ) : (
            <Folds>
              {connections.map((c) => (
                <Connection key={c.id} token={token} connection={c} onChange={replace} onRemoved={load} run={run} />
              ))}
            </Folds>
          )}
          {setup.enabled && (
            <FormDialog
              {...adding.props}
              size="lg"
              title={t("admin.signIn.addTitle")}
              onSubmit={create}
              submitLabel={t("admin.signIn.add")}
              error={addError}
              dirty={!!form.name || !!form.clientId}
              testId="sso-add"
            >
              <Explain text={t(`admin.signIn.addHint.${form.provider}`)} />
              <AddConnectionFields form={form} set={set} onMerge={(next) => setForm((f) => ({ ...f, ...next }))} />
            </FormDialog>
          )}
        </>
      )}
    </Card>
  );
}
