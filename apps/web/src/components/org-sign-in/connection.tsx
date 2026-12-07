"use client";

/** One company sign-in connection, shown as a fold: its actions, client details, domains, directory and settings. */
import { useState, type FormEvent } from "react";
import type { Role, SsoConnectionView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Badge, Button } from "@/components/ui";
import { RolePicker } from "@/components/admin";
import { SamlConnection } from "@/components/saml-sign-in";
import { askConfirm } from "@/components/dialogs";
import { Fold } from "@/components/fold";
import { ReplaceCredentials } from "@/components/sign-in/replace-credentials";
import { ConnectionNotices } from "@/components/sign-in/address-move";
import { ConnectionDomains } from "./connection-domains";
import { GoogleDirectory } from "./google-directory";
import type { SignInRun } from "./shared";

const SOON = 30 * 24 * 3600_000;

/**
 * A connection: test, activate or deactivate, remove (after asking), its client or SAML details, its domains, the
 * Google directory for Google, and the join, enforce and default-role settings.
 */
export function Connection({
  token,
  connection: c,
  onChange,
  onRemoved,
  run,
}: {
  token: string;
  connection: SsoConnectionView;
  onChange: (c: SsoConnectionView) => void;
  onRemoved: () => void;
  run: SignInRun;
}) {
  const { t, date } = useI18n();
  const [domain, setDomain] = useState("");
  const [roles, setRoles] = useState<Role[]>(c.defaultRoles);
  const expires = c.secretExpiresAt ? new Date(c.secretExpiresAt).getTime() : null;
  const expiring = expires !== null && expires - Date.now() < SOON;
  const proven = c.domains.some((d) => d.verifiedAt);
  const apply = (fn: () => Promise<{ connection: SsoConnectionView }>, notice?: string) =>
    run(async () => {
      onChange((await fn()).connection);
      return notice;
    });

  const addDomain = (e: FormEvent) => {
    e.preventDefault();
    void apply(() => api.sso.addDomain(token, c.id, domain)).then(() => setDomain(""));
  };

  return (
    <Fold
      testId="sso-connection"
      id={`sso-${c.id}`}
      defaultOpen={!c.active}
      title={c.name}
      meta={[
        t(`admin.signIn.providers.${c.provider}`),
        t("admin.signIn.domainCount", {
          count: c.domains.length,
          proven: c.domains.filter((d) => d.verifiedAt).length,
        }),
        c.secretExpiresAt &&
          t(expiring ? "admin.signIn.expiresSoon" : "admin.signIn.expires", { date: date(c.secretExpiresAt) }),
      ]
        .filter(Boolean)
        .join(" · ")}
      aside={
        <Badge tone={c.active ? "green" : "amber"}>
          {c.active ? t("admin.signIn.active") : t("admin.signIn.inactive")}
        </Badge>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            className="px-2 py-1"
            title={t("admin.signIn.testHint")}
            onClick={() => void run(async () => window.location.assign((await api.sso.test(token, c.id)).url))}
            data-testid="sso-test"
          >
            {t("admin.signIn.test")}
          </Button>
          {c.active ? (
            <Button
              variant="ghost"
              className="px-2 py-1"
              onClick={() => void apply(() => api.sso.deactivate(token, c.id))}
            >
              {t("admin.signIn.deactivate")}
            </Button>
          ) : (
            <Button
              className="px-2 py-1"
              disabled={!c.testedAt || !proven}
              onClick={() => void apply(() => api.sso.activate(token, c.id), t("admin.signIn.activated"))}
            >
              {t("admin.signIn.activate")}
            </Button>
          )}
          <Button
            variant="ghost"
            className="px-2 py-1"
            onClick={async () =>
              (await askConfirm(t("admin.signIn.removeConfirm", { name: c.name }))) &&
              void run(async () => (await api.sso.remove(token, c.id), onRemoved()))
            }
          >
            {t("admin.signIn.remove")}
          </Button>
        </span>
      </div>
      <ConnectionNotices token={token} connection={c} run={run} />

      {c.provider === "saml" ? (
        <SamlConnection token={token} connection={c} onChange={onChange} run={run} />
      ) : (
        <>
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[12rem_1fr]">
            {c.directoryId && (
              <>
                <dt className="text-slate-500">{t("admin.signIn.directoryId")}</dt>
                <dd className="break-all">{c.directoryId}</dd>
              </>
            )}
            {c.provider === "oidc" && (
              <>
                <dt className="text-slate-500">{t("admin.signIn.issuer")}</dt>
                <dd className="break-all">{c.issuer}</dd>
              </>
            )}
            <dt className="text-slate-500">{t("admin.signIn.clientId")}</dt>
            <dd className="break-all">{c.clientId}</dd>
            <dt className="text-slate-500">{t("admin.signIn.clientSecret")}</dt>
            <dd>
              {c.secretHint}
              {c.secretExpiresAt && (
                <span
                  className={expiring ? "ml-2 font-medium text-amber-700 dark:text-amber-400" : "ml-2 text-slate-500"}
                >
                  {t(expiring ? "admin.signIn.expiresSoon" : "admin.signIn.expires", { date: date(c.secretExpiresAt) })}
                </span>
              )}
            </dd>
          </dl>
          <ReplaceCredentials
            token={token}
            connection={c}
            onChange={onChange}
            onSaved={() => void run(async () => t("admin.signIn.saved"))}
          />
        </>
      )}

      <ConnectionDomains
        token={token}
        connection={c}
        domain={domain}
        onDomain={setDomain}
        onAdd={addDomain}
        apply={apply}
      />

      {c.provider === "google" && <GoogleDirectory token={token} connection={c} onChange={onChange} run={run} />}

      <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
        {(["autoJoin", "enforce"] as const).map((key) => (
          <label key={key} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-brand-600"
              checked={c[key]}
              onChange={(e) => void apply(() => api.sso.update(token, c.id, { [key]: e.target.checked }))}
              data-testid={`sso-${key}`}
            />
            <span>
              {t(`admin.signIn.${key}`)}
              <span className="block text-xs text-slate-500">{t(`admin.signIn.${key}Hint`)}</span>
            </span>
          </label>
        ))}
        <div className="space-y-2">
          <p className="text-sm">{t("admin.signIn.defaultRoles")}</p>
          <RolePicker value={roles} onChange={setRoles} />
          {roles.join() !== c.defaultRoles.join() && (
            <Button
              className="px-2 py-1"
              onClick={() =>
                void apply(() => api.sso.update(token, c.id, { defaultRoles: roles }), t("admin.signIn.saved"))
              }
            >
              {t("common.save")}
            </Button>
          )}
        </div>
      </div>
    </Fold>
  );
}
